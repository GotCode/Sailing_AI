/**
 * v3.1.3 Passage Auto Logging when location is refused or the GPS does not answer:
 * the entry uses the device's last GPS fix or the Sailing tab's GPS tracking (no older than
 * 15 min; the simulated boat only in the demo); otherwise the error says how to allow location.
 */
import * as fs from 'fs';
import * as path from 'path';
import { ensureLocationPermission, LocationApi, LocationPermissionError, readFix } from '../../src/services/passageLogger';
import { publishPosition, resetPositionBusForTests } from '../../src/services/positionBus';

const NOW = new Date('2026-12-09T07:00:00Z');
const MIN = 60000;
const coords = { latitude: 57.5, longitude: 11.2, speed: 3, heading: 20 };

function api(o: { status?: string; canAskAgain?: boolean; requested?: string; gps?: 'ok' | 'fail'; last?: boolean } = {}) {
  const calls = { request: 0 };
  const loc: LocationApi = {
    getForegroundPermissionsAsync: async () => ({ status: o.status ?? 'granted', canAskAgain: o.canAskAgain ?? true }),
    requestForegroundPermissionsAsync: async () => (calls.request++, { status: o.requested ?? 'denied', canAskAgain: false }),
    getCurrentPositionAsync: async () => {
      if (o.gps === 'fail') throw new Error('timeout');
      return { coords };
    },
    getLastKnownPositionAsync: async () => (o.last ? { coords: { ...coords, latitude: 57.4 }, timestamp: NOW.getTime() - 5 * MIN } : null),
  };
  return { loc, calls };
}

describe('Passage Auto Logging location (v3.1.3)', () => {
  beforeEach(resetPositionBusForTests);

  it('AT-V313-LOG-01 GPS allowed: the entry uses the GPS', async () => {
    const fix = await readFix(api().loc, NOW, false, 'web');
    expect(fix.source).toBe('gps');
    expect(fix.position.latitude).toBe(57.5);
    expect(fix.sogKts).toBeCloseTo(5.83, 1);
  });

  it('AT-V313-LOG-02 location refused: the Sailing tab GPS tracking (≤ 15 min old) is used', async () => {
    publishPosition({ position: { latitude: 57.1, longitude: 11 }, sogKts: 6, headingDeg: 10, source: 'gps', at: new Date(NOW.getTime() - 3 * MIN) });
    const { loc, calls } = api({ status: 'denied', canAskAgain: false });
    const fix = await readFix(loc, NOW, false, 'web');
    expect(fix).toMatchObject({ source: 'tracking', position: { latitude: 57.1 } });
    expect(calls.request).toBe(0); // cannot ask again: no question
  });

  it('AT-V313-LOG-03 an old or simulated position is not logged as real (simulation only in the demo)', async () => {
    publishPosition({ position: { latitude: 57.1, longitude: 11 }, sogKts: 6, headingDeg: 10, source: 'gps', at: new Date(NOW.getTime() - 20 * MIN) });
    await expect(readFix(api({ status: 'denied' }).loc, NOW, false, 'web')).rejects.toBeInstanceOf(LocationPermissionError);
    publishPosition({ position: { latitude: 57.2, longitude: 11 }, sogKts: null, headingDeg: null, source: 'simulation', at: NOW });
    await expect(readFix(api({ status: 'denied' }).loc, NOW, false, 'web')).rejects.toThrow(/Allow location for this site/);
    expect((await readFix(api({ status: 'denied' }).loc, NOW, true, 'web')).source).toBe('simulation');
  });

  it('AT-V313-LOG-04 GPS allowed but not answering: the last GPS fix is used', async () => {
    const fix = await readFix(api({ gps: 'fail', last: true }).loc, NOW, false, 'ios');
    expect(fix).toMatchObject({ source: 'last-gps', position: { latitude: 57.4 } });
    await expect(readFix(api({ gps: 'fail' }).loc, NOW, false, 'ios')).rejects.toThrow('No GPS position: timeout');
  });

  it('AT-V313-LOG-05 the refusal message says how to allow location on each platform', () => {
    expect(new LocationPermissionError('web').message).toContain('browser');
    expect(new LocationPermissionError('ios').message).toContain('Settings → Sailing AI → Location');
    expect(new LocationPermissionError('android').message).toContain('Settings → Apps → Sailing AI');
  });

  it('AT-V313-LOG-06 location is asked for when logging starts; the Sailing tab publishes its positions', async () => {
    expect(await ensureLocationPermission(api({ status: 'denied', requested: 'granted' }).loc)).toBe(true);
    expect(await ensureLocationPermission(api({ status: 'denied' }).loc)).toBe(false);
    const panel = fs.readFileSync(path.join(__dirname, '../../src/components/AutoLoggingPanel.tsx'), 'utf8');
    expect(panel).toContain('await ensureLocationPermission()');
    const sailing = fs.readFileSync(path.join(__dirname, '../../src/screens/SailingScreenEnhanced.tsx'), 'utf8');
    expect(sailing).toContain("source: 'gps',");
    expect(sailing).toContain("source: 'simulation'");
  });
});
