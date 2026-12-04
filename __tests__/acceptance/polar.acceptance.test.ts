/**
 * Feature: Polar Diagram Tab (README: Lagoon 440 polar data, VMG, JSON/CSV export, import).
 */
import { LAGOON_440_POLAR, POLAR_TARGET_TWS, densifyPolarCurves, findOptimalVMG, getSpeedFromPolar } from '../../src/data/lagoon440Polar';
import {
  exportPolarToCSV,
  exportPolarToJSON,
  importPolarFromJSON,
  validatePolar,
} from '../../src/utils/polarImportExport';
import { writtenFiles } from '../mocks/expo-file-system';

describe('Feature: Lagoon 440 polar data', () => {
  it('AT-POL-01 the factory polar is valid and covers 6 sail configurations', () => {
    expect(validatePolar(LAGOON_440_POLAR)).toEqual({ valid: true, errors: [] });
    expect(LAGOON_440_POLAR.polarData).toHaveLength(6);
  });

  it('AT-POL-02 every curve stays within the 40-180° TWA range', () => {
    for (const config of LAGOON_440_POLAR.polarData) {
      for (const curve of config.curves) {
        for (const point of curve.points) {
          expect(point.twa).toBeGreaterThanOrEqual(40);
          expect(point.twa).toBeLessThanOrEqual(180);
          expect(point.speed).toBeGreaterThanOrEqual(0);
        }
      }
    }
  });

  it('AT-POL-03 the primary Main + Jib configuration has 8+ wind-speed curves', () => {
    const mainJib = LAGOON_440_POLAR.polarData.find((p) => p.sailConfig === 'Main + Jib');
    expect(mainJib).toBeDefined();
    expect(mainJib!.curves.length).toBeGreaterThanOrEqual(8);
  });

  it('AT-POL-04 every sail configuration has 8+ wind-speed curves (gap G-11)', () => {
    for (const config of LAGOON_440_POLAR.polarData) {
      expect(config.curves.length).toBeGreaterThanOrEqual(8);
    }
  });

  it('AT-POL-04b published curves are unchanged and generated curves are flagged as estimated', () => {
    const spin = LAGOON_440_POLAR.polarData.find((p) => p.sailConfig === 'Main + Spinnaker')!;
    const published = spin.curves.filter((c) => !c.estimated);
    expect(published.map((c) => c.tws)).toEqual([10, 14, 18]);
    expect(published[0].points.find((p) => p.twa === 135)?.speed).toBe(10.1);
    expect(spin.curves.filter((c) => c.estimated).map((c) => c.tws)).toEqual([6, 8, 12, 16, 20]);
    expect(LAGOON_440_POLAR.polarData.find((p) => p.sailConfig === 'Main + Jib')!.curves.every((c) => !c.estimated)).toBe(true);
  });

  it('AT-POL-04c estimated speeds are consistent: they rise with wind and sit between published neighbours', () => {
    for (const config of LAGOON_440_POLAR.polarData) {
      const curves = [...config.curves].sort((a, b) => a.tws - b.tws);
      const twas = curves[0].points.map((p) => p.twa);
      for (const twa of twas) {
        const speeds = curves.map((c) => c.points.find((p) => p.twa === twa)?.speed ?? NaN);
        for (let i = 1; i < speeds.length; i++) expect(speeds[i]).toBeGreaterThanOrEqual(speeds[i - 1] - 0.05);
      }
    }
    const asym = LAGOON_440_POLAR.polarData.find((p) => p.sailConfig === 'Main + Asymmetrical')!;
    const at = (tws: number) => asym.curves.find((c) => c.tws === tws)!.points.find((p) => p.twa === 120)!.speed;
    expect(at(12)).toBeGreaterThan(at(10));
    expect(at(12)).toBeLessThan(at(14));
  });

  it('AT-POL-04d densifying is idempotent and only fills the listed configurations', () => {
    const again = densifyPolarCurves(LAGOON_440_POLAR);
    expect(again.polarData.map((p) => p.curves.length)).toEqual(LAGOON_440_POLAR.polarData.map((p) => p.curves.length));
    expect(Object.keys(POLAR_TARGET_TWS)).not.toContain('Main + Jib');
  });

  it('AT-POL-05 boat speed increases with wind speed on a beam reach (interpolated)', () => {
    const at8 = getSpeedFromPolar(LAGOON_440_POLAR, 8, 90, 'Main + Jib');
    const at11 = getSpeedFromPolar(LAGOON_440_POLAR, 11, 90, 'Main + Jib');
    const at14 = getSpeedFromPolar(LAGOON_440_POLAR, 14, 90, 'Main + Jib');
    expect(at11).toBeGreaterThan(at8);
    expect(at14).toBeGreaterThan(at11);
  });

  it('AT-POL-06 optimal VMG angles: upwind below 90°, downwind above 90°', () => {
    const vmg = findOptimalVMG(LAGOON_440_POLAR, 12, 'Main + Jib');
    expect(vmg.upwind.twa).toBeLessThan(90);
    expect(vmg.upwind.vmg).toBeGreaterThan(0);
    expect(vmg.downwind.twa).toBeGreaterThan(90);
    expect(vmg.downwind.vmg).toBeGreaterThan(0);
  });
});

describe('Feature: Polar import / export', () => {
  it('AT-POL-07 JSON export re-imports to an equivalent, valid polar', async () => {
    const path = await exportPolarToJSON(LAGOON_440_POLAR);
    expect(path).toMatch(/\.json$/);

    const imported = importPolarFromJSON(writtenFiles.get(path)!);
    expect(validatePolar(imported).valid).toBe(true);
    expect(imported.polarData).toEqual(LAGOON_440_POLAR.polarData);
    expect(imported.createdAt).toBeInstanceOf(Date);
  });

  it('AT-POL-08 importing a file that is not a polar is rejected with a clear error', () => {
    expect(() => importPolarFromJSON('{"hello": "world"}')).toThrow(/missing required fields/);
    expect(() => importPolarFromJSON('not json')).toThrow(/Failed to import polar/);
  });

  it('AT-POL-09 CSV export produces a TWA x TWS speed table', async () => {
    const path = await exportPolarToCSV(LAGOON_440_POLAR, 0);
    const lines = writtenFiles.get(path)!.trim().split('\n');
    const header = lines.find((l) => l.startsWith('TWA,'))!;
    expect(header.split(',').slice(1).map(Number)).toEqual(LAGOON_440_POLAR.polarData[0].curves.map((c) => c.tws));
  });

  it('AT-POL-10 validation explains what is wrong with an invalid polar', () => {
    const broken = { ...LAGOON_440_POLAR, name: '', length: 0, polarData: [] };
    const result = validatePolar(broken);
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(
      expect.arrayContaining([
        'Polar diagram must have a name',
        'Length must be greater than 0',
        'At least one sail configuration is required',
      ])
    );
  });
});
