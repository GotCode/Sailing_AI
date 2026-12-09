/**
 * v3.1.2 wind rose: heading-up display with apparent and true wind (target colours), wind shift
 * sectors, COG, laylines with current, bearing to waypoint, current vector and T/M reference.
 * Plus the small v3.1.2 UI changes that came with it.
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  apparentWind,
  courseWithCurrent,
  inReference,
  isFreeLeg,
  laylines,
  legMode,
  OFF_TARGET_COLOR,
  ON_TARGET_COLOR,
  rosePoint,
  shiftKind,
  signedTwa,
  targetStatus,
  windRoseModel,
  windShiftRange,
  timeToLaylines,
  hms,
  variationText,
} from '../../src/utils/windRose';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
const T = { upwind: 45, downwind: 150 };

describe('v3.1.2 wind rose', () => {
  it('AT-ROSE-01 true wind angle is signed: + starboard, - port', () => {
    expect(signedTwa(0, 45)).toBe(45);
    expect(signedTwa(0, 315)).toBe(-45);
    expect(signedTwa(350, 20)).toBe(30);
  });

  it('AT-ROSE-02 apparent wind moves forward and strengthens upwind with boat speed', () => {
    expect(apparentWind(10, 90, 0)).toEqual({ awa: 90, aws: 10 });
    const up = apparentWind(12, 45, 6);
    expect(up.awa).toBeLessThan(45);
    expect(up.aws).toBeGreaterThan(12);
    expect(apparentWind(12, -45, 6).awa).toBe(-up.awa); // port side keeps its sign
    expect(apparentWind(10, 180, 4)).toEqual({ awa: 180, aws: 6 }); // dead downwind: weaker
  });

  it('AT-ROSE-03 T is green within 10° of the target TWA, blue when off by 10° or on a free leg', () => {
    expect(targetStatus(48, T)).toMatchObject({ mode: 'upwind', target: 45, offBy: 3, onTarget: true });
    expect(targetStatus(55, T)).toMatchObject({ onTarget: false, offBy: 10 });
    expect(targetStatus(145, T)).toMatchObject({ mode: 'downwind', onTarget: true });
    expect(targetStatus(148, T, true)).toEqual({ mode: 'free', onTarget: false });
    expect(isFreeLeg(90, 0, T)).toBe(true); // mark abeam of the wind
    expect(isFreeLeg(20, 0, T)).toBe(false); // mark upwind: tack
    expect(isFreeLeg(175, 0, T)).toBe(false); // mark dead downwind: gybe
    const on = windRoseModel({ heading: 0, twd: 45, tws: 12, targets: T });
    expect(on.trueColor).toBe(ON_TARGET_COLOR);
    const off = windRoseModel({ heading: 0, twd: 90, tws: 12, targets: T });
    expect(off.trueColor).toBe(OFF_TARGET_COLOR);
  });

  it('AT-ROSE-04 wind shift sector: spread around the circular mean, lifts and headers by tack', () => {
    expect(windShiftRange([350, 10, 0])).toEqual({ mean: 0, left: -10, right: 10 });
    expect(windShiftRange([90])).toBeNull();
    // Upwind starboard tack: a veer lifts; port tack: a backing shift lifts; downwind reversed
    expect(shiftKind(5, 'starboard', 'upwind')).toBe('lift');
    expect(shiftKind(-5, 'starboard', 'upwind')).toBe('header');
    expect(shiftKind(-5, 'port', 'upwind')).toBe('lift');
    expect(shiftKind(5, 'starboard', 'downwind')).toBe('header');
    const m = windRoseModel({ heading: 0, twd: 45, tws: 12, targets: T, windHistory: [40, 45, 50] });
    expect(m.shifts).toMatchObject({ mean: 45, left: -5, right: 5, leftKind: 'header', rightKind: 'lift' });
    // Layline sectors: the laylines at the shift limits (TWD 40..50, target 45°)
    const lim = windRoseModel({ heading: 0, twd: 45, tws: 12, targets: T, windHistory: [40, 45, 50] });
    expect(lim.laylines).toMatchObject({ port: 90, starboard: 0 });
    expect(lim.layLimits).toEqual({ port: [85, 95], starboard: [355, 5] });
    expect(windRoseModel({ heading: 0, twd: 45, tws: 12, targets: T, windHistory: [] }).layLimits.port).toEqual([90, 90]);
    expect(read('src/components/SailingRose.tsx')).toContain('orange hourglass');
  });

  it('AT-ROSE-05 laylines at the target angles either side of the wind, set by the current', () => {
    expect(laylines(0, T, 'upwind', 6)).toEqual({ angle: 45, port: 45, starboard: 315 });
    expect(laylines(0, T, 'downwind', 6)).toEqual({ angle: 150, port: 150, starboard: 210 });
    const withTide = laylines(0, T, 'upwind', 6, { set: 90, drift: 2 }); // current setting east
    expect(withTide.port).toBeGreaterThan(45);
    expect(withTide.starboard).toBeGreaterThan(315);
    expect(legMode(10, 0)).toBe('upwind');
    expect(legMode(170, 0)).toBe('downwind');
  });

  it('AT-ROSE-06 COG with current, heading-up positions and the T/M reference', () => {
    expect(courseWithCurrent(0, 5)).toEqual({ cog: 0, sog: 5 });
    expect(courseWithCurrent(0, 5, { set: 90, drift: 5 })).toEqual({ cog: 45, sog: 7.1 });
    // Heading up: the heading is at the top, 90° to starboard is to the right
    const top = rosePoint(100, 100, 50, 270, 270);
    expect(top.x).toBeCloseTo(100);
    expect(top.y).toBeCloseTo(50);
    expect(rosePoint(100, 100, 50, 0, 270).x).toBeCloseTo(150);
    expect(inReference(100, 'T', -5)).toBe(100);
    expect(inReference(100, 'M', -5)).toBe(105); // 5°W variation: magnetic is 5° more
    expect(windRoseModel({ heading: 0, twd: 90, tws: 10, sog: 5, current: { set: 90, drift: 5 }, targets: T }).cog).toBe(45);
  });

  it('AT-ROSE-08 time to the laylines and to the waypoint when the mark is upwind', () => {
    // Mark 1 nm dead upwind, tacking at 45°: 0.707 nm on each tack
    const t = timeToLaylines(1, 0, { port: 45, starboard: 315 }, 5)!;
    expect(t.portHours).toBeCloseTo(0.707 / 5, 3);
    expect(t.starboardHours).toBeCloseTo(0.707 / 5, 3);
    expect(t.ttwHours).toBeCloseTo(1.414 / 5, 3);
    // Mark off to starboard: more time on starboard tack... it lies between the courses
    const off = timeToLaylines(1, 330, { port: 45, starboard: 315 }, 5)!;
    expect(off.starboardHours).toBeGreaterThan(off.portHours);
    expect(timeToLaylines(1, 180, { port: 45, starboard: 315 }, 5)).toBeNull(); // behind: not between the laylines
    expect(hms(0.5)).toBe('0:30:00');
    expect(variationText(-0.7)).toBe('0.7°W');
    const m = windRoseModel({ heading: 315, twd: 0, tws: 12, boatSpeed: 5, bearingToWaypoint: 0, distanceToWaypoint: 1, targets: T });
    expect(m.layTimes!.ttwHours).toBeCloseTo(1.414 / 5, 3);
    expect(windRoseModel({ heading: 90, twd: 0, tws: 12, boatSpeed: 5, bearingToWaypoint: 90, distanceToWaypoint: 1, targets: T }).layTimes).toBeNull(); // free leg
  });

  it('AT-ROSE-07 the rose draws every element, heading-up, from all its callers', () => {
    const rose = read('src/components/SailingRose.tsx');
    for (const part of ['Heading box at the top', 'Compass ring (heading-up', 'True (T) and apparent (A) wind pointers', 'wind shift sectors around the true', 'Laylines: port tack red', 'Course over ground', 'Waypoint: yellow mark', 'Current: set and drift', 'rose-reference', "label: 'WATER'", "label: 'TTW'", "label: 'DTW'", "label: 'WPT BRG'"]) {
      expect(rose).toContain(part);
    }
    const panel = read('src/components/WaypointConditionsPanel.tsx');
    expect(panel).toContain('bearingToWaypoint={c.bearingToNext}');
    expect(panel).toContain('windHistory={c.windHistory}');
    expect(panel).toContain('distanceToWaypoint={c.distanceToNext}');
    const sailing = read('src/screens/SailingScreenEnhanced.tsx');
    expect(sailing).toContain('cog={sim?.courseOverGround}');
    expect(sailing).toContain('bearingToWaypoint={bearing}');
  });
});

describe('v3.1.2 small UI changes', () => {
  it('AT-V312-08 Passage Planning has no "Save Route to Profile" button', () => {
    expect(read('src/screens/SailingScreenEnhanced.tsx')).not.toMatch(/Save Route to Profile|saveRouteToProfile/);
    expect(read('src/screens/RouteScreenEnhanced.tsx')).toContain('storeRoute('); // routes are still saved on the Route tab
  });

  it('AT-V312-09 the NOAA GRIB settings box reads "Server: Fetch new GRIB every 24 hours"', () => {
    expect(read('src/components/NoaaGribSettingsGroup.tsx')).toContain('title="Server: Fetch new GRIB every 24 hours"');
  });

  it('AT-V312-10 Settings → About shows the copyright below the disclaimer', () => {
    const s = read('src/screens/SettingsScreen.tsx');
    expect(s.indexOf('<DisclaimerSummary />')).toBeGreaterThan(0);
    expect(s.indexOf('testID="about-copyright"')).toBeGreaterThan(s.indexOf('<DisclaimerSummary />'));
  });
});
