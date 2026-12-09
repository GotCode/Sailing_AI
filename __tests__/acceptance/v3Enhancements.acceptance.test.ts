/**
 * Feature: v3.0 enhancements (Enhancements.md "Enhancements for v3.0").
 *
 * Logic behind the new UI: status bar error reporting (#6), detailed GRIB download errors (#7),
 * recommended Arrive by / departure (#4), Passage tab checklist store (#2A), the catamaran sail
 * view on the Polar tab (#10) and Monitor Agent Auto Logging (#11).
 */
import { EXAMPLE_DESTINATION, EXAMPLE_START } from '../../src/data/exampleRoutes';
import {
  clearErrors,
  errorMessage,
  getErrors,
  getLatestStatus,
  MAX_KEPT_ERRORS,
  reportError,
  reportStatus,
  resetStatusBus,
  subscribeStatus,
  classifyAlertTitle,
  installAlertReporting,
} from '../../src/services/statusBus';
import {
  DEFAULT_ARRIVAL_HOUR_UTC,
  formatUtcDateTime,
  parseUtcDate,
  recommendArrival,
} from '../../src/utils/arrivalRecommendation';
import {
  classifyGribFailure,
  explainGribFailure,
  formatGribFailure,
  GribDownloadError,
  saildocsRequest,
} from '../../src/utils/gribDownloadErrors';
import { downloadRouteGrib } from '../../src/services/gfsGribDownload';
import { setSession } from '../../src/services/session';
import {
  getChecklist,
  loadChecklist,
  resetChecklistStore,
  setChecklist,
  subscribeChecklist,
  toggleChecklist,
} from '../../src/services/checklistStore';
import { createChecklist } from '../../src/utils/preDepartureChecklist';
import {
  buildCatamaran,
  cameraPosition,
  describeSails,
  matchPreset,
  PORT_AFT_HIGH,
  projectFaces,
  REEF_HOIST,
  SAIL_PRESETS,
} from '../../src/utils/catamaranView';
import { recommendSailConfiguration } from '../../src/utils/sailingCalculations';
import { SailingMode } from '../../src/types/sailing';
import {
  apparentWind,
  buildLogEntry,
  formatLogLine,
  isPassageComplete,
  LOG_HEADER,
  logFileName,
  msUntilNextEntry,
  parseLogText,
  recentEntries,
  safePassageName,
} from '../../src/utils/passageLog';
import { LogStorage, LoggerSensors, PassageLogger } from '../../src/services/passageLogger';

describe('#6 Status bar reports all errors', () => {
  beforeEach(() => resetStatusBus());

  it('AT-V3-STATUS-01 the latest message and every error are kept and sent to the status bar', () => {
    const seen: string[] = [];
    const unsubscribe = subscribeStatus((latest) => latest && seen.push(`${latest.level}:${latest.message}`));
    reportStatus('info', 'Planner', 'Planning route...');
    reportError('GRIB download', new Error('Server down'));
    reportError('Weather', 'Open-Meteo timed out');
    expect(getLatestStatus()).toMatchObject({ level: 'error', source: 'Weather', message: 'Open-Meteo timed out' });
    expect(getErrors().map((e) => e.message)).toEqual(['Open-Meteo timed out', 'Server down']);
    expect(seen).toEqual(['info:Planning route...', 'error:Server down', 'error:Open-Meteo timed out']);
    unsubscribe();
  });

  it('AT-V3-STATUS-02 the error list is bounded and can be cleared', () => {
    for (let i = 0; i < MAX_KEPT_ERRORS + 10; i++) reportError('Test', `error ${i}`);
    expect(getErrors()).toHaveLength(MAX_KEPT_ERRORS);
    expect(getErrors()[0].message).toBe(`error ${MAX_KEPT_ERRORS + 9}`);
    clearErrors();
    expect(getErrors()).toHaveLength(0);
    expect(getLatestStatus()).toBeNull();
  });

  it('AT-V3-STATUS-04 alert dialogs are also shown in the status bar (Web shows no alerts)', () => {
    expect(classifyAlertTitle('GRIB download failed')).toBe('error');
    expect(classifyAlertTitle('Invalid Start')).toBe('error');
    expect(classifyAlertTitle('Storm Detected')).toBe('warning');
    expect(classifyAlertTitle('Route Exported')).toBe('info');
    const shown: string[] = [];
    const api = { alert: (t: string) => void shown.push(t) };
    installAlertReporting(api);
    (api.alert as any)('Route Planning Failed', 'No forecast for the route\nTry again');
    expect(shown).toEqual(['Route Planning Failed']);
    expect(getErrors()[0]).toMatchObject({ source: 'Route Planning Failed', message: 'No forecast for the route', detail: 'No forecast for the route\nTry again' });
    expect(classifyAlertTitle('GRIB download needs a Sailing AI account')).toBe('error');
  });

  it('AT-V3-STATUS-03 any thrown value has a readable message', () => {
    expect(errorMessage(new Error('boom'))).toBe('boom');
    expect(errorMessage('text')).toBe('text');
    expect(errorMessage({ message: 'obj' })).toBe('obj');
    expect(errorMessage({ code: 5 })).toBe('{"code":5}');
  });
});

describe('#7 Download GRIB for route explains errors in detail', () => {
  afterEach(() => setSession(null));

  it('AT-V3-GRIB-01 HTTP statuses and network failures are classified', () => {
    expect(classifyGribFailure({ status: 400 })).toBe('bad-request');
    expect(classifyGribFailure({ status: 401 })).toBe('auth');
    expect(classifyGribFailure({ status: 404 })).toBe('not-found');
    expect(classifyGribFailure({ status: 429 })).toBe('rate-limited');
    expect(classifyGribFailure({ status: 502 })).toBe('noaa-unavailable');
    expect(classifyGribFailure({ status: 500 })).toBe('server-error');
    expect(classifyGribFailure({ cause: new TypeError('Failed to fetch') })).toBe('network');
    expect(classifyGribFailure({ cause: new Error('Network request failed') })).toBe('network');
  });

  it('AT-V3-GRIB-02 each explanation says what happened, why, what to do and the technical details', () => {
    const area = { south: 52.3, north: 63.2, west: 4.1, east: 18.9 };
    const e = explainGribFailure({ status: 502, serverMessage: 'NOAA GFS data is not available right now', apiUrl: 'https://sail.example/api', area, hours: 120 });
    expect(e.title).toMatch(/NOAA/);
    expect(e.why).toMatch(/every 6 hours/);
    expect(e.fix.join(' ')).toMatch(/saildocs/i);
    const text = formatGribFailure(e);
    expect(text).toMatch(/Why:/);
    expect(text).toMatch(/What to do:/);
    expect(text).toMatch(/HTTP status: 502/);
    expect(text).toMatch(/Server: https:\/\/sail\.example\/api/);
    expect(text).toMatch(/52\.30° to 63\.20° lat/);
    expect(text).toMatch(/Server said: NOAA GFS data is not available/);
  });

  it('AT-V3-GRIB-03 the Saildocs alternative is for the same area', () => {
    expect(saildocsRequest({ south: 52.3, north: 63.2, west: -4.1, east: 18.9 }, 120)).toBe(
      'send gfs:63N,52N,4W,19E|1,1|0,3..120|WIND,GUST,PRMSL,HTSGW'
    );
  });

  it('AT-V3-GRIB-04 download failures throw a GribDownloadError with the explanation', async () => {
    setSession(null);
    const notSignedIn = await downloadRouteGrib([EXAMPLE_START, EXAMPLE_DESTINATION]).catch((e) => e);
    expect(notSignedIn).toBeInstanceOf(GribDownloadError);
    expect(notSignedIn.explanation.kind).toBe('not-signed-in');

    setSession({ token: 'test-token', userId: 'u1' });
    const offline = await downloadRouteGrib([EXAMPLE_START, EXAMPLE_DESTINATION], {
      fetchImpl: async () => {
        throw new TypeError('Failed to fetch');
      },
    }).catch((e) => e);
    expect(offline.explanation.kind).toBe('network');
    expect(formatGribFailure(offline.explanation)).toMatch(/internet connection/);

    const limited = await downloadRouteGrib([EXAMPLE_START, EXAMPLE_DESTINATION], {
      fetchImpl: async () => ({ ok: false, status: 429, arrayBuffer: async () => new ArrayBuffer(0), json: async () => ({ error: 'Too many GRIB downloads.' }) }),
    }).catch((e) => e);
    expect(limited.explanation.kind).toBe('rate-limited');

    const empty = await downloadRouteGrib([EXAMPLE_START, EXAMPLE_DESTINATION], {
      fetchImpl: async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(0), json: async () => ({}) }),
    }).catch((e) => e);
    expect(empty.explanation.kind).toBe('empty');

    const html = new TextEncoder().encode('<html>Marina Wi-Fi login</html>');
    const portal = await downloadRouteGrib([EXAMPLE_START, EXAMPLE_DESTINATION], {
      fetchImpl: async () => ({ ok: true, status: 200, arrayBuffer: async () => html.buffer, json: async () => ({}) }),
    }).catch((e) => e);
    expect(portal.explanation.kind).toBe('invalid-grib');
  });
});

describe('#4 Recommended Arrive by (07:00 UTC) and departure', () => {
  it('AT-V3-ARR-01 arrive at 07:00 UTC after the maximum number of days the passage needs', () => {
    // Copenhagen -> Oslo is about 260 nm: at 5 kts + 20% buffer ~ 62 h -> 3 days
    const r = recommendArrival({ start: EXAMPLE_START, destination: EXAMPLE_DESTINATION, departureDate: '2026-12-10' })!;
    expect(r).not.toBeNull();
    expect(r.maxDays).toBe(Math.ceil(r.passageHours / 24));
    expect(r.arriveBy.getUTCHours()).toBe(DEFAULT_ARRIVAL_HOUR_UTC);
    expect(r.arriveBy.getUTCMinutes()).toBe(0);
    expect(r.arriveByText).toBe(`2026-12-${10 + r.maxDays} 07:00`);
    // Departure worked back from the arrival, never before the departure day
    expect(r.arriveBy.getTime() - r.departure.getTime()).toBeCloseTo(r.passageHours * 3600000, -3);
    expect(r.departure.getTime()).toBeGreaterThanOrEqual(Date.UTC(2026, 11, 10));
  });

  it('AT-V3-ARR-02 a short hop arrives the next morning', () => {
    const r = recommendArrival({
      start: { latitude: 55.69, longitude: 12.6 },
      destination: { latitude: 56.04, longitude: 12.61 },
      departureDate: '2026-06-01',
    })!;
    expect(r.maxDays).toBe(1);
    expect(r.arriveByText).toBe('2026-06-02 07:00');
  });

  it('AT-V3-ARR-03 a longer buffer or slower speed allows more days', () => {
    const fast = recommendArrival({ start: EXAMPLE_START, destination: EXAMPLE_DESTINATION, departureDate: '2026-12-10', planningSpeedKts: 8, bufferPct: 0 })!;
    const slow = recommendArrival({ start: EXAMPLE_START, destination: EXAMPLE_DESTINATION, departureDate: '2026-12-10', planningSpeedKts: 4, bufferPct: 50 })!;
    expect(slow.maxDays).toBeGreaterThan(fast.maxDays);
  });

  it('AT-V3-ARR-04 nothing is recommended without valid points and date', () => {
    expect(recommendArrival({ start: { latitude: 0, longitude: 0 }, destination: EXAMPLE_DESTINATION, departureDate: '2026-12-10' })).toBeNull();
    expect(recommendArrival({ start: EXAMPLE_START, destination: EXAMPLE_DESTINATION, departureDate: '2026-02-30' })).toBeNull();
    expect(parseUtcDate('2026-12-10')?.toISOString()).toBe('2026-12-10T00:00:00.000Z');
    expect(formatUtcDateTime(new Date(Date.UTC(2026, 0, 2, 7, 5)))).toBe('2026-01-02 07:05');
  });
});

describe('#2A Passage tab: pre-departure checklist shared with the Sailing tab', () => {
  beforeEach(() => resetChecklistStore());

  it('AT-V3-CHK-01 ticking in one tab is seen by the other and kept on the device', async () => {
    const seenBySailingTab: number[] = [];
    subscribeChecklist((items) => seenBySailingTab.push(items.filter((i) => i.done).length));
    const first = getChecklist()[0].id;
    toggleChecklist(first);
    expect(seenBySailingTab[seenBySailingTab.length - 1]).toBe(1);

    // After a restart the ticks come back from storage
    resetChecklistStore();
    const restored = await loadChecklist();
    expect(restored.find((i) => i.id === first)?.done).toBe(true);
  });

  it('AT-V3-CHK-02 loading a route replaces the checklist', () => {
    const fresh = createChecklist().map((i) => ({ ...i, done: true }));
    setChecklist(fresh);
    expect(getChecklist().every((i) => i.done)).toBe(true);
  });
});

describe('#10 Polar tab: Lagoon 440 with its sails from the port quarter, high angle', () => {
  it('AT-V3-CAT-01 every polar sail configuration has a preset with the right sails', () => {
    expect(SAIL_PRESETS.length).toBeGreaterThanOrEqual(8);
    for (const p of SAIL_PRESETS) {
      const kinds = new Set(buildCatamaran(p.config).map((f) => f.kind));
      expect(kinds.has('hull')).toBe(true);
      expect(kinds.has('mast')).toBe(true);
      expect(kinds.has('mainsail')).toBe(!!p.config.mainSail);
      expect(kinds.has('headsail')).toBe(!!p.config.jib);
      expect(kinds.has('codeZero')).toBe(!!p.config.codeZero);
      expect(kinds.has('gennaker')).toBe(!!p.config.asymmetrical);
      expect(kinds.has('spinnaker')).toBe(!!p.config.spinnaker);
      expect(kinds.has('stormJib')).toBe(!!p.config.stormJib);
    }
  });

  it('AT-V3-CAT-02 reefing lowers the head of the mainsail', () => {
    const headHeight = (reefLevel: number) => {
      const main = buildCatamaran({ ...SAIL_PRESETS[0].config, reefLevel }).find((f) => f.kind === 'mainsail')!;
      return Math.max(...main.points.map((p) => p[2]));
    };
    expect(headHeight(1)).toBeLessThan(headHeight(0));
    expect(headHeight(2)).toBeLessThan(headHeight(1));
    expect(headHeight(3)).toBeLessThan(headHeight(2));
    expect(REEF_HOIST[0]).toBe(1);
  });

  it('AT-V3-CAT-03 the camera is aft, to port and above the boat; the drawing fits the box', () => {
    const [x, y, z] = cameraPosition(PORT_AFT_HIGH);
    expect(x).toBeLessThan(0); // aft
    expect(y).toBeLessThan(0); // port
    expect(z).toBeGreaterThan(15); // high angle
    const faces = projectFaces(buildCatamaran(SAIL_PRESETS[0].config), PORT_AFT_HIGH, 320, 300);
    for (const f of faces.filter((f) => f.kind !== 'water')) {
      for (const [px, py] of f.points) {
        expect(px).toBeGreaterThanOrEqual(-0.5);
        expect(px).toBeLessThanOrEqual(320.5);
        expect(py).toBeGreaterThanOrEqual(-0.5);
        expect(py).toBeLessThanOrEqual(300.5);
      }
    }
    // Seen from port aft, the bow is to the right of the stern and higher on screen (further away)
    const hull = buildCatamaran(SAIL_PRESETS[0].config);
    const projected = projectFaces(hull, PORT_AFT_HIGH, 320, 300);
    const mast = projected.find((f) => f.kind === 'mast')!;
    expect(mast.points[1][1]).toBeLessThan(mast.points[0][1]); // mast top above its foot
  });

  it('AT-V3-CAT-04 the recommended configuration is described and matched to a preset', () => {
    const rec = recommendSailConfiguration(12, 60, SailingMode.SPEED);
    expect(describeSails(rec.configuration)).not.toBe('bare poles');
    expect(matchPreset(SAIL_PRESETS[4].config)?.id).toBe('reef1');
  });
});

describe('#11 Monitor Agent: Auto Logging', () => {
  it('AT-V3-LOG-01 apparent wind: head to wind adds boat speed, dead downwind subtracts it', () => {
    expect(apparentWind(10, 0, 5).awsKts).toBeCloseTo(15);
    expect(apparentWind(10, 180, 5).awsKts).toBeCloseTo(5);
    const beam = apparentWind(10, 90, 6);
    expect(beam.awsKts).toBeCloseTo(Math.sqrt(136));
    expect(beam.awaDeg).toBeLessThan(90); // apparent wind moves forward
    expect(apparentWind(10, -90, 6).awaDeg).toBeLessThan(0); // port side stays negative
  });

  it('AT-V3-LOG-02 an entry records time, GPS, wind, speed, depth, heading, VMG, AWS and AWA', () => {
    const e = buildLogEntry({
      time: new Date('2026-12-10T08:00:00Z'),
      position: EXAMPLE_START,
      sogKts: 6.2,
      headingDeg: 0,
      depthM: 18.4,
      wind: { speedKts: 14, directionDeg: 270, source: 'forecast:grib' },
      destination: EXAMPLE_DESTINATION,
    });
    expect(e).toMatchObject({ time: '2026-12-10T08:00:00.000Z', sogKts: 6.2, depthM: 18.4, headingDeg: 0, twsKts: 14, twdDeg: 270, windSource: 'forecast:grib' });
    expect(e.awaDeg).toBeLessThan(0); // wind from the west on a northerly heading: port side
    expect(e.awsKts).toBeGreaterThan(14);
    expect(e.vmgKts).not.toBeNull();
    expect(e.vmgKts!).toBeLessThanOrEqual(6.2);
    expect(e.dtgNm).toBeGreaterThan(200);
  });

  it('AT-V3-LOG-03 the file is <passage>-<date>.log with a header, and reads back', () => {
    expect(logFileName('Copenhagen → Oslo', new Date('2026-12-10T08:00:00Z'))).toBe('Copenhagen-Oslo-2026-12-10.log');
    expect(safePassageName('  ')).toBe('passage');
    const e = buildLogEntry({ time: new Date('2026-12-10T08:00:00Z'), position: EXAMPLE_START, sogKts: 5, headingDeg: 10 });
    const text = `${LOG_HEADER}\n${formatLogLine(e)}\n`;
    expect(LOG_HEADER.split(',')).toEqual(expect.arrayContaining(['time_utc', 'latitude', 'longitude', 'tws_kts', 'sog_kts', 'depth_m', 'heading_deg', 'vmg_kts', 'aws_kts', 'awa_deg']));
    const back = parseLogText(text);
    expect(back).toHaveLength(1);
    expect(back[0]).toMatchObject({ latitude: e.latitude, longitude: e.longitude, sogKts: 5, depthM: null, twsKts: null });
  });

  it('AT-V3-LOG-04 the table shows the last 5 entries, newest first', () => {
    const entries = Array.from({ length: 8 }, (_, h) =>
      buildLogEntry({ time: new Date(Date.UTC(2026, 11, 10, h)), position: EXAMPLE_START })
    );
    const recent = recentEntries(entries, 5);
    expect(recent).toHaveLength(5);
    expect(recent[0].time).toBe('2026-12-10T07:00:00.000Z');
    expect(recent[4].time).toBe('2026-12-10T03:00:00.000Z');
  });

  it('AT-V3-LOG-05 hourly schedule and passage completion', () => {
    const last = new Date('2026-12-10T08:00:00Z');
    expect(msUntilNextEntry(null, last)).toBe(0);
    expect(msUntilNextEntry(last, new Date('2026-12-10T08:15:00Z'))).toBe(45 * 60000);
    expect(msUntilNextEntry(last, new Date('2026-12-10T10:00:00Z'))).toBe(0);
    expect(isPassageComplete(EXAMPLE_DESTINATION, EXAMPLE_DESTINATION)).toBe(true);
    expect(isPassageComplete(EXAMPLE_START, EXAMPLE_DESTINATION)).toBe(false);
  });

  it('AT-V3-LOG-06 the logger writes the device file every interval and stops on arrival', async () => {
    jest.useFakeTimers();
    const files = new Map<string, string>();
    const storage: LogStorage = {
      read: async (n) => files.get(n) ?? null,
      write: async (n, t) => {
        files.set(n, t);
      },
      location: (n) => `/docs/${n}`,
    };
    let now = new Date('2026-12-10T08:00:00Z');
    let position = { ...EXAMPLE_START };
    const sensors: LoggerSensors = {
      getFix: async () => ({ position, sogKts: 6, headingDeg: 350 }),
      getWind: async () => ({ speedKts: 12, directionDeg: 240, source: 'forecast:grib' }),
      getDepth: async () => 25,
    };
    const logger = new PassageLogger(storage, sensors, () => now);
    const table: number[] = [];
    logger.subscribe((_s, recent) => table.push(recent.length));

    await logger.start('Copenhagen → Oslo', EXAMPLE_DESTINATION, 60);
    const file = 'Copenhagen-Oslo-2026-12-10.log';
    expect(files.get(file)!.split('\n')[0]).toBe(LOG_HEADER);
    expect(parseLogText(files.get(file)!)).toHaveLength(1);

    // One hour later, the next entry
    now = new Date('2026-12-10T09:00:00Z');
    await jest.advanceTimersByTimeAsync(60 * 60000);
    expect(parseLogText(files.get(file)!)).toHaveLength(2);

    // Arrived: logging stops by itself
    position = { ...EXAMPLE_DESTINATION };
    now = new Date('2026-12-10T10:00:00Z');
    await jest.advanceTimersByTimeAsync(60 * 60000);
    expect(parseLogText(files.get(file)!)).toHaveLength(3);
    expect(logger.getState()).toMatchObject({ running: false, entriesWritten: 3 });
    expect(logger.getState()!.completedAt).toBe('2026-12-10T10:00:00.000Z');

    now = new Date('2026-12-10T12:00:00Z');
    await jest.advanceTimersByTimeAsync(2 * 60 * 60000);
    expect(parseLogText(files.get(file)!)).toHaveLength(3);
    expect(table[table.length - 1]).toBe(3);
    expect(logger.fileLocation()).toBe(`/docs/${file}`);
    jest.useRealTimers();
  });

  it('AT-V3-LOG-07 a GPS failure is reported and logging keeps going', async () => {
    resetStatusBus();
    const files = new Map<string, string>();
    const storage: LogStorage = { read: async (n) => files.get(n) ?? null, write: async (n, t) => void files.set(n, t), location: (n) => n };
    const logger = new PassageLogger(storage, {
      getFix: async () => {
        throw new Error('No GPS signal');
      },
      getWind: async () => null,
      getDepth: async () => null,
    });
    await logger.start('Test', EXAMPLE_DESTINATION, 60);
    expect(getErrors()[0]).toMatchObject({ source: 'Passage Auto Logging', message: 'No GPS signal' });
    expect(logger.getState()!.running).toBe(true);
    await logger.stop();
  });
});

import { loadPassageSettings, normalizePassageSettings, savePassageSettings } from '../../src/services/passageSettings';
import { circleDateLabel, routeWeatherTimeline } from '../../src/utils/routeWeatherTimeline';

describe('#5 Buffer time in Settings → Passage settings', () => {
  it('AT-V3-SET-01 settings are clamped, saved on the device and read back', async () => {
    expect(normalizePassageSettings({ bufferPct: 250, planningSpeedKts: -3, arrivalHourUtc: 30 })).toEqual({ bufferPct: 100, planningSpeedKts: 1, arrivalHourUtc: 23, engineThresholdKts: 3 });
    expect(normalizePassageSettings({ bufferPct: 'abc' as any })).toMatchObject({ bufferPct: 20, planningSpeedKts: 5, arrivalHourUtc: 7 });
    await savePassageSettings({ bufferPct: 35, planningSpeedKts: 6, arrivalHourUtc: 8 });
    expect(await loadPassageSettings()).toEqual({ bufferPct: 35, planningSpeedKts: 6, arrivalHourUtc: 8, engineThresholdKts: 3 });
  });
});

describe('#9 The Forecasted Weather Along The Route: date inside each circle', () => {
  const t0 = new Date('2026-12-10T06:00:00Z');
  const series = (base: number) =>
    Array.from({ length: 49 }, (_, h) => ({
      timestamp: new Date(t0.getTime() + h * 3600000),
      windSpeed: base + h / 4,
      windDirection: 270,
      direction: 270,
      gustSpeed: base + 5,
      waveHeight: 1,
    }));
  const corridor: any = {
    startPoint: EXAMPLE_START,
    endPoint: EXAMPLE_DESTINATION,
    weatherPoints: [0, 60, 120].map((d) => ({ coordinates: EXAMPLE_START, forecast: series(8)[0], distance: d, series: series(8) })),
    averageWindSpeed: 10,
    maxWindSpeed: 12,
    averageWaveHeight: 1,
    maxWaveHeight: 1,
  };

  it('AT-V3-WX-01 each point gets the time the boat is there and the forecast for that time', () => {
    const tl = routeWeatherTimeline(corridor, t0, 5);
    expect(tl.map((p) => p.time.toISOString())).toEqual(['2026-12-10T06:00:00.000Z', '2026-12-10T18:00:00.000Z', '2026-12-11T06:00:00.000Z']);
    expect(tl[2].forecast.windSpeed).toBeCloseTo(8 + 24 / 4);
    expect(circleDateLabel(tl[2].time)).toEqual({ day: '11', month: 'Dec', hour: '06Z' });
  });

  it('AT-V3-WX-02 with a planned route the waypoint ETAs are used', () => {
    const waypoints: any[] = [
      { distanceFromStart: 0, estimatedArrival: new Date('2026-12-10T10:00:00Z') },
      { distanceFromStart: 120, estimatedArrival: new Date('2026-12-11T10:00:00Z') },
    ];
    const tl = routeWeatherTimeline(corridor, t0, 5, waypoints);
    expect(tl[1].time.toISOString()).toBe('2026-12-10T22:00:00.000Z');
  });
});

import * as fsNode from 'fs';
import * as pathNode from 'path';
import AsyncStorageMock from '@react-native-async-storage/async-storage';
import { LEGACY_ENGINE_THRESHOLD_STORAGE, PASSAGE_SETTINGS_STORAGE } from '../../src/services/passageSettings';

describe('Wind threshold to run the engine in Settings → Passage settings', () => {
  it('AT-V3-SET-02 a threshold saved on the Polar tab before v3.0 is kept', async () => {
    await AsyncStorageMock.removeItem(PASSAGE_SETTINGS_STORAGE);
    await AsyncStorageMock.setItem(LEGACY_ENGINE_THRESHOLD_STORAGE, '5');
    expect((await loadPassageSettings()).engineThresholdKts).toBe(5);
  });

  it('AT-V3-SET-03 the threshold is clamped to 0–20 kts and saved where the planner reads it', async () => {
    expect(normalizePassageSettings({ engineThresholdKts: 40 }).engineThresholdKts).toBe(20);
    expect(normalizePassageSettings({}).engineThresholdKts).toBe(3);
    await savePassageSettings({ engineThresholdKts: 4 });
    expect((await loadPassageSettings()).engineThresholdKts).toBe(4);
    expect(await AsyncStorageMock.getItem(LEGACY_ENGINE_THRESHOLD_STORAGE)).toBe('4');
  });
});

describe('About: version and copyright', () => {
  const root = pathNode.join(__dirname, '..', '..');
  const read = (p: string) => fsNode.readFileSync(pathNode.join(root, p), 'utf8');

  it('AT-V3-ABOUT-01 the version is 3.1.3 and matches everywhere it is kept', () => {
    const version = JSON.parse(read('app.json')).expo.version;
    expect(version).toBe('3.1.3');
    for (const p of ['package.json', 'backend/package.json']) expect(JSON.parse(read(p)).version).toBe(version);
    for (const p of ['package-lock.json', 'backend/package-lock.json']) {
      const lock = JSON.parse(read(p));
      expect(lock.version).toBe(version);
      expect(lock.packages[''].version).toBe(version);
    }
    for (const p of ['DEPLOYMENT.md', 'backend/azure-deploy.md']) expect(read(p)).toContain(`**Version:** ${version}`);
  });

  it('AT-V3-ABOUT-02 About shows the copyright', () => {
    expect(read('src/screens/SettingsScreen.tsx')).toContain('{COPYRIGHT_TEXT}');
    expect(read('src/data/disclaimer.ts')).toContain('(C) 2025,2026 copyrights, created by Code4Food for those who love sailing, Enjoyed!');
  });
});

// ---------------------------------------------------------------------------------------------
// Safety disclaimer: accepted once on first launch, shown in About and under the plan
// ---------------------------------------------------------------------------------------------
import {
  DISCLAIMER_PLAN_NOTE,
  DISCLAIMER_SECTIONS,
  DISCLAIMER_SHORT,
  DISCLAIMER_TITLE,
  DISCLAIMER_VERSION,
} from '../../src/data/disclaimer';
import {
  acceptDisclaimer,
  DISCLAIMER_STORAGE,
  getDisclaimerAcceptance,
  isDisclaimerAccepted,
} from '../../src/services/disclaimerStore';

describe('Safety disclaimer', () => {
  const fsD = require('fs');
  const pathD = require('path');
  const readD = (p: string) => fsD.readFileSync(pathD.join(__dirname, '..', '..', p), 'utf8');

  beforeEach(async () => {
    await AsyncStorageMock.removeItem(DISCLAIMER_STORAGE);
  });

  it('AT-V3-DISC-01 covers navigation, weather, AI, sensors, safety equipment and responsibility', () => {
    expect(DISCLAIMER_TITLE).toMatch(/not for navigation/i);
    expect(DISCLAIMER_SHORT).toMatch(/skipper is always responsible/i);
    expect(DISCLAIMER_SECTIONS.map((s) => s.title)).toEqual([
      'Navigation',
      'Weather',
      'AI recommendations',
      'Sensors and data',
      'Not a safety device',
      'Responsibility',
    ]);
    const all = DISCLAIMER_SECTIONS.map((s) => s.text).join(' ');
    for (const term of ['official charts', 'COLREGs', 'GRIB', 'EPIRB', 'as is']) expect(all).toContain(term);
  });

  it('AT-V3-DISC-02 not accepted on a new device; accepted after "I understand", kept on the device', async () => {
    expect(await isDisclaimerAccepted()).toBe(false);
    const a = await acceptDisclaimer(new Date('2026-12-08T10:00:00Z'));
    expect(a).toEqual({ version: DISCLAIMER_VERSION, acceptedAt: '2026-12-08T10:00:00.000Z' });
    expect(await isDisclaimerAccepted()).toBe(true);
    expect(await getDisclaimerAcceptance()).toEqual(a);
  });

  it('AT-V3-DISC-03 asked again when the wording changes (older version) or the saved value is damaged', async () => {
    await AsyncStorageMock.setItem(DISCLAIMER_STORAGE, JSON.stringify({ version: DISCLAIMER_VERSION - 1, acceptedAt: '2026-01-01T00:00:00Z' }));
    expect(await isDisclaimerAccepted()).toBe(false);
    await AsyncStorageMock.setItem(DISCLAIMER_STORAGE, 'not json');
    expect(await isDisclaimerAccepted()).toBe(false);
  });

  it('AT-V3-DISC-04 the app opens only after acceptance; About and the plan show it', () => {
    const app = readD('App.tsx');
    expect(app).toContain('isDisclaimerAccepted()');
    expect(app).toMatch(/if \(!disclaimerAccepted\) return <DisclaimerScreen/);
    // The disclaimer comes before sign-in
    expect(app.indexOf('<DisclaimerScreen')).toBeLessThan(app.indexOf('<AuthNavigator'));
    expect(readD('src/screens/SettingsScreen.tsx')).toContain('<DisclaimerSummary />');
    expect(readD('src/screens/SailingScreenEnhanced.tsx')).toContain('{DISCLAIMER_PLAN_NOTE}');
    expect(DISCLAIMER_PLAN_NOTE).toMatch(/official charts and forecasts/);
  });
});
