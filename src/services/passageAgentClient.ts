/**
 * The server's passage agent (v3.1 #8, #9). When a passage is made active, the app registers it
 * with the Sailing AI server, which then
 *  - checks NWS storm and hurricane warnings for the route every N hours (Settings, default
 *    12 h; hourly while a hurricane warning is active for the region), and
 *  - fetches a new NOAA GRIB every 24 hours, re-evaluates the passage with it and says when
 *    the passage plan should be updated,
 * sending a push notification for each. Needs a signed-in account; without one the app still
 * checks storms itself (stormAlertService) and plans offline.
 */
import { API_URL } from '../config/api';
import { Route } from '../types/sailing';
import { getSession, isCloudEnabled } from './session';
import { AgentSettings } from './stormAlertService';
import { NoaaGribSettings } from './noaaGribSettings';
import { StormAlert } from '../utils/nwsAlerts';
import { routeGribArea } from './gfsGribDownload';
import { gribHoursForPassage, planNoaaGrib } from '../utils/noaaGribFilter';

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
  stormAlerts: boolean;
  stormCheckHours: number;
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
  alerts: StormAlert[];
  lastStormCheckAt?: string;
  nextStormCheckAt?: string;
  hurricaneMode?: boolean;
  lastGribCycle?: string;
  lastGribAt?: string;
  nextGribAt?: string;
  gribUpdate?: GribUpdate | null;
}

/** What the server needs to watch the passage */
export function agentPassageBody(route: Route, agent: AgentSettings, grib: NoaaGribSettings, now = new Date()): AgentPassageBody {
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
    stormAlerts: agent.stormAlerts,
    stormCheckHours: agent.stormCheckHours,
    gribRefresh: grib.serverRefresh,
  };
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
