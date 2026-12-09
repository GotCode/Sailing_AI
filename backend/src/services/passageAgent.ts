/**
 * Passage agent (v3.1 #8, #9). For every active passage registered by the app:
 *
 *  - Storm and hurricane warnings: the NWS active alerts at points along the route, filtered by
 *    properties.event / properties.severity (shared/nwsAlerts.ts). Checked every
 *    `stormCheckHours` (Settings, default 12 h); once a hurricane-type warning is active for the
 *    boat's region, every hour until it clears. Each new warning is sent as a push notification.
 *  - NOAA GRIB: every 24 hours a new GFS GRIB for the passage area (the app's NOAA GRIB filter
 *    settings) is fetched and the passage re-evaluated with it: the wind, gusts and waves at each
 *    waypoint at its planned time are compared with the plan. When they change significantly the
 *    user is told (push and in the app) to update the passage plan; the app then plans it again.
 *
 * The scheduler checks for due work every few minutes. It stops watching a passage a day after
 * its ETA.
 */
import AgentPassage, { IAgentAlert, IAgentPassage, IAgentPoint, IGribUpdate } from '../models/AgentPassage';
import User from '../models/User';
import { decodeGrib, GribField, sampleField } from '../shared/grib';
import {
  inNwsCoverage,
  nextStormCheckHours,
  nwsPointUrl,
  sampleRoutePoints,
  StormAlert,
  stormAlertsFromResponses,
} from '../shared/nwsAlerts';
import { GfsResolution, GribVariableId } from '../shared/noaaGribFilter';
import { downloadGfsGrib, GfsResult } from './gfsGrib';
import { sendPushToUser, WEATHER_ALERT_CHANNEL } from '../routes/notifications';

const HOUR = 3600000;
export const GRIB_REFRESH_HOURS = 24;
export const AGENT_TICK_MS = 5 * 60000;
/** Thresholds for "the passage plan should be updated" */
export const WIND_CHANGE_KTS = 5;
export const STRONG_WIND_KTS = 25;
export const STRONG_GUST_KTS = 34;
export const HIGH_WAVES_M = 3;

/** NWS asks API users to identify their application */
const NWS_USER_AGENT = 'Sailing_AI passage agent';

export interface PointForecast {
  name: string;
  eta: Date;
  windKts: number;
  gustKts?: number;
  waveM?: number;
  plannedWindKts?: number;
}

const KTS = 1.943844;

interface Steps {
  time: number;
  u?: GribField;
  v?: GribField;
  gust?: GribField;
  wave?: GribField;
}

/** The forecast at each passage point at its planned time (the nearest GRIB step) */
export function forecastAtPoints(grib: Uint8Array, points: IAgentPoint[]): PointForecast[] {
  const { fields } = decodeGrib(grib);
  const byTime = new Map<number, Steps>();
  for (const f of fields) {
    const t = f.validTime.getTime();
    const s = byTime.get(t) ?? { time: t };
    if (f.parameter === 'u10') s.u = f;
    else if (f.parameter === 'v10') s.v = f;
    else if (f.parameter === 'gust') s.gust = f;
    else if (f.parameter === 'waveHeight') s.wave = f;
    byTime.set(t, s);
  }
  const wind = [...byTime.values()].filter((s) => s.u && s.v).sort((a, b) => a.time - b.time);
  const waves = [...byTime.values()].filter((s) => s.wave);
  const nearest = <T extends { time: number }>(list: T[], t: number, maxMs = Infinity): T | undefined => {
    let best: T | undefined;
    for (const s of list) if (!best || Math.abs(s.time - t) < Math.abs(best.time - t)) best = s;
    return best && Math.abs(best.time - t) <= maxMs ? best : undefined;
  };
  const out: PointForecast[] = [];
  points.forEach((p, i) => {
    if (!p.eta || !wind.length) return;
    const t = new Date(p.eta).getTime();
    const s = nearest(wind, t, 6 * HOUR);
    if (!s) return; // the forecast doesn't reach this point's time
    const u = sampleField(s.u!, p.latitude, p.longitude);
    const v = sampleField(s.v!, p.latitude, p.longitude);
    if (u === undefined || v === undefined) return;
    const g = s.gust ? sampleField(s.gust, p.latitude, p.longitude) : undefined;
    const w = nearest(waves, t, 3 * HOUR);
    const h = w ? sampleField(w.wave!, p.latitude, p.longitude) : undefined;
    out.push({
      name: p.name || `Point ${i + 1}`,
      eta: new Date(t),
      windKts: Math.round(Math.sqrt(u * u + v * v) * KTS * 10) / 10,
      gustKts: g !== undefined ? Math.round(g * KTS * 10) / 10 : undefined,
      waveM: h !== undefined ? Math.round(h * 10) / 10 : undefined,
      plannedWindKts: p.plannedWindKts,
    });
  });
  return out;
}

const fmt = (d: Date) => `${d.toISOString().slice(0, 16).replace('T', ' ')} UTC`;

/** Compare the new forecast with the plan: what changed, and whether the plan should be updated */
export function evaluateForecastChange(forecasts: PointForecast[]): { significant: boolean; changes: string[]; maxWindKts?: number } {
  const changes: string[] = [];
  for (const f of forecasts) {
    const at = `${f.name} (${fmt(f.eta)})`;
    if (f.plannedWindKts !== undefined && Math.abs(f.windKts - f.plannedWindKts) >= WIND_CHANGE_KTS) {
      changes.push(`${at}: wind ${f.windKts.toFixed(0)} kts, planned ${f.plannedWindKts.toFixed(0)} kts`);
    } else if (f.windKts >= STRONG_WIND_KTS && (f.plannedWindKts === undefined || f.plannedWindKts < STRONG_WIND_KTS)) {
      changes.push(`${at}: strong wind ${f.windKts.toFixed(0)} kts`);
    }
    if (f.gustKts !== undefined && f.gustKts >= STRONG_GUST_KTS) changes.push(`${at}: gusts ${f.gustKts.toFixed(0)} kts`);
    if (f.waveM !== undefined && f.waveM >= HIGH_WAVES_M) changes.push(`${at}: waves ${f.waveM.toFixed(1)} m`);
  }
  const maxWindKts = forecasts.length ? Math.max(...forecasts.map((f) => f.windKts)) : undefined;
  return { significant: changes.length > 0, changes, maxWindKts };
}

export interface AgentDeps {
  now: () => Date;
  fetchJson: (url: string) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;
  downloadGrib: typeof downloadGfsGrib;
  notify: (userId: string, title: string, body: string, data: Record<string, unknown>) => Promise<void>;
}

async function pushToUser(userId: string, title: string, body: string, data: Record<string, unknown>): Promise<void> {
  const user = await User.findById(userId);
  if (!user || !user.notificationPreferences?.push || !user.pushTokens?.length) return;
  await sendPushToUser(user, (to) => ({ to, sound: 'default', title, body, data, priority: 'high', channelId: WEATHER_ALERT_CHANNEL }));
}

export const defaultAgentDeps: AgentDeps = {
  now: () => new Date(),
  fetchJson: (url) =>
    fetch(url, { headers: { Accept: 'application/geo+json', 'User-Agent': NWS_USER_AGENT }, signal: AbortSignal.timeout(30000) }) as any,
  downloadGrib: downloadGfsGrib,
  notify: pushToUser,
};

/** Check NWS storm and hurricane warnings for one passage; notify new ones */
export async function runStormCheck(agent: IAgentPassage, deps: AgentDeps): Promise<StormAlert[]> {
  const now = deps.now();
  const points = sampleRoutePoints(agent.points).filter(inNwsCoverage);
  const responses: any[] = [];
  const errors: string[] = [];
  for (const p of points) {
    try {
      const r = await deps.fetchJson(nwsPointUrl(p));
      if (r.ok) responses.push(await r.json());
      else errors.push(`NWS HTTP ${r.status}`);
    } catch (e) {
      errors.push(`NWS: ${(e as Error).message}`);
    }
  }
  const alerts = stormAlertsFromResponses(responses);
  const fresh = alerts.filter((a) => !agent.notifiedAlertIds.includes(a.id));
  for (const a of fresh) {
    await deps
      .notify(String(agent.userId), `${a.hurricane ? '🌀' : '⛈'} ${a.event} on your route`, a.headline.slice(0, 180), { type: 'storm-alert', alertId: a.id, routeId: agent.routeId })
      .catch((e) => console.error('Passage agent push failed:', e));
  }
  const hours = nextStormCheckHours(alerts, agent.stormCheckHours);
  agent.alerts = alerts as IAgentAlert[];
  agent.notifiedAlertIds = [...new Set([...agent.notifiedAlertIds, ...fresh.map((a) => a.id)])].slice(-200);
  agent.hurricaneMode = alerts.some((a) => a.hurricane);
  agent.lastStormCheckAt = now;
  agent.nextStormCheckAt = new Date(now.getTime() + hours * HOUR);
  agent.lastStormError = errors.length ? errors.slice(0, 3).join('; ') : undefined;
  return alerts;
}

/** Fetch a new NOAA GRIB for the passage and re-evaluate it */
export async function runGribRefresh(agent: IAgentPassage, deps: AgentDeps): Promise<IGribUpdate | null> {
  const now = deps.now();
  agent.nextGribAt = new Date(now.getTime() + GRIB_REFRESH_HOURS * HOUR);
  const end = agent.eta ? new Date(agent.eta).getTime() + 24 * HOUR : now.getTime() + agent.gribHours * HOUR;
  const hours = Math.min(384, Math.max(24, Math.ceil((end - now.getTime()) / HOUR)));
  let result: GfsResult;
  try {
    result = await deps.downloadGrib(
      {
        ...agent.area,
        hours,
        waves: agent.variables.includes('waves'),
        resolution: agent.resolution as GfsResolution,
        variables: agent.variables as GribVariableId[],
      },
      { now }
    );
  } catch (e) {
    agent.lastGribError = (e as Error).message;
    return null;
  }
  agent.lastGribAt = now;
  agent.lastGribError = undefined;
  if (result.cycle === agent.lastGribCycle) return null; // nothing new since the last run
  agent.lastGribCycle = result.cycle;

  const forecasts = forecastAtPoints(new Uint8Array(result.data), agent.points);
  const { significant, changes } = evaluateForecastChange(forecasts);
  const update: IGribUpdate = {
    cycle: result.cycle,
    at: now,
    significant,
    changes: changes.slice(0, 20),
    acknowledged: !significant,
    message: significant
      ? `New NOAA forecast (GFS ${result.cycle}) changes your passage "${agent.name}": update the passage plan.`
      : `New NOAA forecast (GFS ${result.cycle}): no significant change to "${agent.name}".`,
  };
  agent.gribUpdate = update;
  if (significant) {
    await deps
      .notify(String(agent.userId), 'Update your passage plan', `${update.message} ${changes[0] ?? ''}`.slice(0, 220), { type: 'grib-update', cycle: result.cycle, routeId: agent.routeId })
      .catch((e) => console.error('Passage agent push failed:', e));
  }
  return update;
}

/** One pass of the scheduler: run every check that is due */
export async function runAgentTick(deps: AgentDeps = defaultAgentDeps): Promise<number> {
  const now = deps.now();
  const due = await AgentPassage.find({
    active: true,
    $or: [
      { stormAlerts: true, $or: [{ nextStormCheckAt: { $lte: now } }, { nextStormCheckAt: null }] },
      { gribRefresh: true, $or: [{ nextGribAt: { $lte: now } }, { nextGribAt: null }] },
    ],
  }).limit(50);
  for (const agent of due) {
    try {
      // The passage is over a day after its ETA: stop watching it
      if (agent.eta && new Date(agent.eta).getTime() + 24 * HOUR < now.getTime()) {
        agent.active = false;
        await agent.save();
        continue;
      }
      if (agent.stormAlerts && (!agent.nextStormCheckAt || agent.nextStormCheckAt <= now)) await runStormCheck(agent, deps);
      if (agent.gribRefresh && (!agent.nextGribAt || agent.nextGribAt <= now)) await runGribRefresh(agent, deps);
      await agent.save();
    } catch (e) {
      console.error('Passage agent:', e);
    }
  }
  return due.length;
}

let timer: ReturnType<typeof setInterval> | null = null;
let running = false;

/** Start the scheduler (called once the database is connected) */
export function startPassageAgent(deps: AgentDeps = defaultAgentDeps, tickMs = AGENT_TICK_MS): void {
  if (timer) return;
  const tick = async () => {
    if (running) return; // the previous pass is still busy (slow NOAA)
    running = true;
    try {
      await runAgentTick(deps);
    } finally {
      running = false;
    }
  };
  timer = setInterval(tick, tickMs);
  timer.unref?.();
  setTimeout(tick, 30000).unref?.();
  console.log(`Passage agent started (checks every ${Math.round(tickMs / 60000)} min)`);
}

export function stopPassageAgent(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

/** What the app shows */
export function agentStatus(agent: IAgentPassage | null) {
  if (!agent || !agent.active) return { registered: false, alerts: [] };
  return {
    registered: true,
    routeId: agent.routeId,
    name: agent.name,
    alerts: agent.alerts,
    lastStormCheckAt: agent.lastStormCheckAt,
    nextStormCheckAt: agent.nextStormCheckAt,
    hurricaneMode: agent.hurricaneMode,
    stormCheckHours: agent.stormCheckHours,
    lastGribCycle: agent.lastGribCycle,
    lastGribAt: agent.lastGribAt,
    nextGribAt: agent.nextGribAt,
    lastStormError: agent.lastStormError,
    lastGribError: agent.lastGribError,
    gribUpdate: agent.gribUpdate ?? null,
  };
}
