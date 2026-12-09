/**
 * "Weather Source:" (v3.1 #3): where forecasts come from.
 *
 *  - Online (default): Windy.com (with a key) or Open-Meteo (no key). A GRIB on the device is
 *    still used as a fallback when there is no connection, so the planner keeps working off-grid.
 *  - GRIB: only the GRIB file on the device (imported, or downloaded from NOAA). No network
 *    request is made for forecasts.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export type WeatherMode = 'online' | 'grib';
export const WEATHER_MODE_STORAGE = 'weather_source_mode';
export const DEFAULT_WEATHER_MODE: WeatherMode = 'online';

export const WEATHER_MODE_LABELS: Record<WeatherMode, string> = {
  online: 'Online',
  grib: 'GRIB',
};

let mode: WeatherMode = DEFAULT_WEATHER_MODE;
let loaded: Promise<WeatherMode> | null = null;
const listeners = new Set<(m: WeatherMode) => void>();

export function parseWeatherMode(v: unknown): WeatherMode {
  return v === 'grib' ? 'grib' : 'online';
}

export function getWeatherMode(): WeatherMode {
  return mode;
}

export function loadWeatherMode(): Promise<WeatherMode> {
  if (!loaded) {
    loaded = AsyncStorage.getItem(WEATHER_MODE_STORAGE)
      .then((v) => {
        mode = parseWeatherMode(v);
        listeners.forEach((l) => l(mode));
        return mode;
      })
      .catch(() => mode);
  }
  return loaded;
}

export async function setWeatherMode(next: WeatherMode): Promise<void> {
  mode = parseWeatherMode(next);
  loaded = Promise.resolve(mode);
  listeners.forEach((l) => l(mode));
  await AsyncStorage.setItem(WEATHER_MODE_STORAGE, mode);
}

export function subscribeWeatherMode(listener: (m: WeatherMode) => void): () => void {
  listeners.add(listener);
  listener(mode);
  return () => {
    listeners.delete(listener);
  };
}

/** For tests */
export function resetWeatherModeForTests(): void {
  mode = DEFAULT_WEATHER_MODE;
  loaded = null;
  listeners.clear();
}
