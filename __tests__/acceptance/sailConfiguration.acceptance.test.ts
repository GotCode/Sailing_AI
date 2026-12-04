/**
 * Feature: Sail Configuration Recommendations (README > Sailing Tab, Technical Details >
 * "Configuration Rules") and Sailing Modes (Speed vs Comfort).
 */
import { recommendSailConfiguration } from '../../src/utils/sailingCalculations';
import { SailingMode } from '../../src/types/sailing';

const flying = (rec: ReturnType<typeof recommendSailConfiguration>) =>
  Object.entries(rec.configuration)
    .filter(([key, value]) => typeof value === 'boolean' && value)
    .map(([key]) => key)
    .sort();

describe('Feature: Sail configuration rules', () => {
  it('AT-SAIL-01 storm conditions (>35 kts): deep-reefed main + storm jib', () => {
    const rec = recommendSailConfiguration(40, 60, SailingMode.SPEED);
    expect(rec.configuration.mainSail).toBe(true);
    expect(rec.configuration.stormJib).toBe(true);
    expect(rec.configuration.reefLevel).toBe(3);
    expect(rec.configuration.spinnaker).toBe(false);
    expect(rec.configuration.asymmetrical).toBe(false);
    expect(rec.configuration.codeZero).toBe(false);
  });

  it.each([60, 120, 170])('AT-SAIL-02 heavy wind (25-35 kts) at TWA %i°: reefed main + reefed jib, no light-air sails', (twa) => {
    const rec = recommendSailConfiguration(30, twa, SailingMode.SPEED);
    expect(rec.configuration.mainSail).toBe(true);
    expect(rec.configuration.jib).toBe(true);
    expect(rec.configuration.reefLevel).toBeGreaterThan(0);
    expect(rec.configuration.headsailReef).toBeGreaterThan(0);
    expect(rec.configuration.spinnaker || rec.configuration.asymmetrical || rec.configuration.codeZero).toBe(false);
  });

  it('AT-SAIL-03 moderate wind upwind: main + jib', () => {
    expect(flying(recommendSailConfiguration(12, 50, SailingMode.SPEED))).toEqual(['jib', 'mainSail']);
    expect(flying(recommendSailConfiguration(18, 50, SailingMode.SPEED))).toEqual(['jib', 'mainSail']);
  });

  it('AT-SAIL-04 moderate wind downwind in Speed mode: asymmetrical / spinnaker', () => {
    expect(recommendSailConfiguration(12, 140, SailingMode.SPEED).configuration.asymmetrical).toBe(true);
    expect(recommendSailConfiguration(18, 135, SailingMode.SPEED).configuration.asymmetrical).toBe(true);
    expect(recommendSailConfiguration(18, 170, SailingMode.SPEED).configuration.spinnaker).toBe(true);
  });

  it('AT-SAIL-05 light wind downwind in Speed mode: Code Zero', () => {
    expect(recommendSailConfiguration(6, 120, SailingMode.SPEED).configuration.codeZero).toBe(true);
  });

  it('AT-SAIL-06 very light wind (<4 kts): Code Zero', () => {
    expect(recommendSailConfiguration(3, 90, SailingMode.COMFORT).configuration.codeZero).toBe(true);
  });
});

describe('Feature: Sailing modes', () => {
  it.each([
    [12, 140],
    [18, 135],
    [18, 170],
    [6, 120],
  ])('AT-MODE-01 Comfort mode never flies spinnaker/asymmetrical/Code Zero at %i kts TWA %i°', (tws, twa) => {
    const rec = recommendSailConfiguration(tws, twa, SailingMode.COMFORT);
    expect(rec.configuration.spinnaker).toBe(false);
    expect(rec.configuration.asymmetrical).toBe(false);
    expect(rec.configuration.codeZero).toBe(false);
    expect(rec.configuration.mainSail).toBe(true);
  });

  it('AT-MODE-02 Speed mode is never slower than Comfort mode for the same conditions', () => {
    for (const tws of [6, 10, 14, 18, 22]) {
      for (const twa of [50, 90, 135, 170]) {
        const speed = recommendSailConfiguration(tws, twa, SailingMode.SPEED).expectedSpeed;
        const comfort = recommendSailConfiguration(tws, twa, SailingMode.COMFORT).expectedSpeed;
        expect(speed).toBeGreaterThanOrEqual(comfort);
      }
    }
  });
});

describe('Feature: Speed calculations from Lagoon 440 polars', () => {
  it('AT-SPEED-01 expected speed is a positive, finite boat speed across the operating envelope', () => {
    for (const tws of [2, 5, 8, 12, 16, 20, 25, 30, 38, 45]) {
      for (const twa of [40, 60, 90, 120, 150, 180]) {
        for (const mode of [SailingMode.SPEED, SailingMode.COMFORT, SailingMode.MIXED]) {
          const { expectedSpeed, confidence } = recommendSailConfiguration(tws, twa, mode);
          expect(Number.isFinite(expectedSpeed)).toBe(true);
          expect(expectedSpeed).toBeGreaterThan(0);
          expect(expectedSpeed).toBeLessThan(25); // sanity bound for a 44 ft cruising cat
          expect(confidence).toBeGreaterThan(0);
          expect(confidence).toBeLessThanOrEqual(100);
        }
      }
    }
  });

  it('AT-SPEED-02 wind from port or starboard gives the same recommendation (TWA 0-360 input)', () => {
    for (const [tws, twa] of [[12, 60], [18, 135], [30, 100], [6, 150]]) {
      const starboard = recommendSailConfiguration(tws, twa, SailingMode.SPEED);
      const port = recommendSailConfiguration(tws, 360 - twa, SailingMode.SPEED);
      expect(port).toEqual(starboard);
    }
  });

  it('AT-SPEED-03 regression: a raw TWA of 340° is close-hauled, never a spinnaker run', () => {
    const rec = recommendSailConfiguration(18, 340, SailingMode.SPEED);
    expect(rec.configuration.spinnaker).toBe(false);
    expect(rec.configuration.asymmetrical).toBe(false);
    expect(rec.configuration.jib).toBe(true);
  });
});
