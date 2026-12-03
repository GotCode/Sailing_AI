import { DEFAULT_MONITORING_SETTINGS } from '../config';
import { contactDeadline, deriveSpeedKnots, markArrivals, performWeatherCheck } from '../session';
import { ForecastPoint, ForecastProvider, LatLon, MonitorWaypoint } from '../types';

const wp = (id: string, latitude: number, longitude: number, order: number): MonitorWaypoint => ({
  id,
  name: `WP ${id}`,
  latitude,
  longitude,
  order,
  arrived: false,
});
const now = new Date('2025-01-01T12:00:00Z');

describe('markArrivals', () => {
  const route = [wp('a', 0, 0, 0), wp('b', 0, 1, 1), wp('c', 0, 2, 2)];

  it('marks a waypoint reached within 1 nm', () => {
    const result = markArrivals(route, { latitude: 0.01, longitude: 0 }, [], now);
    expect(result.map((w) => w.arrived)).toEqual([true, false, false]);
    expect(result[0].arrivalTime).toEqual(now);
  });

  it('marks a waypoint passed when the boat is already closer to the next one', () => {
    const result = markArrivals(route, { latitude: 0.05, longitude: 1.2 }, [], now);
    expect(result.map((w) => w.arrived)).toEqual([true, true, false]);
  });

  it('only reaches the final waypoint by distance or by the app saying so', () => {
    const nearlyThere = markArrivals(route, { latitude: 0.05, longitude: 1.97 }, [], now);
    expect(nearlyThere[2].arrived).toBe(false);
    const reported = markArrivals(route, { latitude: 0.05, longitude: 1.97 }, ['c'], now);
    expect(reported[2].arrived).toBe(true);
  });

  it('does not change the input array', () => {
    markArrivals(route, { latitude: 0, longitude: 0 }, [], now);
    expect(route[0].arrived).toBe(false);
  });
});

describe('deriveSpeedKnots and contactDeadline', () => {
  it('derives speed between check-ins, ignoring very short gaps', () => {
    const previous = { latitude: 0, longitude: 0, recordedAt: new Date(now.getTime() - 3600000) };
    expect(deriveSpeedKnots(previous, { latitude: 0.1, longitude: 0 }, now)).toBeCloseTo(6, 0);
    const recent = { ...previous, recordedAt: new Date(now.getTime() - 60000) };
    expect(deriveSpeedKnots(recent, { latitude: 0.1, longitude: 0 }, now)).toBeNull();
  });

  it('allows three missed check-ins, and at least 30 minutes', () => {
    expect(contactDeadline(now, 30).getTime() - now.getTime()).toBe(90 * 60000);
    expect(contactDeadline(now, 5).getTime() - now.getTime()).toBe(30 * 60000);
  });
});

class FakeProvider implements ForecastProvider {
  calls: LatLon[] = [];
  constructor(private respond: (location: LatLon) => ForecastPoint[] | Error) {}
  async getForecast(location: LatLon): Promise<ForecastPoint[]> {
    this.calls.push(location);
    const result = this.respond(location);
    if (result instanceof Error) throw result;
    return result;
  }
}

const steady = (windSpeed: number): ForecastPoint[] => [
  { timestamp: now, windSpeed, windDirection: 0, gustSpeed: windSpeed + 3, waveHeight: 1, wavePeriod: 6 },
];

describe('performWeatherCheck', () => {
  const route = [wp('a', 32, -70, 0), wp('b', 31, -70, 1)];
  const base = {
    position: { latitude: 32, longitude: -70 },
    waypoints: route,
    speed: { knots: 6, source: 'assumed' as const },
    settings: { ...DEFAULT_MONITORING_SETTINGS, ensureDaytimeArrival: false },
    previouslyNotified: {},
    now,
    maxPoints: 20,
  };

  it('checks every point and reports new alerts once', async () => {
    const provider = new FakeProvider((loc) => steady(loc.latitude < 31.5 ? 32 : 10));
    const outcome = await performWeatherCheck({ ...base, provider });
    expect(outcome.status).toBe('ok');
    expect(provider.calls.length).toBeGreaterThanOrEqual(3);
    expect(outcome.alerts.some((a) => a.key === 'high_wind:wp:b')).toBe(true);
    expect(outcome.toNotify.length).toBe(outcome.alerts.length);
    expect(outcome.boatForecast?.windSpeed).toBe(10);

    const again = await performWeatherCheck({ ...base, provider, previouslyNotified: outcome.notified });
    expect(again.toNotify).toEqual([]);
  });

  it('is partial when some points fail, and failed (keeping earlier notifications) when all do', async () => {
    let n = 0;
    const flaky = new FakeProvider(() => (n++ === 0 ? new Error('Windy returned HTTP 500') : steady(10)));
    const partial = await performWeatherCheck({ ...base, provider: flaky });
    expect(partial.status).toBe('partial');
    expect(partial.error).toContain('Windy returned HTTP 500');

    const down = new FakeProvider(() => new Error('Windy could not be reached'));
    const failed = await performWeatherCheck({ ...base, provider: down, previouslyNotified: { x: 2 } });
    expect(failed.status).toBe('failed');
    expect(failed.notified).toEqual({ x: 2 });
    expect(failed.toNotify).toEqual([]);
  });
});
