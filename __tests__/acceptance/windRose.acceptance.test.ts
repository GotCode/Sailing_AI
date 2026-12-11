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

describe('v3.1.2 magnetic variation, pointer letters and catamaran', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const AsyncStorage = require('@react-native-async-storage/async-storage').default;
  const mv = require('../../src/services/magneticVariation');
  const { pointerLetterRadius } = require('../../src/utils/windRose');

  beforeEach(async () => AsyncStorage.clear());

  it('AT-V312-11 Settings has a magnetic variation (0.0-180.0° since v3.1.4) East or West in a scroll edit box', async () => {
    expect(await mv.loadMagneticVariation()).toBeNull(); // not set: true bearings only
    expect(mv.normalizeVariation({ degrees: 7.36, direction: 'E' })).toEqual({ degrees: 7.4, direction: 'E' });
    expect(mv.normalizeVariation({ degrees: -2 } as any)).toEqual({ degrees: 0, direction: 'W' });
    expect(mv.normalizeVariation({ degrees: 2.34, direction: 'W' })).toEqual({ degrees: 2.3, direction: 'W' });
    const changes: unknown[] = [];
    const off = mv.onMagneticVariationChanged((v: unknown) => changes.push(v));
    await mv.saveMagneticVariation({ degrees: 0.7, direction: 'W' });
    expect(await mv.loadMagneticVariation()).toEqual({ degrees: 0.7, direction: 'W' });
    expect(mv.signedVariation({ degrees: 0.7, direction: 'W' })).toBe(-0.7);
    expect(mv.signedVariation({ degrees: 3, direction: 'E' })).toBe(3);
    await mv.clearMagneticVariation();
    expect(changes).toEqual([{ degrees: 0.7, direction: 'W' }, null]);
    off();
    const group = read('src/components/MagneticVariationGroup.tsx');
    expect(group).toContain('title="Magnetic variation setting"');
    expect(group).toMatch(/<NumberStepper[\s\S]*min=\{VARIATION_MIN\}[\s\S]*max=\{VARIATION_MAX\}[\s\S]*step=\{VARIATION_STEP\}[\s\S]*decimals=\{1\}/);
    expect([mv.VARIATION_MIN, mv.VARIATION_MAX, mv.VARIATION_STEP]).toEqual([0, 180, 0.1]); // 0-180° since v3.1.4
    expect(read('src/screens/SettingsScreen.tsx')).toContain('<MagneticVariationGroup />');
  });

  it('AT-V314-01 the magnetic variation range is 0.0-180.0°, with a warning for very large values', async () => {
    expect(mv.normalizeVariation({ degrees: 180, direction: 'E' })).toEqual({ degrees: 180, direction: 'E' });
    expect(mv.normalizeVariation({ degrees: 250, direction: 'W' })).toEqual({ degrees: 180, direction: 'W' });
    expect(mv.normalizeVariation({ degrees: 123.45, direction: 'W' })).toEqual({ degrees: 123.5, direction: 'W' });
    await mv.saveMagneticVariation({ degrees: 95.5, direction: 'W' });
    expect(await mv.loadMagneticVariation()).toEqual({ degrees: 95.5, direction: 'W' });
    expect(mv.signedVariation({ degrees: 95.5, direction: 'W' })).toBe(-95.5);
    // Bearings stay in 0-359
    expect(inReference(10, 'M', 95.5)).toBe(275);
    expect(inReference(350, 'M', -180)).toBe(170);
    const { headingFromMagnetometer } = require('../../src/utils/compass');
    expect(headingFromMagnetometer({ x: 0, y: 1 }, 180)).toBe(180);
    expect(headingFromMagnetometer({ x: 0, y: 1 }, -95.5)).toBe(264.5);
    const group = read('src/components/MagneticVariationGroup.tsx');
    expect(group).toContain('testID="magnetic-variation-large"');
    expect(group).toContain('v.degrees > 30');
  });

  it('AT-V312-12 the variation corrects the device compass and gives °M in the wind rose', () => {
    expect(read('src/screens/SailingScreenEnhanced.tsx')).toContain('useCompassHeading(trackingRunning, magneticVariation ?? 0)');
    const rose = read('src/components/SailingRose.tsx');
    expect(rose).toContain('const variation = variationProp ?? savedVariation;');
    expect(inReference(344, 'M', -0.7)).toBe(345); // 0.7°W: magnetic = true + 0.7
  });

  it('AT-V312-13 the T and A letters sit on the pointer axis at its centroid and turn with it', () => {
    // Tip at 124, base at 146 with ±8°: centroid between them, nearer the base
    const r = pointerLetterRadius(124, 146, 8);
    expect(r).toBeGreaterThan(124);
    expect(r).toBeLessThan(146);
    expect(r).toBeCloseTo((124 + 2 * 146 * Math.cos((8 * Math.PI) / 180)) / 3, 6);
    const rose = read('src/components/SailingRose.tsx');
    expect(rose).toContain('pt(pointerLetterRadius(R_BEZEL - 2, R_TRACK, 8), bearing)');
    expect(rose).toContain('<G rotation={bearing - heading} origin={`${t.x}, ${t.y}`}>');
    // T is drawn last (on top); A only with a boat speed, else it would just cover T
    expect(rose.indexOf("pointer(twd, m.trueColor, 'T', 'true')")).toBeGreaterThan(rose.indexOf("pointer(heading + m.awa"));
    expect(rose).toContain("hasSpeed ? pointer(heading + m.awa, COLORS.apparent, 'A', 'apparent') : null");
  });

  it('AT-V312-14 the boat is drawn as a catamaran with the bowsprit on the centre line', () => {
    const rose = read('src/components/SailingRose.tsx');
    expect(rose).toContain('testID="rose-catamaran"');
    expect(rose).toContain('[-1, 1].map((side)'); // two hulls
    expect(rose).toContain('x1={C} y1={C + CAT.beam} x2={C} y2={C + CAT.bowsprit}'); // bowsprit on the centre line
    // v3.1.4: the Lagoon 440 deck plan; the centre line ahead of the forward beam marks the heading
    const cat = rose.match(/const CAT = \{ halfBeam: (\d+), hullWidth: (\d+), bow: (-\d+), stern: (\d+), beam: (-\d+), [^}]*bowsprit: (-\d+) \}/)!;
    const [, halfBeam, hullWidth, bow, stern, beam, bowsprit] = cat.map(Number);
    const length = stern - bow;
    expect(length).toBeGreaterThanOrEqual(120);
    expect((2 * halfBeam) / length).toBeGreaterThan(0.5); // Lagoon 440: 7.7 m beam, 13.6 m long
    expect((2 * halfBeam) / length).toBeLessThan(0.65);
    expect(hullWidth / halfBeam).toBeGreaterThan(0.35); // wide hulls
    expect(bowsprit).toBeLessThan(beam); // ahead of the forward beam
    expect(bowsprit).toBeGreaterThan(bow); // not past the bows
  });

  it('AT-V314-04 the catamaran is drawn after the Lagoon 440 deck plan: cabins, heads, saloon, foredeck, cockpit', () => {
    const rose = read('src/components/SailingRose.tsx');
    expect(rose).toContain("const CAT_COLORS = { hull: '#9FD3DE', cabin: '#5FB0C4', head: '#C5E08A', saloon: '#F6D27A'");
    for (const part of ['CAT_COLORS.cabin', 'CAT_COLORS.head', 'CAT_COLORS.saloon', 'CAT_COLORS.deck', 'CAT.cockpit', 'CAT.saloon']) {
      expect(rose).toContain(part);
    }
    expect(rose).toContain("room(`aft${side}`, side, 32, 56, CAT_COLORS.cabin)"); // aft cabins in both hulls
    expect(rose).toContain("room(`fwd${side}`, side, -40, -30, CAT_COLORS.cabin)"); // forward cabins
  });

  it('AT-V312-15 Settings "Wind Rose Boat Shape": Monohull (default) or Catamaran, drawn accordingly', async () => {
    const ws = require('../../src/services/windRoseSettings');
    expect(await ws.loadBoatShape()).toBe('monohull');
    expect(ws.DEFAULT_BOAT_SHAPE).toBe('monohull');
    expect(ws.normalizeBoatShape('trimaran')).toBe('monohull');
    const seen: string[] = [];
    const off = ws.onBoatShapeChanged((v: string) => seen.push(v));
    await ws.saveBoatShape('catamaran');
    expect(await ws.loadBoatShape()).toBe('catamaran');
    expect(seen).toEqual(['catamaran']);
    off();
    expect(read('src/components/BoatShapeGroup.tsx')).toContain('title="Wind Rose Boat Shape"');
    expect(read('src/screens/SettingsScreen.tsx')).toContain('<BoatShapeGroup />');
    const rose = read('src/components/SailingRose.tsx');
    expect(rose).toContain("{boatShape === 'catamaran' ? (");
    expect(rose).toContain('testID="rose-monohull"');
    expect(rose).toContain('const boatShape = boatShapeProp ?? savedShape;');
  });

  it('AT-V312-16 "Auto Logging" is now "Passage Auto Logging"', () => {
    expect(read('src/screens/WeatherMonitorScreen.tsx')).toContain("label: 'Passage Auto Logging'");
    const panel = read('src/components/AutoLoggingPanel.tsx');
    expect(panel).toContain('title="Passage Auto Logging"');
    expect(panel).not.toMatch(/[^e] Auto Logging|"Auto Logging"/);
    expect(read('src/services/passageLogger.ts')).not.toMatch(/'Auto Logging'/);
  });
});
