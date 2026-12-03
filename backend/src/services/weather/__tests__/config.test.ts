import { DEFAULT_MONITORING_SETTINGS, mergeSettings, resolveSettings } from '../config';

describe('monitoring settings', () => {
  it('fills defaults for users created before the new fields existed', () => {
    const settings = resolveSettings({ intervalHours: 4, maxWindSpeed: 30 });
    expect(settings.intervalHours).toBe(4);
    expect(settings.maxWindSpeed).toBe(30);
    expect(settings.checkInIntervalMinutes).toBe(30);
    expect(settings.stormHandling).toEqual(DEFAULT_MONITORING_SETTINGS.stormHandling);
  });

  it('falls back to defaults for invalid stored values instead of using them', () => {
    const settings = resolveSettings({ intervalHours: 0, checkInIntervalMinutes: 'often', forecastDays: 99 });
    expect(settings.intervalHours).toBe(6);
    expect(settings.checkInIntervalMinutes).toBe(30);
    expect(settings.forecastDays).toBe(3);
  });

  it('applies a partial update and keeps the rest', () => {
    const { settings, errors } = mergeSettings(DEFAULT_MONITORING_SETTINGS, {
      checkInIntervalMinutes: 15,
      stormHandling: { hasJordanSeriesDrogue: true },
    });
    expect(errors).toEqual([]);
    expect(settings.checkInIntervalMinutes).toBe(15);
    expect(settings.stormHandling.hasJordanSeriesDrogue).toBe(true);
    expect(settings.stormHandling.autopilotReliable).toBe(true);
    expect(settings.intervalHours).toBe(6);
  });

  it('rejects out-of-range and wrongly typed values with a reason', () => {
    const { settings, errors } = mergeSettings(DEFAULT_MONITORING_SETTINGS, {
      checkInIntervalMinutes: 1,
      intervalHours: 2.5,
      avoidStorms: 'yes',
      stormHandling: { defaultSeaRoomNm: -5 },
    });
    expect(errors).toEqual([
      'intervalHours must be a whole number',
      'checkInIntervalMinutes must be between 5 and 360',
      'avoidStorms must be true or false',
      'stormHandling.defaultSeaRoomNm must be a number between 0 and 2000',
    ]);
    expect(settings).toEqual(DEFAULT_MONITORING_SETTINGS);
  });
});
