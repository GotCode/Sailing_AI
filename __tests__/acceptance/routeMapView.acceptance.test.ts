/**
 * v3.1.4 Route Map and Passage Plan:
 *  - the offline chart's zoom buttons work (they changed a value the chart never used);
 *  - a North Up switch: on, north up; off, the direction of travel (course at the selected
 *    waypoint) up, with the N arrow turned to true north;
 *  - Passage Plan waypoints table: Heading after Leg, "Est. SOG" for SOG.
 */
import * as fs from 'fs';
import * as path from 'path';
import { chartTransform, nextZoom, sailingModeLabel, screenBearing, ZOOM_STEPS } from '../../src/utils/chartView';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => {
  expect(a.x).toBeCloseTo(b.x, 6);
  expect(a.y).toBeCloseTo(b.y, 6);
};

describe('Route Map chart view', () => {
  it('AT-V314-29 zoom: in and out by steps around the selected waypoint, which stays in the middle', () => {
    expect(nextZoom(1, 'in')).toBe(1.5);
    expect(nextZoom(1.5, 'out')).toBe(1);
    expect(nextZoom(1, 'out')).toBe(1); // not below the whole route
    expect(nextZoom(ZOOM_STEPS[ZOOM_STEPS.length - 1], 'in')).toBe(ZOOM_STEPS[ZOOM_STEPS.length - 1]);
    const focus = { x: 100, y: 200 };
    const v = chartTransform({ size: 300, zoom: 2.25, focus, courseUp: null });
    near(v(focus), { x: 150, y: 150 }); // the selected waypoint in the middle
    near(v({ x: 110, y: 200 }), { x: 150 + 22.5, y: 150 }); // 10 px east → 22.5 px at ×2.25
    // Zoom 1, north up: unchanged
    const plain = chartTransform({ size: 300, zoom: 1, focus: { x: 150, y: 150 }, courseUp: null });
    near(plain({ x: 40, y: 260 }), { x: 40, y: 260 });
    const view = read('src/components/RouteMapView.tsx');
    expect(view).toContain("const handleZoomIn = () => setZoom((prev) => nextZoom(prev, 'in'));");
    expect(view).toContain('const points = mapPoints.map((p) => ({ ...p, ...view(p) }));');
    expect(view).toContain('{points.map((point, idx) => {');
    expect(view).not.toContain('{mapPoints.map((point, idx) => {'); // drawn through the view
  });

  it('AT-V314-30 Course Up turns the chart so the direction of travel points up; North Up leaves it', () => {
    const c = { x: 150, y: 150 };
    // Course 090 (east): a point east of the middle goes straight up
    const east = chartTransform({ size: 300, zoom: 1, focus: c, courseUp: 90 });
    near(east({ x: 200, y: 150 }), { x: 150, y: 100 });
    near(east({ x: 150, y: 100 }), { x: 100, y: 150 }); // north goes to the left
    // Course 166 (Oslo → Copenhagen): a point on that bearing goes up
    const t = (166 * Math.PI) / 180;
    const p = chartTransform({ size: 300, zoom: 1, focus: c, courseUp: 166 })({ x: 150 + 50 * Math.sin(t), y: 150 - 50 * Math.cos(t) });
    near(p, { x: 150, y: 100 });
    expect(screenBearing(0, 166)).toBe(194); // the N arrow points down-left
    expect(screenBearing(0, null)).toBe(0);
    const view = read('src/components/RouteMapView.tsx');
    expect(view).toContain('const [northUp, setNorthUp] = useState(true);'); // North Up by default
    expect(view).toContain('testID="chart-north-up"');
    expect(view).toContain('testID="map-north-up"'); // Google map too
    expect(view).toContain('heading={northUp ? 0 : course}');
    expect(view).toContain('<G rotation={northOnScreen}');
    expect(read('src/components/maps/GoogleRouteMap.web.tsx')).toContain('mapRef.current?.setHeading?.(heading)');
    expect(read('src/components/maps/GoogleRouteMap.tsx')).toContain('animateCamera?.({ heading }');
  });

  it('AT-V314-31 Passage Plan waypoints table: Heading after Leg, and Est. SOG', () => {
    const s = read('src/screens/PassageScreen.tsx');
    const leg = s.indexOf("title: 'Leg'");
    const heading = s.indexOf("title: 'Heading'");
    const sog = s.indexOf("title: 'Est. SOG'");
    expect(leg).toBeGreaterThan(0);
    expect(heading).toBe(s.indexOf("{ title: 'Heading'", leg) + 2);
    expect(sog).toBeGreaterThan(heading);
    expect(s).not.toContain("title: 'SOG'");
  });
});

describe('Route Map title line', () => {
  it('AT-V314-32 one line: "Route Map - Route: from → to - N waypoints, <mode> sailing"', () => {
    expect(sailingModeLabel('comfort')).toBe('Comfort');
    expect(sailingModeLabel('speed')).toBe('Speed');
    expect(sailingModeLabel('mixed')).toBe('Mixed');
    expect(sailingModeLabel(undefined)).toBe('');
    const view = read('src/components/RouteMapView.tsx');
    expect(view).toContain('testID="route-map-title"');
    expect(view).toContain("<Text style={styles.titleMap}>Route Map</Text>");
    expect(view).toContain("{' - '}{waypoints.length} waypoints{sailingModeLabel(sailingMode) ? `, ${sailingModeLabel(sailingMode)} sailing` : ''}");
    const screen = read('src/screens/SailingScreenEnhanced.tsx');
    expect(screen).not.toContain('<Text style={styles.sectionTitle}>Route Map</Text>'); // not twice
    expect(screen).toContain('sailingMode={plannedRoute.planning?.sailingMode ?? sailingMode}');
  });
});

describe('Edit Waypoint sail configuration', () => {
  it('AT-V314-33 a drop-down instead of a list of every configuration', () => {
    const src = read('src/components/DropdownSelect.tsx');
    expect(src).toContain('export function dropdownLabel');
    expect(src).toContain("accessibilityState={{ expanded: open }}");
    expect(src).toContain('setOpen(false);'); // choosing closes the list
    const screen = read('src/screens/RouteScreenEnhanced.tsx');
    expect(screen).toContain("import DropdownSelect from '../components/DropdownSelect';");
    expect(screen).toContain('testID="waypoint-sail-config"');
    expect(screen).toContain('onChange={setSelectedSailConfig}');
    expect(screen).not.toContain('{sailConfigurations.map((config) => ('); // no longer one row each
  });
});
