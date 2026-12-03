import {
  buildCheckPoints,
  checkDaylightArrival,
  chooseSpeed,
  computeSummary,
  evaluatePoint,
  selectAlertsToNotify,
  severityFor,
} from '../analysis';
import { DEFAULT_MONITORING_SETTINGS } from '../config';
import { distanceNm } from '../geo';
import { ForecastPoint, MonitorAlert, MonitorWaypoint } from '../types';

const wp = (id: string, latitude: number, longitude: number, order: number, arrived = false): MonitorWaypoint => ({
  id,
  name: `WP ${id}`,
  latitude,
  longitude,
  order,
  arrived,
});

const forecast = (hour: number, windSpeed: number, extra: Partial<ForecastPoint> = {}): ForecastPoint => ({
  timestamp: new Date(Date.UTC(2025, 0, 1, hour)),
  windSpeed,
  windDirection: 90,
  gustSpeed: windSpeed + 5,
  waveHeight: 1,
  wavePeriod: 7,
  ...extra,
});

const point = { key: 'wp:a', label: 'WP a', location: { latitude: 30, longitude: -70 }, distanceNm: 42 };
const settings = DEFAULT_MONITORING_SETTINGS;

describe('buildCheckPoints', () => {
  // Roughly 300 nm due south along 70°W.
  const route = [wp('a', 32, -70, 0), wp('b', 27, -70, 1)];
  const boat = { latitude: 32, longitude: -70 };

  it('covers the whole remaining route: boat, waypoints and every 50 nm in between', () => {
    const points = buildCheckPoints(boat, route);
    expect(points[0].key).toBe('boat');
    expect(points[points.length - 1].key).toBe('wp:b');
    const legPoints = points.filter((p) => p.key.startsWith('leg:b:'));
    expect(legPoints.length).toBe(5);
    // Distances increase along the route.
    const distances = points.map((p) => p.distanceNm);
    expect([...distances].sort((x, y) => x - y)).toEqual(distances);
  });

  it('keeps leg point keys stable as the boat advances', () => {
    const before = buildCheckPoints(boat, route);
    const after = buildCheckPoints({ latitude: 31.2, longitude: -70 }, route.slice(1));
    const shared = after.filter((p) => p.key.startsWith('leg:'));
    for (const p of shared) {
      const match = before.find((q) => q.key === p.key)!;
      expect(match).toBeDefined();
      expect(distanceNm(match.location, p.location)).toBeLessThan(0.01);
    }
  });

  it('limits the number of points but always keeps the boat and destination', () => {
    const long = [wp('x', 40, -70, 0), wp('y', 20, -70, 1)];
    const points = buildCheckPoints({ latitude: 40, longitude: -70 }, long, 50, 8);
    expect(points).toHaveLength(8);
    expect(points[0].key).toBe('boat');
    expect(points[7].key).toBe('wp:y');
  });
});

describe('evaluatePoint', () => {
  it('returns nothing in benign conditions', () => {
    expect(evaluatePoint(point, [forecast(0, 12), forecast(3, 15)], settings)).toEqual([]);
  });

  it('raises one high-wind alert for the point, using the peak and onset', () => {
    const alerts = evaluatePoint(point, [forecast(0, 20), forecast(3, 27), forecast(6, 31), forecast(9, 28)], settings);
    const wind = alerts.filter((a) => a.type === 'high_wind');
    expect(wind).toHaveLength(1);
    expect(wind[0].severity).toBe('medium'); // 31 / 25 = 1.24
    expect(wind[0].startsAt).toEqual(new Date(Date.UTC(2025, 0, 1, 3)));
    expect(wind[0].peakAt).toEqual(new Date(Date.UTC(2025, 0, 1, 6)));
    expect(wind[0].key).toBe('high_wind:wp:a');
  });

  it('reports a storm instead of high wind above 40 kts', () => {
    const types = evaluatePoint(point, [forecast(0, 45)], settings).map((a) => a.type);
    expect(types).toContain('storm');
    expect(types).not.toContain('high_wind');
    expect(types).toContain('storm_handling');
  });

  it('skips wave alerts when there is no wave data, and raises them when there is', () => {
    const noWaves = evaluatePoint(point, [forecast(0, 10, { waveHeight: null })], settings);
    expect(noWaves).toEqual([]);
    const waves = evaluatePoint(point, [forecast(0, 10, { waveHeight: 4.5 })], settings);
    expect(waves.map((a) => [a.type, a.severity])).toEqual([['high_waves', 'high']]);
  });

  it('detects squalls from the gust spread', () => {
    const alerts = evaluatePoint(point, [forecast(0, 15, { gustSpeed: 33 })], settings);
    expect(alerts.map((a) => a.type)).toEqual(['squall']);
  });

  it('uses the storm handling equipment from the settings', () => {
    const withDrogue = {
      ...settings,
      stormHandling: { ...settings.stormHandling, hasJordanSeriesDrogue: true, defaultSeaRoomNm: 100 },
    };
    const alert = evaluatePoint(point, [forecast(0, 50)], withDrogue).find((a) => a.type === 'storm_handling')!;
    expect(alert.stormHandling?.tactic).toBe('run-off');
    expect(alert.severity).toBe('critical');
  });
});

describe('severityFor', () => {
  it('grades by how far over the limit', () => {
    expect([26, 30, 38, 50].map((v) => severityFor(v, 25))).toEqual(['low', 'medium', 'high', 'critical']);
  });
});

describe('selectAlertsToNotify', () => {
  const alert = (key: string, severity: MonitorAlert['severity']): MonitorAlert => ({
    key,
    type: 'high_wind',
    severity,
    location: { latitude: 0, longitude: 0 },
    locationLabel: '',
    distanceNm: 0,
    message: key,
  });

  it('notifies new alerts once, again only when they get worse, and again if they return after clearing', () => {
    const first = selectAlertsToNotify([alert('a', 'medium')], {});
    expect(first.toNotify.map((a) => a.key)).toEqual(['a']);

    const same = selectAlertsToNotify([alert('a', 'medium')], first.notified);
    expect(same.toNotify).toEqual([]);

    const easing = selectAlertsToNotify([alert('a', 'low')], same.notified);
    expect(easing.toNotify).toEqual([]);

    const worse = selectAlertsToNotify([alert('a', 'critical')], easing.notified);
    expect(worse.toNotify.map((a) => a.severity)).toEqual(['critical']);

    const cleared = selectAlertsToNotify([], worse.notified);
    expect(cleared.notified).toEqual({});
    const back = selectAlertsToNotify([alert('a', 'medium')], cleared.notified);
    expect(back.toNotify).toHaveLength(1);
  });
});

describe('speed and passage summary', () => {
  it('prefers reported speed, then derived, then 6 kts', () => {
    expect(chooseSpeed(7.2, 5)).toEqual({ knots: 7.2, source: 'reported' });
    expect(chooseSpeed(0, 5)).toEqual({ knots: 5, source: 'derived' });
    expect(chooseSpeed(undefined, 0.1)).toEqual({ knots: 6, source: 'assumed' });
  });

  it('measures the remaining distance through every waypoint, not straight to the last one', () => {
    const route = [wp('a', 0, 1, 0), wp('b', 1, 1, 1)];
    const summary = computeSummary({ latitude: 0, longitude: 0 }, route, { knots: 6, source: 'assumed' }, new Date(0));
    expect(summary.distanceRemainingNm).toBeCloseTo(120, 0);
    expect(summary.etaAt!.getTime()).toBeCloseTo(20 * 3600000, -5);
    expect(summary.nextWaypointName).toBe('WP a');
    expect(summary.destinationName).toBe('WP b');
  });
});

describe('checkDaylightArrival', () => {
  const nassau = wp('nas', 25.06, -77.345, 1);

  it('alerts for a night arrival and suggests a slower speed for first light', () => {
    const now = new Date('2024-12-03T17:00:00Z');
    const summary = computeSummary({ latitude: 25.06, longitude: -76.0 }, [nassau], { knots: 6, source: 'reported' }, now);
    // ~73 nm at 6 kts → ~05:10 UTC, local night
    const alert = checkDaylightArrival(nassau, summary, now)!;
    expect(alert.type).toBe('daytime_arrival');
    expect(alert.recommendation).toMatch(/Slow to about \d+\.\d kts/);
  });

  it('is quiet for a daylight arrival', () => {
    const now = new Date('2024-12-03T12:00:00Z');
    const summary = computeSummary({ latitude: 25.06, longitude: -77.0 }, [nassau], { knots: 6, source: 'reported' }, now);
    expect(checkDaylightArrival(nassau, summary, now)).toBeNull();
  });
});
