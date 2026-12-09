// Weather monitoring service for route tracking

import {
  Route,
  Waypoint,
  WindForecast,
  GPSCoordinates,
  SailingData,
  StormHandlingConfig,
  StormHandlingRecommendation,
  PlanBPort,
} from '../types/sailing';
import { getPointForecast } from './weatherSource';
import { describePlanB, nearestPlanB } from '../utils/planB';
import { calculateDistance, calculateBearing, evaluateStormTactic, DEFAULT_SEA_ROOM_NM } from '../utils/sailingCalculations';
import { sendWeatherAlert } from './notificationApi';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { formatCoordsDM } from '../utils/coordinateParser';
import { uploadActualConditions, uploadForecast } from './weatherHistorySync';
import * as Location from 'expo-location';
import { daylightStatus, localSolarHour, formatHour, formatUtc } from '../utils/sun';

const STORM_HANDLING_CONFIG_STORAGE = 'storm_handling_config';

// An alert that is still active is re-sent only after this long (unless it gets more severe).
const RENOTIFY_AFTER_MS = 12 * 60 * 60 * 1000;

const SEVERITY_RANK: Record<WeatherAlert['severity'], number> = {
  low: 0,
  medium: 1,
  high: 2,
  critical: 3,
};

/**
 * Identifies "the same" alert across checks: same type at (roughly) the same place.
 * Rounded to 0.1 degree (about 6 NM) so small position changes don't create a new alert.
 */
export function alertKey(alert: Pick<WeatherAlert, 'type' | 'location'>): string {
  return `${alert.type}:${alert.location.latitude.toFixed(1)}:${alert.location.longitude.toFixed(1)}`;
}

/**
 * Decides which alerts need a notification: new ones, ones that got more severe, and
 * ones still active after RENOTIFY_AFTER_MS. Updates `sent` in place and forgets
 * alerts that are no longer active, so a condition that clears and returns is notified again.
 */
export function selectAlertsToNotify(
  alerts: WeatherAlert[],
  sent: Map<string, { severity: number; at: number }>,
  now: number = Date.now()
): WeatherAlert[] {
  const toNotify: WeatherAlert[] = [];
  const activeKeys = new Set<string>();

  for (const alert of alerts) {
    const key = alertKey(alert);
    activeKeys.add(key);
    const rank = SEVERITY_RANK[alert.severity];
    const previous = sent.get(key);
    if (!previous || rank > previous.severity || now - previous.at >= RENOTIFY_AFTER_MS) {
      toNotify.push(alert);
      sent.set(key, { severity: rank, at: now });
    }
  }

  for (const key of Array.from(sent.keys())) {
    if (!activeKeys.has(key)) sent.delete(key);
  }

  return toNotify;
}

const DEFAULT_STORM_CONFIG: StormHandlingConfig = {
  hasParachuteSeaAnchor: false,
  hasJordanSeriesDrogue: false,
  autopilotReliable: true,
  defaultSeaRoomNm: DEFAULT_SEA_ROOM_NM,
};

export interface MonitoringConfig {
  intervalHours: number; // Check weather every X hours
  forecastDays: number; // Look ahead X days
  maxWindSpeed: number; // Alert if wind exceeds this (knots)
  maxWaveHeight: number; // Alert if waves exceed this (meters)
  avoidStorms: boolean; // Avoid storm systems
  ensureDaytimeArrival: boolean; // Try to arrive in daylight
  notifyViaPush: boolean;
  notifyViaSMS: boolean;
  notifyViaWhatsApp: boolean;
  phoneNumber?: string;
  arrivalStartHour?: number; // earliest acceptable arrival hour (default 6)
  arrivalEndHour?: number; // latest acceptable arrival hour, exclusive (default 18)
}

const FALLBACK_SPEED_KTS = 6;

// A waypoint counts as reached within this distance: the same rule as navigationService.
const WAYPOINT_ARRIVAL_NM = 0.1;

// How far ahead to look for a daylight arrival slot, and in what steps.
const ARRIVAL_SEARCH_HOURS = 48;
const ARRIVAL_SEARCH_STEP_MS = 15 * 60 * 1000;
// Below this speed, slowing down is not practical; stand off and wait for daylight instead.
const MIN_PRACTICAL_SPEED_KTS = 2;

export interface PositionSubscription {
  remove(): void;
}

/** Starts watching the boat's position; resolves to null when tracking is not available. */
export type PositionWatcher = (onPosition: (position: GPSCoordinates) => void) => Promise<PositionSubscription | null>;

/**
 * Default watcher: the device's location through expo-location (browser geolocation on Web).
 * It never prompts: it uses the permission the app already has and quietly does nothing
 * without it, so monitoring keeps working from the start position.
 */
export const expoPositionWatcher: PositionWatcher = async (onPosition) => {
  try {
    const permission = await Location.getForegroundPermissionsAsync();
    if (permission.status !== 'granted') return null;
    return await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.Balanced, timeInterval: 60_000, distanceInterval: 200 },
      (location) => onPosition({ latitude: location.coords.latitude, longitude: location.coords.longitude })
    );
  } catch (error: any) {
    console.warn('Position tracking unavailable during monitoring:', error?.message || error);
    return null;
  }
};

/** Distance still to sail (NM) from the position through the unvisited waypoints. */
export function remainingDistanceNm(route: Route, position: GPSCoordinates): number {
  let from = position;
  let total = 0;
  for (const wp of route.waypoints.filter((w) => !w.arrived)) {
    const to = { latitude: wp.latitude, longitude: wp.longitude };
    total += calculateDistance(from, to) * (wp.sailedDistanceFactor ?? 1);
    from = to;
  }
  return total;
}

/**
 * Hours still to sail from the current position to the final unvisited waypoint, using the
 * route's PLANNED leg speeds (sog / legTime from route planning) rather than a fixed guess.
 * Falls back to 6 kts for legs that have no planned speed (e.g. hand-made routes).
 */
export function estimateRemainingHours(
  route: Route,
  position: GPSCoordinates,
  fallbackSpeed: number = FALLBACK_SPEED_KTS
): { hours: number; method: 'planned-legs' | 'fallback-speed' } {
  const remaining = route.waypoints.filter((wp) => !wp.arrived);
  if (remaining.length === 0) return { hours: 0, method: 'planned-legs' };

  let usedPlan = false;
  const speedOf = (wp: Waypoint) => {
    if (wp.sog && wp.sog > 0) {
      usedPlan = true;
      return wp.sog;
    }
    return fallbackSpeed;
  };

  // From here to the next waypoint, at that leg's planned speed (incl. extra distance sailed)
  const next = remaining[0];
  let hours =
    (calculateDistance(position, { latitude: next.latitude, longitude: next.longitude }) * (next.sailedDistanceFactor ?? 1)) /
    speedOf(next);

  // Remaining legs: planned leg time when available, otherwise distance / speed
  for (let i = 1; i < remaining.length; i++) {
    const wp = remaining[i];
    const prev = remaining[i - 1];
    if (wp.legTime !== undefined && wp.legTime > 0) {
      usedPlan = true;
      hours += wp.legTime;
    } else {
      const d = calculateDistance(
        { latitude: prev.latitude, longitude: prev.longitude },
        { latitude: wp.latitude, longitude: wp.longitude }
      );
      hours += (d * (wp.sailedDistanceFactor ?? 1)) / speedOf(wp);
    }
  }
  return { hours, method: usedPlan ? 'planned-legs' : 'fallback-speed' };
}

export interface WeatherAlert {
  id: string;
  timestamp: Date;
  type: 'storm' | 'high_wind' | 'high_waves' | 'squall' | 'daytime_arrival' | 'storm_handling';
  severity: 'low' | 'medium' | 'high' | 'critical';
  location: GPSCoordinates;
  distance: number; // nautical miles from current position
  message: string;
  recommendation?: string;
  alternativeRoute?: Waypoint[];
  stormHandling?: StormHandlingRecommendation; // Lagoon 440 specific tactic
}

export interface WeatherHistory {
  id: string;
  serverId?: string; // cloud id once uploaded (gap G-07)
  timestamp: Date;
  location: GPSCoordinates;
  forecast: WindForecast;
  actualConditions?: SailingData;
}

export class WeatherMonitoringService {
  private config: MonitoringConfig;
  private monitoringInterval: ReturnType<typeof setInterval> | null = null;
  private weatherHistory: WeatherHistory[] = [];
  private alerts: WeatherAlert[] = [];
  private currentRoute: Route | null = null;
  private currentPosition: GPSCoordinates | null = null;
  private onStormDetected: ((alerts: WeatherAlert[], affectedWaypoints: Waypoint[]) => void) | null = null;
  // Alerts already notified in this monitoring session, for de-duplication between checks
  private notifiedAlerts = new Map<string, { severity: number; at: number }>();
  private positionWatcher: PositionWatcher;
  private positionSubscription: PositionSubscription | null = null;
  // Increases on every start/stop, so a watch that resolves late from an old session is dropped
  private watchGeneration = 0;

  constructor(config: MonitoringConfig, positionWatcher: PositionWatcher = expoPositionWatcher) {
    this.config = config;
    this.positionWatcher = positionWatcher;
  }

  /**
   * Register a callback for when storm conditions are detected.
   * The UI uses this to trigger re-route dialog and storm alerts.
   */
  setOnStormDetected(callback: (alerts: WeatherAlert[], affectedWaypoints: Waypoint[]) => void) {
    this.onStormDetected = callback;
  }

  /**
   * Update monitoring configuration
   */
  updateConfig(config: Partial<MonitoringConfig>) {
    this.config = { ...this.config, ...config };
  }

  /**
   * Start monitoring weather along the route
   */
  startMonitoring(route: Route, currentPosition: GPSCoordinates) {
    this.currentRoute = route;
    this.currentPosition = currentPosition;
    this.notifiedAlerts.clear();

    // Clear existing interval
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
    }

    // Follow the boat: checks and the arrival estimate use the latest position
    this.startPositionWatch();

    // Initial check
    this.performWeatherCheck();

    // Set up periodic checks
    const intervalMs = this.config.intervalHours * 60 * 60 * 1000;
    this.monitoringInterval = setInterval(() => {
      this.performWeatherCheck();
    }, intervalMs);
  }

  /**
   * Stop monitoring
   */
  stopMonitoring() {
    if (this.monitoringInterval) {
      clearInterval(this.monitoringInterval);
      this.monitoringInterval = null;
    }
    this.stopPositionWatch();
    this.notifiedAlerts.clear();
  }

  private startPositionWatch() {
    this.stopPositionWatch();
    const generation = this.watchGeneration;
    this.positionWatcher((position) => {
      if (generation === this.watchGeneration) this.updatePosition(position);
    })
      .then((subscription) => {
        if (generation === this.watchGeneration) {
          this.positionSubscription = subscription;
        } else {
          subscription?.remove(); // monitoring stopped or restarted while the watch was starting
        }
      })
      .catch((error) => console.warn('Position tracking unavailable during monitoring:', error?.message || error));
  }

  private stopPositionWatch() {
    this.watchGeneration++;
    this.positionSubscription?.remove();
    this.positionSubscription = null;
  }

  /** Whether the boat's position is being followed (location permission granted). */
  isTrackingPosition(): boolean {
    return this.positionSubscription !== null;
  }

  /** The route being monitored, with waypoints marked arrived as the boat reaches them. */
  getRoute(): Route | null {
    return this.currentRoute;
  }

  /**
   * Whether periodic monitoring is currently running
   */
  isMonitoring(): boolean {
    return this.monitoringInterval !== null;
  }

  /**
   * Perform weather check along route
   */
  private async performWeatherCheck() {
    if (!this.currentRoute || !this.currentPosition) {
      return;
    }

    const newAlerts: WeatherAlert[] = [];
    const stormEquipment = await this.loadStormEquipment();

    // Check current position
    await this.checkLocationWeather(this.currentPosition, 0, newAlerts, stormEquipment);

    // Check each waypoint
    for (const waypoint of this.currentRoute.waypoints) {
      if (!waypoint.arrived) {
        const distance = calculateDistance(this.currentPosition, {
          latitude: waypoint.latitude,
          longitude: waypoint.longitude,
        });

        await this.checkLocationWeather(
          { latitude: waypoint.latitude, longitude: waypoint.longitude },
          distance,
          newAlerts,
          stormEquipment
        );
      }
    }

    // Check intermediate points along route (every 50nm)
    await this.checkIntermediatePoints(newAlerts, stormEquipment);

    // Check daytime arrival constraint
    if (this.config.ensureDaytimeArrival) {
      this.checkDaytimeArrival(newAlerts);
    }

    // Update alerts
    this.alerts = newAlerts;

    // Notify only new, escalated or long-running alerts (not the same ones every check)
    const toNotify = selectAlertsToNotify(newAlerts, this.notifiedAlerts);
    if (toNotify.length > 0) {
      this.sendNotifications(toNotify);
    }

    // Trigger storm callback if storm-handling alerts detected
    const stormAlerts = newAlerts.filter(a => a.type === 'storm_handling');
    if (stormAlerts.length > 0 && this.onStormDetected && this.currentRoute) {
      const affectedWaypoints = this.currentRoute.waypoints.filter(wp =>
        wp.weatherForecast && wp.weatherForecast.windSpeed >= 25
      );
      this.onStormDetected(stormAlerts, affectedWaypoints);
    }
  }

  /**
   * Storm-handling equipment settings, read once per check
   */
  private async loadStormEquipment(): Promise<StormHandlingConfig> {
    try {
      const stored = await AsyncStorage.getItem(STORM_HANDLING_CONFIG_STORAGE);
      if (stored) return JSON.parse(stored);
    } catch (_) {
      /* use defaults */
    }
    return DEFAULT_STORM_CONFIG;
  }

  /**
   * Check weather at a specific location.
   * Produces at most one alert per type for the location, describing the worst
   * forecast step within the configured look-ahead window.
   */
  private async checkLocationWeather(
    location: GPSCoordinates,
    distance: number,
    alerts: WeatherAlert[],
    stormEquipment: StormHandlingConfig = DEFAULT_STORM_CONFIG
  ) {
    try {
      // GRIB on the device, Windy, or keyless Open-Meteo (see weatherSource.ts)
      const result = await getPointForecast(location, this.config.forecastDays * 24);

      if (result.error) {
        console.error('Weather check error:', result.error);
        return;
      }

      // Sources return their whole forecast range; keep only the configured look-ahead window
      const horizon = Date.now() + this.config.forecastDays * 24 * 60 * 60 * 1000;
      // (a GRIB file also holds steps that are already past: skip those older than 3 hours)
      const notBefore = Date.now() - 3 * 60 * 60 * 1000;
      const forecasts = result.forecasts.filter((f) => {
        const t = new Date(f.timestamp).getTime();
        return t <= horizon && t >= notBefore;
      });
      if (forecasts.length === 0) return;

      // Add to history (and to the account's cloud history when signed in)
      const entry: WeatherHistory = {
        id: `hist-${Date.now()}-${Math.random()}`,
        timestamp: new Date(),
        location,
        forecast: forecasts[0],
      };
      this.weatherHistory.push(entry);
      uploadForecast({
        timestamp: entry.timestamp,
        location,
        forecast: entry.forecast,
        routeServerId: this.currentRoute?.serverId,
      }).then((serverId) => {
        if (serverId) entry.serverId = serverId;
      });

      const located = buildLocationAlerts(forecasts, location, distance, this.config, stormEquipment);
      alerts.push(...addPlanBAdvice(located, this.currentPosition ?? location, this.currentRoute?.passagePlan?.planBPorts));
    } catch (error) {
      console.error('Error checking location weather:', error);
    }
  }

  /**
   * Check intermediate points along route
   */
  private async checkIntermediatePoints(
    alerts: WeatherAlert[],
    stormEquipment: StormHandlingConfig = DEFAULT_STORM_CONFIG
  ) {
    if (!this.currentRoute || !this.currentPosition) return;

    const unvisitedWaypoints = this.currentRoute.waypoints.filter((wp) => !wp.arrived);
    if (unvisitedWaypoints.length === 0) return;

    const nextWaypoint = unvisitedWaypoints[0];
    const totalDistance = calculateDistance(this.currentPosition, {
      latitude: nextWaypoint.latitude,
      longitude: nextWaypoint.longitude,
    });

    // Check every 50nm
    const checkInterval = 50; // nautical miles
    const numChecks = Math.floor(totalDistance / checkInterval);

    for (let i = 1; i <= numChecks; i++) {
      const fraction = (i * checkInterval) / totalDistance;
      const lat =
        this.currentPosition.latitude +
        (nextWaypoint.latitude - this.currentPosition.latitude) * fraction;
      const lon =
        this.currentPosition.longitude +
        (nextWaypoint.longitude - this.currentPosition.longitude) * fraction;

      await this.checkLocationWeather(
        { latitude: lat, longitude: lon },
        i * checkInterval,
        alerts,
        stormEquipment
      );
    }
  }

  /**
   * Check that arrival at the destination is in daylight there (sunrise and sunset at the
   * destination, worked out in UTC so the phone's time zone does not matter) and inside the
   * user's arrival window, read as the destination's approximate local time.
   */
  private checkDaytimeArrival(alerts: WeatherAlert[]) {
    if (!this.currentRoute || !this.currentPosition) return;

    const unvisitedWaypoints = this.currentRoute.waypoints.filter((wp) => !wp.arrived);
    if (unvisitedWaypoints.length === 0) return;

    const finalWaypoint = unvisitedWaypoints[unvisitedWaypoints.length - 1];
    const destination = { latitude: finalWaypoint.latitude, longitude: finalWaypoint.longitude };
    const distance = calculateDistance(this.currentPosition, destination);

    // Estimate arrival from the route's planned leg speeds (gap G-17)
    const { hours: hoursToArrival } = estimateRemainingHours(this.currentRoute, this.currentPosition);
    if (!(hoursToArrival > 0)) return;
    const now = Date.now();
    const arrivalTime = new Date(now + hoursToArrival * 60 * 60 * 1000);

    const startHour = this.config.arrivalStartHour ?? 6;
    const endHour = this.config.arrivalEndHour ?? 18;
    const acceptable = (time: Date) => {
      if (!daylightStatus(time, destination).inDaylight) return false;
      const hour = localSolarHour(time, destination.longitude);
      return hour >= startHour && hour < endHour;
    };
    if (acceptable(arrivalTime)) return;

    const sun = daylightStatus(arrivalTime, destination);
    const localHour = localSolarHour(arrivalTime, destination.longitude);
    const arrivalText = `${formatUtc(arrivalTime)} (about ${formatHour(localHour)} local)`;
    const message = sun.inDaylight
      ? `Estimated arrival at ${finalWaypoint.name} around ${arrivalText} is outside your arrival window ${startHour}:00-${endHour}:00 local`
      : `Estimated arrival at ${finalWaypoint.name} around ${arrivalText} is in darkness` +
        (sun.sunset ? ` (sunset ${formatUtc(sun.sunset)})` : '');

    // Earliest later time that is in daylight and inside the window
    let target: Date | null = null;
    for (let t = arrivalTime.getTime() + ARRIVAL_SEARCH_STEP_MS; t <= arrivalTime.getTime() + ARRIVAL_SEARCH_HOURS * 3600000; t += ARRIVAL_SEARCH_STEP_MS) {
      if (acceptable(new Date(t))) {
        target = new Date(t);
        break;
      }
    }

    let recommendation: string;
    if (!target) {
      recommendation = `No daylight arrival at the destination within ${ARRIVAL_SEARCH_HOURS} hours; plan the approach with extra care or choose a lit harbour`;
    } else {
      const targetLocal = formatHour(localSolarHour(target, destination.longitude));
      const hoursToTarget = (target.getTime() - now) / 3600000;
      const slowSpeed = remainingDistanceNm(this.currentRoute, this.currentPosition) / hoursToTarget;
      recommendation =
        slowSpeed >= MIN_PRACTICAL_SPEED_KTS
          ? `Slow to about ${slowSpeed.toFixed(1)} kts to arrive after ${formatUtc(target)} (about ${targetLocal} local), or adjust the departure time`
          : `Heave to or stand off offshore and approach after ${formatUtc(target)} (about ${targetLocal} local)`;
    }

    alerts.push({
      id: `alert-${Date.now()}-${Math.random()}`,
      timestamp: new Date(),
      type: 'daytime_arrival',
      severity: 'medium',
      location: destination,
      distance,
      message,
      recommendation,
    });
  }

  /**
   * Send notifications for alerts.
   * One backend request per alert: the backend sends push, SMS and/or WhatsApp (SMS and
   * WhatsApp for critical alerts only), limited to the channels enabled here and in the
   * user's preferences.
   */
  private sendNotifications(alerts: WeatherAlert[]) {
    const channels = {
      push: this.config.notifyViaPush,
      sms: this.config.notifyViaSMS,
      whatsapp: this.config.notifyViaWhatsApp,
    };
    if (!channels.push && !channels.sms && !channels.whatsapp) return;

    for (const alert of alerts) {
      this.sendAlert(alert, channels);
    }
  }

  private async sendAlert(
    alert: WeatherAlert,
    channels: { push: boolean; sms: boolean; whatsapp: boolean }
  ) {
    try {
      const result = await sendWeatherAlert(alert, channels);
      if (!result.success) {
        console.error('Failed to send weather alert:', result.error);
      }
    } catch (error) {
      console.error('Error sending weather alert:', error);
    }
  }

  /**
   * Get current alerts
   */
  getAlerts(): WeatherAlert[] {
    return this.alerts;
  }

  /**
   * Get weather history
   */
  getWeatherHistory(limit?: number): WeatherHistory[] {
    const history = [...this.weatherHistory].sort(
      (a, b) => b.timestamp.getTime() - a.timestamp.getTime()
    );
    return limit ? history.slice(0, limit) : history;
  }

  /**
   * Clear weather history
   */
  clearHistory() {
    this.weatherHistory = [];
  }

  /**
   * Update current position
   */
  updatePosition(position: GPSCoordinates) {
    this.currentPosition = position;
    if (!this.currentRoute) return;

    // Mark waypoints reached (within the app's arrival distance), in route order
    const waypoints = this.currentRoute.waypoints;
    let changed = false;
    const updated = waypoints.map((wp) => ({ ...wp }));
    for (const wp of updated) {
      if (wp.arrived) continue;
      if (calculateDistance(position, { latitude: wp.latitude, longitude: wp.longitude }) > WAYPOINT_ARRIVAL_NM) break;
      wp.arrived = true;
      changed = true;
    }
    // Copy rather than mutate: the route object may be shared with the screens
    if (changed) this.currentRoute = { ...this.currentRoute, waypoints: updated };
  }

  /**
   * Record actual conditions for comparison with forecast
   */
  recordActualConditions(sailingData: SailingData) {
    if (this.weatherHistory.length > 0) {
      const recent = this.weatherHistory[this.weatherHistory.length - 1];
      if (!recent.actualConditions) {
        recent.actualConditions = sailingData;
        if (recent.serverId) {
          uploadActualConditions(recent.serverId, sailingData);
        }
      }
    }
  }

  /**
   * Add a simulated alert (for simulation mode)
   */
  addSimulatedAlert(alert: any) {
    if (alert?.id && this.alerts.some((a) => a.id === alert.id)) {
      return; // already added
    }
    const weatherAlert: WeatherAlert = {
      id: alert.id,
      timestamp: alert.timestamp,
      type: alert.type,
      severity: alert.severity === 'warning' ? 'high' : alert.severity === 'watch' ? 'medium' : 'low',
      location: alert.location,
      distance: 0,
      message: alert.message,
      recommendation: alert.type === 'storm' ? 'Route deviation recommended to avoid storm system.' : undefined,
    };
    this.alerts.push(weatherAlert);

    // Send notifications
    if (this.config.notifyViaPush || this.config.notifyViaSMS || this.config.notifyViaWhatsApp) {
      this.sendNotifications([weatherAlert]);
    }
  }

  /**
   * Clear all alerts
   */
  clearAlerts() {
    this.alerts = [];
  }
}

/**
 * Alert severity from how far a value exceeds its threshold
 */
function getSeverity(value: number, threshold: number): WeatherAlert['severity'] {
  const ratio = value / threshold;
  if (ratio >= 2.0) return 'critical';
  if (ratio >= 1.5) return 'high';
  if (ratio >= 1.2) return 'medium';
  return 'low';
}

const STORM_SEVERITY_RANK = { normal: 0, caution: 1, danger: 2 } as const;

/**
 * Turn the forecast steps for one location into at most one alert per type,
 * each describing the worst step (and when it is expected).
 */
/**
 * Serious alerts (high or critical storm, wind, wave and storm-handling alerts) name the nearest
 * Plan B port from the boat (G-25), so the skipper knows where to run to.
 */
export function addPlanBAdvice(alerts: WeatherAlert[], position: GPSCoordinates, ports: PlanBPort[] | undefined): WeatherAlert[] {
  const nearest = nearestPlanB(position, ports);
  if (!nearest) return alerts;
  const serious = new Set<WeatherAlert['type']>(['storm', 'high_wind', 'high_waves', 'storm_handling', 'squall']);
  return alerts.map((a) =>
    serious.has(a.type) && (a.severity === 'high' || a.severity === 'critical')
      ? { ...a, recommendation: `${a.recommendation ? `${a.recommendation} ` : ''}Nearest Plan B port: ${describePlanB(nearest)}.` }
      : a
  );
}

export function buildLocationAlerts(
  forecasts: WindForecast[],
  location: GPSCoordinates,
  distance: number,
  config: Pick<MonitoringConfig, 'maxWindSpeed' | 'maxWaveHeight' | 'avoidStorms'>,
  stormEquipment: StormHandlingConfig = DEFAULT_STORM_CONFIG
): WeatherAlert[] {
  const alerts: WeatherAlert[] = [];
  if (forecasts.length === 0) return alerts;

  const where = formatCoordsDM(location.latitude, location.longitude);
  const when = (f: WindForecast) => new Date(f.timestamp).toLocaleString();
  const maxBy = (pick: (f: WindForecast) => number) =>
    forecasts.reduce((best, f) => (pick(f) > pick(best) ? f : best), forecasts[0]);
  const make = (
    type: WeatherAlert['type'],
    severity: WeatherAlert['severity'],
    message: string,
    recommendation?: string,
    stormHandling?: StormHandlingRecommendation
  ): WeatherAlert => ({
    id: `alert-${type}-${Date.now()}-${Math.random()}`,
    timestamp: new Date(),
    type,
    severity,
    location,
    distance,
    message,
    recommendation,
    stormHandling,
  });

  const peakWind = maxBy((f) => f.windSpeed);
  if (peakWind.windSpeed > config.maxWindSpeed) {
    alerts.push(
      make(
        'high_wind',
        getSeverity(peakWind.windSpeed, config.maxWindSpeed),
        `High wind forecast: up to ${peakWind.windSpeed} kts at ${where} (${when(peakWind)})`,
        'Consider delaying departure or altering course'
      )
    );
  }

  const peakWaves = maxBy((f) => f.waveHeight);
  if (peakWaves.waveHeight > config.maxWaveHeight) {
    alerts.push(
      make(
        'high_waves',
        getSeverity(peakWaves.waveHeight, config.maxWaveHeight),
        `High waves forecast: up to ${peakWaves.waveHeight}m at ${where} (${when(peakWaves)})`,
        'Seek shelter or wait for conditions to improve'
      )
    );
  }

  if (config.avoidStorms && peakWind.windSpeed > 40) {
    alerts.push(
      make(
        'storm',
        'critical',
        `Storm system detected: ${peakWind.windSpeed} kts winds, ${peakWind.waveHeight}m waves at ${where} (${when(peakWind)})`,
        'AVOID THIS AREA. Seek alternative route or safe harbor.'
      )
    );
  }

  const peakGustDiff = maxBy((f) => f.gustSpeed - f.windSpeed);
  if (peakGustDiff.gustSpeed - peakGustDiff.windSpeed > 15) {
    alerts.push(
      make(
        'squall',
        'high',
        `Squall activity detected: Gusts up to ${peakGustDiff.gustSpeed} kts at ${where} (${when(peakGustDiff)})`,
        'Prepare for sudden wind shifts and increased wind speed'
      )
    );
  }

  // Lagoon 440 storm tactic: evaluate each heavy-weather step, keep the most severe
  let worst: { handling: StormHandlingRecommendation; forecast: WindForecast } | null = null;
  for (const f of forecasts) {
    if (f.windSpeed < 25) continue;
    const handling = evaluateStormTactic(
      f.windSpeed,
      f.waveHeight,
      0, // wave period unknown
      stormEquipment.defaultSeaRoomNm,
      stormEquipment
    );
    if (handling.severity === 'normal') continue;
    if (
      !worst ||
      STORM_SEVERITY_RANK[handling.severity] > STORM_SEVERITY_RANK[worst.handling.severity] ||
      (handling.severity === worst.handling.severity && f.windSpeed > worst.forecast.windSpeed)
    ) {
      worst = { handling, forecast: f };
    }
  }
  if (worst) {
    alerts.push(
      make(
        'storm_handling',
        worst.handling.severity === 'danger' ? 'critical' : 'high',
        `⛈️ ${worst.handling.label}: ${worst.handling.reason} (${when(worst.forecast)})`,
        worst.handling.details.join(' • '),
        worst.handling
      )
    );
  }

  return alerts;
}

// Singleton instance
let weatherMonitoringServiceInstance: WeatherMonitoringService | null = null;

export function getWeatherMonitoringService(config?: MonitoringConfig): WeatherMonitoringService {
  if (!weatherMonitoringServiceInstance || config) {
    weatherMonitoringServiceInstance = new WeatherMonitoringService(
      config || {
        intervalHours: 6,
        forecastDays: 3,
        maxWindSpeed: 25,
        maxWaveHeight: 3,
        avoidStorms: true,
        ensureDaytimeArrival: true,
        notifyViaPush: true,
        notifyViaSMS: false,
        notifyViaWhatsApp: false,
      }
    );
  }
  return weatherMonitoringServiceInstance;
}
