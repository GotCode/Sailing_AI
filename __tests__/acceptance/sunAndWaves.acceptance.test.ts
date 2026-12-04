/**
 * Features: sunrise/sunset at the destination (daylight arrival planning) and wave heights in
 * the Windy forecast (GFS Wave model merged with GFS wind). Windy is replaced by a mocked axios,
 * so nothing goes to the network.
 */
const mockPost = jest.fn();
jest.mock('axios', () => ({ __esModule: true, default: { post: (...args: unknown[]) => mockPost(...args) } }));

import { daylightStatus, daylightWindow, formatHour, formatUtc, localSolarHour } from '../../src/utils/sun';
import { WindyService } from '../../src/services/windyService';

const minutesBetween = (a: Date, b: Date) => Math.abs(a.getTime() - b.getTime()) / 60000;

describe('Feature: Sunrise and sunset at a location', () => {
  it('AT-SUN-01 London midsummer: sunrise ~03:43 UTC, sunset ~20:21 UTC', () => {
    const w = daylightWindow(new Date('2026-06-21T12:00:00Z'), { latitude: 51.5074, longitude: -0.1278 });
    expect(w.polar).toBeNull();
    expect(minutesBetween(w.sunrise!, new Date('2026-06-21T03:43:00Z'))).toBeLessThan(5);
    expect(minutesBetween(w.sunset!, new Date('2026-06-21T20:21:00Z'))).toBeLessThan(5);
  });

  it('AT-SUN-02 equator at the equinox: about 12 hours of daylight around 12:07 UTC', () => {
    const w = daylightWindow(new Date('2026-03-20T12:00:00Z'), { latitude: 0, longitude: 0 });
    const hours = (w.sunset!.getTime() - w.sunrise!.getTime()) / 3600000;
    expect(hours).toBeGreaterThan(12);
    expect(hours).toBeLessThan(12.25);
    expect(minutesBetween(w.solarNoon, new Date('2026-03-20T12:07:00Z'))).toBeLessThan(3);
  });

  it('AT-SUN-03 Tromso: polar day in June, polar night in December', () => {
    const tromso = { latitude: 69.65, longitude: 18.96 };
    expect(daylightWindow(new Date('2026-06-21T12:00:00Z'), tromso).polar).toBe('day');
    expect(daylightWindow(new Date('2026-12-21T12:00:00Z'), tromso).polar).toBe('night');
    expect(daylightStatus(new Date('2026-06-21T23:00:00Z'), tromso).inDaylight).toBe(true);
    const night = daylightStatus(new Date('2026-12-21T12:00:00Z'), tromso);
    expect(night.inDaylight).toBe(false);
    expect(night.nextDaylightStart).toBeNull();
  });

  it('AT-SUN-04 a sunset after midnight UTC (western longitudes) is handled', () => {
    const catCay = { latitude: 25.5539, longitude: -79.2756 };
    // 23:00 UTC on 1 June is early evening at Cat Cay (sunset ~00:03 UTC); 23:50 is inside the 30-min margin
    expect(daylightStatus(new Date('2026-06-01T23:00:00Z'), catCay).inDaylight).toBe(true);
    const late = daylightStatus(new Date('2026-06-01T23:50:00Z'), catCay);
    expect(late.inDaylight).toBe(false);
    // Next usable light: sunrise ~10:26 UTC + 30 min
    expect(minutesBetween(late.nextDaylightStart!, new Date('2026-06-02T10:56:00Z'))).toBeLessThan(10);
  });

  it('AT-SUN-05 local solar time and formatting', () => {
    expect(localSolarHour(new Date('2026-06-01T12:00:00Z'), -75)).toBeCloseTo(7, 5);
    expect(localSolarHour(new Date('2026-06-01T02:00:00Z'), -75)).toBeCloseTo(21, 5);
    expect(localSolarHour(new Date('2026-06-01T23:00:00Z'), 30)).toBeCloseTo(1, 5);
    expect(formatHour(14.5)).toBe('14:30');
    expect(formatUtc(new Date('2026-06-01T04:05:00Z'))).toBe('04:05 UTC');
  });
});

describe('Feature: Wave heights in the Windy forecast', () => {
  const H = 3600000;
  const t0 = Date.UTC(2026, 5, 1, 0);
  const wind = {
    ts: [t0, t0 + 3 * H, t0 + 6 * H],
    units: {},
    'wind_u-surface': [5, 10, 0],
    'wind_v-surface': [0, 0, 8],
    'gust-surface': [7, 14, 11],
  };
  const waves = { ts: [t0, t0 + 3 * H, t0 + 6 * H], 'waves_height-surface': [0.84, 2.46, 3.9] };

  const respond = (byModel: Record<string, unknown>) =>
    mockPost.mockImplementation(async (_url: string, body: { model: string }) => {
      const r = byModel[body.model];
      if (r instanceof Error) throw r;
      return { data: r };
    });

  beforeEach(() => mockPost.mockReset());

  it('AT-WIN-01 wind (GFS) and waves (GFS Wave) are requested and merged by time step', async () => {
    respond({ gfs: wind, gfsWave: waves });
    const { forecasts, error } = await new WindyService('test-key').getWindForecast({ latitude: 25.7, longitude: -79.3 });
    expect(error).toBeUndefined();
    expect(mockPost.mock.calls.map((c) => c[1].model)).toEqual(['gfs', 'gfsWave']);
    expect(mockPost.mock.calls[1][1].parameters).toEqual(['waves']);
    expect(forecasts.map((f) => f.waveHeight)).toEqual([0.8, 2.5, 3.9]);
  });

  it("AT-WIN-02 gusts are read from Windy's gust-surface series", async () => {
    respond({ gfs: wind, gfsWave: waves });
    const { forecasts } = await new WindyService('test-key').getWindForecast({ latitude: 25.7, longitude: -79.3 });
    expect(forecasts[1].windSpeed).toBeCloseTo(19.4, 1); // 10 m/s
    expect(forecasts[1].gustSpeed).toBeCloseTo(27.2, 1); // 14 m/s, not the mean wind
  });

  it('AT-WIN-03 a failed wave request still returns the wind forecast, with waves at 0', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    respond({ gfs: wind, gfsWave: Object.assign(new Error('timeout'), { response: { status: 500 } }) });
    const { forecasts, error } = await new WindyService('test-key').getWindForecast({ latitude: 25.7, longitude: -79.3 });
    warn.mockRestore();
    expect(error).toBeUndefined();
    expect(forecasts).toHaveLength(3);
    expect(forecasts.every((f) => f.waveHeight === 0)).toBe(true);
  });

  it('AT-WIN-04 wave steps more than 3 hours from a wind step are not used; bad values are dropped', async () => {
    respond({
      gfs: wind,
      gfsWave: { ts: [t0 - 5 * H, t0 + 3 * H, t0 + 6 * H], 'waves_height-surface': [1.2, null, -1] },
    });
    const { forecasts } = await new WindyService('test-key').getWindForecast({ latitude: 25.7, longitude: -79.3 });
    // t0: nearest valid step is 5 h away -> 0; +3 h and +6 h have only invalid values -> 0
    expect(forecasts.map((f) => f.waveHeight)).toEqual([0, 0, 0]);
  });
});

describe('Feature: Route planner daylight check uses the shared sun module', () => {
  // Imported lazily so the axios mock above also covers the planner's Windy calls
  const { validateDaylightArrival } = require('../../src/services/routePlanningService');
  const wpAt = (iso: string, latitude: number, longitude: number) => ({
    id: 'w', name: 'Dest', latitude, longitude, coordinates: { latitude, longitude }, order: 0,
    estimatedArrival: new Date(iso),
  });
  const check = (iso: string, latitude: number, longitude: number) =>
    validateDaylightArrival(wpAt(iso, latitude, longitude), { latitude, longitude });

  it('AT-PLANDAY-01 a western-longitude evening after 00:00 UTC is still daylight', () => {
    // Honolulu, 1 June: sunset ~05:15 UTC on 2 June. 03:00 UTC on 2 June is ~16:30 local on 1 June
    // (the old planner used 2 June's sunrise, ~15:50 UTC, and called this night).
    expect(check('2026-06-02T03:00:00Z', 21.3069, -157.8583).isValid).toBe(true);
    expect(check('2026-06-01T23:50:00Z', 25.5539, -79.2756).isValid).toBe(true);
    const night = check('2026-06-02T03:50:00Z', 25.5539, -79.2756);
    expect(night.isValid).toBe(false);
    expect(night.message).toMatch(/UTC.*local.*sunrise \d\d:\d\d UTC, sunset \d\d:\d\d UTC/);
  });

  it('AT-PLANDAY-02 polar day is daylight at any hour; polar night never is', () => {
    const day = check('2026-06-21T23:30:00Z', 69.65, 18.96);
    expect(day.isValid).toBe(true);
    expect(Number.isNaN(day.sunrise.getTime())).toBe(false);
    const night = check('2026-12-21T11:00:00Z', 69.65, 18.96);
    expect(night.isValid).toBe(false);
    expect(night.message).toMatch(/polar night/);
  });

  it("AT-PLANDAY-03 the result does not depend on the phone's time zone", () => {
    const savedTz = process.env.TZ;
    const results: boolean[] = [];
    try {
      for (const tz of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
        process.env.TZ = tz;
        results.push(check('2026-06-01T13:50:00Z', 25.5539, -79.2756).isValid);
      }
    } finally {
      process.env.TZ = savedTz;
    }
    expect(results).toEqual([true, true, true]);
  });
});
