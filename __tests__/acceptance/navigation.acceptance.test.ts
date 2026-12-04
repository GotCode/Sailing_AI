/**
 * Feature: Navigation Tracking & Recommendations (README > Sailing Tab "Navigation
 * Recommendations", Technical Details > "Navigation Tracking", Tide/Current input).
 */
import { NavigationService } from '../../src/services/navigationService';
import {
  calculateBearing,
  calculateCourseToSteer,
  calculateCourseWithTide,
  calculateDistance,
  calculateETA,
} from '../../src/utils/sailingCalculations';
import { SailingData, SailingMode, WindForecast } from '../../src/types/sailing';
import { bahamasRoute, northOf } from './fixtures';

function sailingDataAt(latitude: number, longitude: number, boatSpeed = 6): SailingData {
  return {
    gpsCoordinates: { latitude, longitude },
    heading: 90,
    windSpeed: 12,
    trueWindAngle: 90,
    boatHeading: 90,
    boatSpeed,
    timestamp: new Date(),
  };
}

const forecast: WindForecast = {
  timestamp: new Date(),
  windSpeed: 14,
  windDirection: 0, // northerly -> beam reach on an eastbound leg
  direction: 0,
  gustSpeed: 18,
  waveHeight: 1,
};

describe('Feature: Navigation maths', () => {
  it('AT-NAV-01 distance is in nautical miles (1° of latitude ≈ 60 nm)', () => {
    expect(calculateDistance({ latitude: 0, longitude: 0 }, { latitude: 1, longitude: 0 })).toBeCloseTo(60.04, 1);
  });

  it('AT-NAV-02 Miami -> Bimini is ~48 nm on a bearing of ~93°', () => {
    const [miami, bimini] = bahamasRoute().waypoints;
    expect(calculateDistance(miami, bimini)).toBeCloseTo(48.4, 0);
    expect(calculateBearing(miami, bimini)).toBeGreaterThan(90);
    expect(calculateBearing(miami, bimini)).toBeLessThan(95);
  });

  it('AT-NAV-03 bearings are true compass bearings in [0, 360)', () => {
    const origin = { latitude: 10, longitude: 10 };
    expect(calculateBearing(origin, { latitude: 11, longitude: 10 })).toBeCloseTo(0, 0);
    expect(calculateBearing(origin, { latitude: 9, longitude: 10 })).toBeCloseTo(180, 0);
    expect(calculateBearing(origin, { latitude: 10, longitude: 9 })).toBeCloseTo(270, 0);
  });

  it('AT-NAV-04 ETA: 12 nm at 6 kts is 120 minutes', () => {
    expect(calculateETA(12, 6)).toBeCloseTo(120);
  });

  it('AT-NAV-05 tide/current is added as a vector to give course and speed over ground', () => {
    // Steering north at 6 kts with a 2 kt current setting east
    const { adjustedCourse, speedOverGround } = calculateCourseWithTide(0, 6, 2, 90);
    expect(speedOverGround).toBeCloseTo(Math.sqrt(40), 3);
    expect(adjustedCourse).toBeCloseTo(18.43, 1);
  });

  it('AT-NAV-05b course to steer compensates for current so the track stays on the bearing', () => {
    // Want to track east (090) at 6 kts through the water; 2 kt current sets north (000)
    const cts = calculateCourseToSteer(90, 6, 2, 0);
    expect(cts.achievable).toBe(true);
    expect(cts.courseToSteer).toBeCloseTo(109.47, 1); // steer south of east, into the set
    expect(cts.speedOverGround).toBeCloseTo(5.657, 2);

    // Steering the CTS through the current really produces a 090 track
    const ground = calculateCourseWithTide(cts.courseToSteer, 6, 2, 0);
    expect(ground.adjustedCourse).toBeCloseTo(90, 3);
  });

  it('AT-NAV-05c a cross-current stronger than boat speed is flagged as not achievable', () => {
    const cts = calculateCourseToSteer(90, 2, 4, 0);
    expect(cts.achievable).toBe(false);
  });
});

describe('Feature: Waypoint tracking', () => {
  it('AT-NAV-06 arrival is detected within 0.1 nm of the waypoint and tracking advances', () => {
    const nav = new NavigationService();
    const route = bahamasRoute();
    nav.setRoute(route);
    const first = route.waypoints[0];

    const far = northOf(first.latitude, first.longitude, 0.2);
    expect(nav.updateNavigation(sailingDataAt(far.latitude, far.longitude)).arrivedAtWaypoint).toBe(false);

    const near = northOf(first.latitude, first.longitude, 0.05);
    const result = nav.updateNavigation(sailingDataAt(near.latitude, near.longitude));
    expect(result.arrivedAtWaypoint).toBe(true);
    expect(result.waypoint?.name).toBe('Miami');
    expect(result.waypoint?.arrivalTime).toBeInstanceOf(Date);
    expect(nav.getCurrentWaypointIndex()).toBe(1);
  });

  it('AT-NAV-07 the route is complete once every waypoint has been reached', () => {
    const nav = new NavigationService();
    const route = bahamasRoute();
    nav.setRoute(route);

    for (const wp of route.waypoints) {
      expect(nav.isRouteComplete()).toBe(false);
      nav.updateNavigation(sailingDataAt(wp.latitude, wp.longitude));
    }
    expect(nav.isRouteComplete()).toBe(true);
  });

  it('AT-NAV-08 activating a route resets previous arrivals', () => {
    const nav = new NavigationService();
    const route = bahamasRoute();
    route.waypoints[0].arrived = true;
    nav.setRoute(route);
    expect(route.waypoints.every((wp) => !wp.arrived)).toBe(true);
  });

  it('AT-NAV-09 distance travelled accumulates from GPS fixes', () => {
    const nav = new NavigationService();
    nav.setRoute(bahamasRoute());
    nav.updateNavigation(sailingDataAt(25, -80));
    nav.updateNavigation(sailingDataAt(25 + 1 / 60, -80));
    nav.updateNavigation(sailingDataAt(25 + 2 / 60, -80));
    expect(nav.getDistanceTraveled()).toBeCloseTo(2, 1);
  });
});

describe('Feature: Navigation recommendation to next waypoint', () => {
  it('AT-NAV-10 gives distance, bearing, heading, sail plan and ETA to the next waypoint', async () => {
    const nav = new NavigationService();
    const route = bahamasRoute();
    nav.setRoute(route);
    const [miami, bimini] = route.waypoints;
    nav.updateNavigation(sailingDataAt(miami.latitude, miami.longitude)); // arrive at Miami

    const rec = await nav.getNavigationRecommendation(
      sailingDataAt(miami.latitude, miami.longitude),
      forecast,
      SailingMode.SPEED
    );

    expect(rec).not.toBeNull();
    expect(rec!.nextWaypoint.name).toBe(bimini.name);
    expect(rec!.distance).toBeCloseTo(48.4, 0);
    expect(rec!.bearing).toBeGreaterThan(90);
    expect(rec!.recommendedHeading).toBeCloseTo(rec!.bearing, 5); // no tide given
    expect(rec!.sailConfiguration.mainSail).toBe(true);
    expect(rec!.estimatedTimeToArrival).toBeGreaterThan(0);
  });

  it('AT-NAV-11 crossing the Gulf Stream: heading is corrected INTO the current', async () => {
    const nav = new NavigationService();
    const route = bahamasRoute();
    nav.setRoute(route);
    const [miami] = route.waypoints;
    const data = sailingDataAt(miami.latitude, miami.longitude);
    nav.updateNavigation(data); // arrive at Miami; next leg is Miami -> Bimini (~093°)

    const noTide = await nav.getNavigationRecommendation(data, forecast, SailingMode.SPEED);
    const withGulfStream = await nav.getNavigationRecommendation(data, forecast, SailingMode.SPEED, {
      speed: 2.5,
      direction: 0, // Gulf Stream sets north
    });

    // Current pushes north, so the boat must steer further south (a larger bearing) than the rhumb line
    expect(withGulfStream!.recommendedHeading).toBeGreaterThan(noTide!.recommendedHeading + 5);
    // ...and the passage takes longer than in slack water
    expect(withGulfStream!.estimatedTimeToArrival).toBeGreaterThan(noTide!.estimatedTimeToArrival);
  });

  it('AT-NAV-12 no recommendation once the route is complete', async () => {
    const nav = new NavigationService();
    const route = bahamasRoute();
    nav.setRoute(route);
    route.waypoints.forEach((wp) => nav.updateNavigation(sailingDataAt(wp.latitude, wp.longitude)));

    expect(await nav.getNavigationRecommendation(sailingDataAt(25.55, -79.27), forecast, SailingMode.SPEED)).toBeNull();
  });
});
