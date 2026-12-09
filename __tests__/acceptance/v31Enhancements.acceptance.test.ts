/**
 * Acceptance tests for v3.1.0 (items 1-12 of the v3.1 request).
 */
import fs from 'fs';
import path from 'path';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { clampStep } from '../../src/utils/numberStep';
import { DEFAULT_SEA_ROOM_NM, SEA_ROOM_MAX_NM, SEA_ROOM_MIN_NM } from '../../src/utils/sailingCalculations';
import { COPYRIGHT_TEXT } from '../../src/data/disclaimer';
import { finalDaylightWarning } from '../../src/services/routePlanningService';
import { getWeatherMode, loadWeatherMode, resetWeatherModeForTests, setWeatherMode } from '../../src/services/weatherMode';
import { buttonTip } from '../../src/data/buttonTips';
import {
  DEFAULT_STORM_CHECK_HOURS,
  HURRICANE_CHECK_HOURS,
  inNwsCoverage,
  nextStormCheckHours,
  nwsPointUrl,
  sampleRoutePoints,
  stormAlertsFromResponses,
} from '../../src/utils/nwsAlerts';
import {
  chooseResolution,
  DEFAULT_GRIB_MAX_BYTES,
  gribHoursForPassage,
  manualGribFilterSteps,
  NOAA_GRIBFILTER_PAGE,
  planNoaaGrib,
} from '../../src/utils/noaaGribFilter';
import { compareRoutes, forecastLabel } from '../../src/utils/routeComparison';
import { addPlannedPassage, listPlannedPassages, MAX_PLANNED_PASSAGES, resetPlannedPassagesForTests } from '../../src/services/plannedPassages';
import { formatOperationLine, OperationLog, OPERATION_LOG_FILE, trimLog } from '../../src/services/operationLog';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '../..', p), 'utf8');
const H = 3600000;

describe('v3.1 #1 Passage Planning and Default Sea Room', () => {
  it('AT-V31-01 Default Sea Room is a stepper box, default 10 nm, 1-500', () => {
    expect(DEFAULT_SEA_ROOM_NM).toBe(10);
    expect(clampStep(0, SEA_ROOM_MIN_NM, SEA_ROOM_MAX_NM)).toBe(1);
    expect(clampStep(900, SEA_ROOM_MIN_NM, SEA_ROOM_MAX_NM)).toBe(500);
    expect(clampStep(NaN, SEA_ROOM_MIN_NM, SEA_ROOM_MAX_NM, 1, 10)).toBe(10);
    expect(read('src/screens/SettingsScreen.tsx')).toContain('testID="sea-room-stepper"');
  });
  it('AT-V31-02 "Route Planning" is now "Passage Planning"', () => {
    const s = read('src/screens/SailingScreenEnhanced.tsx');
    expect(s).toContain('Passage Planning');
    expect(s).not.toMatch(/>\s*Route Planning\s*</);
  });
});

describe('v3.1 #2 copyright', () => {
  it('AT-V31-03 About shows the centred copyright', () => {
    expect(COPYRIGHT_TEXT).toBe('(C) 2025,2026 copyrights, created by Code4Food for those who love sailing, Enjoyed!');
    const s = read('src/screens/SettingsScreen.tsx');
    expect(s).toContain('testID="about-copyright"');
    expect(s).toMatch(/copyright: \{[^}]*textAlign: 'center'/);
  });
});

describe('v3.1 #3 daylight arrival only at the End Point', () => {
  const wp = (name: string, iso: string): any => ({ name, latitude: 57.7, longitude: 11.9, estimatedArrival: new Date(iso) });
  it('AT-V31-04 a night arrival at an intermediate waypoint gives no warning', () => {
    expect(finalDaylightWarning([wp('Start', '2026-06-20T02:00:00Z'), wp('Mid', '2026-06-20T23:30:00Z'), wp('End', '2026-06-21T12:00:00Z')])).toBeNull();
  });
  it('AT-V31-05 a night arrival at the End Point is warned', () => {
    expect(finalDaylightWarning([wp('Start', '2026-12-20T12:00:00Z'), wp('End', '2026-12-21T01:00:00Z')])).toBeTruthy();
  });
});

describe('v3.1 #3b Weather Source', () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    resetWeatherModeForTests();
  });
  it('AT-V31-06 Online is the default; GRIB is kept after a restart', async () => {
    expect(await loadWeatherMode()).toBe('online');
    await setWeatherMode('grib');
    resetWeatherModeForTests();
    expect(await loadWeatherMode()).toBe('grib');
    expect(getWeatherMode()).toBe('grib');
    await setWeatherMode('online');
  });
  it('AT-V31-07 GRIB mode shows the GRIB commands and the manual NOAA filter steps', () => {
    const panel = read('src/components/PassagePlanPanel.tsx');
    expect(panel).toContain('Weather Source:');
    expect(panel).toContain('testID="grib-commands"');
    const steps = manualGribFilterSteps({ south: 52, north: 63, west: 4, east: 19 }, 120);
    expect(steps.join('\n')).toContain(NOAA_GRIBFILTER_PAGE);
    expect(steps.join('\n')).toMatch(/UGRD/);
  });
});

describe('v3.1 #4 hover messages', () => {
  it('AT-V31-08 buttons have hover tips; a greyed Auto Create says Fetch Weather First', () => {
    expect(buttonTip('Reverse Route', 'Reverse Route')).toMatch(/Swap the start and end/);
    expect(buttonTip(null, '🌤️ Fetch Weather')).toMatch(/forecast along the route/);
    expect(buttonTip('Auto Create Passage Route', null, true)).toMatch(/^Fetch Weather First/);
    expect(read('App.tsx')).toContain('installButtonTips()');
  });
});

describe('v3.1 #5-#7 Auto Create Passage Route', () => {
  const s = read('src/screens/SailingScreenEnhanced.tsx');
  it('AT-V31-09 without weather the button is greyed and explains "Fetch Weather First"', () => {
    expect(s).toContain('explainFetchWeatherFirst');
    expect(s).toContain('Fetch Weather First');
    expect(s).not.toContain('Auto Plan Route');
  });
  it('AT-V31-10 after planning it opens Passage → Passage Plan, and the plan has the average speed', () => {
    expect(s).toMatch(/navigate\('Passage', \{ tab: 'plan'/);
    expect(read('src/services/routePlanningService.ts')).toContain('averageSpeedKts');
    expect(read('src/components/PassagePlanSummaryCard.tsx')).toContain('Average speed');
  });
  it('AT-V31-11 Reverse Route has the Fetch Weather button style; Load Saved Route In Profile', () => {
    expect(s).toMatch(/\[styles\.actionButton, styles\.weatherButton\][\s\S]{0,400}Reverse Route/);
    expect(s).toContain('Load Saved Route In Profile');
  });
});

describe('v3.1 #8 NWS storm and hurricane warnings', () => {
  const f = (event: string, severity: string) => ({ properties: { id: event, event, severity, headline: event, areaDesc: 'Keys' } });
  it('AT-V31-12 alerts are filtered by event or severity, without duplicates', () => {
    const alerts = stormAlertsFromResponses([
      { features: [f('Gale Warning', 'Moderate'), f('Beach Hazards Statement', 'Minor')] },
      { features: [f('Gale Warning', 'Moderate'), f('Special Marine Warning', 'Severe')] },
    ] as any);
    expect(alerts.map((a) => a.event).sort()).toEqual(['Gale Warning', 'Special Marine Warning']);
  });
  it('AT-V31-13 checked every 12 h by default, every hour with a hurricane warning', () => {
    expect(DEFAULT_STORM_CHECK_HOURS).toBe(12);
    const hurricane = stormAlertsFromResponses([{ features: [f('Hurricane Warning', 'Extreme')] }] as any);
    expect(nextStormCheckHours([], 12)).toBe(12);
    expect(nextStormCheckHours(hurricane, 12)).toBe(HURRICANE_CHECK_HOURS);
  });
  it('AT-V31-14 points along the route are queried, inside the NWS area only', () => {
    const pts = Array.from({ length: 30 }, (_, i) => ({ latitude: 24 + i * 0.1, longitude: -81 }));
    expect(sampleRoutePoints(pts).length).toBeLessThanOrEqual(8);
    expect(nwsPointUrl({ latitude: 24.5, longitude: -81.8 })).toContain('point=24.5');
    expect(inNwsCoverage({ latitude: 24.5, longitude: -81.8 })).toBe(true);
    expect(inNwsCoverage({ latitude: 57.7, longitude: 11.9 })).toBe(false);
  });
});

describe('v3.1 #9 NOAA GRIB filter', () => {
  const area = { south: 52, north: 63, west: 4, east: 19 };
  it('AT-V31-15 the forecast covers the passage days plus one day', () => {
    const now = new Date('2026-12-08T06:00:00Z');
    expect(gribHoursForPassage({ now, passageHours: 50 })).toBe(96); // 3 days + 1
    expect(gribHoursForPassage({ now, departure: new Date(now.getTime() + 24 * H), passageHours: 20, extraDays: 1 })).toBe(72);
  });
  it('AT-V31-16 the filter asks for the chosen variables and levels and fits the size budget', () => {
    const plan = planNoaaGrib(area, 96, new Date('2026-12-08T06:00:00Z'), { variables: ['gust', 'waves'] });
    expect(plan.variables).toEqual(['wind', 'gust', 'waves']);
    expect(plan.estimatedBytes).toBeLessThanOrEqual(DEFAULT_GRIB_MAX_BYTES);
    expect(plan.urls[0]).toMatch(/filter_gfs_0p\d\d\.pl.*var_UGRD=on.*lev_10_m_above_ground=on/);
    expect(plan.urls.some((u) => u.includes('gfswave'))).toBe(true);
    expect(chooseResolution({ south: -60, north: 60, west: -170, east: 170 }, 384, ['wind', 'waves'], 1024)).toBe('1p00');
  });
  it('AT-V31-17 Settings has the NOAA GRIB and Weather Agent tabs', () => {
    const s = read('src/screens/SettingsScreen.tsx');
    expect(s).toContain("label: 'NOAA GRIB'");
    expect(s).toContain("label: 'Weather Agent'");
    expect(s).toContain("label: 'Operation Log'");
  });
});

describe('v3.1 #10 Compare Routes', () => {
  const route = (label: string, kts: number): any => ({
    id: label,
    name: label,
    waypoints: [
      { name: 'A', latitude: 55.7, longitude: 12.6, distanceFromStart: 0, estimatedArrival: new Date('2026-12-10T06:00:00Z') },
      { name: 'B', latitude: 59.9, longitude: 10.7, distanceFromStart: 270, estimatedArrival: new Date(Date.parse('2026-12-10T06:00:00Z') + (270 / kts) * H) },
    ],
    passagePlan: { forecastLabel: label, distanceNm: 270, averageSpeedKts: kts },
  });
  it('AT-V31-18 routes are named with the forecast source and date', () => {
    expect(forecastLabel(['grib'], new Date('2026-12-08T10:15:00Z'), { name: 'NOAA GFS 2026-12-08T06Z', origin: 'noaa-gfs' })).toBe('NOAA GRIB 2026-12-08 06Z');
    expect(forecastLabel(['open-meteo'], new Date('2026-12-08T10:15:00Z'))).toContain('Open-Meteo 2026-12-08 10:15');
  });
  it('AT-V31-19 the comparison table marks the differences', () => {
    const rows = compareRoutes(route('NOAA GRIB 2026-12-08 06Z', 6), route('Windy 2026-12-08 10:15 UTC', 5));
    expect(rows.some((r) => r.differs)).toBe(true);
    // On the Route tab, in place of the "Example route" button
    const routeTab = read('src/screens/RouteScreenEnhanced.tsx');
    expect(routeTab).toContain('testID="compare-routes"');
    expect(routeTab).not.toContain('>Example route<');
  });
  it('AT-V31-24 the Sailing tab keeps the Copenhagen → Oslo sample route button', () => {
    const s = read('src/screens/SailingScreenEnhanced.tsx');
    expect(s).toContain('📘 Load Example: Copenhagen → Oslo');
    expect(s).not.toContain('CompareRoutesModal');
  });
  it('AT-V31-20 the last 10 planned passages are kept for comparison', async () => {
    await AsyncStorage.clear();
    resetPlannedPassagesForTests();
    for (let i = 0; i < 12; i++) await addPlannedPassage(route(`r${i}`, 6));
    const list = await listPlannedPassages();
    expect(list).toHaveLength(MAX_PLANNED_PASSAGES);
    expect(list[0].id).toBe('r11');
  });
});

describe('v3.1 #12 operation log', () => {
  it('AT-V31-21 when on, each action is written with its time and subsystem to Sailing_AI_Run.log', async () => {
    await AsyncStorage.clear();
    const files: Record<string, string> = {};
    const storage = { read: async (n: string) => files[n] ?? null, write: async (n: string, t: string) => void (files[n] = t), location: (n: string) => n };
    const log = new OperationLog(storage, () => new Date('2026-12-08T06:00:00Z'), 0);
    log.log('weather', 'ignored while off');
    await log.setEnabled(true);
    log.log('auto-route', 'Auto Create Passage Route', 'Copenhagen → Oslo');
    const text = await log.read();
    expect(OPERATION_LOG_FILE).toBe('Sailing_AI_Run.log');
    expect(text).not.toContain('ignored while off');
    expect(text).toContain(formatOperationLine(new Date('2026-12-08T06:00:00Z'), 'auto-route', 'Auto Create Passage Route', 'Copenhagen → Oslo'));
    expect(text).toContain('2026-12-08T06:00:00');
  });
  it('AT-V31-22 the file is kept small', () => {
    const t = trimLog('x\n'.repeat(1000), 100);
    expect(t.length).toBeLessThanOrEqual(100);
  });
});

describe('v3.1 version', () => {
  it('AT-V31-23 the version is 3.1.0', () => {
    expect(JSON.parse(read('app.json')).expo.version).toBe('3.1.0');
  });
});
