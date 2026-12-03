// Weather monitoring client.
//
// The monitoring itself runs on the backend: when the user starts monitoring, the app sends
// the route and position to the server, whose agent checks the weather along the remaining
// route on a schedule and sends push/SMS alerts, even when the app is closed.
//
// While the app is open, this client checks in with the boat's position at the interval set in
// the user's profile (checkInIntervalMinutes) and receives the latest status and alerts.

import { AppState, AppStateStatus } from 'react-native';
import * as Location from 'expo-location';
import { backendRequest, BackendError } from './backendApi';
import { GPSCoordinates, Route, StormHandlingRecommendation, Waypoint } from '../types/sailing';
import { calculateDistance } from '../utils/sailingCalculations';

export type AlertType =
  | 'storm'
  | 'high_wind'
  | 'high_waves'
  | 'squall'
  | 'daytime_arrival'
  | 'storm_handling'
  | 'info';

export interface WeatherAlert {
  id: string;
  timestamp: Date;
  type: AlertType;
  severity: 'low' | 'medium' | 'high' | 'critical';
  location: GPSCoordinates;
  locationLabel?: string;
  distance: number; // nautical miles along the route from the boat
  startsAt?: Date;
  message: string;
  recommendation?: string;
  stormHandling?: StormHandlingRecommendation;
  simulated?: boolean;
}

/** The user's monitoring settings, stored in their profile on the server. */
export interface MonitoringSettings {
  intervalHours: number;
  forecastDays: number;
  maxWindSpeed: number;
  maxWaveHeight: number;
  avoidStorms: boolean;
  ensureDaytimeArrival: boolean;
  checkInIntervalMinutes: number;
  passageUpdates: boolean;
  stormHandling: {
    hasParachuteSeaAnchor: boolean;
    hasJordanSeriesDrogue: boolean;
    autopilotReliable: boolean;
    defaultSeaRoomNm: number;
  };
}

export interface NotificationPreferences {
  push: boolean;
  sms: boolean;
  email: boolean;
}

export interface MonitoringProfile {
  settings: MonitoringSettings;
  notificationPreferences: NotificationPreferences;
  phoneNumber: string;
  limits: Record<string, { min: number; max: number; integer: boolean }>;
}

export interface MonitorStatus {
  id: string;
  status: 'active' | 'stopped' | 'completed';
  routeName: string;
  waypoints: Array<{ id: string; name: string; latitude: number; longitude: number; order: number; arrived: boolean }>;
  position: { latitude: number; longitude: number; sogKnots?: number; recordedAt: Date };
  lastCheckInAt: Date;
  checkInIntervalMinutes: number;
  weatherCheckIntervalHours: number;
  nextCheckAt: Date | null;
  lastCheckAt: Date | null;
  lastCheckStatus: 'ok' | 'partial' | 'failed' | null;
  lastCheckError: string | null;
  contactLost: boolean;
  alerts: WeatherAlert[];
  summary: {
    distanceRemainingNm: number;
    speedKnots: number;
    speedSource: 'reported' | 'derived' | 'assumed';
    etaAt: Date | null;
    nextWaypointName: string | null;
    destinationName: string | null;
  } | null;
  startedAt: Date;
  endedAt: Date | null;
  endReason: string | null;
}

export interface PositionReport extends GPSCoordinates {
  sogKnots?: number;
  cogDegrees?: number;
}

export interface ClientState {
  monitor: MonitorStatus | null;
  /** Last check-in or refresh error, if the most recent attempt failed. */
  connectionError: string | null;
  lastSyncAt: Date | null;
}

type Listener = (state: ClientState) => void;

const MS_TO_KNOTS = 1.94384;
const POSITION_TIMEOUT_MS = 20000;
const STORM_WAYPOINT_RADIUS_NM = 60;

const toDate = (value: unknown): Date | null => (value ? new Date(value as string) : null);

function parseAlert(raw: any): WeatherAlert {
  return {
    id: raw.key,
    timestamp: toDate(raw.startsAt) ?? new Date(),
    type: raw.type,
    severity: raw.severity,
    location: { latitude: raw.location.latitude, longitude: raw.location.longitude },
    locationLabel: raw.locationLabel,
    distance: raw.distanceNm ?? 0,
    startsAt: toDate(raw.startsAt) ?? undefined,
    message: raw.message,
    recommendation: raw.recommendation,
    stormHandling: raw.stormHandling,
  };
}

function parseMonitor(raw: any): MonitorStatus {
  return {
    ...raw,
    position: { ...raw.position, recordedAt: new Date(raw.position.recordedAt) },
    lastCheckInAt: new Date(raw.lastCheckInAt),
    nextCheckAt: toDate(raw.nextCheckAt),
    lastCheckAt: toDate(raw.lastCheckAt),
    startedAt: new Date(raw.startedAt),
    endedAt: toDate(raw.endedAt),
    alerts: (raw.alerts ?? []).map(parseAlert),
    summary: raw.summary ? { ...raw.summary, etaAt: toDate(raw.summary.etaAt) } : null,
  };
}

/** Current GPS position with speed and course, or null if it can't be read. */
async function readDevicePosition(): Promise<PositionReport | null> {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (!permission.granted) return null;
    const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), POSITION_TIMEOUT_MS));
    const location =
      (await Promise.race([Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }), timeout])) ??
      (await Location.getLastKnownPositionAsync());
    if (!location) return null;
    const { latitude, longitude, speed, heading } = location.coords;
    return {
      latitude,
      longitude,
      sogKnots: speed !== null && speed >= 0 ? Math.round(speed * MS_TO_KNOTS * 10) / 10 : undefined,
      cogDegrees: heading !== null && heading >= 0 ? heading : undefined,
    };
  } catch {
    return null;
  }
}

export class WeatherMonitoringService {
  private state: ClientState = { monitor: null, connectionError: null, lastSyncAt: null };
  private listeners = new Set<Listener>();
  private timer: ReturnType<typeof setTimeout> | null = null;
  private appStateSub: { remove: () => void } | null = null;
  private simulatedAlerts: WeatherAlert[] = [];
  private stormAlertsSeen = new Set<string>();
  private onStormDetected: ((alerts: WeatherAlert[], affectedWaypoints: Waypoint[]) => void) | null = null;

  constructor(private readPosition: () => Promise<PositionReport | null> = readDevicePosition) {}

  // ----- Settings (stored in the user profile on the server) -----

  async getProfile(): Promise<MonitoringProfile> {
    const data = await backendRequest<any>('GET', '/auth/profile');
    return {
      settings: data.user.weatherMonitoringConfig,
      notificationPreferences: data.user.notificationPreferences,
      phoneNumber: data.user.phoneNumber ?? '',
      limits: data.weatherMonitoringLimits ?? {},
    };
  }

  async saveProfile(update: {
    settings?: Partial<MonitoringSettings>;
    notificationPreferences?: Partial<NotificationPreferences>;
    phoneNumber?: string;
  }): Promise<MonitoringProfile> {
    const data = await backendRequest<any>('PUT', '/auth/profile', {
      weatherMonitoringConfig: update.settings,
      notificationPreferences: update.notificationPreferences,
      phoneNumber: update.phoneNumber,
    });
    const profile = await this.getProfile().catch(() => null);
    return (
      profile ?? {
        settings: data.user.weatherMonitoringConfig,
        notificationPreferences: data.user.notificationPreferences,
        phoneNumber: data.user.phoneNumber ?? '',
        limits: {},
      }
    );
  }

  // ----- Passage monitoring -----

  async start(route: Route, position: PositionReport): Promise<{ monitor: MonitorStatus; warnings: string[] }> {
    const payload = {
      route: {
        id: route.id,
        name: route.name,
        waypoints: route.waypoints.map((wp, i) => ({
          id: String(wp.id ?? i),
          name: wp.name,
          latitude: wp.latitude ?? wp.coordinates?.latitude,
          longitude: wp.longitude ?? wp.coordinates?.longitude,
          order: wp.order ?? i,
          arrived: !!wp.arrived,
        })),
      },
      position,
    };
    const data = await backendRequest<any>('POST', '/monitor/start', payload);
    this.stormAlertsSeen.clear();
    const monitor = parseMonitor(data.monitor);
    this.update({ monitor, connectionError: null, lastSyncAt: new Date() });
    this.scheduleCheckIns();
    return { monitor, warnings: data.warnings ?? [] };
  }

  /**
   * Switch the running passage to a new route (e.g. after accepting a storm re-route),
   * keeping the last position the server has.
   */
  async updateRoute(route: Route): Promise<MonitorStatus | null> {
    const current = this.state.monitor;
    if (current?.status !== 'active') return null;
    const position: PositionReport = (await this.readPosition()) ?? {
      latitude: current.position.latitude,
      longitude: current.position.longitude,
      sogKnots: current.position.sogKnots,
    };
    const { monitor } = await this.start(route, position);
    // Storm alerts that triggered this re-route have been handled.
    this.markStormAlertsSeen(current);
    return monitor;
  }

  async stop(): Promise<void> {
    this.cancelSchedule();
    try {
      const data = await backendRequest<any>('POST', '/monitor/stop');
      this.update({ monitor: parseMonitor(data.monitor), connectionError: null, lastSyncAt: new Date() });
    } catch (error) {
      if (error instanceof BackendError && error.status === 404) {
        await this.refresh().catch(() => undefined);
        return;
      }
      throw error;
    }
  }

  /** Pick up a passage that is already being monitored (e.g. after the app restarts). */
  async resume(): Promise<MonitorStatus | null> {
    const data = await backendRequest<any>('GET', '/monitor/current');
    const monitor = data.monitor ? parseMonitor(data.monitor) : null;
    // Storms reported before the app restarted were already shown; don't re-trigger re-routing.
    if (monitor) this.markStormAlertsSeen(monitor);
    this.update({ monitor, connectionError: null, lastSyncAt: new Date() });
    if (monitor?.status === 'active') this.scheduleCheckIns();
    return monitor;
  }

  /** Stop checking in from this device without ending server-side monitoring (used on sign-out). */
  detach(): void {
    this.cancelSchedule();
    this.simulatedAlerts = [];
    this.update({ monitor: null, connectionError: null, lastSyncAt: null });
  }

  async refresh(): Promise<MonitorStatus | null> {
    try {
      const data = await backendRequest<any>('GET', '/monitor/current');
      const monitor = data.monitor ? parseMonitor(data.monitor) : null;
      this.update({ monitor, connectionError: null, lastSyncAt: new Date() });
      return monitor;
    } catch (error) {
      this.update({ ...this.state, connectionError: error instanceof Error ? error.message : String(error) });
      throw error;
    }
  }

  /** Report the current position to the agent now and get the latest status. */
  async checkInNow(): Promise<MonitorStatus | null> {
    if (this.state.monitor?.status !== 'active') return this.state.monitor;
    const position = await this.readPosition();
    if (!position) {
      // Without a GPS fix, still fetch the latest alerts; the server keeps the last known position.
      const monitor = await this.refresh().catch(() => null);
      this.update({ ...this.state, connectionError: 'No GPS position available; position not updated' });
      return monitor;
    }
    try {
      const data = await backendRequest<any>('POST', '/monitor/check-in', { position });
      const monitor = parseMonitor(data.monitor);
      this.update({ monitor, connectionError: null, lastSyncAt: new Date() });
      if (monitor.status !== 'active') this.cancelSchedule();
      return monitor;
    } catch (error) {
      if (error instanceof BackendError && error.status === 404) {
        // Monitoring was stopped elsewhere (another device, or the passage completed).
        this.cancelSchedule();
        return this.refresh().catch(() => null);
      }
      this.update({ ...this.state, connectionError: error instanceof Error ? error.message : String(error) });
      return this.state.monitor;
    }
  }

  /** Ask the agent to check the weather now (limited by the server to once every 5 minutes). */
  async requestWeatherCheck(): Promise<void> {
    const data = await backendRequest<any>('POST', '/monitor/check-now');
    if (data.monitor) this.update({ ...this.state, monitor: parseMonitor(data.monitor) });
  }

  // ----- State for screens -----

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => this.listeners.delete(listener);
  }

  getState(): ClientState {
    return this.state;
  }

  isMonitoring(): boolean {
    return this.state.monitor?.status === 'active';
  }

  /** Server alerts for the active passage plus any local simulation alerts. */
  getAlerts(): WeatherAlert[] {
    const server = this.state.monitor?.status === 'active' ? this.state.monitor.alerts : [];
    return [...server, ...this.simulatedAlerts];
  }

  /** Clears local simulation alerts. Server alerts clear themselves when conditions improve. */
  clearAlerts(): void {
    this.simulatedAlerts = [];
    this.notify();
  }

  /** Show an alert from the local simulation. Simulated alerts are never sent to the server. */
  addSimulatedAlert(alert: any): void {
    const id = alert.id ?? `sim-${Date.now()}`;
    // The simulation and the Sailing screen can both report the same alert.
    if (this.simulatedAlerts.some((a) => a.id === id)) return;
    this.simulatedAlerts.push({
      id,
      timestamp: alert.timestamp ? new Date(alert.timestamp) : new Date(),
      type: alert.type ?? 'info',
      severity: alert.severity === 'warning' ? 'high' : alert.severity === 'watch' ? 'medium' : 'low',
      location: alert.location ?? { latitude: 0, longitude: 0 },
      distance: 0,
      message: alert.message ?? '',
      recommendation: alert.type === 'storm' ? 'Route deviation recommended to avoid storm system.' : undefined,
      simulated: true,
    });
    this.notify();
  }

  /** Called when the agent reports new storm-handling alerts, so the UI can offer a re-route. */
  setOnStormDetected(callback: (alerts: WeatherAlert[], affectedWaypoints: Waypoint[]) => void) {
    this.onStormDetected = callback;
  }

  // ----- Internals -----

  private update(next: ClientState) {
    const previous = this.state.monitor;
    this.state = next;
    this.notify();
    if (next.monitor && next.monitor !== previous) this.detectNewStorms(next.monitor);
  }

  private notify() {
    for (const listener of this.listeners) listener(this.state);
  }

  private markStormAlertsSeen(monitor: MonitorStatus) {
    monitor.alerts.filter((a) => a.type === 'storm_handling').forEach((a) => this.stormAlertsSeen.add(a.id));
  }

  private detectNewStorms(monitor: MonitorStatus) {
    if (monitor.status !== 'active' || !this.onStormDetected) return;
    const fresh = monitor.alerts.filter((a) => a.type === 'storm_handling' && !this.stormAlertsSeen.has(a.id));
    if (fresh.length === 0) return;
    fresh.forEach((a) => this.stormAlertsSeen.add(a.id));
    const affected: Waypoint[] = monitor.waypoints
      .filter((wp) => !wp.arrived)
      .filter((wp) => fresh.some((a) => calculateDistance(a.location, wp) <= STORM_WAYPOINT_RADIUS_NM))
      .map((wp) => ({ ...wp, coordinates: { latitude: wp.latitude, longitude: wp.longitude } }));
    this.onStormDetected(fresh, affected);
  }

  private scheduleCheckIns() {
    this.cancelSchedule();
    const monitor = this.state.monitor;
    if (monitor?.status !== 'active') return;
    const delay = Math.max(monitor.checkInIntervalMinutes, 1) * 60000;
    this.timer = setTimeout(async () => {
      this.timer = null;
      await this.checkInNow();
      this.scheduleCheckIns();
    }, delay);

    // Phones suspend timers in the background: check in as soon as the app is opened again.
    if (!this.appStateSub) {
      this.appStateSub = AppState.addEventListener('change', (status: AppStateStatus) => {
        if (status !== 'active' || !this.isMonitoring()) return;
        const intervalMs = (this.state.monitor?.checkInIntervalMinutes ?? 30) * 60000;
        const last = this.state.lastSyncAt?.getTime() ?? 0;
        if (Date.now() - last >= intervalMs) {
          this.checkInNow().finally(() => this.scheduleCheckIns());
        }
      });
    }
  }

  private cancelSchedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.appStateSub?.remove();
    this.appStateSub = null;
  }
}

// Singleton shared by the screens.
let instance: WeatherMonitoringService | null = null;

export function getWeatherMonitoringService(): WeatherMonitoringService {
  if (!instance) instance = new WeatherMonitoringService();
  return instance;
}
