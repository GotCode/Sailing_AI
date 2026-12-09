/**
 * Monitor Agent "Passage Auto Logging" (v3.0 #11).
 *
 * While on, records a log entry (time, GPS position, wind, speed, depth, heading, VMG, AWS,
 * AWA) when started and then every hour until the passage is complete (the boat is within
 * half a mile of the destination) or logging is stopped. Entries are appended to the device
 * file "<passage>-<date>.log" in the app's documents folder (browser storage on Web). It
 * works with no network: the wind comes from the GRIB on the device when there is one.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { Platform } from 'react-native';
import { GPSCoordinates } from '../types/sailing';
import {
  buildLogEntry,
  DEFAULT_LOG_INTERVAL_MIN,
  formatLogLine,
  isPassageComplete,
  LOG_HEADER,
  LogReading,
  logFileName,
  msUntilNextEntry,
  parseLogText,
  PassageLogEntry,
  recentEntries,
} from '../utils/passageLog';
import { getPointForecast } from './weatherSource';
import { errorMessage, reportError, reportStatus } from './statusBus';
import { latestPosition } from './positionBus';
import { DEMO_MODE } from '../config/api';

const STATE_KEY = 'auto_logging_state';

export { deviceLogStorage } from './deviceFiles';
export type { LogStorage } from './deviceFiles';
import { deviceLogStorage, LogStorage } from './deviceFiles';

export interface LoggerSensors {
  /** Position, speed over ground and heading (GPS) */
  getFix(): Promise<{ position: GPSCoordinates; sogKts: number | null; headingDeg: number | null } | null>;
  /** True wind at the position */
  getWind(position: GPSCoordinates, time: Date): Promise<{ speedKts: number; directionDeg: number; source: string } | null>;
  /** Depth (m), when a depth sounder is connected */
  getDepth(): Promise<number | null>;
}

const MS_TO_KTS = 1.943844;
/** A position from the Sailing tab is used for an entry only if it is this fresh */
export const KNOWN_POSITION_MAX_AGE_MS = 15 * 60 * 1000;
const GPS_TIMEOUT_MS = 30 * 1000;

/** How to allow location, for the message when it is refused */
export function locationHelp(os: string = Platform.OS): string {
  if (os === 'web') return 'Allow location for this site in the browser (the icon left of the address, then Location: Allow) and reload the page.';
  if (os === 'ios') return 'Allow it in Settings → Sailing AI → Location ("While Using the App" or "Always").';
  return 'Allow it in Settings → Apps → Sailing AI → Permissions → Location.';
}

export class LocationPermissionError extends Error {
  constructor(os: string = Platform.OS) {
    super(`Location permission is needed for Passage Auto Logging. ${locationHelp(os)}`);
    this.name = 'LocationPermissionError';
  }
}

/** The parts of expo-location the logger uses (replaced in tests) */
export interface LocationApi {
  getForegroundPermissionsAsync(): Promise<{ status: string; canAskAgain?: boolean }>;
  requestForegroundPermissionsAsync(): Promise<{ status: string; canAskAgain?: boolean }>;
  getCurrentPositionAsync(o: any): Promise<{ coords: any; timestamp?: number }>;
  getLastKnownPositionAsync?(o?: any): Promise<{ coords: any; timestamp?: number } | null>;
}

export type Fix = { position: GPSCoordinates; sogKts: number | null; headingDeg: number | null; source: 'gps' | 'last-gps' | 'tracking' | 'simulation' };

const fromCoords = (c: any) => ({
  position: { latitude: c.latitude, longitude: c.longitude },
  sogKts: typeof c.speed === 'number' && c.speed >= 0 ? c.speed * MS_TO_KTS : null,
  headingDeg: typeof c.heading === 'number' && c.heading >= 0 ? c.heading : null,
});

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('The GPS did not answer in time')), ms);
    p.then(
      (v) => (clearTimeout(t), resolve(v)),
      (e) => (clearTimeout(t), reject(e))
    );
  });
}

/**
 * Ask for location access once, when the user starts logging (a timed entry in the background
 * cannot show the question). Returns true when it is allowed.
 */
export async function ensureLocationPermission(loc: LocationApi = Location as any): Promise<boolean> {
  try {
    const now = await loc.getForegroundPermissionsAsync();
    if (now.status === 'granted') return true;
    return (await loc.requestForegroundPermissionsAsync()).status === 'granted';
  } catch {
    return false;
  }
}

/**
 * The position for a log entry: the GPS when location is allowed; else (or when the GPS does
 * not answer) the device's last GPS fix or the Sailing tab's GPS tracking, if no older than
 * 15 minutes; the simulated boat only in the demo. Throws when there is none.
 */
export async function readFix(loc: LocationApi, now: Date, demo = DEMO_MODE, os: string = Platform.OS): Promise<Fix> {
  let allowed = false;
  try {
    const perm = await loc.getForegroundPermissionsAsync();
    allowed = perm.status === 'granted';
    // Ask only when the user can still be asked (it shows nothing when it cannot)
    if (!allowed && perm.canAskAgain !== false) allowed = (await loc.requestForegroundPermissionsAsync()).status === 'granted';
  } catch {
    allowed = false;
  }
  let gpsError: unknown = null;
  if (allowed) {
    try {
      const fix = await withTimeout(loc.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }), GPS_TIMEOUT_MS);
      return { ...fromCoords(fix.coords), source: 'gps' };
    } catch (e) {
      gpsError = e;
    }
    try {
      const last = await loc.getLastKnownPositionAsync?.({ maxAge: KNOWN_POSITION_MAX_AGE_MS });
      if (last?.coords && (!last.timestamp || now.getTime() - last.timestamp <= KNOWN_POSITION_MAX_AGE_MS)) {
        return { ...fromCoords(last.coords), source: 'last-gps' };
      }
    } catch {
      // fall through to the Sailing tab's position
    }
  }
  const known = latestPosition(now, KNOWN_POSITION_MAX_AGE_MS);
  if (known && (known.source === 'gps' || demo)) {
    return { position: known.position, sogKts: known.sogKts, headingDeg: known.headingDeg, source: known.source === 'gps' ? 'tracking' : 'simulation' };
  }
  if (!allowed) throw new LocationPermissionError(os);
  throw new Error(`No GPS position: ${errorMessage(gpsError)}`);
}

export const SOURCE_NOTE: Record<Fix['source'], string> = {
  gps: 'GPS',
  'last-gps': "the device's last GPS fix",
  tracking: 'Sailing tab GPS tracking',
  simulation: 'the simulated boat (demo)',
};

export const deviceSensors: LoggerSensors = {
  async getFix() {
    const fix = await readFix(Location as any, new Date());
    if (fix.source !== 'gps') reportStatus('info', 'Passage Auto Logging', `GPS not read: position from ${SOURCE_NOTE[fix.source]}`);
    return fix;
  },
  async getWind(position, time) {
    const { forecasts, source } = await getPointForecast(position, 24);
    if (!forecasts?.length) return null;
    // The forecast step nearest to now
    let best = forecasts[0];
    for (const f of forecasts) {
      if (Math.abs(new Date(f.timestamp).getTime() - time.getTime()) < Math.abs(new Date(best.timestamp).getTime() - time.getTime())) best = f;
    }
    return { speedKts: best.windSpeed, directionDeg: best.windDirection ?? best.direction, source: `forecast:${source}` };
  },
  async getDepth() {
    return null; // No depth sounder connection yet: logged as empty
  },
};

export interface AutoLoggingState {
  running: boolean;
  passageName: string;
  fileName: string;
  destination: GPSCoordinates | null;
  intervalMin: number;
  startedAt: string;
  lastEntryAt: string | null;
  completedAt: string | null;
  entriesWritten: number;
}

type Listener = (state: AutoLoggingState | null, recent: PassageLogEntry[]) => void;

export class PassageLogger {
  private state: AutoLoggingState | null = null;
  private recent: PassageLogEntry[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<Listener>();
  private busy = false;

  constructor(
    private storage: LogStorage = deviceLogStorage,
    private sensors: LoggerSensors = deviceSensors,
    private now: () => Date = () => new Date()
  ) {}

  getState(): AutoLoggingState | null {
    return this.state;
  }

  getRecent(): PassageLogEntry[] {
    return this.recent;
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state, this.recent);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit() {
    for (const l of this.listeners) l(this.state, this.recent);
  }

  private async persist() {
    try {
      await AsyncStorage.setItem(STATE_KEY, JSON.stringify(this.state));
    } catch {
      // Not critical: logging continues; it just won't resume after a restart
    }
  }

  /** Resume logging after an app restart, if it was on */
  async restore(): Promise<void> {
    try {
      const raw = await AsyncStorage.getItem(STATE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as AutoLoggingState | null;
      if (!saved) return;
      this.state = saved;
      await this.loadRecent();
      if (saved.running) this.schedule();
      this.emit();
    } catch (e) {
      reportError('Passage Auto Logging', e);
    }
  }

  async loadRecent(): Promise<PassageLogEntry[]> {
    if (!this.state) return [];
    const text = await this.storage.read(this.state.fileName);
    this.recent = recentEntries(parseLogText(text ?? ''), 5);
    return this.recent;
  }

  /** Start logging the passage: one entry now, then one every interval */
  async start(passageName: string, destination: GPSCoordinates | null, intervalMin = DEFAULT_LOG_INTERVAL_MIN): Promise<AutoLoggingState> {
    this.stopTimer();
    const startedAt = this.now();
    const fileName = logFileName(passageName, startedAt);
    this.state = {
      running: true,
      passageName,
      fileName,
      destination,
      intervalMin: Math.max(1, Math.round(intervalMin)),
      startedAt: startedAt.toISOString(),
      lastEntryAt: null,
      completedAt: null,
      entriesWritten: 0,
    };
    // Keep what is already in today's file for this passage (logging restarted the same day)
    const existing = await this.storage.read(fileName);
    if (!existing) await this.storage.write(fileName, `${LOG_HEADER}\n`);
    await this.loadRecent();
    await this.persist();
    reportStatus('info', 'Passage Auto Logging', `Logging "${passageName}" to ${fileName}`);
    this.emit();
    await this.logNow();
    return this.state;
  }

  async stop(reason = 'stopped'): Promise<void> {
    this.stopTimer();
    if (!this.state) return;
    this.state = { ...this.state, running: false, completedAt: reason === 'arrived' ? this.now().toISOString() : this.state.completedAt };
    await this.persist();
    reportStatus(reason === 'arrived' ? 'success' : 'info', 'Passage Auto Logging', reason === 'arrived' ? 'Passage complete: Passage Auto Logging stopped' : 'Passage Auto Logging stopped');
    this.emit();
  }

  /** Record one entry now. Returns it, or null if it could not be recorded. */
  async logNow(): Promise<PassageLogEntry | null> {
    if (!this.state || this.busy) return null;
    this.busy = true;
    try {
      const time = this.now();
      const fix = await this.sensors.getFix();
      if (!fix) throw new Error('No GPS position');
      let wind: LogReading['wind'] = null;
      try {
        wind = await this.sensors.getWind(fix.position, time);
      } catch (e) {
        reportStatus('warning', 'Passage Auto Logging', `No wind data for this entry: ${errorMessage(e)}`);
      }
      let depth: number | null = null;
      try {
        depth = await this.sensors.getDepth();
      } catch {
        depth = null;
      }
      const entry = buildLogEntry({
        time,
        position: fix.position,
        sogKts: fix.sogKts,
        headingDeg: fix.headingDeg,
        depthM: depth,
        wind,
        destination: this.state.destination,
      });
      const before = (await this.storage.read(this.state.fileName)) ?? `${LOG_HEADER}\n`;
      await this.storage.write(this.state.fileName, `${before.endsWith('\n') || before === '' ? before : before + '\n'}${formatLogLine(entry)}\n`);
      this.state = { ...this.state, lastEntryAt: entry.time, entriesWritten: this.state.entriesWritten + 1 };
      this.recent = recentEntries([entry, ...this.recent], 5);
      await this.persist();
      this.emit();

      if (this.state.running && isPassageComplete(fix.position, this.state.destination)) {
        await this.stop('arrived');
      } else if (this.state.running) {
        this.schedule();
      }
      return entry;
    } catch (e) {
      reportError('Passage Auto Logging', e, 'The entry was not recorded. Logging continues and tries again at the next interval.');
      if (this.state?.running) this.schedule();
      return null;
    } finally {
      this.busy = false;
    }
  }

  private schedule() {
    this.stopTimer();
    if (!this.state?.running) return;
    const last = this.state.lastEntryAt ? new Date(this.state.lastEntryAt) : null;
    const wait = msUntilNextEntry(last, this.now(), this.state.intervalMin);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.logNow();
    }, Math.max(1000, wait));
  }

  private stopTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  fileLocation(): string | null {
    return this.state ? this.storage.location(this.state.fileName) : null;
  }

  async readFile(): Promise<string> {
    if (!this.state) return '';
    return (await this.storage.read(this.state.fileName)) ?? '';
  }
}

let instance: PassageLogger | null = null;
export function getPassageLogger(): PassageLogger {
  if (!instance) instance = new PassageLogger();
  return instance;
}
