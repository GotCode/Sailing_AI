// The weather monitoring agent: runs inside the API process, finds passages that are due,
// checks the weather along the remaining route, and notifies the user.
//
// All state lives in MongoDB (WeatherMonitor), so monitoring survives restarts. Each monitor is
// claimed with a short lease before it is processed, so several server instances can run the
// agent without checking the same passage twice.

import os from 'os';
import crypto from 'crypto';
import User from '../../models/User';
import WeatherMonitor, { IWeatherMonitor } from '../../models/WeatherMonitor';
import WeatherHistory from '../../models/WeatherHistory';
import { Notifier } from '../notifier';
import { buildAlertDigest, buildPassageUpdate, buildSmsText, chooseSpeed, formatUtc, remainingWaypoints } from './analysis';
import { resolveSettings } from './config';
import { formatCoordsDM } from './geo';
import { performWeatherCheck, toPlainWaypoints } from './session';
import { ForecastProvider } from './types';

export interface MonitorAgentOptions {
  forecast: ForecastProvider | null;
  notifier: Notifier;
  now?: () => Date;
  tickMs?: number;
  leaseMs?: number;
  maxPoints?: number;
  maxPerTick?: number;
}

const RETRY_BASE_MS = 15 * 60000;
const NOT_CONFIGURED = 'Weather forecasts are not configured on the server (WINDY_API_KEY).';

export class MonitorAgent {
  readonly owner = `${os.hostname()}:${process.pid}:${crypto.randomBytes(3).toString('hex')}`;
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private wakeRequested = false;
  private readonly now: () => Date;
  private readonly tickMs: number;
  private readonly leaseMs: number;
  private readonly maxPoints: number;
  private readonly maxPerTick: number;

  constructor(private options: MonitorAgentOptions) {
    this.now = options.now ?? (() => new Date());
    this.tickMs = options.tickMs ?? 60000;
    this.leaseMs = options.leaseMs ?? 15 * 60000;
    this.maxPoints = options.maxPoints ?? 20;
    this.maxPerTick = options.maxPerTick ?? 25;
  }

  get forecastConfigured(): boolean {
    return this.options.forecast !== null;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => void this.tick(), this.tickMs);
    this.timer.unref?.();
    void this.tick();
    console.log(`Weather monitor agent started (${this.owner}); forecasts ${this.forecastConfigured ? 'enabled' : 'NOT configured'}`);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Run a tick soon (e.g. right after a passage starts) instead of waiting for the timer. */
  wake(): void {
    if (!this.timer) return;
    if (this.running) {
      this.wakeRequested = true;
      return;
    }
    setImmediate(() => void this.tick());
  }

  /** Process every monitor that is due. Safe to call concurrently; overlapping calls are skipped. */
  async tick(): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let processed = 0;
    try {
      do {
        this.wakeRequested = false;
        for (let i = 0; i < this.maxPerTick; i++) {
          const monitor = await this.claimNext();
          if (!monitor) break;
          processed++;
          await this.processSafely(monitor);
        }
      } while (this.wakeRequested);
    } catch (error) {
      console.error('Weather monitor tick failed:', error);
    } finally {
      this.running = false;
    }
    return processed;
  }

  private async claimNext(): Promise<IWeatherMonitor | null> {
    const now = this.now();
    return WeatherMonitor.findOneAndUpdate(
      {
        status: 'active',
        $and: [
          {
            $or: [
              { nextCheckAt: { $lte: now } },
              { contactDeadlineAt: { $lte: now }, contactLostNotifiedAt: { $exists: false } },
            ],
          },
          { $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: null }, { leaseUntil: { $lte: now } }] },
        ],
      },
      { $set: { leaseOwner: this.owner, leaseUntil: new Date(now.getTime() + this.leaseMs) } },
      { new: true, sort: { nextCheckAt: 1 } }
    );
  }

  private async processSafely(monitor: IWeatherMonitor): Promise<void> {
    try {
      await this.process(monitor);
    } catch (error) {
      console.error(`Weather monitor ${monitor._id} failed:`, error);
      await WeatherMonitor.updateOne(
        { _id: monitor._id, leaseOwner: this.owner },
        {
          $set: { nextCheckAt: new Date(this.now().getTime() + RETRY_BASE_MS), lastCheckError: 'Internal error; retrying' },
          $unset: { leaseOwner: '', leaseUntil: '' },
        }
      ).catch(() => undefined);
    }
  }

  private async process(monitor: IWeatherMonitor): Promise<void> {
    const now = this.now();
    const user = await User.findById(monitor.userId);
    if (!user) {
      await this.finish(monitor, 'stopped', 'User account no longer exists');
      return;
    }
    const settings = resolveSettings(user.weatherMonitoringConfig);
    const set: Record<string, unknown> = {};
    const { notifier } = this.options;
    const data = { type: 'weather_monitor', monitorId: String(monitor._id) };

    // 1. The app has stopped reporting: warn once, keep monitoring from the last known position.
    if (monitor.contactDeadlineAt <= now && !monitor.contactLostNotifiedAt) {
      const body =
        `No position report from the app since ${formatUtc(monitor.lastCheckInAt)}. ` +
        `Weather monitoring continues from the last known position ${formatCoordsDM(monitor.position)}. ` +
        'Open the app to resume position updates.';
      await notifier.push(user, { title: '📡 Lost contact with your boat', body, data });
      await notifier.sms(user, `Sailing AI: ${body}`);
      set.contactLostNotifiedAt = now;
    }

    // 2. Weather check, when due.
    if (monitor.nextCheckAt <= now) {
      const waypoints = toPlainWaypoints(monitor.waypoints);
      if (remainingWaypoints(waypoints).length === 0) {
        await this.finish(monitor, 'completed', 'All waypoints reached', set);
        await notifier.push(user, {
          title: '⚓ Passage complete',
          body: `All waypoints on "${monitor.routeName}" reached. Weather monitoring has ended.`,
          data,
          priority: 'normal',
        });
        return;
      }

      set.lastCheckAt = now;
      const provider = this.options.forecast;
      const outcome = provider
        ? await performWeatherCheck({
            position: monitor.position,
            waypoints,
            speed: chooseSpeed(monitor.position.sogKnots, monitor.derivedSpeedKnots),
            settings,
            provider,
            previouslyNotified: Object.fromEntries(monitor.notified ?? new Map()),
            now,
            maxPoints: this.maxPoints,
          })
        : null;

      if (!outcome || outcome.status === 'failed') {
        // Keep the previous alerts; retry sooner than the normal interval, backing off.
        const failures = (monitor.consecutiveFailures ?? 0) + 1;
        const error = outcome?.error ?? NOT_CONFIGURED;
        const retryMs = Math.min(RETRY_BASE_MS * 2 ** (failures - 1), settings.intervalHours * 3600000);
        set.lastCheckStatus = 'failed';
        set.lastCheckError = error;
        set.consecutiveFailures = failures;
        set.nextCheckAt = new Date(now.getTime() + retryMs);
        if (!monitor.failureNotified && (failures >= 2 || !provider)) {
          await notifier.push(user, {
            title: '⚠️ Weather monitoring problem',
            body: `Forecasts for your passage could not be retrieved (${error}). Retrying automatically; please check the weather by other means.`,
            data,
          });
          set.failureNotified = true;
        }
      } else {
        set.lastCheckStatus = outcome.status;
        set.lastCheckError = outcome.error ?? '';
        set.consecutiveFailures = 0;
        set.failureNotified = false;
        set.alerts = outcome.alerts;
        set.notified = outcome.notified;
        set.summary = outcome.summary;
        set.nextCheckAt = new Date(now.getTime() + settings.intervalHours * 3600000);

        if (outcome.toNotify.length > 0) {
          await notifier.push(user, { ...buildAlertDigest(outcome.toNotify), data });
          const critical = outcome.toNotify.filter((a) => a.severity === 'critical');
          if (critical.length > 0) await notifier.sms(user, buildSmsText(critical));
        } else if (settings.passageUpdates) {
          await notifier.push(user, { ...buildPassageUpdate(outcome.summary, outcome.alerts), data, priority: 'normal' });
        }

        if (outcome.boatForecast) {
          const f = outcome.boatForecast;
          await WeatherHistory.create({
            userId: monitor.userId,
            timestamp: f.timestamp,
            location: { latitude: monitor.position.latitude, longitude: monitor.position.longitude },
            forecast: {
              windSpeed: f.windSpeed,
              windDirection: f.windDirection,
              gustSpeed: f.gustSpeed,
              waveHeight: f.waveHeight ?? 0,
            },
          }).catch((error) => console.error('Failed to save weather history:', error));
        }
      }
    }

    await WeatherMonitor.updateOne(
      { _id: monitor._id, leaseOwner: this.owner },
      { $set: set, $unset: { leaseOwner: '', leaseUntil: '' } }
    );
  }

  private async finish(
    monitor: IWeatherMonitor,
    status: 'stopped' | 'completed',
    reason: string,
    extra: Record<string, unknown> = {}
  ): Promise<void> {
    await WeatherMonitor.updateOne(
      { _id: monitor._id, status: 'active' },
      { $set: { ...extra, status, endReason: reason, endedAt: this.now() }, $unset: { leaseOwner: '', leaseUntil: '' } }
    );
  }
}

let runningAgent: MonitorAgent | null = null;

export function setRunningAgent(agent: MonitorAgent | null): void {
  runningAgent = agent;
}

export function getRunningAgent(): MonitorAgent | null {
  return runningAgent;
}
