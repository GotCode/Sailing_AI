/**
 * Feature: Mixed sailing mode - balances speed and comfort. When conditions are comfortable it
 * sails for speed; when they are not, it reduces speed (comfort sail plan) and/or adds distance
 * (tacking wider upwind, gybing downwind instead of a rolling dead run).
 */
import {
  assessComfort,
  planComfortRouting,
  recommendSailConfiguration,
} from '../../src/utils/sailingCalculations';
import { SailingMode, WindForecast } from '../../src/types/sailing';

// Route planning gets its forecasts through the weather-source layer (GRIB / Windy / Open-Meteo)
const mockGetPointForecast = jest.fn();
jest.mock('../../src/services/weatherSource', () => ({
  getPointForecast: (...args: unknown[]) => mockGetPointForecast(...args),
}));

import { planRoute } from '../../src/services/routePlanningService';
import { LAGOON_440_POLAR } from '../../src/data/lagoon440Polar';

const rad = (d: number) => (d * Math.PI) / 180;

describe('Feature: Ride comfort assessment', () => {
  it('AT-MIXED-01 calm, reaching conditions are comfortable', () => {
    const c = assessComfort(12, 110, 0.5);
    expect(c.level).toBe('comfortable');
    expect(c.factors).toEqual([]);
  });

  it('AT-MIXED-02 comfort falls as wind, sea and a bad point of sail add up', () => {
    const beam = assessComfort(18, 100, 1.2).score;
    const closeHauled = assessComfort(18, 45, 1.2).score;
    const roughCloseHauled = assessComfort(24, 45, 2.8);
    expect(closeHauled).toBeLessThan(beam);
    expect(roughCloseHauled.score).toBeLessThan(closeHauled);
    expect(roughCloseHauled.level).toBe('uncomfortable');
    expect(roughCloseHauled.factors.join(' ')).toMatch(/slamming/);
  });

  it('AT-MIXED-03 a dead run in following seas is flagged for rolling', () => {
    const c = assessComfort(20, 175, 2.0);
    expect(c.factors.join(' ')).toMatch(/rolling/);
  });
});

describe('Feature: Mixed mode sail plan (reduce speed when uncomfortable)', () => {
  it('AT-MIXED-04 in comfortable conditions Mixed sails exactly like Speed mode', () => {
    const mixed = recommendSailConfiguration(12, 140, SailingMode.MIXED, undefined, { waveHeight: 0.5 });
    const speed = recommendSailConfiguration(12, 140, SailingMode.SPEED, undefined, { waveHeight: 0.5 });
    expect(mixed.configuration).toEqual(speed.configuration);
    expect(mixed.expectedSpeed).toBe(speed.expectedSpeed);
    expect(mixed.effectiveMode).toBe(SailingMode.SPEED);
  });

  it('AT-MIXED-05 in uncomfortable conditions Mixed switches to the comfort plan and gives up speed', () => {
    // 18 kts broad reach in a very rough 3.8 m sea
    const mixed = recommendSailConfiguration(18, 140, SailingMode.MIXED, undefined, { waveHeight: 3.8 });
    const speed = recommendSailConfiguration(18, 140, SailingMode.SPEED, undefined, { waveHeight: 3.8 });
    const comfort = recommendSailConfiguration(18, 140, SailingMode.COMFORT, undefined, { waveHeight: 3.8 });

    expect(mixed.comfort?.level).toBe('uncomfortable');
    expect(mixed.effectiveMode).toBe(SailingMode.COMFORT);
    expect(mixed.configuration).toEqual(comfort.configuration);
    expect(mixed.configuration.asymmetrical || mixed.configuration.spinnaker).toBe(false);
    expect(mixed.expectedSpeed).toBeLessThan(speed.expectedSpeed);
    expect(mixed.description).toMatch(/Mixed: eased for comfort/);
  });

  it('AT-MIXED-06 in moderate conditions Mixed keeps its balanced plan', () => {
    const mixed = recommendSailConfiguration(19, 140, SailingMode.MIXED, undefined, { waveHeight: 2.6 });
    expect(mixed.comfort?.level).toBe('moderate');
    expect(mixed.effectiveMode).toBe(SailingMode.MIXED);
  });
});

describe('Feature: Mixed mode routing (add distance when uncomfortable)', () => {
  it('AT-MIXED-07 rough head seas: Mixed tacks at 60° (more distance) while Speed points at 45°', () => {
    const mixed = planComfortRouting(20, 24, 2.8, SailingMode.MIXED);
    const speed = planComfortRouting(20, 24, 2.8, SailingMode.SPEED);

    expect(speed).toMatchObject({ tactic: 'tack', sailedTWA: 45 });
    expect(speed.distanceFactor).toBeCloseTo(Math.cos(rad(20)) / Math.cos(rad(45)), 6);

    expect(mixed).toMatchObject({ tactic: 'tack', sailedTWA: 60 });
    expect(mixed.distanceFactor).toBeCloseTo(Math.cos(rad(20)) / Math.cos(rad(60)), 6);
    expect(mixed.distanceFactor).toBeGreaterThan(speed.distanceFactor);
    expect(mixed.note).toMatch(/for comfort/);
  });

  it('AT-MIXED-08 calm head wind: Mixed points as high as Speed mode (no extra distance)', () => {
    const mixed = planComfortRouting(20, 10, 0.4, SailingMode.MIXED);
    expect(mixed.sailedTWA).toBe(45);
    expect(mixed.distanceFactor).toBeCloseTo(planComfortRouting(20, 10, 0.4, SailingMode.SPEED).distanceFactor, 9);
  });

  it('AT-MIXED-09 rough dead run: Mixed gybes downwind at 150° instead of rolling', () => {
    const mixed = planComfortRouting(175, 22, 2.6, SailingMode.MIXED);
    const speed = planComfortRouting(175, 22, 2.6, SailingMode.SPEED);
    expect(speed).toMatchObject({ tactic: 'direct', distanceFactor: 1 });
    expect(mixed).toMatchObject({ tactic: 'gybe', sailedTWA: 150 });
    expect(mixed.distanceFactor).toBeCloseTo(Math.cos(rad(5)) / Math.cos(rad(30)), 6);
  });

  it('AT-MIXED-10 a reaching leg is sailed direct in every mode', () => {
    for (const mode of [SailingMode.SPEED, SailingMode.MIXED, SailingMode.COMFORT]) {
      expect(planComfortRouting(95, 25, 3, mode)).toMatchObject({ tactic: 'direct', distanceFactor: 1 });
    }
  });

  it('AT-MIXED-11 Comfort mode always keeps 60-150°, whatever the conditions', () => {
    expect(planComfortRouting(30, 8, 0.2, SailingMode.COMFORT).sailedTWA).toBe(60);
    expect(planComfortRouting(170, 8, 0.2, SailingMode.COMFORT).sailedTWA).toBe(150);
  });
});

describe('Feature: Route planning with Mixed mode', () => {
  const start = { latitude: 25.0, longitude: -80.0 };
  const destination = { latitude: 26.0, longitude: -80.0 }; // 60 nm due north

  function weather(windSpeed: number, waveHeight: number) {
    const forecast: WindForecast = {
      timestamp: new Date(),
      windSpeed,
      windDirection: 0, // from the north: dead on the nose
      direction: 0,
      gustSpeed: windSpeed + 4,
      waveHeight,
    };
    mockGetPointForecast.mockResolvedValue({ forecasts: [forecast], source: 'windy' });
  }

  async function plan(mode: SailingMode, polar?: typeof LAGOON_440_POLAR) {
    const route = await planRoute({
      polar,
      startPoint: start,
      destination,
      sailingMode: mode,
      windThreshold: 5,
      avoidStorms: true,
      ensureDaytimeArrival: false,
      maxDailyDistance: 200,
      preferredWaypointInterval: 20,
      startDate: new Date('2026-06-01T08:00:00Z'),
    });
    const last = route.waypoints[route.waypoints.length - 1];
    return { route, hours: last.elapsedTime ?? 0 };
  }

  beforeEach(() => mockGetPointForecast.mockReset());

  it('AT-MIXED-12 rough head seas: the Mixed plan tacks wider for comfort and takes longer than Speed', async () => {
    weather(26, 2.8);
    const speed = await plan(SailingMode.SPEED);
    const mixed = await plan(SailingMode.MIXED);

    const leg = mixed.route.waypoints[1];
    expect(leg.routingTactic).toBe('tack');
    expect(leg.comfortLevel).not.toBe('comfortable');
    expect(leg.routingNote).toMatch(/comfort/);
    expect(leg.sailedDistanceFactor).toBeGreaterThan(speed.route.waypoints[1].sailedDistanceFactor ?? 1);
    expect(mixed.hours).toBeGreaterThan(speed.hours);
  });

  it('AT-MIXED-13 calm head wind: Mixed and Speed plans take the same time', async () => {
    weather(12, 0.4);
    const speed = await plan(SailingMode.SPEED);
    const mixed = await plan(SailingMode.MIXED);
    expect(mixed.hours).toBeCloseTo(speed.hours, 6);
  });

  it('AT-MIXED-14 leg times come from the polar speed and the distance actually sailed', async () => {
    weather(12, 0.4);
    const { route } = await plan(SailingMode.SPEED);
    const leg = route.waypoints[1];
    expect(leg.legTime).toBeCloseTo(((leg.legDistance ?? 0) * (leg.sailedDistanceFactor ?? 1)) / (leg.sog ?? 1), 2);
    expect(leg.sog).toBeGreaterThan(2.5);
  });

  it('AT-PCLOUD-05 route planning uses the polar chosen on the Polar tab', async () => {
    weather(12, 0.4);
    const faster = {
      ...LAGOON_440_POLAR,
      name: 'Faster cat',
      polarData: LAGOON_440_POLAR.polarData.map((pd) => ({
        ...pd,
        curves: pd.curves.map((c) => ({ ...c, points: c.points.map((pt) => ({ ...pt, speed: pt.speed * 1.2 })) })),
      })),
    };
    const factory = await plan(SailingMode.SPEED);
    const custom = await plan(SailingMode.SPEED, faster);
    expect(custom.hours).toBeLessThan(factory.hours);
  });
});
