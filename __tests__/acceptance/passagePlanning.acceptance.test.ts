/**
 * Feature: passage planning parity with PassagePlannerFinal (G-20 … G-27) and the
 * Copenhagen → Oslo onboarding example.
 *
 * Forecasts are test doubles (no network); the Open-Meteo and GFS download clients are given
 * fake HTTP clients.
 */
import * as fs from 'fs';
import * as path from 'path';
import { SailingMode, WindForecast } from '../../src/types/sailing';

const mockGetPointForecast = jest.fn();
jest.mock('../../src/services/weatherSource', () => ({
  ...jest.requireActual('../../src/services/weatherSource'),
  getPointForecast: (...args: unknown[]) => mockGetPointForecast(...args),
}));

import { planRoute, DEFAULT_TIME_BUFFER_PCT } from '../../src/services/routePlanningService';
import { importPolarFromCSV, importPolarText, PolarCsvError, SAMPLE_POLAR_CSV } from '../../src/utils/polarCsv';
import { exportPolarToCSV } from '../../src/utils/polarImportExport';
import { writtenFiles } from '../mocks/expo-file-system';
import { getSpeedFromPolar, LAGOON_440_POLAR } from '../../src/data/lagoon440Polar';
import { describePlanB, formatPlanBPorts, nearestPlanB, parsePlanBPorts, planBDistances } from '../../src/utils/planB';
import {
  checklistFor,
  checklistStatus,
  checklistWarning,
  createChecklist,
  toggleChecklistItem,
} from '../../src/utils/preDepartureChecklist';
import { addPlanBAdvice, WeatherAlert } from '../../src/services/weatherMonitoringService';
import {
  EXAMPLE_DESTINATION,
  EXAMPLE_PLAN_B_PORTS,
  EXAMPLE_START,
  exampleCopenhagenOsloRoute,
} from '../../src/data/exampleRoutes';
import { calculateDistance } from '../../src/utils/sailingCalculations';
import { getOpenMeteoForecast, setOpenMeteoFetch } from '../../src/services/openMeteoService';
import { downloadRouteGrib, routeGribArea } from '../../src/services/gfsGribDownload';
import { setSession } from '../../src/services/session';
import { clearGrib, getGribSummary } from '../../src/services/gribStore';
import { fromServerRoute, toServerRoute } from '../../src/services/routeStore';
import { parseCoordinates } from '../../src/utils/coordinateParser';

const HOUR = 3600000;
const start = { latitude: 25.0, longitude: -80.0 };

/** Forecast series: one step every 3 h from `from`, wind by hour from `windAt`. */
function series(from: string, hours: number, windAt: (h: number) => { speed: number; dir: number }, waves = 1): WindForecast[] {
  const t0 = new Date(from).getTime();
  const out: WindForecast[] = [];
  for (let h = 0; h <= hours; h += 3) {
    const w = windAt(h);
    out.push({ timestamp: new Date(t0 + h * HOUR), windSpeed: w.speed, windDirection: w.dir, direction: w.dir, gustSpeed: w.speed + 4, waveHeight: waves });
  }
  return out;
}

function useForecast(s: WindForecast[], source = 'open-meteo') {
  mockGetPointForecast.mockResolvedValue({ forecasts: s, source });
}

const baseConfig = (over: Record<string, unknown> = {}) => ({
  startPoint: start,
  destination: { latitude: 26.0, longitude: -80.0 }, // 60 nm due north
  sailingMode: SailingMode.SPEED,
  windThreshold: 5,
  avoidStorms: true,
  ensureDaytimeArrival: false,
  maxDailyDistance: 200,
  preferredWaypointInterval: 10,
  startDate: new Date('2026-06-01T08:00:00Z'),
  ...over,
});

beforeEach(() => mockGetPointForecast.mockReset());

describe('G-20: each leg uses the forecast for when the boat is there', () => {
  it('AT-PLAN-01 a wind shift later in the passage reaches the later legs only', async () => {
    // Beam reach (wind from the east) for 3 h, then a head wind from the north
    useForecast(series('2026-06-01T08:00:00Z', 72, (h) => (h < 4 ? { speed: 14, dir: 90 } : { speed: 14, dir: 0 })));
    const route = await planRoute(baseConfig());
    const legs = route.waypoints.slice(1);
    expect(legs[0].weatherForecast!.windDirection).toBe(90);
    expect(legs[legs.length - 1].weatherForecast!.windDirection).toBe(0);
    expect(legs[legs.length - 1].routingTactic).toBe('tack');
    // forecast times follow the boat
    const times = legs.map((w) => new Date(w.forecastTime!).getTime());
    expect([...times].sort((a, b) => a - b)).toEqual(times);
    expect(times[times.length - 1]).toBeGreaterThan(times[0]);
    expect(route.passagePlan!.weatherSources).toEqual(['open-meteo']);
  });

  it('AT-PLAN-02 legs sailed after the end of the forecast are flagged, and the plan says so', async () => {
    useForecast(series('2026-06-01T08:00:00Z', 3, () => ({ speed: 12, dir: 90 })));
    const route = await planRoute(baseConfig({ destination: { latitude: 27.5, longitude: -80 } })); // 150 nm
    expect(route.waypoints.some((w) => w.forecastBeyondRange)).toBe(true);
    expect(route.passagePlan!.legsBeyondForecast).toBeGreaterThan(0);
    expect(route.passagePlan!.notes.join(' ')).toMatch(/after the end of the forecast/);
  });

  it('AT-PLAN-03 with no forecast at all the plan still works and warns', async () => {
    mockGetPointForecast.mockResolvedValue({ forecasts: [], error: 'offline' });
    const route = await planRoute(baseConfig());
    expect(route.waypoints.length).toBeGreaterThan(2);
    expect(route.passagePlan!.notes.join(' ')).toMatch(/No forecast was available/);
    expect(route.passagePlan!.weatherSources).toEqual([]);
  });
});

describe('G-22: daylight departure from polar speed (not a fixed 6 kt)', () => {
  it('AT-PLAN-04 a fast passage is re-timed for a daylight arrival with no heave-to', async () => {
    // 120 nm north off Florida in June, strong beam wind: the polar says well over 6 kt.
    // Leaving 16:00Z would arrive around 04:00Z (night); 6 kt would have predicted ~12:00Z (day).
    useForecast(series('2026-06-01T00:00:00Z', 96, () => ({ speed: 20, dir: 90 })));
    const route = await planRoute(
      baseConfig({
        destination: { latitude: 27.0, longitude: -80.0 },
        preferredWaypointInterval: 20,
        ensureDaytimeArrival: true,
        startDate: new Date('2026-06-01T16:00:00Z'),
      })
    );
    const plan = route.passagePlan!;
    expect(plan.passageHours).toBeLessThan(120 / 6 - 2); // faster than the old 6 kt assumption
    expect(plan.arrivalInDaylight).toBe(true);
    expect(route.waypoints.some((w) => w.isHeaveTo || w.isThrottled)).toBe(false);
    expect(new Date(plan.departure).getTime()).not.toBe(new Date('2026-06-01T16:00:00Z').getTime());
  });

  it('AT-PLAN-05 the passage time is the sum of the polar leg times', async () => {
    useForecast(series('2026-06-01T00:00:00Z', 96, () => ({ speed: 14, dir: 90 })));
    const route = await planRoute(baseConfig());
    const sum = route.waypoints.reduce((h, w) => h + (w.legTime ?? 0), 0);
    expect(route.passagePlan!.passageHours).toBeCloseTo(sum, 3);
  });
});

describe('G-24: arrive by a set time, with a time buffer', () => {
  it('AT-PLAN-06 the departure is worked back from the arrival time plus a 20% buffer', async () => {
    useForecast(series('2026-06-01T00:00:00Z', 96, () => ({ speed: 14, dir: 90 })));
    const arriveBy = new Date('2026-06-02T15:00:00Z');
    const route = await planRoute(baseConfig({ arriveBy }));
    const plan = route.passagePlan!;
    expect(plan.bufferPct).toBe(DEFAULT_TIME_BUFFER_PCT);
    expect(DEFAULT_TIME_BUFFER_PCT).toBe(20);
    expect(Math.abs(new Date(plan.latestArrival).getTime() - arriveBy.getTime())).toBeLessThan(10 * 60000);
    expect(new Date(plan.eta).getTime()).toBeLessThan(arriveBy.getTime());
    expect(plan.bufferedHours).toBeCloseTo(plan.passageHours * 1.2, 6);
    expect(plan.notes[0]).toMatch(/Leave by .* to arrive by/);
  });

  it('AT-PLAN-07 with no buffer the ETA is the arrival time asked for', async () => {
    useForecast(series('2026-06-01T00:00:00Z', 96, () => ({ speed: 14, dir: 90 })));
    const arriveBy = new Date('2026-06-02T15:00:00Z');
    const route = await planRoute(baseConfig({ arriveBy, timeBufferPct: 0 }));
    expect(Math.abs(new Date(route.passagePlan!.eta).getTime() - arriveBy.getTime())).toBeLessThan(10 * 60000);
  });

  it('AT-PLAN-08 an arrival time at night is reported when daylight arrival is on', async () => {
    useForecast(series('2026-06-01T00:00:00Z', 96, () => ({ speed: 14, dir: 90 })));
    const route = await planRoute(baseConfig({ arriveBy: new Date('2026-06-02T06:00:00Z'), ensureDaytimeArrival: true }));
    expect(route.passagePlan!.notes.join(' ')).toMatch(/Requested arrival .* outside daylight/);
  });
});

describe('G-23: polar import from CSV', () => {
  it('AT-POLCSV-01 the sample table (TWA rows x TWS columns) imports as a polar with one curve per wind speed', () => {
    const { polar, points, warnings } = importPolarFromCSV(SAMPLE_POLAR_CSV, { name: 'My boat', sailConfig: 'Main + Genoa' });
    expect(warnings).toEqual([]);
    expect(points).toBe(7 * 8);
    expect(polar.name).toBe('My boat');
    const pd = polar.polarData[0];
    expect(pd.sailConfig).toBe('Main + Genoa');
    expect(pd.curves.map((c) => c.tws)).toEqual([6, 8, 10, 12, 14, 16, 18, 20]);
    expect(pd.windRange).toEqual({ min: 6, max: 20 });
    expect(getSpeedFromPolar(polar, 10, 90)).toBeCloseTo(8.1, 6);
  });

  it('AT-POLCSV-02 the PassagePlannerFinal long format (TWS, Angle, Speed) imports', () => {
    const text = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'sample_catamaran_polar.csv'), 'utf8');
    const { polar } = importPolarFromCSV(text);
    expect(polar.polarData[0].curves.map((c) => [c.tws, c.points.map((p) => [p.twa, p.speed])])).toEqual([
      [5, [[45, 5.5], [90, 6.0]]],
      [10, [[45, 7.2], [90, 8.1]]],
      [15, [[45, 9.0], [90, 9.5]]],
    ]);
  });

  it('AT-POLCSV-03 TWS rows x TWA columns are recognised (header values above 40 are angles)', () => {
    const { polar } = importPolarFromCSV('TWS,45,90,135\n10,7.2,8.6,7.0\n15,8.1,9.4,8.2');
    const curves = polar.polarData[0].curves;
    expect(curves.map((c) => c.tws)).toEqual([10, 15]);
    expect(curves[1].points).toEqual([
      { twa: 45, speed: 8.1 },
      { twa: 90, speed: 9.4 },
      { twa: 135, speed: 8.2 },
    ]);
  });

  it('AT-POLCSV-04 semicolon or tab tables with decimal commas import (European spreadsheets, Expedition)', () => {
    const semi = importPolarFromCSV('TWA;6;8\n45;4,6;5,6\n90;6,0;7,2').polar;
    expect(getSpeedFromPolar(semi, 8, 45)).toBeCloseTo(5.6, 6);
    const tab = importPolarFromCSV('twa/tws\t6\t8\n45\t4.6\t5.6\n90\t6.0\t7.2').polar;
    expect(getSpeedFromPolar(tab, 6, 90)).toBeCloseTo(6.0, 6);
  });

  it("AT-POLCSV-05 the app's own CSV export imports back with the same speeds", async () => {
    const file = await exportPolarToCSV(LAGOON_440_POLAR, 0);
    const { polar } = importPolarFromCSV(writtenFiles.get(file)!);
    const original = LAGOON_440_POLAR.polarData[0];
    for (const curve of original.curves) {
      for (const p of curve.points) {
        expect(getSpeedFromPolar(polar, curve.tws, p.twa)).toBeCloseTo(p.speed, 2);
      }
    }
  });

  it('AT-POLCSV-06 JSON exports import through the same entry point', () => {
    const { polar } = importPolarText(JSON.stringify(LAGOON_440_POLAR));
    expect(polar.polarData).toHaveLength(LAGOON_440_POLAR.polarData.length);
    expect(polar.createdAt).toBeInstanceOf(Date);
  });

  it('AT-POLCSV-07 unusable tables are refused with a clear message; bad cells are reported', () => {
    expect(() => importPolarFromCSV('hello,world\n1,2')).toThrow(PolarCsvError);
    expect(() => importPolarFromCSV('TWA,10\n45,6.0')).toThrow(/two or more angles/);
    const { warnings } = importPolarFromCSV('TWA,10,12\n45,6,7\n90,8,95\nabc,1,2');
    expect(warnings.join(' ')).toMatch(/out of range/);
    expect(warnings.join(' ')).toMatch(/not a number/);
  });
});

describe('G-25: Plan B ports', () => {
  it('AT-PLANB-01 ports are read one per line in any position format; bad lines are reported', () => {
    const { ports, invalid } = parsePlanBPorts(
      "Helsingør; 56.0389, 12.6136; marina\nGothenburg; 57°40.2'N 11°51.0'E\nSkagen, 57.718, 10.594\nNowhere; not a place\n\n"
    );
    expect(ports.map((p) => p.name)).toEqual(['Helsingør', 'Gothenburg', 'Skagen']);
    expect(ports[0].note).toBe('marina');
    expect(ports[1].latitude).toBeCloseTo(57.67, 3);
    expect(ports[1].longitude).toBeCloseTo(11.85, 3);
    expect(invalid).toEqual(['Nowhere; not a place']);
    expect(parsePlanBPorts(formatPlanBPorts(ports)).ports).toEqual(ports.map((p) => ({ ...p, latitude: +p.latitude.toFixed(4), longitude: +p.longitude.toFixed(4) })));
  });

  it('AT-PLANB-02 the nearest port is found with distance and bearing', () => {
    const near = nearestPlanB({ latitude: 56.5, longitude: 12.0 }, EXAMPLE_PLAN_B_PORTS)!;
    expect(near.name).toBe('Helsingør');
    expect(near.distanceNm).toBeGreaterThan(25);
    expect(near.distanceNm).toBeLessThan(35);
    expect(near.bearing).toBeGreaterThan(120);
    expect(near.bearing).toBeLessThan(180);
    expect(describePlanB(near)).toMatch(/^Helsingør: \d+\.\d nm, bearing \d{3}°T$/);
    expect(planBDistances({ latitude: 0, longitude: 0 }, [])).toEqual([]);
  });

  it('AT-PLANB-03 planned waypoints show the nearest Plan B port, and the plan keeps the ports', async () => {
    useForecast(series('2026-06-01T00:00:00Z', 96, () => ({ speed: 14, dir: 90 })));
    const ports = [{ name: 'Bimini', latitude: 25.73, longitude: -79.3 }];
    const route = await planRoute(baseConfig({ planBPorts: ports }));
    expect(route.passagePlan!.planBPorts).toEqual(ports);
    expect(route.waypoints.every((w) => w.nearestPlanB?.name === 'Bimini')).toBe(true);
  });

  it('AT-PLANB-04 serious weather alerts name the nearest Plan B port; minor ones do not', () => {
    const alert = (type: WeatherAlert['type'], severity: WeatherAlert['severity']): WeatherAlert => ({
      id: type,
      timestamp: new Date(),
      type,
      severity,
      location: { latitude: 56.5, longitude: 12 },
      distance: 0,
      message: 'm',
      recommendation: 'Reef early.',
    });
    const out = addPlanBAdvice([alert('storm', 'critical'), alert('high_wind', 'low')], { latitude: 56.5, longitude: 12 }, EXAMPLE_PLAN_B_PORTS);
    expect(out[0].recommendation).toMatch(/^Reef early\. Nearest Plan B port: Helsingør/);
    expect(out[1].recommendation).toBe('Reef early.');
    expect(addPlanBAdvice([alert('storm', 'critical')], { latitude: 0, longitude: 0 }, undefined)[0].recommendation).toBe('Reef early.');
  });
});

describe('G-26: pre-departure checklist', () => {
  it('AT-CHECK-01 the checklist covers the PassagePlannerFinal items and starts with nothing done', () => {
    const items = createChecklist();
    const ids = items.map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(['epirb', 'liferaft', 'lifejackets', 'comms', 'plan-b', 'weather', 'float-plan']));
    const status = checklistStatus(items);
    expect(status.done).toBe(0);
    expect(status.ready).toBe(false);
    expect(status.missingCritical.length).toBeGreaterThanOrEqual(8);
  });

  it('AT-CHECK-02 ticking every critical item makes the passage ready; the warning lists what is open', () => {
    let items = createChecklist();
    expect(checklistWarning(items)).toMatch(/critical pre-departure items not done/);
    for (const i of items.filter((x) => x.critical)) items = toggleChecklistItem(items, i.id);
    expect(checklistStatus(items).ready).toBe(true);
    expect(checklistWarning(items)).toBeNull();
    items = toggleChecklistItem(items, 'epirb');
    expect(checklistWarning(items)).toMatch(/1 critical pre-departure item not done:\n• EPIRB/);
  });

  it('AT-CHECK-03 a saved checklist keeps its ticks and gains items added later', () => {
    const saved = [
      { id: 'epirb', label: 'EPIRB', category: 'safety' as const, critical: true, done: true },
      { id: 'custom', label: 'Dinghy lashed', category: 'boat' as const, critical: false, done: true },
    ];
    const items = checklistFor({ checklist: saved });
    expect(items.find((i) => i.id === 'epirb')!.done).toBe(true);
    expect(items.find((i) => i.id === 'liferaft')!.done).toBe(false);
    expect(items.find((i) => i.id === 'custom')!.done).toBe(true);
  });
});

describe('Onboarding example: Copenhagen → Oslo', () => {
  it('AT-EXAMPLE-01 the example route has 10 waypoints from Copenhagen to Oslo, about 270 nm', () => {
    const route = exampleCopenhagenOsloRoute(new Date('2027-06-01T06:00:00Z'));
    expect(route.waypoints).toHaveLength(10);
    expect(route.waypoints[0].name).toMatch(/Copenhagen/);
    expect(route.waypoints[9].name).toMatch(/Oslo/);
    let nm = 0;
    for (let i = 1; i < route.waypoints.length; i++) nm += calculateDistance(route.waypoints[i - 1].coordinates, route.waypoints[i].coordinates);
    expect(nm).toBeGreaterThan(240);
    expect(nm).toBeLessThan(320);
    expect(route.passagePlan!.notes.join(' ')).toMatch(/not for navigation/);
  });

  it('AT-EXAMPLE-02 every Plan B port is within 60 nm of the example route', () => {
    const route = exampleCopenhagenOsloRoute();
    for (const port of EXAMPLE_PLAN_B_PORTS) {
      const closest = Math.min(...route.waypoints.map((w) => calculateDistance(w.coordinates, port)));
      expect(closest).toBeLessThan(60);
    }
  });

  it('AT-EXAMPLE-03 the example plans end to end with Plan B ports', async () => {
    useForecast(series('2027-06-01T00:00:00Z', 120, () => ({ speed: 15, dir: 240 })));
    const route = await planRoute({
      ...baseConfig(),
      startPoint: { latitude: EXAMPLE_START.latitude, longitude: EXAMPLE_START.longitude },
      destination: { latitude: EXAMPLE_DESTINATION.latitude, longitude: EXAMPLE_DESTINATION.longitude },
      preferredWaypointInterval: 50,
      startDate: new Date('2027-06-01T06:00:00Z'),
      planBPorts: EXAMPLE_PLAN_B_PORTS,
    });
    expect(route.passagePlan!.passageHours).toBeGreaterThan(15);
    expect(route.passagePlan!.passageHours).toBeLessThan(60);
    expect(route.waypoints.every((w) => !!w.nearestPlanB)).toBe(true);
  });
});

describe('G-27: keyless forecast and GRIB download for the route', () => {
  afterEach(() => setOpenMeteoFetch(null));

  it('AT-OMETEO-01 Open-Meteo forecasts are read in knots, UTC, with waves from the marine API', async () => {
    const urls: string[] = [];
    setOpenMeteoFetch(async (url: string) => {
      urls.push(url);
      const t = [1780000000, 1780003600];
      const body = url.includes('marine')
        ? { hourly: { time: t, wave_height: [1.24, 1.5] } }
        : { hourly: { time: t, wind_speed_10m: [12.34, 14], wind_direction_10m: [359.6, 10], wind_gusts_10m: [18, 20] } };
      return { ok: true, status: 200, json: async () => body };
    });
    const { forecasts, error } = await getOpenMeteoForecast({ latitude: 57.5, longitude: 11 }, 48);
    expect(error).toBeUndefined();
    expect(urls[0]).toMatch(/wind_speed_unit=kn/);
    expect(urls[0]).toMatch(/timeformat=unixtime/);
    expect(forecasts[0]).toMatchObject({ windSpeed: 12.3, windDirection: 0, gustSpeed: 18, waveHeight: 1.2 });
    expect(forecasts[0].timestamp.toISOString()).toBe(new Date(1780000000 * 1000).toISOString());
  });

  it('AT-OMETEO-02 a failed wave request keeps the wind forecast; a failed wind request is an error', async () => {
    setOpenMeteoFetch(async (url: string) =>
      url.includes('marine')
        ? { ok: false, status: 500, json: async () => ({ reason: 'down' }) }
        : { ok: true, status: 200, json: async () => ({ hourly: { time: [1780000000], wind_speed_10m: [10], wind_direction_10m: [90] } }) }
    );
    const ok = await getOpenMeteoForecast({ latitude: 0, longitude: 0 });
    expect(ok.forecasts[0]).toMatchObject({ windSpeed: 10, waveHeight: 0, gustSpeed: 10 });
    setOpenMeteoFetch(async () => ({ ok: false, status: 400, json: async () => ({ reason: 'Latitude out of range' }) }));
    expect((await getOpenMeteoForecast({ latitude: 0, longitude: 0 })).error).toBe('Latitude out of range');
  });

  it('AT-GFSDL-01 the GRIB area is the route plus a 200 nm margin, within the server limits', () => {
    const a = routeGribArea([EXAMPLE_START, EXAMPLE_DESTINATION]);
    expect(a.south).toBeCloseTo(55.695 - 200 / 60, 1);
    expect(a.north).toBeCloseTo(59.9085 + 200 / 60, 1);
    expect(a.west).toBeLessThan(10.726 - 200 / 60);
    expect(a.east).toBeGreaterThan(12.605 + 200 / 60);
    const ocean = routeGribArea([{ latitude: -40, longitude: -170 }, { latitude: 30, longitude: 170 }]);
    expect(ocean.north - ocean.south).toBeLessThanOrEqual(40);
    expect(ocean.east - ocean.west).toBeLessThanOrEqual(60);
  });

  it('AT-GFSDL-02 downloading needs an account; the downloaded GRIB becomes the offline source', async () => {
    await clearGrib();
    setSession(null);
    await expect(downloadRouteGrib([EXAMPLE_START, EXAMPLE_DESTINATION])).rejects.toThrow(/Sign in/);

    setSession({ token: 'test-token', userId: 'u1' });
    const bytes = fs.readFileSync(path.join(__dirname, '..', 'fixtures', 'gfs-1p00-kattegat-f006.grib2'));
    let calledUrl = '';
    const result = await downloadRouteGrib([EXAMPLE_START, EXAMPLE_DESTINATION], {
      hours: 72,
      fetchImpl: async (url: string, init: any) => {
        calledUrl = url;
        expect(init.headers.Authorization).toBe('Bearer test-token');
        return {
          ok: true,
          status: 200,
          arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
          json: async () => ({}),
          headers: { get: (h: string) => (h === 'X-GFS-Cycle' ? '2026-12-06T12Z' : null) },
        };
      },
    });
    expect(calledUrl).toMatch(/\/weather\/gfs-grib\?south=[\d.]+&north=[\d.]+&west=[\d.]+&east=[\d.]+&hours=72&res=0p(25|50)&vars=wind[\w,]*$/); // v3.1: NOAA filter resolution and variables
    expect(result.cycle).toBe('2026-12-06T12Z');
    expect(getGribSummary()).toMatchObject({ origin: 'noaa-gfs', name: 'NOAA GFS 0.25° 2026-12-06T12Z' });
    setSession(null);
    await clearGrib();
  });

  it('AT-GFSDL-03 a server refusal is reported with its message', async () => {
    setSession({ token: 'test-token', userId: 'u1' });
    await expect(
      downloadRouteGrib([EXAMPLE_START], {
        fetchImpl: async () => ({ ok: false, status: 502, arrayBuffer: async () => new ArrayBuffer(0), json: async () => ({ error: 'NOAA GFS data is not available right now' }) }),
      })
    ).rejects.toThrow(/not available/);
    setSession(null);
  });
});

describe('Passage plan and checklist sync with the route', () => {
  it('AT-SYNC-11 the passage plan, Plan B ports and checklist go to the server and come back with dates', () => {
    const route = exampleCopenhagenOsloRoute(new Date('2027-06-01T06:00:00Z'));
    route.checklist = toggleChecklistItem(createChecklist(), 'epirb');
    const server = toServerRoute(route) as any;
    expect(server.passagePlan.planBPorts).toHaveLength(4);
    expect(server.checklist.find((i: any) => i.id === 'epirb').done).toBe(true);
    const back = fromServerRoute({
      ...JSON.parse(JSON.stringify(server)),
      _id: 'abc',
      createdAt: '2027-01-01T00:00:00Z',
      updatedAt: '2027-01-01T00:00:00Z',
    });
    expect(back.passagePlan!.departure).toBeInstanceOf(Date);
    expect(back.passagePlan!.planBPorts.map((p) => p.name)).toEqual(EXAMPLE_PLAN_B_PORTS.map((p) => p.name));
    expect(back.checklist!.find((i) => i.id === 'epirb')!.done).toBe(true);
  });

  it('AT-COORD-20 positions are parsed offline (no geocoding) for Plan B ports', () => {
    expect(parseCoordinates('56.0389, 12.6136')).toEqual({ latitude: 56.0389, longitude: 12.6136 });
    expect(parseCoordinates("57°40.2'N 11°51.0'E")!.latitude).toBeCloseTo(57.67, 3);
    expect(parseCoordinates('Gothenburg')).toBeNull();
  });
});
