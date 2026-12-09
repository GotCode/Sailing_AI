/**
 * v3.1.2 Sailing → Route Map: the Conditions wind rose is on the left of the map, and clicking a
 * waypoint shows the planned conditions there and the wind rose for the boat sailing the passage.
 */
import * as fs from 'fs';
import * as path from 'path';
import { Waypoint } from '../../src/types/sailing';
import { trueWindAngle, waypointConditions } from '../../src/utils/waypointConditions';
import { buildMarkers } from '../../src/components/maps/mapModel';
import { waypoint } from './fixtures';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '../..', f), 'utf8');

function planned(): Waypoint[] {
  const t0 = new Date('2026-12-10T08:00:00Z');
  const f = (windSpeed: number, windDirection: number, h: number) => ({
    timestamp: new Date(t0.getTime() + h * 3600000),
    windSpeed,
    windDirection,
    direction: windDirection,
    gustSpeed: windSpeed + 6,
    waveHeight: 1.2,
  });
  return [
    { ...waypoint('w1', 'Copenhagen', 55.69, 12.6, 1), weatherForecast: f(12, 270, 0), estimatedArrival: t0 },
    // Leg 1 -> 2 sails north (cog 0) under main and jib
    { ...waypoint('w2', 'Kattegat', 56.69, 12.6, 2), weatherForecast: f(18, 45, 12), cog: 0, sog: 6, sailConfiguration: 'Main + Jib', routingTactic: 'tack', routingNote: 'Tacking at 45°' },
    // Leg 2 -> 3 sails east (cog 90) on the engine
    { ...waypoint('w3', 'Oslo', 56.69, 14.4, 3), weatherForecast: f(8, 180, 24), cog: 90, sog: 5, useEngine: true },
  ];
}

describe('v3.1.2 Route Map: planned conditions at a waypoint', () => {
  it('AT-V312-01 true wind angle and side for a course and wind', () => {
    expect(trueWindAngle(0, 270)).toEqual({ twa: 90, tack: 'port' });
    expect(trueWindAngle(0, 45)).toEqual({ twa: 45, tack: 'starboard' });
    expect(trueWindAngle(350, 10)).toEqual({ twa: 20, tack: 'starboard' });
    expect(trueWindAngle(90, 270)).toEqual({ twa: 180, tack: 'starboard' });
  });

  it('AT-V312-02 a waypoint shows its forecast and the leg the boat sails from it', () => {
    const c = waypointConditions(planned(), 0)!;
    expect(c).toMatchObject({ name: 'Copenhagen', windSpeed: 12, windDirection: 270, gustSpeed: 18, waveHeight: 1.2 });
    expect(c).toMatchObject({ heading: 0, legTo: 'Kattegat', trueWindAngle: 90, tack: 'port', sails: 'Main + Jib', speedKts: 6 });
    expect(c).toMatchObject({ routingTactic: 'tack', routingNote: 'Tacking at 45°' });
    const mid = waypointConditions(planned(), 1)!;
    expect(mid).toMatchObject({ heading: 90, trueWindAngle: 45, tack: 'port', useEngine: true });
  });

  it('AT-V312-03 the last waypoint uses the leg the boat arrives on', () => {
    const c = waypointConditions(planned(), 2)!;
    expect(c).toMatchObject({ name: 'Oslo', arriving: true, heading: 90, trueWindAngle: 90, tack: 'starboard' });
    expect(c.legTo).toBeUndefined();
  });

  it('AT-V312-04 routes without a planned course or forecast still work', () => {
    const wps = [waypoint('a', 'A', 50, 0, 1), waypoint('b', 'B', 51, 0, 2)];
    const c = waypointConditions(wps, 0)!;
    expect(c.heading).toBe(0); // due north by the rhumb line
    expect(c.windSpeed).toBeUndefined();
    expect(c.trueWindAngle).toBeUndefined();
    expect(waypointConditions([], 0)).toBeNull();
    expect(waypointConditions(wps, 9)!.index).toBe(1); // clamped into the route
  });

  it('AT-V312-05 Google Map markers carry the waypoint index for click selection', () => {
    const wps = planned();
    const bad = { ...waypoint('x', 'Bad', NaN, NaN, 9) };
    const markers = buildMarkers([wps[0], bad, wps[1], wps[2]]);
    expect(markers.map((m) => m.waypointIndex)).toEqual([0, 2, 3]);
  });

  it('AT-V312-06 the Route Map puts the Conditions panel left of the map and selects waypoints on click', () => {
    const view = read('src/components/RouteMapView.tsx');
    const panelAt = view.indexOf('<WaypointConditionsPanel');
    expect(panelAt).toBeGreaterThan(0);
    expect(panelAt).toBeLessThan(view.indexOf('<GoogleRouteMap')); // first in the row: left side
    expect(view).toContain('onWaypointPress={setSelectedWaypoint}');
    expect(view).toContain('onPress={() => setSelectedWaypoint(idx)}');
    const panel = read('src/components/WaypointConditionsPanel.tsx');
    expect(panel).toContain('<SailingRose');
    expect(panel).toContain('boatHeading={c.heading}');
    expect(read('src/components/maps/GoogleRouteMap.web.tsx')).toContain('waypointPressRef.current?.(m.waypointIndex)');
    expect(read('src/components/maps/GoogleRouteMap.tsx')).toContain('onWaypointPress?.(m.waypointIndex)');
  });

  it('AT-V312-07 Compare Routes is on the Route tab only, not in the Passage Plan', () => {
    expect(read('src/screens/PassageScreen.tsx')).not.toContain('Compare Routes');
    expect(read('src/screens/RouteScreenEnhanced.tsx')).toContain('CompareRoutesModal');
  });
});
