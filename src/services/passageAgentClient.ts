/**
 * The server's passage agent (v3.1 #9). When "Server agent: new NOAA forecast" is ticked on a
 * passage plan (v3.1.3), the app registers it with the Sailing AI server, which from the
 * passage's departure time fetches a new NOAA GRIB every 24 hours, re-evaluates
 * the passage with it and says (push notification and in the app) when the passage plan should
 * be updated. Needs a signed-in account; without one the app plans offline as before.
 */
import { API_URL } from '../config/api';
import { Route } from '../types/sailing';
import { getSession, isCloudEnabled } from './session';
import { NoaaGribSettings } from './noaaGribSettings';
import { routeGribArea } from './gfsGribDownload';
import { gribHoursForPassage, planNoaaGrib } from '@sailing-ai/shared';

export interface AgentPassageBody {
  routeId: string;
  name: string;
  points: { latitude: number; longitude: number; eta?: string; plannedWindKts?: number; name?: string }[];
  departure?: string;
  eta?: string;
  area: { south: number; north: number; west: number; east: number };
  gribHours: number;
  variables: string[];
  resolution: string;
  gribRefresh: boolean;
}

export interface GribUpdate {
  cycle: string;
  at: string;
  message: string;
  changes: string[];
  acknowledged?: boolean;
}

export interface AgentStatus {
  registered: boolean;
  routeId?: string;
  name?: string;
  lastGribCycle?: string;
  lastGribAt?: string;
  nextGribAt?: string;
  /** The passage's departure; tracking starts then (v3.1.3) */
  departure?: string;
  waitingForDeparture?: boolean;
  lastGribError?: string;
  gribUpdate?: GribUpdate | null;
}

/** What the server needs to watch the passage */
export function agentPassageBody(route: Route, grib: NoaaGribSettings, now = new Date()): AgentPassageBody {
  const pts = route.waypoints.map((w) => ({
    latitude: w.coordinates?.latitude ?? w.latitude,
    longitude: w.coordinates?.longitude ?? w.longitude,
    eta: w.estimatedArrival ? new Date(w.estimatedArrival).toISOString() : undefined,
    plannedWindKts: w.weatherForecast?.windSpeed !== undefined ? Math.round(w.weatherForecast.windSpeed * 10) / 10 : undefined,
    name: w.name,
  }));
  const area = routeGribArea(pts);
  const p = route.passagePlan;
  const gribHours = gribHoursForPassage({
    now,
    departure: p?.departure ? new Date(p.departure) : null,
    passageHours: p?.passageHours ?? 48,
    extraDays: grib.extraDays,
  });
  const plan = planNoaaGrib(area, gribHours, now, { variables: grib.variables, resolution: grib.resolution, maxBytes: grib.maxMb * 1024 * 1024 });
  return {
    routeId: route.id,
    name: (p?.forecastLabel ? `${p.forecastLabel}` : route.name).slice(0, 120),
    points: pts.slice(0, 200),
    departure: p?.departure ? new Date(p.departure).toISOString() : undefined,
    eta: p?.eta ? new Date(p.eta).toISOString() : undefined,
    area,
    gribHours,
    variables: plan.variables,
    resolution: plan.resolution,
    gribRefresh: grib.serverRefresh,
  };
}

/** Does a Sailing AI server answer (GET /api/health)? false when none runs or it is out of reach */
export async function serverReachable(timeoutMs = 5000): Promise<boolean> {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = setTimeout(() => ctrl?.abort(), timeoutMs);
  try {
    const res = await fetch(`${API_URL}/health`, { signal: ctrl?.signal as any });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

/** The server's address for messages, e.g. "localhost:3000" */
export function serverHost(): string {
  return API_URL.replace(/^https?:\/\//, '').replace(/\/api\/?$/, '');
}

export function agentAvailable(): boolean {
  return !!getSession() && isCloudEnabled();
}

async function call(method: string, path: string, body?: unknown): Promise<any> {
  const session = getSession();
  if (!session || !isCloudEnabled()) throw new Error('Sign in to a Sailing AI account to use the server agent');
  const res = await fetch(`${API_URL}/agent${path}`, {
    method,
    headers: { Authorization: `Bearer ${session.token}`, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || `Server agent: HTTP ${res.status}`);
  return data;
}

export const registerAgentPassage = (body: AgentPassageBody): Promise<AgentStatus> => call('PUT', '/passage', body);
export const getAgentStatus = (): Promise<AgentStatus> => call('GET', '/status');
export const acknowledgeGribUpdate = (): Promise<AgentStatus> => call('POST', '/grib-update/ack', {});
export const stopAgentPassage = (): Promise<AgentStatus> => call('DELETE', '/passage');
