/**
 * Monitor Agent "Auto Logging" (v3.0 #11).
 *
 * While on, records a log entry (time, GPS position, wind, speed, depth, heading, VMG, AWS,
 * AWA) when started and then every hour until the passage is complete (the boat is within
 * half a mile of the destination) or logging is stopped. Entries are appended to the device
 * file "<passage>-<date>.log" in the app's documents folder (browser storage on Web). It
 * works with no network: the wind comes from the GRIB on the device when there is one.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system/legacy';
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

const STATE_KEY = 'auto_logging_state';
const WEB_FILE_PREFIX = 'passage_log_file:';

/** Where log files are kept: a file on the device, or browser storage on Web */
export interface LogStorage {
  read(fileName: string): Promise<string | null>;
  write(fileName: string, text: string): Promise<void>;
  /** Full path / location shown to the user */
  location(fileName: string): string;
}

export const deviceLogStorage: LogStorage = {
  async read(fileName) {
    if (Platform.OS === 'web' || !FileSystem.documentDirectory) return AsyncStorage.getItem(WEB_FILE_PREFIX + fileName);
    try {
      return await FileSystem.readAsStringAsync(FileSystem.documentDirectory + fileName);
    } catch {
      return null;
    }
  },
  async write(fileName, text) {
    if (Platform.OS === 'web' || !FileSystem.documentDirectory) {
      await AsyncStorage.setItem(WEB_FILE_PREFIX + fileName, text);
      return;
    }
    await FileSystem.writeAsStringAsync(FileSystem.documentDirectory + fileName, text);
  },
  location(fileName) {
    if (Platform.OS === 'web' || !FileSystem.documentDirectory) return `browser storage: ${fileName}`;
    return FileSystem.documentDirectory + fileName;
  },
};

export interface LoggerSensors {
  /** Position, speed over ground and heading (GPS) */
  getFix(): Promise<{ position: GPSCoordinates; sogKts: number | null; headingDeg: number | null } | null>;
  /** True wind at the position */
  getWind(position: GPSCoordinates, time: Date): Promise<{ speedKts: number; directionDeg: number; source: string } | null>;
  /** Depth (m), when a depth sounder is connected */
  getDepth(): Promise<number | null>;
}

const MS_TO_KTS = 1.943844;

export const deviceSensors: LoggerSensors = {
  async getFix() {
    const perm = await Location.requestForegroundPermissionsAsync();
    if (perm.status !== 'granted') throw new Error('Location permission is needed for Auto Logging');
    const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High } as any);
    const c = loc.coords as any;
    return {
      position: { latitude: c.latitude, longitude: c.longitude },
      sogKts: typeof c.speed === 'number' && c.speed >= 0 ? c.speed * MS_TO_KTS : null,
      headingDeg: typeof c.heading === 'number' && c.heading >= 0 ? c.heading : null,
    };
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
      reportError('Auto Logging', e);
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
    reportStatus('info', 'Auto Logging', `Logging "${passageName}" to ${fileName}`);
    this.emit();
    await this.logNow();
    return this.state;
  }

  async stop(reason = 'stopped'): Promise<void> {
    this.stopTimer();
    if (!this.state) return;
    this.state = { ...this.state, running: false, completedAt: reason === 'arrived' ? this.now().toISOString() : this.state.completedAt };
    await this.persist();
    reportStatus(reason === 'arrived' ? 'success' : 'info', 'Auto Logging', reason === 'arrived' ? 'Passage complete: Auto Logging stopped' : 'Auto Logging stopped');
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
        reportStatus('warning', 'Auto Logging', `No wind data for this entry: ${errorMessage(e)}`);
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
      reportError('Auto Logging', e, 'The entry was not recorded. Logging continues and tries again at the next interval.');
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
