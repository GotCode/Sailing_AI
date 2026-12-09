/**
 * Storm and hurricane warnings for the route from the NWS API, checked on the device
 * (v3.1 #8). The server's passage agent runs the same check on a schedule and sends a push
 * notification; this one runs when the Passage Plan is opened and with "Check now".
 * Settings → Weather Agent: on/off and how often (default every 12 h, hourly during a
 * hurricane warning).
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_STORM_CHECK_HOURS,
  inNwsCoverage,
  nextStormCheckHours,
  nwsPointUrl,
  sampleRoutePoints,
  StormAlert,
  stormAlertsFromResponses,
} from '../utils/nwsAlerts';
import { opLog } from './operationLog';

export const AGENT_SETTINGS_STORAGE = 'weather_agent_settings';
export const STORM_CHECK_STATE_STORAGE = 'storm_check_state';

export interface AgentSettings {
  /** Check NWS storm and hurricane warnings for the route */
  stormAlerts: boolean;
  /** Hours between checks (default 12; hourly while a hurricane warning is active) */
  stormCheckHours: number;
}

export const DEFAULT_AGENT_SETTINGS: AgentSettings = { stormAlerts: true, stormCheckHours: DEFAULT_STORM_CHECK_HOURS };

export function normalizeAgentSettings(s: Partial<AgentSettings> | null | undefined): AgentSettings {
  const h = typeof s?.stormCheckHours === 'string' ? parseFloat(s.stormCheckHours) : s?.stormCheckHours;
  return {
    stormAlerts: s?.stormAlerts === undefined ? true : !!s.stormAlerts,
    stormCheckHours: Number.isFinite(h) ? Math.min(168, Math.max(1, Math.round(h as number))) : DEFAULT_STORM_CHECK_HOURS,
  };
}

export async function loadAgentSettings(): Promise<AgentSettings> {
  try {
    const raw = await AsyncStorage.getItem(AGENT_SETTINGS_STORAGE);
    return normalizeAgentSettings(raw ? JSON.parse(raw) : null);
  } catch {
    return { ...DEFAULT_AGENT_SETTINGS };
  }
}

export async function saveAgentSettings(s: Partial<AgentSettings>): Promise<AgentSettings> {
  const v = normalizeAgentSettings(s);
  await AsyncStorage.setItem(AGENT_SETTINGS_STORAGE, JSON.stringify(v));
  return v;
}

export interface StormCheckResult {
  alerts: StormAlert[];
  checkedAt: string;
  nextCheckAt: string;
  /** Points sampled along the route */
  points: number;
  /** No sampled point is in the NWS area: no alerts can be expected */
  outsideCoverage: boolean;
  errors: string[];
}

type JsonFetch = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export async function checkRouteStorms(
  route: { latitude: number; longitude: number }[],
  opts: { fetchImpl?: JsonFetch; now?: Date; checkHours?: number } = {}
): Promise<StormCheckResult> {
  const doFetch: JsonFetch = opts.fetchImpl ?? ((u, i) => fetch(u, i) as any);
  const now = opts.now ?? new Date();
  const points = sampleRoutePoints(route);
  const covered = points.filter(inNwsCoverage);
  const errors: string[] = [];
  const responses: any[] = [];
  for (const p of covered) {
    try {
      const r = await doFetch(nwsPointUrl(p), { headers: { Accept: 'application/geo+json' } });
      if (r.ok) responses.push(await r.json());
      else errors.push(`NWS ${r.status} at ${p.latitude},${p.longitude}`);
    } catch (e: any) {
      errors.push(`NWS: ${e?.message ?? e}`);
    }
  }
  const alerts = stormAlertsFromResponses(responses);
  const hours = nextStormCheckHours(alerts, opts.checkHours ?? DEFAULT_STORM_CHECK_HOURS);
  const result: StormCheckResult = {
    alerts,
    checkedAt: now.toISOString(),
    nextCheckAt: new Date(now.getTime() + hours * 3600000).toISOString(),
    points: points.length,
    outsideCoverage: covered.length === 0,
    errors,
  };
  opLog(
    'storm-alerts',
    'NWS storm and hurricane check',
    `${alerts.length} alert(s)${alerts.length ? `: ${alerts.map((a) => a.event).join(', ')}` : ''}; ${covered.length}/${points.length} points in NWS area; next in ${hours} h${errors.length ? `; ${errors.length} error(s)` : ''}`
  );
  try {
    await AsyncStorage.setItem(STORM_CHECK_STATE_STORAGE, JSON.stringify(result));
  } catch {
    // not kept: checked again next time
  }
  return result;
}

export async function lastStormCheck(): Promise<StormCheckResult | null> {
  try {
    const raw = await AsyncStorage.getItem(STORM_CHECK_STATE_STORAGE);
    return raw ? (JSON.parse(raw) as StormCheckResult) : null;
  } catch {
    return null;
  }
}
