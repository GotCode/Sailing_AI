// Weather monitor API: the app starts a passage, checks in with its position at the
// interval set in the user's profile, reads status and alerts, and stops monitoring.
// The weather checks themselves run in the background agent (services/weather/monitorAgent.ts).

import express, { Response } from 'express';
import rateLimit from 'express-rate-limit';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import User from '../models/User';
import WeatherMonitor, { IWeatherMonitor } from '../models/WeatherMonitor';
import { chooseSpeed, computeSummary, remainingWaypoints, sortAlerts } from '../services/weather/analysis';
import { resolveSettings } from '../services/weather/config';
import { isValidLatLon } from '../services/weather/geo';
import { getRunningAgent } from '../services/weather/monitorAgent';
import { contactDeadline, deriveSpeedKnots, markArrivals, toPlainWaypoints } from '../services/weather/session';
import { MonitorWaypoint, MonitoringSettings } from '../services/weather/types';
import { createForecastProviderFromEnv } from '../services/weather/windyClient';

const router = express.Router();

const MAX_WAYPOINTS = 500;
const MAX_TEXT = 100;
const CHECK_NOW_MIN_INTERVAL_MS = 5 * 60000;

router.use(authMiddleware);
// Limit per signed-in user (not per IP: behind Azure's front end all users can share one IP).
router.use(
  rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) => `user:${(req as AuthRequest).userId}`,
    message: { error: 'Too many requests. Please try again shortly.' },
  })
);

function forecastAvailable(): boolean {
  const agent = getRunningAgent();
  return agent ? agent.forecastConfigured : createForecastProviderFromEnv() !== null;
}

function text(value: unknown, fallback: string): string {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, MAX_TEXT) : fallback;
}

interface ParsedPosition {
  latitude: number;
  longitude: number;
  sogKnots?: number;
  cogDegrees?: number;
}

function parsePosition(raw: unknown): { position?: ParsedPosition; error?: string } {
  if (!isValidLatLon(raw)) return { error: 'position must have a valid latitude (-90..90) and longitude (-180..180)' };
  const { sogKnots, cogDegrees } = raw as unknown as Record<string, unknown>;
  const position: ParsedPosition = { latitude: raw.latitude, longitude: raw.longitude };
  if (sogKnots !== undefined && sogKnots !== null) {
    if (typeof sogKnots !== 'number' || !Number.isFinite(sogKnots) || sogKnots < 0 || sogKnots > 60) {
      return { error: 'position.sogKnots must be a number between 0 and 60' };
    }
    position.sogKnots = sogKnots;
  }
  if (cogDegrees !== undefined && cogDegrees !== null) {
    if (typeof cogDegrees !== 'number' || !Number.isFinite(cogDegrees) || cogDegrees < 0 || cogDegrees > 360) {
      return { error: 'position.cogDegrees must be a number between 0 and 360' };
    }
    position.cogDegrees = cogDegrees;
  }
  return { position };
}

function parseWaypoints(raw: unknown): { waypoints?: MonitorWaypoint[]; error?: string } {
  if (!Array.isArray(raw) || raw.length === 0) return { error: 'route.waypoints must be a non-empty array' };
  if (raw.length > MAX_WAYPOINTS) return { error: `route.waypoints may contain at most ${MAX_WAYPOINTS} waypoints` };
  const waypoints: MonitorWaypoint[] = [];
  const ids = new Set<string>();
  for (let i = 0; i < raw.length; i++) {
    const wp = raw[i] as Record<string, unknown>;
    // The app stores coordinates both flat and under `coordinates`; accept either.
    const coords = isValidLatLon(wp) ? wp : isValidLatLon(wp?.coordinates) ? wp.coordinates : null;
    if (!coords) return { error: `route.waypoints[${i}] has invalid coordinates` };
    // Ids become part of alert keys stored in a Mongo map, where '.' and '$' are not allowed.
    let id = text(typeof wp.id === 'number' ? String(wp.id) : wp.id, `wp-${i + 1}`).replace(/[.$]/g, '_');
    if (ids.has(id)) id = `${id}-${i + 1}`;
    ids.add(id);
    waypoints.push({
      id,
      name: text(wp.name, `Waypoint ${i + 1}`),
      latitude: coords.latitude,
      longitude: coords.longitude,
      order: typeof wp.order === 'number' && Number.isFinite(wp.order) ? wp.order : i,
      arrived: wp.arrived === true,
    });
  }
  return { waypoints };
}

function toView(monitor: IWeatherMonitor, settings: MonitoringSettings) {
  return {
    id: String(monitor._id),
    status: monitor.status,
    routeName: monitor.routeName,
    clientRouteId: monitor.clientRouteId,
    waypoints: monitor.waypoints,
    position: monitor.position,
    lastCheckInAt: monitor.lastCheckInAt,
    checkInIntervalMinutes: settings.checkInIntervalMinutes,
    weatherCheckIntervalHours: settings.intervalHours,
    nextCheckAt: monitor.status === 'active' ? monitor.nextCheckAt : null,
    lastCheckAt: monitor.lastCheckAt ?? null,
    lastCheckStatus: monitor.lastCheckStatus ?? null,
    lastCheckError: monitor.lastCheckError || null,
    contactLost: !!monitor.contactLostNotifiedAt,
    alerts: sortAlerts(monitor.alerts ?? []),
    summary: monitor.summary ?? null,
    startedAt: monitor.startedAt,
    endedAt: monitor.endedAt ?? null,
    endReason: monitor.endReason ?? null,
  };
}

async function loadSettings(req: AuthRequest, res: Response) {
  const user = await User.findById(req.userId);
  if (!user) {
    res.status(404).json({ error: 'User not found' });
    return null;
  }
  return { user, settings: resolveSettings(user.weatherMonitoringConfig) };
}

// Start monitoring a passage (replaces any monitor already running for this user).
router.post('/start', async (req: AuthRequest, res) => {
  try {
    if (!forecastAvailable()) {
      return res.status(503).json({
        error: 'Weather monitoring is unavailable: the server has no weather forecast service configured.',
      });
    }
    const route = req.body?.route as Record<string, unknown> | undefined;
    const parsedPosition = parsePosition(req.body?.position);
    if (parsedPosition.error) return res.status(400).json({ error: parsedPosition.error });
    const parsedWaypoints = parseWaypoints(route?.waypoints);
    if (parsedWaypoints.error) return res.status(400).json({ error: parsedWaypoints.error });

    const loaded = await loadSettings(req, res);
    if (!loaded) return;
    const { user, settings } = loaded;

    const now = new Date();
    const position = { ...parsedPosition.position!, recordedAt: now };
    const waypoints = markArrivals(parsedWaypoints.waypoints!, position, [], now);
    if (remainingWaypoints(waypoints).length === 0) {
      return res.status(400).json({ error: 'All waypoints on this route have already been reached.' });
    }

    await WeatherMonitor.updateMany(
      { userId: user._id, status: 'active' },
      { $set: { status: 'stopped', endedAt: now, endReason: 'Replaced by a new passage' } }
    );

    const monitor = await WeatherMonitor.create({
      userId: user._id,
      status: 'active',
      routeName: text(route?.name, 'Unnamed route'),
      clientRouteId: route?.id !== undefined ? text(String(route.id), '') || undefined : undefined,
      waypoints,
      position,
      lastCheckInAt: now,
      contactDeadlineAt: contactDeadline(now, settings.checkInIntervalMinutes),
      nextCheckAt: now,
      startedAt: now,
      summary: computeSummary(position, waypoints, chooseSpeed(position.sogKnots, null), now),
      notified: {},
    });

    getRunningAgent()?.wake();

    const warnings: string[] = [];
    if (!user.notificationPreferences?.push && !user.notificationPreferences?.sms) {
      warnings.push('Push and SMS notifications are both turned off; alerts will only show in the app.');
    } else if (user.notificationPreferences?.push && (user.pushTokens?.length ?? 0) === 0 && !user.notificationPreferences?.sms) {
      warnings.push('No device is registered for push notifications; alerts will only show in the app.');
    }

    res.status(201).json({ monitor: toView(monitor, settings), warnings });
  } catch (error) {
    console.error('Start weather monitor error:', error);
    res.status(500).json({ error: 'Failed to start weather monitoring' });
  }
});

// The app reports its position at the profile's check-in interval and gets the latest status back.
router.post('/check-in', async (req: AuthRequest, res) => {
  try {
    const parsedPosition = parsePosition(req.body?.position);
    if (parsedPosition.error) return res.status(400).json({ error: parsedPosition.error });
    const arrivedRaw = req.body?.arrivedWaypointIds;
    if (arrivedRaw !== undefined && (!Array.isArray(arrivedRaw) || arrivedRaw.length > MAX_WAYPOINTS)) {
      return res.status(400).json({ error: 'arrivedWaypointIds must be an array of waypoint ids' });
    }
    const arrivedIds = (arrivedRaw ?? []).filter((v: unknown) => typeof v === 'string' || typeof v === 'number').map(String);

    const loaded = await loadSettings(req, res);
    if (!loaded) return;
    const { user, settings } = loaded;

    const monitor = await WeatherMonitor.findOne({ userId: user._id, status: 'active' }).sort({ startedAt: -1 });
    if (!monitor) return res.status(404).json({ error: 'No active weather monitor' });

    const now = new Date();
    const position = { ...parsedPosition.position!, recordedAt: now };
    const waypoints = markArrivals(toPlainWaypoints(monitor.waypoints), position, arrivedIds, now);
    const derived = deriveSpeedKnots(monitor.position, position, now);
    const derivedSpeedKnots = derived ?? monitor.derivedSpeedKnots;
    const summary = computeSummary(position, waypoints, chooseSpeed(position.sogKnots, derivedSpeedKnots), now);

    const set: Record<string, unknown> = {
      position,
      waypoints,
      lastCheckInAt: now,
      contactDeadlineAt: contactDeadline(now, settings.checkInIntervalMinutes),
      summary,
    };
    if (derived !== null) set.derivedSpeedKnots = derived;
    const passageComplete = remainingWaypoints(waypoints).length === 0;
    if (passageComplete) {
      Object.assign(set, { status: 'completed', endedAt: now, endReason: 'All waypoints reached' });
    }

    const updated = await WeatherMonitor.findOneAndUpdate(
      { _id: monitor._id, status: 'active' },
      { $set: set, $unset: { contactLostNotifiedAt: '' } },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'No active weather monitor' });
    res.json({ monitor: toView(updated, settings) });
  } catch (error) {
    console.error('Weather monitor check-in error:', error);
    res.status(500).json({ error: 'Failed to record check-in' });
  }
});

// Current (or most recent) monitor for this user.
router.get('/current', async (req: AuthRequest, res) => {
  try {
    const loaded = await loadSettings(req, res);
    if (!loaded) return;
    const monitor =
      (await WeatherMonitor.findOne({ userId: loaded.user._id, status: 'active' }).sort({ startedAt: -1 })) ??
      (await WeatherMonitor.findOne({ userId: loaded.user._id }).sort({ startedAt: -1 }));
    res.json({ monitor: monitor ? toView(monitor, loaded.settings) : null, forecastAvailable: forecastAvailable() });
  } catch (error) {
    console.error('Fetch weather monitor error:', error);
    res.status(500).json({ error: 'Failed to fetch weather monitor' });
  }
});

router.post('/stop', async (req: AuthRequest, res) => {
  try {
    const loaded = await loadSettings(req, res);
    if (!loaded) return;
    const monitor = await WeatherMonitor.findOneAndUpdate(
      { userId: loaded.user._id, status: 'active' },
      { $set: { status: 'stopped', endedAt: new Date(), endReason: 'Stopped by user' } },
      { new: true, sort: { startedAt: -1 } }
    );
    if (!monitor) return res.status(404).json({ error: 'No active weather monitor' });
    res.json({ monitor: toView(monitor, loaded.settings) });
  } catch (error) {
    console.error('Stop weather monitor error:', error);
    res.status(500).json({ error: 'Failed to stop weather monitoring' });
  }
});

// Ask the agent to check now instead of waiting for the next scheduled check.
router.post('/check-now', async (req: AuthRequest, res) => {
  try {
    const loaded = await loadSettings(req, res);
    if (!loaded) return;
    const monitor = await WeatherMonitor.findOne({ userId: loaded.user._id, status: 'active' }).sort({ startedAt: -1 });
    if (!monitor) return res.status(404).json({ error: 'No active weather monitor' });

    const now = Date.now();
    const since = monitor.lastCheckAt ? now - monitor.lastCheckAt.getTime() : Infinity;
    if (since < CHECK_NOW_MIN_INTERVAL_MS) {
      const retryAfterSeconds = Math.ceil((CHECK_NOW_MIN_INTERVAL_MS - since) / 1000);
      res.setHeader('Retry-After', String(retryAfterSeconds));
      return res.status(429).json({ error: 'The weather was checked less than 5 minutes ago.', retryAfterSeconds });
    }
    const updated = await WeatherMonitor.findOneAndUpdate(
      { _id: monitor._id, status: 'active' },
      { $set: { nextCheckAt: new Date(now) } },
      { new: true }
    );
    getRunningAgent()?.wake();
    res.json({ monitor: updated ? toView(updated, loaded.settings) : null });
  } catch (error) {
    console.error('Weather check-now error:', error);
    res.status(500).json({ error: 'Failed to schedule a weather check' });
  }
});

export default router;
