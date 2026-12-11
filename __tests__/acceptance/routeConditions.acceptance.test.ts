/**
 * v3.1.4 Route Review & Edit:
 *  - the Sailing tab's Conditions view (wind inputs, recommended sails, wind rose) is here;
 *  - Add / Edit Waypoint shows, beside the form, the expected wind direction and speed, heading
 *    and recommended sails at the waypoint; outside the current route, the defaults.
 */
import * as fs from 'fs';
import * as path from 'path';
import { Waypoint } from '../../src/types/sailing';
import { DEFAULT_TWA, DEFAULT_WIND_KTS, forecastAtPoint, nearestLeg, ROUTE_CORRIDOR_NM } from '../../src/utils/waypointForecast';
import { publishPosition, resetPositionBusForTests, subscribePosition } from '../../src/services/positionBus';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');

function wp(name: string, latitude: number, longitude: number, windSpeed?: number, windDirection?: number): Waypoint {
  return {
    id: name,
    name,
    latitude,
    longitude,
    coordinates: { latitude, longitude },
    order: 0,
    arrived: false,
    weatherForecast: windSpeed === undefined ? undefined : ({ windSpeed, windDirection, direction: windDirection, gustSpeed: 0, waveHeight: 0, timestamp: new Date() } as any),
  } as Waypoint;
}

// A leg due north along 12°E: 10 kt from 270° at A, 20 kt from 350° at B
const route = [wp('A', 55, 12, 10, 270), wp('B', 56, 12, 20, 350), wp('C', 56, 14, 15, 0)];

describe('v3.1.4 Route Review & Edit conditions', () => {
  beforeEach(resetPositionBusForTests);

  it('AT-V314-07 inside the route: the planned wind along the nearest leg, its course and true wind angle', () => {
    const f = forecastAtPoint(route, { latitude: 55.5, longitude: 12.05 });
    expect(f.source).toBe('route');
    expect([f.legFrom, f.legTo]).toEqual(['A', 'B']);
    expect(f.windSpeed).toBeCloseTo(15, 0); // halfway: 10 -> 20 kt
    expect(f.windDirection).toBe(310); // halfway 270 -> 350, the short way round
    expect(f.heading).toBe(0); // the leg runs north
    expect(f.twa).toBe(-50); // wind from 310: port
    expect(f.offRouteNm).toBeGreaterThan(1);
    expect(f.offRouteNm).toBeLessThan(2);
    // Across north (350 -> 10 is 20°, not 340°)
    const wrap = forecastAtPoint([wp('P', 10, 0, 10, 350), wp('Q', 11, 0, 10, 10)], { latitude: 10.5, longitude: 0 });
    expect(wrap.windDirection).toBe(0);
  });

  it('AT-V314-08 outside the current route the defaults are shown', () => {
    expect(ROUTE_CORRIDOR_NM).toBe(20);
    const far = forecastAtPoint(route, { latitude: 50, longitude: 0 }, { latitude: 56, longitude: 14 });
    expect(far.source).toBe('default');
    expect(far.windSpeed).toBe(DEFAULT_WIND_KTS);
    expect(far.twa).toBe(DEFAULT_TWA);
    expect(far.offRouteNm).toBeGreaterThan(ROUTE_CORRIDOR_NM);
    expect(far.windDirection).toBe((far.heading + DEFAULT_TWA) % 360); // the default wind on the default heading
    // No route, or a route without forecasts: defaults too
    expect(forecastAtPoint([], { latitude: 1, longitude: 1 })).toMatchObject({ source: 'default', heading: 0, offRouteNm: null });
    expect(forecastAtPoint([wp('X', 55, 12), wp('Y', 56, 12)], { latitude: 55.5, longitude: 12 }).source).toBe('default');
    expect(nearestLeg(route, { latitude: 56, longitude: 13 })?.index).toBe(1);
  });

  it('AT-V314-09 Add Waypoint shows the expected wind, heading and recommended sails beside the form', () => {
    const route = read('src/screens/RouteScreenEnhanced.tsx');
    expect(route).toContain('<WaypointForecastCard');
    expect(route).toContain('latitude={waypointLat}');
    expect(route).toMatch(/modalColumns: \{ flexDirection: 'row'/); // the card on the right of the form
    const card = read('src/components/WaypointForecastCard.tsx');
    for (const label of ['Wind direction', 'Wind speed', 'Heading', 'True wind angle', 'Recommended sails']) expect(card).toContain(label);
    expect(card).toContain('recommendSailConfiguration(f.windSpeed, Math.abs(f.twa)');
    expect(card).toContain('Default: outside the current route');
    expect(card).toContain('testID="waypoint-forecast-rose"'); // the wind rose for the waypoint
    expect(card).toContain('boatHeading={f.heading}');
  });

  it('AT-V314-10 the Conditions view moved from the Sailing tab into Route Review & Edit, live with tracking and simulation', () => {
    const sailing = read('src/screens/SailingScreenEnhanced.tsx');
    expect(sailing).not.toContain("key: 'conditions'");
    expect(sailing).not.toContain('<SailingRose');
    expect(sailing).toContain('useCompassHeading(trackingRunning, magneticVariation ?? 0)');
    expect(sailing).toContain("source: 'simulation',");
    expect(read('src/screens/RouteScreenEnhanced.tsx')).toContain('<SailingConditionsPanel route={currentRoute} />');
    const panel = read('src/components/SailingConditionsPanel.tsx');
    expect(panel).toContain('Wind Speed (kts)');
    expect(panel).toContain('True Wind Angle (°)');
    expect(panel).toContain('recommendSailConfiguration(tws'); // the recommendation is now worked out (it never showed before)
    expect(panel).toContain('<SailingRose');
    expect(read('src/screens/RouteScreenEnhanced.tsx')).toContain('ListHeaderComponent={<SailingConditionsPanel'); // above the waypoints, not buried below them
    // Live data reaches the panel
    const seen: number[] = [];
    const off = subscribePosition((p) => seen.push(p.headingDeg ?? -1));
    publishPosition({ position: { latitude: 55, longitude: 12 }, sogKts: 6, headingDeg: 42, source: 'gps', at: new Date(), cogDeg: 40, wind: { speedKts: 12, directionDeg: 90 } });
    off();
    expect(seen).toEqual([42]);
  });

  it('AT-V314-11 waypoint buttons show a symbol and a word: ▲ Move Up, ▼ Move Down, ✏️ Edit, 🗑️ Remove', () => {
    const route = read('src/screens/RouteScreenEnhanced.tsx');
    expect(route).toContain('>▲ Move Up</Text>');
    expect(route).toContain('>▼ Move Down</Text>');
    expect(route).toContain('>✏️ Edit</Text>');
    expect(route).toContain('>🗑️ Remove</Text>');
    expect(route).not.toMatch(/>[↑↓✎✕]<\/Text>/); // the old symbol-only buttons
    expect(route).toContain('accessibilityLabel="Remove this waypoint from the route"');
  });

  it('AT-V314-12 wind rose: fields below in two columns at half size, SPEED (was WATER), bold degrees, red N; Route Map: rose left, Conditions above the map right', () => {
    const rose = read('src/components/SailingRose.tsx');
    expect(rose).toContain("label: 'SPEED'");
    expect(rose).not.toContain("label: 'WATER'");
    expect(rose).toContain("export const NORTH_COLOR = '#D32F2F'");
    expect(rose).toContain("fontWeight=\"bold\" fill={d === 0 ? NORTH_COLOR : '#1A1A1A'}");
    expect(rose).toContain("tileValue: { color: '#FFFFFF', fontSize: 13,"); // was 24
    expect(rose).toContain('testID="rose-fields"');
    expect(rose).not.toContain('wideRow'); // no side columns any more
    expect(rose).toContain("gridCell: { width: '50%'");
    const view = read('src/components/RouteMapView.tsx');
    const roseAt = view.indexOf('part="rose"');
    const detailsAt = view.indexOf('part="details"');
    expect(roseAt).toBeGreaterThan(0);
    expect(roseAt).toBeLessThan(view.indexOf('<View style={styles.mapSide}>')); // left
    expect(detailsAt).toBeGreaterThan(view.indexOf('<View style={styles.mapSide}>')); // right, above the map
    expect(detailsAt).toBeLessThan(view.indexOf('<GoogleRouteMap'));
    // The same rose is used in Route Review & Edit and Add Waypoint
    expect(read('src/components/SailingConditionsPanel.tsx')).toContain('<SailingRose');
    expect(read('src/components/WaypointForecastCard.tsx')).toContain('<SailingRose');
  });

  it('AT-V314-18 wind rose fields are all the same size in two columns, with TIDE always shown', () => {
    const rose = read('src/components/SailingRose.tsx');
    expect(rose).toContain("tile: { height: 46, justifyContent: 'space-between'");
    expect(rose).toContain("{t.small || '\\u00A0'}"); // the second line is always there
    expect(rose).toContain("gridCell: { width: '50%'");
    expect(rose).toContain("label: 'TIDE', unit: 'kn', value: current!.drift.toFixed(1)");
    expect(rose).toContain("label: 'TIDE', unit: 'kn', value: current ? '0.0' : '—'");
    expect(rose).not.toContain("label: 'CURRENT'");
  });

  it('AT-V314-19 a light orange tide arrow at the centre, pointing where the tide flows', () => {
    const rose = read('src/components/SailingRose.tsx');
    expect(rose).toContain("current: '#FFB74D'");
    expect(rose).toContain('Tide: set and drift at the centre, light orange');
    expect(rose).toContain('const curEnd = showCurrent ? pt(curLen / 2, current!.set) : null;'); // head towards the set
    expect(rose).toContain("[COLORS.current, 'Tide']");
  });

  it('AT-V314-20 the tide at a waypoint reaches the Add Waypoint card and the Route Map', () => {
    const tidal = [
      { ...wp('A', 55, 12, 10, 270), currentSpeed: 1.4, currentDirection: 200 },
      { ...wp('B', 56, 12, 20, 350), currentSpeed: 0, currentDirection: 20 },
    ] as Waypoint[];
    expect(forecastAtPoint(tidal, { latitude: 55.2, longitude: 12 }).tide).toEqual({ set: 200, drift: 1.4 }); // nearer A
    expect(forecastAtPoint(tidal, { latitude: 55.9, longitude: 12 }).tide).toEqual({ set: 20, drift: 0 }); // slack at B
    expect(forecastAtPoint(route, { latitude: 55.5, longitude: 12 }).tide).toBeUndefined(); // no tide data
    expect(read('src/components/WaypointForecastCard.tsx')).toContain('current={f.tide}');
    expect(read('src/components/WaypointConditionsPanel.tsx')).toContain('<Row label="Tide speed"');
    expect(read('src/utils/waypointConditions.ts')).toContain('current: wp.currentSpeed !== undefined');
  });
});
