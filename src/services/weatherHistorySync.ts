// Weather history in the cloud (gap G-07): every forecast the monitoring agent checks is
// stored against the account, the conditions actually sailed are attached later, and the
// backend reports how accurate the forecasts were.
import { GPSCoordinates, SailingData, WindForecast } from '../types/sailing';
import { apiRequest, FetchLike } from './apiClient';
import { getSession, isCloudEnabled } from './session';

const OBJECT_ID = /^[a-f0-9]{24}$/i;

export interface ForecastAccuracy {
  sampleSize: number;
  averageWindSpeedError: number;
  averageWindDirectionError: number;
}

/** Actual wind direction (FROM, degrees true) = boat heading + true wind angle. */
export function actualConditionsFrom(data: SailingData) {
  return {
    windSpeed: data.windSpeed,
    windDirection: (((data.boatHeading + data.trueWindAngle) % 360) + 360) % 360,
    boatSpeed: data.boatSpeed ?? 0,
    heading: data.boatHeading,
  };
}

/** Store a forecast sample; returns its cloud id (or null when offline / signed out). */
export async function uploadForecast(
  sample: { timestamp: Date; location: GPSCoordinates; forecast: WindForecast; routeServerId?: string },
  opts: { fetchImpl?: FetchLike } = {}
): Promise<string | null> {
  const session = getSession();
  if (!session || !isCloudEnabled()) return null;
  try {
    const res = await apiRequest<{ weatherHistory: { _id: string } }>('/weather/history', {
      method: 'POST',
      token: session.token,
      fetchImpl: opts.fetchImpl,
      body: {
        timestamp: new Date(sample.timestamp).toISOString(),
        location: sample.location,
        routeId: sample.routeServerId && OBJECT_ID.test(sample.routeServerId) ? sample.routeServerId : undefined,
        forecast: {
          windSpeed: sample.forecast.windSpeed,
          windDirection: sample.forecast.windDirection,
          gustSpeed: sample.forecast.gustSpeed,
          waveHeight: sample.forecast.waveHeight,
        },
      },
    });
    return String(res.weatherHistory._id);
  } catch (error) {
    console.warn('Weather history upload skipped:', (error as Error).message);
    return null;
  }
}

/** Attach what was actually sailed to a stored forecast sample. */
export async function uploadActualConditions(historyId: string, data: SailingData, opts: { fetchImpl?: FetchLike } = {}): Promise<boolean> {
  const session = getSession();
  if (!session || !isCloudEnabled()) return false;
  try {
    await apiRequest(`/weather/history/${encodeURIComponent(historyId)}`, {
      method: 'PATCH',
      token: session.token,
      fetchImpl: opts.fetchImpl,
      body: { actualConditions: actualConditionsFrom(data) },
    });
    return true;
  } catch (error) {
    console.warn('Actual conditions upload skipped:', (error as Error).message);
    return false;
  }
}

export async function fetchForecastAccuracy(opts: { fetchImpl?: FetchLike } = {}): Promise<ForecastAccuracy | null> {
  const session = getSession();
  if (!session || !isCloudEnabled()) return null;
  const res = await apiRequest<{ summary: ForecastAccuracy }>('/weather/accuracy', { token: session.token, fetchImpl: opts.fetchImpl });
  return res.summary;
}
