/**
 * One place to get a forecast for a position, whatever is available (G-21, G-27):
 *
 *  1. A GRIB file kept on the device, when it covers the position and is not out of date:
 *     works with no network (offshore, satellite e-mail GRIBs).
 *  2. Windy.com, when the user has entered a key.
 *  3. Open-Meteo, which needs no key.
 *  4. An out-of-date GRIB as a last resort, flagged `stale` so the UI can say so.
 *
 * Every result says which source it came from.
 */
import { GPSCoordinates, WindForecast } from '../types/sailing';
import { getWindyService } from './windyService';
import { getOpenMeteoForecast } from './openMeteoService';
import { ensureGribLoaded, gribSeriesAt } from './gribStore';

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
  const grib = gribSeriesAt(coordinates);
  const now = Date.now();
  const gribCurrent = !!grib && new Date(grib[grib.length - 1].timestamp).getTime() >= now;
  if (grib && gribCurrent) return { forecasts: grib, source: 'grib' };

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

  if (grib) return { forecasts: grib, source: 'grib', stale: true };
  return { forecasts: [], error: errors.join(' · ') || 'No forecast available' };
}
