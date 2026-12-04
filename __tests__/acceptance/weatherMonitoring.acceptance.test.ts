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
jest.mock('../../src/services/notificationApi', () => ({
  sendWeatherAlert: (...args: unknown[]) => mockSendWeatherAlert(...args),
}));

// Imported after the mocks are registered
import { MonitoringConfig, WeatherMonitoringService, estimateRemainingHours } from '../../src/services/weatherMonitoringService';
import { bahamasRoute } from './fixtures';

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
async function runCheck(config: MonitoringConfig) {
  const service = new WeatherMonitoringService(config);
  const route = bahamasRoute();
  // Equivalent to startMonitoring() without leaving a timer running
  (service as any).currentRoute = route;
  (service as any).currentPosition = { latitude: route.waypoints[0].latitude, longitude: route.waypoints[0].longitude };
  await (service as any).performWeatherCheck();
  return service.getAlerts();
}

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

  it('AT-WXM-11 an arrival outside 06:00-18:00 local time raises a daytime-arrival alert', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    // Route is ~59 nm from Miami to Cat Cay; at the assumed 6 kts that is ~10 h.
    // Depart at 14:00 local -> ~00:00 arrival.
    jest.useFakeTimers({ now: new Date(2026, 5, 1, 14, 0, 0), doNotFake: ['nextTick', 'setImmediate'] });
    const alerts = await runCheck(baseConfig({ ensureDaytimeArrival: true }));
    expect(alerts.some((a) => a.type === 'daytime_arrival')).toBe(true);
  });

  it('AT-WXM-12 a daylight arrival raises no daytime-arrival alert', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    // Depart 04:00 local -> ~14:00 arrival
    jest.useFakeTimers({ now: new Date(2026, 5, 1, 4, 0, 0), doNotFake: ['nextTick', 'setImmediate'] });
    const alerts = await runCheck(baseConfig({ ensureDaytimeArrival: true }));
    expect(alerts.some((a) => a.type === 'daytime_arrival')).toBe(false);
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

  it('AT-WXM-16 the configured arrival window is respected', async () => {
    mockGetWindForecast.mockResolvedValue({ forecasts: [forecast(12)] });
    // Depart 06:00 -> arrival ~15:50: fine for 06-18, too late for a 06-14 window
    jest.useFakeTimers({ now: new Date(2026, 5, 1, 6, 0, 0), doNotFake: ['nextTick', 'setImmediate'] });
    const ok = await runCheck(baseConfig({ ensureDaytimeArrival: true }));
    const strict = await runCheck(baseConfig({ ensureDaytimeArrival: true, arrivalStartHour: 6, arrivalEndHour: 14 }));
    jest.useRealTimers();
    expect(ok.some((a) => a.type === 'daytime_arrival')).toBe(false);
    expect(strict.some((a) => a.type === 'daytime_arrival')).toBe(true);
  });
});
