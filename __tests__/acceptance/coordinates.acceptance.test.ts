/**
 * Feature: Start/End point entry in multiple coordinate formats (Enhancements.md:
 * DD / DDM / DMS / Google Plus Codes; README: "Add waypoints manually with latitude/longitude").
 */
import { formatCoordsDM, formatToDDM, parseLocationInput } from '../../src/utils/coordinateParser';

const MIAMI = { latitude: 25.7617, longitude: -80.1918 };

describe('Feature: Coordinate entry', () => {
  it.each([
    ['decimal degrees', '25.7617, -80.1918'],
    ['DD with hemispheres', 'N25.7617 W80.1918'],
    ['degrees decimal minutes', `25°45.702'N, 80°11.508'W`],
    ['degrees minutes seconds', `25°45'42.12"N, 80°11'30.48"W`],
  ])('AT-COORD-01 accepts %s', async (_label, input) => {
    const result = await parseLocationInput(input);
    expect(result).not.toBeNull();
    expect(result!.latitude).toBeCloseTo(MIAMI.latitude, 3);
    expect(result!.longitude).toBeCloseTo(MIAMI.longitude, 3);
  });

  it('AT-COORD-02 accepts a full Google Plus Code', async () => {
    const result = await parseLocationInput('76QXQR6R+6P');
    expect(result).not.toBeNull();
    expect(result!.latitude).toBeCloseTo(25.76, 1);
    expect(result!.longitude).toBeCloseTo(-80.19, 1);
  });

  it('AT-COORD-03 impossible coordinates are not accepted', async () => {
    expect(await parseLocationInput('95.0, 10.0')).toBeNull();
    expect(await parseLocationInput('10.0, 190.0')).toBeNull();
  });

  it('AT-COORD-04 coordinates display in degrees + decimal minutes with hemispheres', () => {
    expect(formatCoordsDM(10.5, 106.75)).toBe(`(10° 30.000'N, 106° 45.000'E)`);
    expect(formatToDDM({ latitude: -33.5, longitude: -70.25 })).toBe(`33°30.0000'S, 70°15.0000'W`);
  });
});
