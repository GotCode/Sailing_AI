/**
 * Feature: Google Maps route display (default map). Tests the platform-independent map model
 * that both the native (react-native-maps) and web (Maps JavaScript API) renderers draw from.
 */
import {
  HAZARD_RADIUS_NM,
  MAP_COLORS,
  buildHazards,
  buildMarkers,
  buildSegments,
  framingPoints,
} from '../../src/components/maps/mapModel';
import { bahamasRoute, waypoint } from './fixtures';

describe('Feature: Route on Google Maps', () => {
  it('AT-MAP-01 every waypoint gets a marker: green start, red end, highlighted current leg', () => {
    const markers = buildMarkers(bahamasRoute().waypoints, 1);
    expect(markers.map((m) => m.role)).toEqual(['start', 'current', 'end']);
    expect(markers[0].color).toBe(MAP_COLORS.start);
    expect(markers[2].color).toBe(MAP_COLORS.end);
    expect(markers[1].title).toBe('2. Bimini');
  });

  it('AT-MAP-02 waypoints already passed are greyed out', () => {
    const route = bahamasRoute();
    route.waypoints.splice(2, 0, waypoint('wp-x', 'Gun Cay', 25.57, -79.3, 2));
    const markers = buildMarkers(route.waypoints, 2);
    expect(markers.map((m) => m.role)).toEqual(['start', 'passed', 'current', 'end']);
  });

  it('AT-MAP-03 legs are drawn dashed blue when sailing and green when motoring', () => {
    const route = bahamasRoute();
    route.waypoints[2].useEngine = true;
    const segs = buildSegments(route.waypoints);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ mode: 'sail', color: MAP_COLORS.sail });
    expect(segs[1]).toMatchObject({ mode: 'motor', color: MAP_COLORS.motor });
  });

  it('AT-MAP-04 storms and squalls are drawn as hazard circles with realistic radii', () => {
    const hz = buildHazards([
      { lat: 25.7, lon: -79.8, type: 'storm' },
      { lat: 25.6, lon: -79.5, type: 'squall' },
    ]);
    expect(hz[0].radiusMeters).toBeCloseTo(HAZARD_RADIUS_NM.storm * 1852);
    expect(hz[1].radiusMeters).toBeCloseTo(HAZARD_RADIUS_NM.squall * 1852);
    expect(hz[0].strokeColor).not.toBe(hz[1].strokeColor);
  });

  it('AT-MAP-05 the camera frames the whole route, the boat and any hazards', () => {
    const pts = framingPoints({
      waypoints: bahamasRoute().waypoints,
      boatPosition: { latitude: 25.74, longitude: -79.9 },
      stormLocations: [{ lat: 26.2, lon: -79.0, type: 'storm' }],
    });
    expect(pts).toHaveLength(5);
  });

  it('AT-MAP-06 invalid coordinates are never sent to the map SDK', () => {
    const route = bahamasRoute();
    route.waypoints[1].latitude = Number.NaN;
    expect(buildMarkers(route.waypoints)).toHaveLength(2);
    expect(buildSegments(route.waypoints)).toHaveLength(1);
    expect(buildHazards([{ lat: 200, lon: 0, type: 'storm' }])).toHaveLength(0);
  });
});
