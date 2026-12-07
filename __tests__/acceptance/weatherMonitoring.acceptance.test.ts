/**
 * Feature: Weather Monitoring & Alerts (README: storm detection, squall alerts, high
 * wind/wave warnings, daytime arrival planning, push & SMS notifications).
 *
 * The Windy.com forecast and the backend notification call are replaced with test doubles,
 * so these tests run offline and send nothing.
 */
import { WindForecast } from '../../src/types/sailing';

const mockGetWindForecast = jest.fn();
const mockSendWeatherAlert = jest.fn();

jest.mock('../../src/services/windyService', () => ({
  getWindyService: () => ({ getWindForecast: mockGetWindForecast }),
}));
// Keyless fallback (used when Windy fails): stubbed so the tests never touch the network
jest.mock('../../src/services/openMeteoService', () => ({
  getOpenMeteoForecast: async () => ({ forecasts: [], error: 'offline (test)' }),
}));
jest.mock('../../src/services/notificationApi', () => ({
  sendWeatherAlert: (...args: unknown[]) => mockSendWeatherAlert(...args),
}));

// Imported after the mocks are registered
import {
  MonitoringConfig,
  PositionWatcher,
  WeatherMonitoringService,
  estimateRemainingHours,
} from '../../src/services/weatherMonitoringService';
import { GPSCoordinates, Route } from '../../src/types/sailing';
import { bahamasRoute, waypoint } from './fixtures';

function forecast(windSpeed: number, gustSpeed = windSpeed + 3, waveHeight = 1): WindForecast {
  return { timestamp: new Date(), windSpeed, gustSpeed, waveHeight, windDirection: 90, direction: 90 };
}

const baseConfig = (overrides: Partial<MonitoringConfig> = {}): MonitoringConfig =>
  ({
    intervalHours: 6,
    forecastDays: 1,
    maxWindSpeed: 25,
    maxWaveHeight: 3,
    avoidStorms: true,
    ensureDaytimeArrival: false,
    notifyViaPush: true,
    notifyViaSMS: false,
    ...overrides,
  } as MonitoringConfig);

/** Run one monitoring cycle along the Bahamas route and return the alerts it raised. */
async function runCheck(config: MonitoringConfig, route: Route = bahamasRoute(), position?: GPSCoordinates) {
  const service = new WeatherMonitoringService(config);
  // Equivalent to startMonitoring() without leaving a timer running
  (service as any).currentRoute = route;
  (service as any).currentPosition = position ?? { latitude: route.waypoints[0].latitude, longitude: route.waypoints[0].longitude };
  await (service as any).performWeatherCheck();
  return service.getAlerts();
}

const at = (iso: string) =>
  jest.useFakeTimers({ now: new Date(iso), doNotFake: ['nextTick', 'setImmediate'] });

beforeEach(() => {
  mockGetWindForecast.mockReset();
  mockSendWeatherAlert.mockReset();
  mockSendWeatherAlert.mockResolvedValue({ success: true });
});

describe('Feature: Weather alerts along the route', () => {
  it('AT-WXM-01 calm conditions raise no alerts and send nothing', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    const alerts = await runCheck(baseConfig());
    expect(alerts).toEqual([]);
    expect(mockSendWeatherAlert).not.toHaveBeenCalled();
  });

  it('AT-WXM-02 storm systems (>40 kts) raise a critical storm alert', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(45, 50, 5)] });
    const alerts = await runCheck(baseConfig());
    const storm = alerts.find((a) => a.type === 'storm');
    expect(storm).toBeDefined();
    expect(storm!.severity).toBe('critical');
  });

  it('AT-WXM-03 wind above the configured threshold raises a high-wind alert', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(28)] });
    const alerts = await runCheck(baseConfig({ maxWindSpeed: 20 }));
    expect(alerts.some((a) => a.type === 'high_wind')).toBe(true);
    expect(alerts.some((a) => a.type === 'storm')).toBe(false);
  });

  it('AT-WXM-04 waves above the configured threshold raise a high-waves alert', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(15, 18, 4.5)] });
    const alerts = await runCheck(baseConfig({ maxWaveHeight: 3 }));
    expect(alerts.some((a) => a.type === 'high_waves')).toBe(true);
  });

  it('AT-WXM-05 large gust spreads (squalls) raise a squall alert', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(15, 35)] });
    const alerts = await runCheck(baseConfig());
    expect(alerts.some((a) => a.type === 'squall')).toBe(true);
  });

  it('AT-WXM-06 heavy weather (>=25 kts) adds a Lagoon 440 storm-tactic recommendation', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(45, 50, 6)] });
    const alerts = await runCheck(baseConfig());
    const tactic = alerts.find((a) => a.type === 'storm_handling');
    expect(tactic).toBeDefined();
    expect(tactic!.stormHandling?.tactic).toBeDefined();
  });

  it('AT-WXM-07 storm avoidance can be turned off', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(45, 50, 5)] });
    const alerts = await runCheck(baseConfig({ avoidStorms: false }));
    expect(alerts.some((a) => a.type === 'storm')).toBe(false);
  });

  it('AT-WXM-08 a forecast-service error does not crash monitoring', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [], error: 'Windy API key missing' });
    await expect(runCheck(baseConfig())).resolves.toEqual([]);
  });
});

describe('Feature: Alert delivery', () => {
  it('AT-WXM-09 each alert is delivered exactly once even with push AND SMS enabled', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(45, 50, 5)] });
    const alerts = await runCheck(baseConfig({ notifyViaPush: true, notifyViaSMS: true, phoneNumber: '+15555550100' } as any));

    expect(alerts.length).toBeGreaterThan(0);
    // One backend request per notified alert carries every channel (the backend fans out),
    // and repeated alerts of the same kind are de-duplicated (selectAlertsToNotify).
    const calls = mockSendWeatherAlert.mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.length).toBeLessThanOrEqual(alerts.length);
    expect(new Set(calls.map((c) => c[0])).size).toBe(calls.length);
    for (const [, channels] of calls) expect(channels).toMatchObject({ push: true, sms: true });
  });

  it('AT-WXM-10 nothing is sent when the sailor disabled push and SMS', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(45, 50, 5)] });
    await runCheck(baseConfig({ notifyViaPush: false, notifyViaSMS: false }));
    expect(mockSendWeatherAlert).not.toHaveBeenCalled();
  });
});

describe('Feature: Daytime arrival planning', () => {
  afterEach(() => jest.useRealTimers());

  // Route is ~59 nm from Miami to Cat Cay; at the assumed 6 kts that is ~9.8 h.
  // Cat Cay on 1 June: sunrise ~10:26 UTC, sunset ~00:03 UTC; local solar time is UTC - 5.3 h.

  it('AT-WXM-11 an arrival in darkness at the destination raises a daytime-arrival alert', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    at('2026-06-01T18:00:00Z'); // arrival ~03:50 UTC, night at Cat Cay
    const alerts = await runCheck(baseConfig({ ensureDaytimeArrival: true }));
    const alert = alerts.find((a) => a.type === 'daytime_arrival');
    expect(alert).toBeDefined();
    expect(alert!.message).toMatch(/Cat Cay.*darkness.*sunset/);
  });

  it('AT-WXM-12 a daylight arrival raises no daytime-arrival alert', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    at('2026-06-01T04:00:00Z'); // arrival ~13:50 UTC, ~08:30 local
    const alerts = await runCheck(baseConfig({ ensureDaytimeArrival: true }));
    expect(alerts.some((a) => a.type === 'daytime_arrival')).toBe(false);
  });

  it("AT-WXM-17 daylight is judged at the destination, not by the phone's time zone", async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    const savedTz = process.env.TZ;
    process.env.TZ = 'Asia/Tokyo'; // 13:50 UTC is 22:50 on this phone's clock
    try {
      at('2026-06-01T04:00:00Z');
      const alerts = await runCheck(baseConfig({ ensureDaytimeArrival: true }));
      expect(alerts.some((a) => a.type === 'daytime_arrival')).toBe(false);
    } finally {
      process.env.TZ = savedTz;
    }
  });

  it('AT-WXM-18 the alert suggests a slower speed that arrives after first light', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    at('2026-06-01T18:00:00Z');
    const alert = (await runCheck(baseConfig({ ensureDaytimeArrival: true }))).find((a) => a.type === 'daytime_arrival')!;
    // First slot in daylight and in the 06-18 window: ~11:20 UTC, 17.3 h away for ~59 nm
    const match = alert.recommendation.match(/Slow to about (\d+\.\d) kts to arrive after (\d\d:\d\d) UTC/);
    expect(match).not.toBeNull();
    expect(parseFloat(match![1])).toBeGreaterThan(3);
    expect(parseFloat(match![1])).toBeLessThan(3.8);
    expect(match![2] >= '10:56' && match![2] <= '11:30').toBe(true);
  });

  it('AT-WXM-19 close to the destination at night, the alert says to stand off until daylight', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    at('2026-06-01T04:00:00Z');
    const route = bahamasRoute();
    route.waypoints[0].arrived = true;
    route.waypoints[1].arrived = true;
    const oneMileNorth = { latitude: 25.5539 + 1 / 60, longitude: -79.2756 };
    const alert = (await runCheck(baseConfig({ ensureDaytimeArrival: true }), route, oneMileNorth)).find(
      (a) => a.type === 'daytime_arrival'
    )!;
    expect(alert.recommendation).toMatch(/Heave to or stand off/);
  });

  it('AT-WXM-20 in polar day any hour is daylight; in polar night no daylight slot is promised', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    const arctic = (): Route => ({
      ...bahamasRoute(),
      waypoints: [waypoint('a', 'Start', 69.4, 18.96, 0), waypoint('b', 'Tromso', 69.65, 18.96, 1)],
    });
    const anyHour = baseConfig({ ensureDaytimeArrival: true, arrivalStartHour: 0, arrivalEndHour: 24 });

    at('2026-06-21T21:00:00Z'); // ~2.5 h passage, arriving around local midnight
    expect((await runCheck(anyHour, arctic())).some((a) => a.type === 'daytime_arrival')).toBe(false);

    at('2026-12-21T09:00:00Z');
    const dark = (await runCheck(anyHour, arctic())).find((a) => a.type === 'daytime_arrival');
    expect(dark).toBeDefined();
    expect(dark!.recommendation).toMatch(/No daylight arrival/);
  });
});

describe('Feature: Arrival estimate uses the planned leg speeds (G-17)', () => {
  it('AT-WXM-13 planned leg speeds and times are used when the route has them', () => {
    const route = bahamasRoute();
    route.waypoints[1].sog = 8; // Miami -> Bimini planned at 8 kts
    route.waypoints[2].legTime = 2.5; // Bimini -> Cat Cay planned at 2.5 h
    const start = { latitude: route.waypoints[1].latitude, longitude: route.waypoints[1].longitude - 0.5 };
    route.waypoints[0].arrived = true;

    const { hours, method } = estimateRemainingHours(route, start);
    const toBimini = 0.5 * 60 * Math.cos((25.7259 * Math.PI) / 180) / 8; // ~27 nm at 8 kts
    expect(method).toBe('planned-legs');
    expect(hours).toBeCloseTo(toBimini + 2.5, 1);
  });

  it('AT-WXM-14 extra distance from tacking (Mixed/Comfort routing) lengthens the estimate', () => {
    const route = bahamasRoute();
    route.waypoints.forEach((w) => (w.sog = 6));
    const pos = { latitude: route.waypoints[0].latitude, longitude: route.waypoints[0].longitude };
    const direct = estimateRemainingHours(route, pos).hours;
    route.waypoints[1].sailedDistanceFactor = 1.5;
    expect(estimateRemainingHours(route, pos).hours).toBeGreaterThan(direct * 1.3);
  });

  it('AT-WXM-15 hand-made routes without planned speeds fall back to 6 kts', () => {
    const route = bahamasRoute();
    const pos = { latitude: route.waypoints[0].latitude, longitude: route.waypoints[0].longitude };
    const { hours, method } = estimateRemainingHours(route, pos);
    expect(method).toBe('fallback-speed');
    expect(hours).toBeCloseTo((48.4 + 10.4) / 6, 0);
  });

  it('AT-WXM-16 the configured arrival window (local time at the destination) is respected', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    // Depart 10:00 UTC -> arrival ~19:50 UTC, ~14:30 local at Cat Cay and in daylight:
    // fine for 06-18, too late for a 06-14 window
    at('2026-06-01T10:00:00Z');
    const ok = await runCheck(baseConfig({ ensureDaytimeArrival: true }));
    const strict = await runCheck(baseConfig({ ensureDaytimeArrival: true, arrivalStartHour: 6, arrivalEndHour: 14 }));
    jest.useRealTimers();
    expect(ok.some((a) => a.type === 'daytime_arrival')).toBe(false);
    expect(strict.some((a) => a.type === 'daytime_arrival')).toBe(true);
  });
});

describe('Feature: Monitoring follows the boat', () => {
  afterEach(() => jest.useRealTimers());

  function fakeWatcher() {
    const remove = jest.fn();
    let emit: (p: GPSCoordinates) => void = () => {};
    let resolve: (sub: { remove: () => void } | null) => void = () => {};
    const watcher: PositionWatcher = (onPosition) => {
      emit = onPosition;
      return new Promise((r) => (resolve = r));
    };
    return {
      watcher,
      remove,
      emit: (p: GPSCoordinates) => emit(p),
      grant: () => resolve({ remove }),
    };
  }
  const flush = () => new Promise((r) => setImmediate(r));

  it('AT-WXM-21 the position watch starts and stops with monitoring', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const w = fakeWatcher();
    const service = new WeatherMonitoringService(baseConfig(), w.watcher);
    const route = bahamasRoute();
    service.startMonitoring(route, { latitude: 25.7617, longitude: -80.1918 });
    w.grant();
    await flush();
    expect(service.isTrackingPosition()).toBe(true);

    service.stopMonitoring();
    expect(w.remove).toHaveBeenCalledTimes(1);
    expect(service.isTrackingPosition()).toBe(false);

    // A late position from the stopped watch is ignored
    w.emit({ latitude: 25.7259, longitude: -79.2973 });
    expect(service.getRoute()!.waypoints[1].arrived).toBeFalsy();
  });

  it('AT-WXM-22 a watch that starts after monitoring stopped is removed at once', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const w = fakeWatcher();
    const service = new WeatherMonitoringService(baseConfig(), w.watcher);
    service.startMonitoring(bahamasRoute(), { latitude: 25.7617, longitude: -80.1918 });
    service.stopMonitoring();
    w.grant();
    await flush();
    expect(w.remove).toHaveBeenCalledTimes(1);
    expect(service.isTrackingPosition()).toBe(false);
  });

  it('AT-WXM-23 without location permission monitoring still runs from the start position', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    const service = new WeatherMonitoringService(baseConfig()); // default watcher; mock denies permission
    service.startMonitoring(bahamasRoute(), { latitude: 25.7617, longitude: -80.1918 });
    await flush();
    expect(service.isMonitoring()).toBe(true);
    expect(service.isTrackingPosition()).toBe(false);
    service.stopMonitoring();
  });

  it('AT-WXM-24 waypoints are marked arrived within 0.1 nm, in order, without changing the original route', () => {
    const service = new WeatherMonitoringService(baseConfig(), async () => null);
    const route = bahamasRoute();
    (service as any).currentRoute = route;

    service.updatePosition({ latitude: 25.7617 + 0.05 / 60, longitude: -80.1918 }); // 0.05 nm from Miami
    expect(service.getRoute()!.waypoints.map((w) => !!w.arrived)).toEqual([true, false, false]);

    service.updatePosition({ latitude: 25.7259 + 0.5 / 60, longitude: -79.2973 }); // 0.5 nm from Bimini
    expect(service.getRoute()!.waypoints[1].arrived).toBeFalsy();

    service.updatePosition({ latitude: 25.7259, longitude: -79.2973 });
    expect(service.getRoute()!.waypoints.map((w) => !!w.arrived)).toEqual([true, true, false]);
    expect(route.waypoints.some((w) => w.arrived)).toBe(false);
  });

  it('AT-WXM-25 weather checks use the latest position, not the start position', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    const service = new WeatherMonitoringService(baseConfig(), async () => null);
    const route = bahamasRoute();
    route.waypoints[0].arrived = true; // left Miami
    (service as any).currentRoute = route;
    service.updatePosition({ latitude: 25.74, longitude: -79.6 }); // most of the way to Bimini
    await (service as any).performWeatherCheck();
    const checked: GPSCoordinates[] = mockGetWindForecast.mock.calls.map((c) => c[0]);
    expect(checked.length).toBeGreaterThan(0);
    expect(checked.every((p) => p.longitude > -79.61)).toBe(true);
  });
});
