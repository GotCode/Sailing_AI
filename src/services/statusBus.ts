/**
 * App-wide status bar messages (v3.0 #6).
 *
 * Every screen reports progress and errors here; the status bar at the bottom of the app
 * shows the latest message and keeps the recent errors so none is lost when an alert dialog
 * is dismissed (or never shown: React Native's Alert does nothing on Web).
 */

export type StatusLevel = 'info' | 'success' | 'warning' | 'error';

export interface StatusEntry {
  id: number;
  level: StatusLevel;
  /** Where it happened, e.g. "GRIB download" */
  source: string;
  /** One-line summary shown in the bar */
  message: string;
  /** Optional longer explanation shown when the bar is opened */
  detail?: string;
  time: Date;
}

type Listener = (latest: StatusEntry | null, errors: StatusEntry[]) => void;

/** How many errors are kept for the error list */
export const MAX_KEPT_ERRORS = 50;

let nextId = 1;
let latest: StatusEntry | null = null;
let errors: StatusEntry[] = [];
const listeners = new Set<Listener>();

function emit() {
  for (const l of listeners) {
    try {
      l(latest, errors);
    } catch {
      // A broken listener must not stop the others
    }
  }
}

/** Show a message in the status bar; errors are also kept in the error list. */
export function reportStatus(level: StatusLevel, source: string, message: string, detail?: string): StatusEntry {
  const entry: StatusEntry = {
    id: nextId++,
    level,
    source: source.trim() || 'App',
    message: message.trim() || (level === 'error' ? 'Unknown error' : ''),
    detail: detail?.trim() || undefined,
    time: new Date(),
  };
  latest = entry;
  if (level === 'error') {
    errors = [entry, ...errors].slice(0, MAX_KEPT_ERRORS);
  }
  emit();
  return entry;
}

/** Convenience: report an error from anything that was thrown. */
export function reportError(source: string, err: unknown, detail?: string): StatusEntry {
  return reportStatus('error', source, errorMessage(err), detail);
}

export function reportInfo(source: string, message: string): StatusEntry {
  return reportStatus('info', source, message);
}

/** The message of anything that can be thrown */
export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message || err.name;
  if (typeof err === 'string') return err;
  if (err && typeof err === 'object' && 'message' in err && typeof (err as any).message === 'string') {
    return (err as any).message;
  }
  try {
    return JSON.stringify(err) ?? String(err);
  } catch {
    return String(err);
  }
}

export function getLatestStatus(): StatusEntry | null {
  return latest;
}

export function getErrors(): StatusEntry[] {
  return errors;
}

export function clearErrors(): void {
  errors = [];
  if (latest?.level === 'error') latest = null;
  emit();
}

export function subscribeStatus(listener: Listener): () => void {
  listeners.add(listener);
  listener(latest, errors);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Catch errors nobody handled (uncaught exceptions and rejected promises) and show them in the
 * status bar. Safe to call more than once.
 */
let globalHandlersInstalled = false;
export function installGlobalErrorHandlers(): void {
  if (globalHandlersInstalled) return;
  globalHandlersInstalled = true;
  const g = globalThis as any;

  // React Native (native): ErrorUtils
  if (g.ErrorUtils?.getGlobalHandler && g.ErrorUtils?.setGlobalHandler) {
    const previous = g.ErrorUtils.getGlobalHandler();
    g.ErrorUtils.setGlobalHandler((error: unknown, isFatal?: boolean) => {
      reportError(isFatal ? 'Fatal error' : 'Unexpected error', error);
      previous?.(error, isFatal);
    });
  }

  // Web
  if (typeof g.addEventListener === 'function') {
    g.addEventListener('error', (e: any) => reportError('Unexpected error', e?.error ?? e?.message ?? e));
    g.addEventListener('unhandledrejection', (e: any) => reportError('Unhandled error', e?.reason ?? e));
  }
}

const ERROR_TITLE = /fail|error|invalid|denied|cannot|can't|could not|unable|not saved|refused|no gps|no location|no active route|needed|needs|required|not available|missing|expired|too many/i;
const WARNING_TITLE = /warning|storm|alert|checklist|out of date|stale/i;

/** Level of an alert dialog from its title: errors and warnings are reported as such */
export function classifyAlertTitle(title: string): StatusLevel {
  if (ERROR_TITLE.test(title)) return 'error';
  if (WARNING_TITLE.test(title)) return 'warning';
  return 'info';
}

/**
 * Show every alert dialog in the status bar as well, so no error is missed: on Web React
 * Native's Alert shows nothing, and on a phone a dismissed alert is gone. Call once at start-up.
 */
let alertPatched = false;
export function installAlertReporting(alertApi: { alert: (...args: any[]) => void }): void {
  if (alertPatched || !alertApi || typeof alertApi.alert !== 'function') return;
  alertPatched = true;
  const original = alertApi.alert.bind(alertApi);
  alertApi.alert = (title: string, message?: string, ...rest: any[]) => {
    const t = String(title ?? '');
    const m = message ? String(message) : '';
    const firstLine = m.split('\n').find((l) => l.trim()) ?? '';
    reportStatus(classifyAlertTitle(t), t || 'Alert', firstLine || t, m && m !== firstLine ? m : undefined);
    return original(title, message, ...rest);
  };
}

/** For tests */
export function resetStatusBus(): void {
  latest = null;
  errors = [];
  listeners.clear();
  nextId = 1;
}
