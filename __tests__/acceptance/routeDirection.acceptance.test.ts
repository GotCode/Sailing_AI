/**
 * Route direction (v3.1.4 fix): Oslo → Copenhagen sails south-south-east. The planned courses,
 * the waypoint conditions and the Route Review & Edit wind rose must all point that way; the
 * rose pointed north (000°) when there was no live position, the reverse of this route.
 *
 * Forecasts are test doubles (no network).
 */
import * as fs from 'fs';
import * as path from 'path';
import { SailingMode, WindForecast } from '../../src/types/sailing';

const mockGetPointForecast = jest.fn();
jest.mock('../../src/services/weatherSource', () => ({
  ...jest.requireActual('../../src/services/weatherSource'),
  getPointForecast: (...args: unknown[]) => mockGetPointForecast(...args),
}));

import { planRoute } from '../../src/services/routePlanningService';
import { waypointConditions } from '../../src/utils/waypointConditions';
import { firstLeg } from '../../src/utils/waypointForecast';

const OSLO = { latitude: 59.9, longitude: 10.7 };
const COPENHAGEN = { latitude: 55.7, longitude: 12.6 };
const HOUR = 3600000;

function easterly(): WindForecast[] {
  const t0 = new Date('2026-06-01T06:00:00Z').getTime();
  return Array.from({ length: 30 }, (_, k) => ({ timestamp: new Date(t0 + k * 3 * HOUR), windSpeed: 12, windDirection: 80, direction: 80, gustSpeed: 16, waveHeight: 1 }));
}

const config = (startPoint: typeof OSLO, destination: typeof OSLO) => ({
  startPoint,
  destination,
  sailingMode: SailingMode.MIXED,
  windThreshold: 5,
  avoidStorms: true,
  ensureDaytimeArrival: false,
  maxDailyDistance: 200,
  preferredWaypointInterval: 40,
  startDate: new Date('2026-06-01T08:00:00Z'),
});

const angleTo = (a: number, b: number) => Math.abs((((a - b) % 360) + 540) % 360 - 180);

describe('Route direction', () => {
  beforeEach(() => mockGetPointForecast.mockResolvedValue({ forecasts: easterly(), source: 'open-meteo' }));

  it('AT-V314-13 Oslo → Copenhagen is planned south-south-east (about 166°), and the reverse about 347°', async () => {
    const south = await planRoute(config(OSLO, COPENHAGEN));
    const wps = south.waypoints;
    expect(wps[0].latitude).toBeCloseTo(59.9, 1);
    expect(wps[wps.length - 1].latitude).toBeCloseTo(55.7, 1);
    for (let i = 1; i < wps.length; i++) {
      expect(angleTo(wps[i].cog!, 166)).toBeLessThan(3); // each leg heads to Copenhagen
      expect(wps[i].latitude).toBeLessThan(wps[i - 1].latitude); // southward, waypoint by waypoint
    }
    // Waypoint conditions: the course and the wind side
    const c = waypointConditions(wps, 0)!;
    expect(angleTo(c.heading, 166)).toBeLessThan(3);
    expect(c.tack).toBe('port'); // wind from 080° on a 166° course comes over the port side

    const north = await planRoute(config(COPENHAGEN, OSLO));
    for (let i = 1; i < north.waypoints.length; i++) expect(angleTo(north.waypoints[i].cog!, 347)).toBeLessThan(3);
  });

  it('AT-V314-14 the Route Review & Edit wind rose sails the route\'s first leg when there is no live position', async () => {
    const south = await planRoute(config(OSLO, COPENHAGEN));
    const leg = firstLeg(south.waypoints)!;
    expect(angleTo(leg.course, 166)).toBeLessThan(3);
    expect([leg.from, leg.to]).toEqual(['Start', 'Waypoint 1']);
    expect(leg.distance).toBeGreaterThan(30);
    // Hand-made route without planned courses: the rhumb line
    const plain = south.waypoints.map((w) => ({ ...w, cog: undefined }));
    expect(angleTo(firstLeg(plain)!.course, 166)).toBeLessThan(3);
    expect(firstLeg([south.waypoints[0]])).toBeNull();

    const panel = fs.readFileSync(path.join(__dirname, '../../src/components/SailingConditionsPanel.tsx'), 'utf8');
    expect(panel).toContain('const heading = live?.headingDeg ?? planLeg?.course ?? 0;');
    expect(panel).not.toContain('const heading = live?.headingDeg ?? 0;'); // the old north-up fallback
    expect(panel).toContain('windDirection={windDirection}');
    expect(panel).toContain('testID="sailing-conditions-course"');
  });
});
