/**
 * Operation log (v3.1 #12). When turned on in Settings, every action a subsystem runs (weather,
 * auto route, GRIB, storm alerts, logging, ...) is written as one text line with its UTC
 * timestamp to "Sailing_AI_Run.log" in the app's own folder (browser storage on the web).
 * Works with no network. Off by default.
 *
 *   2026-12-08T10:15:02.120Z [weather] Fetch weather: 14 points from Open-Meteo
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { deviceLogStorage, LogStorage } from './deviceFiles';
import { StatusEntry, subscribeStatus } from './statusBus';

export const OPERATION_LOG_FILE = 'Sailing_AI_Run.log';
export const OPERATION_LOG_ENABLED_STORAGE = 'operation_log_enabled';
/** The file is trimmed to its newest part beyond this size */
export const OPERATION_LOG_MAX_CHARS = 512 * 1024;
const FLUSH_DELAY_MS = 1000;

export type Subsystem =
  | 'app'
  | 'weather'
  | 'auto-route'
  | 'grib'
  | 'storm-alerts'
  | 'monitor'
  | 'logging'
  | 'route'
  | 'settings'
  | 'status';

/** One log line: timestamp, subsystem, action and optional detail on one line */
export function formatOperationLine(time: Date, subsystem: string, action: string, detail?: string): string {
  const clean = (s: string) => s.replace(/\s*[\r\n]+\s*/g, ' · ').trim();
  return `${time.toISOString()} [${subsystem}] ${clean(action)}${detail ? `: ${clean(detail)}` : ''}`;
}

/** Keep the newest part of the log, cut at a line start */
export function trimLog(text: string, maxChars = OPERATION_LOG_MAX_CHARS): string {
  if (text.length <= maxChars) return text;
  const tail = text.slice(text.length - maxChars);
  const nl = tail.indexOf('\n');
  return nl >= 0 ? tail.slice(nl + 1) : tail;
}

export class OperationLog {
  private enabled = false;
  private loaded = false;
  private pending: string[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private writing: Promise<void> = Promise.resolve();
  private listeners = new Set<(enabled: boolean) => void>();

  constructor(
    private storage: LogStorage = deviceLogStorage,
    private now: () => Date = () => new Date(),
    private flushDelayMs = FLUSH_DELAY_MS
  ) {}

  async load(): Promise<boolean> {
    try {
      this.enabled = (await AsyncStorage.getItem(OPERATION_LOG_ENABLED_STORAGE)) === 'true';
    } catch {
      this.enabled = false;
    }
    this.loaded = true;
    this.emit();
    return this.enabled;
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  async setEnabled(on: boolean): Promise<void> {
    if (on === this.enabled && this.loaded) return;
    if (!on) this.log('settings', 'Operation log turned off');
    this.enabled = on;
    this.loaded = true;
    await AsyncStorage.setItem(OPERATION_LOG_ENABLED_STORAGE, on ? 'true' : 'false');
    if (on) this.log('settings', 'Operation log turned on');
    else await this.flush(); // write the "turned off" line
    this.emit();
  }

  subscribe(listener: (enabled: boolean) => void): () => void {
    this.listeners.add(listener);
    listener(this.enabled);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Record an action; does nothing while the log is off. Never throws. */
  log(subsystem: Subsystem | string, action: string, detail?: string): void {
    if (!this.enabled) return;
    this.pending.push(formatOperationLine(this.now(), subsystem, action, detail));
    if (!this.timer) this.timer = setTimeout(() => void this.flush(), this.flushDelayMs);
  }

  /** Write what is waiting to the file */
  flush(): Promise<void> {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    const lines = this.pending;
    this.pending = [];
    if (lines.length === 0) return this.writing;
    this.writing = this.writing.then(async () => {
      try {
        const old = (await this.storage.read(OPERATION_LOG_FILE)) ?? '';
        await this.storage.write(OPERATION_LOG_FILE, trimLog(old + lines.join('\n') + '\n'));
      } catch {
        // The log must never break the app: the lines are dropped if the file can't be written
      }
    });
    return this.writing;
  }

  async read(): Promise<string> {
    await this.flush();
    return (await this.storage.read(OPERATION_LOG_FILE)) ?? '';
  }

  async clear(): Promise<void> {
    await this.flush();
    await this.storage.write(OPERATION_LOG_FILE, '');
  }

  fileLocation(): string {
    return this.storage.location(OPERATION_LOG_FILE);
  }

  private emit() {
    for (const l of this.listeners) l(this.enabled);
  }
}

let instance: OperationLog | null = null;
export function getOperationLog(): OperationLog {
  if (!instance) instance = new OperationLog();
  return instance;
}

/** Shorthand used by the subsystems */
export function opLog(subsystem: Subsystem | string, action: string, detail?: string): void {
  getOperationLog().log(subsystem, action, detail);
}

/** Status bar messages (progress and errors from every screen) are operations too */
export function statusToOperation(e: StatusEntry): { subsystem: string; action: string; detail?: string } {
  return { subsystem: e.level === 'error' ? 'error' : 'status', action: `${e.source}: ${e.message}`, detail: e.detail };
}

let statusHooked = false;
/** Load the on/off setting and copy status bar messages into the log. Call once at start-up. */
export function installOperationLog(): void {
  const log = getOperationLog();
  void log.load().then((on) => on && log.log('app', 'Sailing AI started'));
  if (statusHooked) return;
  statusHooked = true;
  let lastId = -1;
  subscribeStatus((latest) => {
    if (!latest || latest.id === lastId) return;
    lastId = latest.id;
    const { subsystem, action, detail } = statusToOperation(latest);
    log.log(subsystem, action, detail);
  });
}
