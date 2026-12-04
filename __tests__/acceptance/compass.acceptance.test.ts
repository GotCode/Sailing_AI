/**
 * Feature: Boat heading from the compass when GPS course is unreliable (gap G-14).
 */
import { headingFromMagnetometer, selectBoatHeading, smoothHeading } from '../../src/utils/compass';

describe('Feature: Compass heading', () => {
  it.each([
    [{ x: 0, y: 30 }, 0], // top of the device points north
    [{ x: -30, y: 0 }, 90], // east
    [{ x: 0, y: -30 }, 180], // south
    [{ x: 30, y: 0 }, 270], // west
    [{ x: -21.2, y: 21.2 }, 45], // north-east
  ])('AT-COMPASS-01 magnetometer %p reads %i°', (field, expected) => {
    expect(headingFromMagnetometer(field)).toBeCloseTo(expected, 0);
  });

  it('AT-COMPASS-02 magnetic variation converts to true heading', () => {
    expect(headingFromMagnetometer({ x: 0, y: 30 }, -6)).toBeCloseTo(354, 0); // 6°W
    expect(headingFromMagnetometer({ x: -30, y: 0 }, 10)).toBeCloseTo(100, 0); // 10°E
  });

  it('AT-COMPASS-03 smoothing goes the short way round through north', () => {
    expect(smoothHeading(358, 4, 0.5)).toBeCloseTo(1, 5);
    expect(smoothHeading(null, 123)).toBe(123);
  });
});

describe('Feature: Choosing the boat heading', () => {
  it('AT-COMPASS-04 GPS course is used while the boat is moving', () => {
    expect(selectBoatHeading({ gpsCourse: 95, gpsSpeedKts: 6.2, compassHeading: 80 })).toEqual({ heading: 95, source: 'gps' });
  });

  it('AT-COMPASS-05 below 1 kt (at anchor / drifting) the compass is used', () => {
    expect(selectBoatHeading({ gpsCourse: 300, gpsSpeedKts: 0.3, compassHeading: 82 })).toEqual({ heading: 82, source: 'compass' });
  });

  it('AT-COMPASS-06 an unknown GPS course (-1) falls back to the compass, and no data gives no heading', () => {
    expect(selectBoatHeading({ gpsCourse: -1, gpsSpeedKts: 5, compassHeading: 10 })).toEqual({ heading: 10, source: 'compass' });
    expect(selectBoatHeading({ gpsCourse: null, gpsSpeedKts: null, compassHeading: null })).toBeNull();
  });
});
