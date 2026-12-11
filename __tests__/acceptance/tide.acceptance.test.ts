/**
 * v3.1.4 tide: Open-Meteo's marine API gives the tide / ocean current (speed, and the direction
 * it flows towards) with the waves; it is interpolated through time as a vector and stored on
 * each planned waypoint, where the wind rose shows it (TIDE field and light orange arrow).
 */
import { SailingMode, WindForecast } from '../../src/types/sailing';
import { getOpenMeteoForecast, setOpenMeteoFetch, velocityToKnots } from '../../src/services/openMeteoService';
import { forecastAt, interpolateCurrent } from '../../src/utils/forecastSeries';
import { waypointConditions } from '../../src/utils/waypointConditions';

const mockGetPointForecast = jest.fn();
jest.mock('../../src/services/weatherSource', () => ({
  ...jest.requireActual('../../src/services/weatherSource'),
  getPointForecast: (...args: unknown[]) => mockGetPointForecast(...args),
}));
import { planRoute } from '../../src/services/routePlanningService';

const step = (h: number, speed?: number, dir?: number): WindForecast => ({
  timestamp: new Date(Date.UTC(2026, 5, 1, h)),
  windSpeed: 12,
  windDirection: 80,
  direction: 80,
  gustSpeed: 16,
  waveHeight: 1,
  ...(speed !== undefined ? { currentSpeed: speed, currentDirection: dir } : {}),
});

describe('Tide', () => {
  afterEach(() => setOpenMeteoFetch(null));

  it('AT-V314-21 Open-Meteo marine: tide speed in knots and direction with the waves; waves alone if refused', async () => {
    const urls: string[] = [];
    setOpenMeteoFetch(async (url: string) => {
      urls.push(url);
      const t = [1780000000];
      const body = url.includes('marine')
        ? { hourly_units: { ocean_current_velocity: 'km/h' }, hourly: { time: t, wave_height: [0.8], ocean_current_velocity: [3.704], ocean_current_direction: [215.4] } }
        : { hourly: { time: t, wind_speed_10m: [10], wind_direction_10m: [90], wind_gusts_10m: [14] } };
      return { ok: true, status: 200, json: async () => body };
    });
    const { forecasts } = await getOpenMeteoForecast({ latitude: 56, longitude: 12 }, 24);
    expect(urls.find((u) => u.includes('marine'))).toMatch(/ocean_current_velocity%2Cocean_current_direction/);
    expect(forecasts[0]).toMatchObject({ waveHeight: 0.8, currentSpeed: 2, currentDirection: 215 }); // 3.704 km/h = 2.0 kn

    // A marine API that refuses the current variables still gives the waves
    setOpenMeteoFetch(async (url: string) => {
      if (url.includes('ocean_current')) return { ok: false, status: 400, json: async () => ({ reason: 'unknown variable' }) };
      const t = [1780000000];
      const body = url.includes('marine') ? { hourly: { time: t, wave_height: [1.1] } } : { hourly: { time: t, wind_speed_10m: [10], wind_direction_10m: [90] } };
      return { ok: true, status: 200, json: async () => body };
    });
    const fallback = await getOpenMeteoForecast({ latitude: 56, longitude: 12 }, 24);
    expect(fallback.forecasts[0].waveHeight).toBe(1.1);
    expect(fallback.forecasts[0].currentSpeed).toBeUndefined();

    expect(velocityToKnots('kn')).toBe(1);
    expect(velocityToKnots('m/s')).toBeCloseTo(1.944, 3);
    expect(velocityToKnots(undefined)).toBeCloseTo(0.54, 2); // km/h by default
  });

  it('AT-V314-22 the tide is interpolated through time as a vector (a reversing stream passes slack water)', () => {
    // Flood 2 kn towards 000°, ebb 2 kn towards 180°: half-way is slack
    expect(interpolateCurrent(step(0, 2, 0), step(6, 2, 180), 0.5)).toEqual({ currentSpeed: 0, currentDirection: 0 });
    const q = interpolateCurrent(step(0, 2, 90), step(6, 2, 90), 0.25);
    expect(q).toEqual({ currentSpeed: 2, currentDirection: 90 });
    expect(forecastAt([step(0, 1, 350), step(6, 1, 10)], new Date(Date.UTC(2026, 5, 1, 3)))!.forecast).toMatchObject({ currentDirection: 0 });
    expect(interpolateCurrent(step(0), step(6), 0.5)).toEqual({}); // no tide data
  });

  it('AT-V314-23 planned waypoints carry the tide, and the Route Map conditions show it at the waypoint', async () => {
    const series = Array.from({ length: 30 }, (_, k) => step(k * 3, 1.3, 205));
    mockGetPointForecast.mockResolvedValue({ forecasts: series, source: 'open-meteo' });
    const route = await planRoute({
      startPoint: { latitude: 59.9, longitude: 10.7 },
      destination: { latitude: 55.7, longitude: 12.6 },
      sailingMode: SailingMode.MIXED,
      windThreshold: 5,
      avoidStorms: true,
      ensureDaytimeArrival: false,
      maxDailyDistance: 200,
      preferredWaypointInterval: 40,
      startDate: new Date('2026-06-01T08:00:00Z'),
    });
    for (const w of route.waypoints) expect(w).toMatchObject({ currentSpeed: 1.3, currentDirection: 205 });
    expect(waypointConditions(route.waypoints, 2)!.current).toEqual({ set: 205, drift: 1.3 });
  });
});
