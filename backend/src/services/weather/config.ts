// Defaults, bounds and validation for the weather monitoring settings stored on the user profile.

import { MonitoringSettings } from './types';

export const DEFAULT_MONITORING_SETTINGS: MonitoringSettings = {
  intervalHours: 6,
  forecastDays: 3,
  maxWindSpeed: 25,
  maxWaveHeight: 3,
  avoidStorms: true,
  ensureDaytimeArrival: true,
  checkInIntervalMinutes: 30,
  passageUpdates: true,
  stormHandling: {
    hasParachuteSeaAnchor: false,
    hasJordanSeriesDrogue: false,
    autopilotReliable: true,
    defaultSeaRoomNm: 50,
  },
};

type NumericKey = 'intervalHours' | 'forecastDays' | 'maxWindSpeed' | 'maxWaveHeight' | 'checkInIntervalMinutes';

export const NUMERIC_BOUNDS: Record<NumericKey, { min: number; max: number; integer: boolean }> = {
  intervalHours: { min: 1, max: 24, integer: true },
  forecastDays: { min: 1, max: 7, integer: true },
  maxWindSpeed: { min: 5, max: 80, integer: false },
  maxWaveHeight: { min: 0.5, max: 15, integer: false },
  checkInIntervalMinutes: { min: 5, max: 360, integer: true },
};

const SEA_ROOM_BOUNDS = { min: 0, max: 2000 };

const BOOLEAN_KEYS = ['avoidStorms', 'ensureDaytimeArrival', 'passageUpdates'] as const;
const STORM_BOOLEAN_KEYS = ['hasParachuteSeaAnchor', 'hasJordanSeriesDrogue', 'autopilotReliable'] as const;

function plain(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object') return {};
  // Mongoose subdocuments expose toObject(); plain objects pass through.
  const maybe = value as { toObject?: () => Record<string, unknown> };
  return typeof maybe.toObject === 'function' ? maybe.toObject() : (value as Record<string, unknown>);
}

/**
 * Fill in defaults for a stored config. Out-of-range or wrongly typed stored values
 * fall back to the default, so the agent never runs with an unsafe setting.
 */
export function resolveSettings(stored: unknown): MonitoringSettings {
  const { settings } = mergeSettings(DEFAULT_MONITORING_SETTINGS, stored);
  return settings;
}

/**
 * Apply a (possibly partial) update to existing settings.
 * Returns the merged settings and a list of validation errors for rejected fields.
 */
export function mergeSettings(
  base: MonitoringSettings,
  update: unknown
): { settings: MonitoringSettings; errors: string[] } {
  const errors: string[] = [];
  const input = plain(update);
  const settings: MonitoringSettings = {
    ...base,
    stormHandling: { ...base.stormHandling },
  };

  for (const key of Object.keys(NUMERIC_BOUNDS) as NumericKey[]) {
    if (input[key] === undefined || input[key] === null) continue;
    const value = input[key];
    const bounds = NUMERIC_BOUNDS[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push(`${key} must be a number`);
      continue;
    }
    if (bounds.integer && !Number.isInteger(value)) {
      errors.push(`${key} must be a whole number`);
      continue;
    }
    if (value < bounds.min || value > bounds.max) {
      errors.push(`${key} must be between ${bounds.min} and ${bounds.max}`);
      continue;
    }
    settings[key] = value;
  }

  for (const key of BOOLEAN_KEYS) {
    if (input[key] === undefined || input[key] === null) continue;
    if (typeof input[key] !== 'boolean') {
      errors.push(`${key} must be true or false`);
      continue;
    }
    settings[key] = input[key] as boolean;
  }

  if (input.stormHandling !== undefined && input.stormHandling !== null) {
    const storm = plain(input.stormHandling);
    for (const key of STORM_BOOLEAN_KEYS) {
      if (storm[key] === undefined || storm[key] === null) continue;
      if (typeof storm[key] !== 'boolean') {
        errors.push(`stormHandling.${key} must be true or false`);
        continue;
      }
      settings.stormHandling[key] = storm[key] as boolean;
    }
    const seaRoom = storm.defaultSeaRoomNm;
    if (seaRoom !== undefined && seaRoom !== null) {
      if (
        typeof seaRoom !== 'number' ||
        !Number.isFinite(seaRoom) ||
        seaRoom < SEA_ROOM_BOUNDS.min ||
        seaRoom > SEA_ROOM_BOUNDS.max
      ) {
        errors.push(
          `stormHandling.defaultSeaRoomNm must be a number between ${SEA_ROOM_BOUNDS.min} and ${SEA_ROOM_BOUNDS.max}`
        );
      } else {
        settings.stormHandling.defaultSeaRoomNm = seaRoom;
      }
    }
  }

  return { settings, errors };
}
