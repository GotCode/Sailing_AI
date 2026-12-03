import User from '../../../models/User';
import WeatherMonitor from '../../../models/WeatherMonitor';
import WeatherHistory from '../../../models/WeatherHistory';
import { MonitorAgent } from '../monitorAgent';
import { DEFAULT_MONITORING_SETTINGS } from '../config';
import { ForecastPoint, ForecastProvider, LatLon } from '../types';

jest.mock('../../../models/User', () => ({ __esModule: true, default: { findById: jest.fn() } }));
jest.mock('../../../models/WeatherMonitor', () => ({
  __esModule: true,
  default: { findOneAndUpdate: jest.fn(), updateOne: jest.fn() },
}));
jest.mock('../../../models/WeatherHistory', () => ({ __esModule: true, default: { create: jest.fn() } }));

const mockedUser = User as unknown as { findById: jest.Mock };
const mockedMonitor = WeatherMonitor as unknown as { findOneAndUpdate: jest.Mock; updateOne: jest.Mock };
const mockedHistory = WeatherHistory as unknown as { create: jest.Mock };

const NOW = new Date('2025-01-01T12:00:00Z');
const HOUR = 3600000;

function makeUser(overrides: Record<string, unknown> = {}) {
  return {
    _id: 'user1',
    notificationPreferences: { push: true, sms: true, email: false },
    weatherMonitoringConfig: { ...DEFAULT_MONITORING_SETTINGS, ensureDaytimeArrival: false },
    ...overrides,
  };
}

function makeMonitor(overrides: Record<string, unknown> = {}) {
  return {
    _id: 'mon1',
    userId: 'user1',
    status: 'active',
    routeName: 'Test passage',
    waypoints: [
      { id: 'a', name: 'Alpha', latitude: 32, longitude: -70, order: 0, arrived: true },
      { id: 'b', name: 'Bravo', latitude: 31, longitude: -70, order: 1, arrived: false },
    ],
    position: { latitude: 32, longitude: -70, recordedAt: new Date(NOW.getTime() - 10 * 60000) },
    lastCheckInAt: new Date(NOW.getTime() - 10 * 60000),
    contactDeadlineAt: new Date(NOW.getTime() + HOUR),
    nextCheckAt: new Date(NOW.getTime() - 1000),
    consecutiveFailures: 0,
    failureNotified: false,
    notified: new Map<string, number>(),
    alerts: [],
    ...overrides,
  };
}

class FakeProvider implements ForecastProvider {
  calls = 0;
  constructor(private wind: (loc: LatLon) => number | Error) {}
  async getForecast(location: LatLon): Promise<ForecastPoint[]> {
    this.calls++;
    const w = this.wind(location);
    if (w instanceof Error) throw w;
    return [{ timestamp: NOW, windSpeed: w, windDirection: 0, gustSpeed: w + 2, waveHeight: 1, wavePeriod: 6 }];
  }
}

function setup(provider: ForecastProvider | null, monitor: ReturnType<typeof makeMonitor>, user: unknown = makeUser()) {
  mockedMonitor.findOneAndUpdate.mockResolvedValueOnce(monitor).mockResolvedValue(null);
  mockedMonitor.updateOne.mockResolvedValue({});
  mockedUser.findById.mockResolvedValue(user);
  mockedHistory.create.mockResolvedValue({});
  const notifier = { push: jest.fn().mockResolvedValue({ sent: true }), sms: jest.fn().mockResolvedValue({ sent: true }) };
  const agent = new MonitorAgent({ forecast: provider, notifier, now: () => NOW });
  return { agent, notifier };
}

const lastUpdate = () => {
  const calls = mockedMonitor.updateOne.mock.calls;
  return calls[calls.length - 1];
};

beforeEach(() => jest.resetAllMocks());

describe('MonitorAgent', () => {
  it('checks the weather, sends one digest push and an SMS for critical alerts, and reschedules', async () => {
    const provider = new FakeProvider((loc) => (loc.latitude < 31.5 ? 45 : 12));
    const { agent, notifier } = setup(provider, makeMonitor());

    expect(await agent.tick()).toBe(1);

    expect(notifier.push).toHaveBeenCalledTimes(1);
    const push = notifier.push.mock.calls[0][1];
    expect(push.title).toMatch(/Storm alert/);
    expect(push.data).toEqual({ type: 'weather_monitor', monitorId: 'mon1' });
    expect(notifier.sms).toHaveBeenCalledTimes(1);
    expect(notifier.sms.mock.calls[0][1]).toMatch(/^CRITICAL WEATHER ALERT/);

    const [filter, update] = lastUpdate();
    expect(filter).toEqual({ _id: 'mon1', leaseOwner: agent.owner });
    expect(update.$set.lastCheckStatus).toBe('ok');
    expect(update.$set.nextCheckAt).toEqual(new Date(NOW.getTime() + 6 * HOUR));
    expect(update.$set.alerts.length).toBeGreaterThan(0);
    expect(Object.keys(update.$set.notified)).toContain('storm:wp:b');
    expect(update.$unset).toEqual({ leaseOwner: '', leaseUntil: '' });
    expect(mockedHistory.create).toHaveBeenCalledTimes(1);
  });

  it('does not repeat alerts the user already has, and sends a passage update instead', async () => {
    const provider = new FakeProvider(() => 30);
    const first = setup(provider, makeMonitor());
    await first.agent.tick();
    const notified = new Map(Object.entries(lastUpdate()[1].$set.notified as Record<string, number>));

    jest.resetAllMocks();
    const second = setup(provider, makeMonitor({ notified }));
    await second.agent.tick();
    expect(second.notifier.push).toHaveBeenCalledTimes(1);
    expect(second.notifier.push.mock.calls[0][1].title).toBe('⛵ Passage update');
    expect(second.notifier.sms).not.toHaveBeenCalled();
  });

  it('sends nothing on a quiet check when passage updates are off', async () => {
    const user = makeUser({
      weatherMonitoringConfig: { ...DEFAULT_MONITORING_SETTINGS, ensureDaytimeArrival: false, passageUpdates: false },
    });
    const { agent, notifier } = setup(new FakeProvider(() => 10), makeMonitor(), user);
    await agent.tick();
    expect(notifier.push).not.toHaveBeenCalled();
  });

  it('warns the user straight away when forecasts are not configured, and retries in 15 minutes', async () => {
    const { agent, notifier } = setup(null, makeMonitor());
    await agent.tick();
    expect(notifier.push.mock.calls[0][1].title).toBe('⚠️ Weather monitoring problem');
    const update = lastUpdate()[1];
    expect(update.$set.lastCheckStatus).toBe('failed');
    expect(update.$set.failureNotified).toBe(true);
    expect(update.$set.nextCheckAt).toEqual(new Date(NOW.getTime() + 15 * 60000));
    expect(update.$set.alerts).toBeUndefined(); // previous alerts are kept
  });

  it('tolerates one forecast failure quietly, warns on the second, and backs off', async () => {
    const down = new FakeProvider(() => new Error('Windy could not be reached'));
    const first = setup(down, makeMonitor());
    await first.agent.tick();
    expect(first.notifier.push).not.toHaveBeenCalled();
    expect(lastUpdate()[1].$set.consecutiveFailures).toBe(1);

    jest.resetAllMocks();
    const second = setup(down, makeMonitor({ consecutiveFailures: 1 }));
    await second.agent.tick();
    expect(second.notifier.push).toHaveBeenCalledTimes(1);
    expect(lastUpdate()[1].$set.nextCheckAt).toEqual(new Date(NOW.getTime() + 30 * 60000));
  });

  it('warns once when the app stops checking in, without running an early weather check', async () => {
    const provider = new FakeProvider(() => 10);
    const monitor = makeMonitor({
      contactDeadlineAt: new Date(NOW.getTime() - 1000),
      nextCheckAt: new Date(NOW.getTime() + HOUR),
    });
    const { agent, notifier } = setup(provider, monitor);
    await agent.tick();
    expect(notifier.push.mock.calls[0][1].title).toBe('📡 Lost contact with your boat');
    expect(notifier.sms).toHaveBeenCalledTimes(1);
    expect(provider.calls).toBe(0);
    expect(lastUpdate()[1].$set.contactLostNotifiedAt).toEqual(NOW);
  });

  it('completes the passage when every waypoint is reached', async () => {
    const monitor = makeMonitor({
      waypoints: [{ id: 'a', name: 'Alpha', latitude: 32, longitude: -70, order: 0, arrived: true }],
    });
    const { agent, notifier } = setup(new FakeProvider(() => 10), monitor);
    await agent.tick();
    const [filter, update] = lastUpdate();
    expect(filter).toEqual({ _id: 'mon1', status: 'active' });
    expect(update.$set.status).toBe('completed');
    expect(notifier.push.mock.calls[0][1].title).toBe('⚓ Passage complete');
  });

  it('stops monitoring for a deleted user', async () => {
    const { agent } = setup(new FakeProvider(() => 10), makeMonitor(), null);
    await agent.tick();
    expect(lastUpdate()[1].$set.status).toBe('stopped');
  });

  it('releases the monitor for a retry if processing throws', async () => {
    const { agent } = setup(new FakeProvider(() => 10), makeMonitor());
    mockedUser.findById.mockRejectedValue(new Error('db down'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    await agent.tick();
    const update = lastUpdate()[1];
    expect(update.$set.nextCheckAt).toEqual(new Date(NOW.getTime() + 15 * 60000));
    expect(update.$unset).toEqual({ leaseOwner: '', leaseUntil: '' });
  });

  it('only claims monitors that are due and not leased by another instance', async () => {
    const { agent } = setup(new FakeProvider(() => 10), makeMonitor());
    await agent.tick();
    const [filter, update] = mockedMonitor.findOneAndUpdate.mock.calls[0];
    expect(filter.status).toBe('active');
    expect(JSON.stringify(filter)).toContain('leaseUntil');
    expect(update.$set.leaseOwner).toBe(agent.owner);
    expect(update.$set.leaseUntil).toEqual(new Date(NOW.getTime() + 15 * 60000));
  });
});
