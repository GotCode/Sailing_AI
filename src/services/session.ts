// The signed-in session, shared with background services (route sync, weather history,
// profile sync) that run outside React components. AuthContext keeps it up to date.
import { DEMO_MODE } from '../config/api';

export interface Session {
  token: string;
  userId: string;
}

let current: Session | null = null;
const listeners = new Set<(s: Session | null) => void>();

export function setSession(session: Session | null): void {
  current = session;
  listeners.forEach((l) => l(current));
}

export function getSession(): Session | null {
  return current;
}

/** True when there is a real (non-demo) account to talk to the backend with. */
export function isCloudEnabled(): boolean {
  return !DEMO_MODE && !!current?.token && !current.token.startsWith('demo-token-');
}

export function onSessionChange(listener: (s: Session | null) => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
