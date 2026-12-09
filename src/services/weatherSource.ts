/**
 * One place to get a forecast for a position (G-21, G-27), following "Weather Source:" (v3.1 #3):
 *
 *  Online (default)
 *   1. Windy.com, when the user has entered a key.
 *   2. Open-Meteo, which needs no key.
 *   3. A GRIB on the device when there is no connection (out-of-date ones flagged `stale`).
 *  GRIB
 *   1. Only the GRIB file on the device: works with no network (offshore, satellite e-mail
 *      GRIBs, NOAA downloads). An out-of-date GRIB is flagged `stale` so the UI can say so.
 *
 * Every result says which source it came from.
 */
import { GPSCoordinates, WindForecast } from '../types/sailing';
import { getWindyService } from './windyService';
import { getOpenMeteoForecast } from './openMeteoService';
import { ensureGribLoaded, gribSeriesAt } from './gribStore';
import { loadWeatherMode } from './weatherMode';

export type WeatherSourceId = 'grib' | 'windy' | 'open-meteo';

export const WEATHER_SOURCE_LABELS: Record<WeatherSourceId, string> = {
  grib: 'GRIB file (offline)',
  windy: 'Windy.com',
  'open-meteo': 'Open-Meteo',
};

export interface PointForecastResult {
  forecasts: WindForecast[];
  source?: WeatherSourceId;
  /** true when the only data is a GRIB whose last step is in the past */
  stale?: boolean;
  error?: string;
}

export async function getPointForecast(coordinates: GPSCoordinates, hours: number = 72): Promise<PointForecastResult> {
  await ensureGribLoaded();
  const mode = await loadWeatherMode();
  const grib = gribSeriesAt(coordinates);
  const now = Date.now();
  const gribCurrent = !!grib && new Date(grib[grib.length - 1].timestamp).getTime() >= now;

  // Weather Source: GRIB — only the GRIB on the device, no network (v3.1 #3)
  if (mode === 'grib') {
    if (grib && gribCurrent) return { forecasts: grib, source: 'grib' };
    if (grib) return { forecasts: grib, source: 'grib', stale: true };
    return {
      forecasts: [],
      error:
        'Weather Source is GRIB, but no GRIB file covers this position: import or download a GRIB for the route, or set Weather Source to Online',
    };
  }

  // Weather Source: Online — Windy (with a key), then Open-Meteo; a GRIB on the device is the
  // fallback when there is no connection
  const errors: string[] = [];
  try {
    const windy = await getWindyService().getWindForecast(coordinates, hours);
    if (!windy.error && windy.forecasts.length > 0) return { forecasts: windy.forecasts, source: 'windy' };
    if (windy.error) errors.push(`Windy: ${windy.error}`);
  } catch (e: any) {
    errors.push(`Windy: ${e?.message ?? e}`);
  }

  try {
    const om = await getOpenMeteoForecast(coordinates, hours);
    if (!om.error && om.forecasts.length > 0) return { forecasts: om.forecasts, source: 'open-meteo' };
    if (om.error) errors.push(`Open-Meteo: ${om.error}`);
  } catch (e: any) {
    errors.push(`Open-Meteo: ${e?.message ?? e}`);
  }

  if (grib && gribCurrent) return { forecasts: grib, source: 'grib' };
  if (grib) return { forecasts: grib, source: 'grib', stale: true };
  return { forecasts: [], error: errors.join(' · ') || 'No forecast available' };
}
