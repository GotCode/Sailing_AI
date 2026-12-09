/**
 * Feature: offline weather from GRIB files (G-21) and the weather-source layer that picks
 * GRIB, Windy or keyless Open-Meteo (G-27).
 *
 * Real NOAA data: __tests__/fixtures holds two small GRIB2 files from NOAA NOMADS (GFS 1° wind
 * and gusts, GFS-Wave 0.25° wave height, Kattegat/Skagerrak, cycle 2026-12-06 12Z +6 h).
 * Other packings (GRIB2 complex packing, GRIB1) are built with the test encoder.
 */
import * as fs from 'fs';
import * as path from 'path';
import { decodeGrib, GribError, gridBounds, looksLikeGrib, sampleField } from '../../src/utils/grib';
import { encodeGrib1, encodeGrib2, Grib2FieldSpec, TestGrid, uniformWindGrib, uvFor } from './gribEncoder';
import { base64ToBytes, bytesToBase64 } from '../../src/utils/base64';

const mockWindy = jest.fn();
const mockOpenMeteo = jest.fn();
jest.mock('../../src/services/windyService', () => ({
  getWindyService: () => ({ getWindForecast: (...a: unknown[]) => mockWindy(...a) }),
}));
jest.mock('../../src/services/openMeteoService', () => ({
  getOpenMeteoForecast: (...a: unknown[]) => mockOpenMeteo(...a),
}));

import {
  clearGrib,
  ensureGribLoaded,
  getGribSummary,
  gribSeriesAt,
  loadGribBytes,
  resetGribStoreForTests,
} from '../../src/services/gribStore';
import { getPointForecast } from '../../src/services/weatherSource';
import { setWeatherMode } from '../../src/services/weatherMode';
import { forecastAt, windFromUV } from '../../src/utils/forecastSeries';
import { WindForecast } from '../../src/types/sailing';

const fixture = (name: string) => new Uint8Array(fs.readFileSync(path.join(__dirname, '..', 'fixtures', name)));
const KATTEGAT = { latitude: 57.5, longitude: 11.0 };
const grid: TestGrid = { ni: 5, nj: 4, la1: 59, lo1: 9, di: 1, dj: 1, scan: 0 }; // 59..56 N, 9..13 E

const fc = (iso: string, windSpeed: number, windDirection: number, waveHeight = 1): WindForecast => ({
  timestamp: new Date(iso),
  windSpeed,
  windDirection,
  direction: windDirection,
  gustSpeed: windSpeed + 5,
  waveHeight,
});

beforeEach(async () => {
  mockWindy.mockReset();
  mockOpenMeteo.mockReset();
  mockWindy.mockResolvedValue({ forecasts: [], error: 'Windy.com API key not configured' });
  mockOpenMeteo.mockResolvedValue({ forecasts: [], error: 'offline' });
  await clearGrib();
  resetGribStoreForTests();
});

describe('Feature: GRIB decoding (real NOAA files)', () => {
  it('AT-GRIB-01 a NOAA GFS GRIB2 file decodes to 10 m wind and gusts on its lat/lon grid', () => {
    const { fields, skipped } = decodeGrib(fixture('gfs-1p00-kattegat-f006.grib2'));
    expect(skipped).toEqual([]);
    expect(fields.map((f) => f.parameter).sort()).toEqual(['gust', 'u10', 'v10']);
    const u = fields.find((f) => f.parameter === 'u10')!;
    expect(u.referenceTime.toISOString()).toBe('2026-12-06T12:00:00.000Z');
    expect(u.validTime.toISOString()).toBe('2026-12-06T18:00:00.000Z');
    expect(u.grid).toMatchObject({ ni: 20, nj: 8, la1: 54, lo1: -5, di: 1, dj: 1, jPositive: true });
    expect(gridBounds(u.grid)).toEqual({ south: 54, north: 61, west: -5, east: 14 });
    // Plausible surface winds (m/s) everywhere
    for (const f of fields) {
      for (const v of f.values) expect(Math.abs(v)).toBeLessThan(40);
    }
  });

  it('AT-GRIB-02 a NOAA wave GRIB2 decodes significant wave height, with land points missing (bitmap)', () => {
    const { fields } = decodeGrib(fixture('gfswave-0p25-kattegat-f006.grib2'));
    expect(fields).toHaveLength(1);
    const swh = fields[0];
    expect(swh.parameter).toBe('waveHeight');
    const missing = Array.from(swh.values).filter((v) => Number.isNaN(v)).length;
    expect(missing).toBeGreaterThan(100); // Denmark, Sweden, Norway
    expect(missing).toBeLessThan(swh.values.length);
    // Over the sea at the Kattegat there is a wave height; over inland Sweden there is none
    expect(sampleField(swh, 57.5, 11.0)).toBeGreaterThanOrEqual(0);
    expect(sampleField(swh, 59.5, 13.5)).toBeUndefined();
  });

  it('AT-GRIB-03 files that are not GRIB are rejected with a clear error', () => {
    expect(() => decodeGrib(new TextEncoder().encode('<html>Not found</html>'))).toThrow(GribError);
    expect(looksLikeGrib(fixture('gfs-1p00-kattegat-f006.grib2'))).toBe(true);
    const truncated = fixture('gfs-1p00-kattegat-f006.grib2').subarray(0, 200);
    expect(() => decodeGrib(truncated)).toThrow(/truncated/);
  });
});

describe('Feature: GRIB decoding (packings and editions)', () => {
  const values = [3.2, 3.4, 3.9, 4.4, 5.0, 4.8, 4.1, 3.3, 2.0, 1.1, 0.5, -0.4, -1.6, -2.2, -3.0, -2.5, -1.9, -0.8, 0.3, 1.7];
  const spec = (over: Partial<Grib2FieldSpec>): Grib2FieldSpec => ({
    discipline: 0,
    category: 2,
    number: 2,
    surface: 103,
    height: 10,
    reference: new Date('2027-01-10T00:00:00Z'),
    forecastHours: 12,
    grid,
    values,
    decimalScale: 1,
    ...over,
  });
  const decoded = (bytes: Uint8Array) => Array.from(decodeGrib(bytes).fields[0].values).map((v) => Math.round(v * 10) / 10);

  it('AT-GRIB-04 GRIB2 simple packing (5.0) round-trips exactly', () => {
    expect(decoded(encodeGrib2([spec({ packing: 0 })]))).toEqual(values);
  });

  it('AT-GRIB-05 GRIB2 complex packing with spatial differencing (5.3, order 1 and 2) round-trips exactly', () => {
    expect(decoded(encodeGrib2([spec({ packing: 3, order: 1 })]))).toEqual(values);
    expect(decoded(encodeGrib2([spec({ packing: 3, order: 2 })]))).toEqual(values);
  });

  it('AT-GRIB-06 GRIB2 complex packing (5.2) with missing values in the data decodes them as missing', () => {
    const withGaps = values.map((v, i) => (i >= 8 && i < 16 ? NaN : i === 3 ? NaN : v));
    const out = Array.from(decodeGrib(encodeGrib2([spec({ packing: 2, values: withGaps, missingInData: true })])).fields[0].values);
    out.forEach((v, i) => {
      if (Number.isNaN(withGaps[i])) expect(v).toBeNaN();
      else expect(Math.round(v * 10) / 10).toBe(withGaps[i]);
    });
  });

  it('AT-GRIB-07 GRIB1 (Saildocs-style) simple packing with a bitmap decodes; times and parameters are read', () => {
    const withGap = values.map((v, i) => (i === 0 ? NaN : v));
    const bytes = encodeGrib1([
      { parameter: 33, levelType: 105, level: 10, reference: new Date('2027-01-10T06:00:00Z'), forecastHours: 24, grid, values: withGap },
      { parameter: 34, levelType: 105, level: 10, reference: new Date('2027-01-10T06:00:00Z'), forecastHours: 24, grid, values },
    ]);
    const { fields } = decodeGrib(bytes);
    expect(fields.map((f) => f.parameter)).toEqual(['u10', 'v10']);
    expect(fields[0].edition).toBe(1);
    expect(fields[0].validTime.toISOString()).toBe('2027-01-11T06:00:00.000Z');
    expect(fields[0].values[0]).toBeNaN();
    expect(Array.from(fields[1].values).map((v) => Math.round(v * 10) / 10)).toEqual(values);
  });

  it('AT-GRIB-08 bilinear interpolation between grid points; outside the grid is undefined', () => {
    // Field = latitude + longitude/10 at each grid point
    const v: number[] = [];
    for (let j = 0; j < grid.nj; j++) for (let i = 0; i < grid.ni; i++) v.push(grid.la1 - j + (grid.lo1 + i) / 10);
    const field = decodeGrib(encodeGrib2([spec({ values: v, decimalScale: 2 })])).fields[0];
    expect(sampleField(field, 57.5, 10.5)).toBeCloseTo(57.5 + 1.05, 6);
    expect(sampleField(field, 59, 9)).toBeCloseTo(59.9, 6);
    expect(sampleField(field, 60.5, 10)).toBeUndefined();
    expect(sampleField(field, 57, 20)).toBeUndefined();
  });

  it('AT-GRIB-09 u/v components give wind speed in knots and the direction the wind blows FROM', () => {
    const { u, v } = uvFor(20, 270);
    const w = windFromUV(u, v);
    expect(w.speedKts).toBeCloseTo(20, 6);
    expect(w.directionDeg).toBeCloseTo(270, 6);
    expect(windFromUV(0, -5).directionDeg).toBeCloseTo(0, 6); // southward-moving air = northerly wind
  });

  it('AT-GRIB-10 unsupported fields are skipped and reported, the rest of the file still loads', () => {
    const good = encodeGrib2([spec({})]);
    const odd = encodeGrib2([spec({})]);
    // Change the second message's data template to 5.40 (JPEG2000), which isn't supported
    let o = 16;
    while (odd[o + 4] !== 5) o += ((odd[o] << 24) >>> 0) + (odd[o + 1] << 16) + (odd[o + 2] << 8) + odd[o + 3];
    odd[o + 10] = 40;
    const { fields, skipped } = decodeGrib(new Uint8Array([...good, ...odd]));
    expect(fields).toHaveLength(1);
    expect(skipped.join(' ')).toMatch(/5\.40/);
  });
});

describe('Feature: offline GRIB store', () => {
  const reference = new Date('2030-03-01T00:00:00Z');
  const steps = [
    { hours: 0, speedKts: 10, fromDeg: 0 },
    { hours: 6, speedKts: 20, fromDeg: 90 },
  ];

  it('AT-GRIB-11 a loaded GRIB gives a forecast series (knots, direction FROM) anywhere inside its area', async () => {
    const summary = await loadGribBytes(uniformWindGrib(steps, reference, grid), 'test.grb');
    expect(summary).toMatchObject({ steps: 2, hasWaves: false, persisted: true, origin: 'file' });
    expect(summary.firstTime).toBe('2030-03-01T00:00:00.000Z');
    const series = gribSeriesAt(KATTEGAT)!;
    expect(series).toHaveLength(2);
    expect(series[0].windSpeed).toBeCloseTo(10, 0);
    expect([0, 359, 360, 1]).toContain(series[0].windDirection);
    expect(series[1].windSpeed).toBeCloseTo(20, 0);
    expect(Math.abs(series[1].windDirection - 90)).toBeLessThanOrEqual(1);
    expect(series[1].timestamp.toISOString()).toBe('2030-03-01T06:00:00.000Z');
    expect(gribSeriesAt({ latitude: 40, longitude: 0 })).toBeUndefined();
  });

  it('AT-GRIB-12 the GRIB is kept on the device and is there again after the app restarts', async () => {
    await loadGribBytes(uniformWindGrib(steps, reference, grid), 'kept.grb');
    resetGribStoreForTests(); // app restart
    expect(getGribSummary()).toBeNull();
    await ensureGribLoaded();
    expect(getGribSummary()?.name).toBe('kept.grb');
    expect(gribSeriesAt(KATTEGAT)).toHaveLength(2);
    await clearGrib();
    resetGribStoreForTests();
    await ensureGribLoaded();
    expect(getGribSummary()).toBeNull();
  });

  it('AT-GRIB-13 a GRIB with no wind is refused with a message', async () => {
    const pressureOnly = encodeGrib2([
      { discipline: 0, category: 3, number: 1, surface: 101, height: 0, reference, forecastHours: 0, grid, values: new Array(20).fill(1013) },
    ]);
    await expect(loadGribBytes(pressureOnly, 'p.grb')).rejects.toThrow(/no 10 m wind/);
  });

  it('AT-GRIB-14 wave height from the same file is matched to wind steps within 3 hours', async () => {
    const wind = uniformWindGrib(steps, reference, grid);
    const waves = encodeGrib2([
      { discipline: 10, category: 0, number: 3, surface: 1, height: 0, reference, forecastHours: 6, grid, values: new Array(20).fill(2.4) },
    ]);
    await loadGribBytes(new Uint8Array([...wind, ...waves]), 'w.grb');
    // The wave step at +6 h matches the +6 h wind; the +0 h wind is 6 h away (more than 3 h): no waves
    expect(gribSeriesAt(KATTEGAT)!.map((f) => f.waveHeight)).toEqual([0, 2.4]);
  });

  it('AT-GRIB-15 base64 storage encoding round-trips binary data', () => {
    const bytes = fixture('gfswave-0p25-kattegat-f006.grib2');
    expect(Array.from(base64ToBytes(bytesToBase64(bytes)))).toEqual(Array.from(bytes));
    for (const n of [0, 1, 2, 3, 4]) {
      const b = new Uint8Array(n).map((_, i) => 250 - i);
      expect(Array.from(base64ToBytes(bytesToBase64(b)))).toEqual(Array.from(b));
    }
  });
});

describe('Feature: forecast source and forecast time (G-20, G-27)', () => {
  it('AT-WXSRC-01 with no GRIB and no Windy key, the keyless Open-Meteo forecast is used', async () => {
    mockOpenMeteo.mockResolvedValue({ forecasts: [fc('2030-01-01T00:00:00Z', 12, 200)] });
    const r = await getPointForecast(KATTEGAT, 48);
    expect(r.source).toBe('open-meteo');
    expect(r.forecasts[0].windSpeed).toBe(12);
  });

  it('AT-WXSRC-02 with a Windy key, Windy is used before Open-Meteo', async () => {
    mockWindy.mockResolvedValue({ forecasts: [fc('2030-01-01T00:00:00Z', 15, 180)] });
    mockOpenMeteo.mockResolvedValue({ forecasts: [fc('2030-01-01T00:00:00Z', 12, 200)] });
    const r = await getPointForecast(KATTEGAT, 48);
    expect(r.source).toBe('windy');
    expect(mockOpenMeteo).not.toHaveBeenCalled();
  });

  it('AT-WXSRC-03 with Weather Source GRIB (v3.1), a current GRIB on the device is used with no network call at all', async () => {
    await loadGribBytes(uniformWindGrib([{ hours: 0, speedKts: 8, fromDeg: 45 }, { hours: 48, speedKts: 9, fromDeg: 45 }], new Date(Date.now() - 3600000), grid), 'now.grb');
    await setWeatherMode('grib');
    const r = await getPointForecast(KATTEGAT, 48);
    await setWeatherMode('online');
    expect(r.source).toBe('grib');
    expect(mockWindy).not.toHaveBeenCalled();
    expect(mockOpenMeteo).not.toHaveBeenCalled();
  });

  it('AT-WXSRC-04 an out-of-date GRIB is only a last resort, and is flagged stale', async () => {
    await loadGribBytes(uniformWindGrib([{ hours: 0, speedKts: 8, fromDeg: 45 }], new Date('2020-01-01T00:00:00Z'), grid), 'old.grb');
    mockOpenMeteo.mockResolvedValue({ forecasts: [fc('2030-01-01T00:00:00Z', 12, 200)] });
    expect((await getPointForecast(KATTEGAT)).source).toBe('open-meteo');
    mockOpenMeteo.mockResolvedValue({ forecasts: [], error: 'offline' });
    const r = await getPointForecast(KATTEGAT);
    expect(r).toMatchObject({ source: 'grib', stale: true });
  });

  it('AT-WXSRC-05 with no source at all, the error names each one that failed', async () => {
    const r = await getPointForecast(KATTEGAT);
    expect(r.forecasts).toEqual([]);
    expect(r.error).toMatch(/Windy/);
    expect(r.error).toMatch(/Open-Meteo/);
  });

  it('AT-FCT-01 the forecast at a time is interpolated between steps (direction the short way round)', () => {
    const series = [fc('2030-01-01T00:00:00Z', 10, 350, 1), fc('2030-01-01T06:00:00Z', 20, 30, 2)];
    const mid = forecastAt(series, new Date('2030-01-01T03:00:00Z'))!;
    expect(mid.beyondRange).toBe(false);
    expect(mid.forecast.windSpeed).toBe(15);
    expect(mid.forecast.windDirection).toBe(10); // through north, not 190
    expect(mid.forecast.waveHeight).toBe(1.5);
  });

  it('AT-FCT-02 beyond the end of the forecast the last step is used and flagged', () => {
    const series = [fc('2030-01-01T00:00:00Z', 10, 0), fc('2030-01-01T06:00:00Z', 20, 0)];
    expect(forecastAt(series, new Date('2030-01-01T08:00:00Z'))).toMatchObject({ beyondRange: false });
    const late = forecastAt(series, new Date('2030-01-02T00:00:00Z'))!;
    expect(late.beyondRange).toBe(true);
    expect(late.forecast.windSpeed).toBe(20);
    expect(forecastAt([], new Date())).toBeUndefined();
  });
});
