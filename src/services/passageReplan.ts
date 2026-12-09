/**
 * Plan a passage again with the newest forecast (v3.1 #9): used by "Update passage plan" when
 * the server agent reports that a new NOAA GRIB changes the passage. The new plan is added to
 * the planned passages, so it shows on Passage Plan and can be set side by side with the old
 * one in Compare Routes.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Route, RoutePlanningConfig, SailingMode } from '../types/sailing';
import { fetchRouteCorridorWeather, planRoute } from './routePlanningService';
import { loadPassageSettings } from './passageSettings';
import { getActivePolar } from './polarCloud';
import { getWeatherMode } from './weatherMode';
import { loadNoaaGribSettings } from './noaaGribSettings';
import { downloadRouteGrib } from './gfsGribDownload';
import { getGribSummary } from './gribStore';
import { addPlannedPassage } from './plannedPassages';
import { forecastLabel } from '../utils/routeComparison';
import { gribHoursForPassage } from '../utils/noaaGribFilter';
import { opLog } from './operationLog';

/** Same key as Settings → "Arrive in daylight" (SettingsScreen.ARRIVAL_TIME_WINDOW_STORAGE) */
const ARRIVAL_TIME_WINDOW_STORAGE = 'arrival_time_window_enabled';

export async function replanPassage(route: Route, now: Date = new Date()): Promise<Route> {
  const wps = route.waypoints ?? [];
  if (wps.length < 2) throw new Error('The passage has no start and end point');
  const start = wps[0].coordinates;
  const destination = wps[wps.length - 1].coordinates;
  const p = route.passagePlan;
  const planning = route.planning;
  opLog('auto-route', 'Update passage plan with the new forecast', route.name);

  // With Weather Source GRIB, get the newest NOAA GRIB for the route first
  if (getWeatherMode() === 'grib') {
    const grib = await loadNoaaGribSettings();
    const ports = (p?.planBPorts ?? []).map((x) => ({ latitude: x.latitude, longitude: x.longitude }));
    await downloadRouteGrib([start, destination, ...ports], {
      hours: gribHoursForPassage({ now, departure: p?.departure ? new Date(p.departure) : null, passageHours: p?.passageHours ?? 48, extraDays: grib.extraDays }),
      variables: grib.variables,
      resolution: grib.resolution,
      maxBytes: grib.maxMb * 1024 * 1024,
      via: grib.via,
      now,
    });
  }

  const settings = await loadPassageSettings();
  const arriveBy = p?.arriveBy ? new Date(p.arriveBy) : planning?.arriveBy ? new Date(planning.arriveBy) : undefined;
  const startDate = p?.departure ? new Date(p.departure) : planning?.startDate ? new Date(planning.startDate) : now;
  let ensureDaytimeArrival = planning?.ensureDaytimeArrival;
  if (ensureDaytimeArrival === undefined) {
    const v = await AsyncStorage.getItem(ARRIVAL_TIME_WINDOW_STORAGE).catch(() => null);
    ensureDaytimeArrival = v === null ? true : v === 'true';
  }
  const fetchedAt = new Date();
  const corridorWeather = await fetchRouteCorridorWeather(start, destination, 50, {
    departure: arriveBy ? new Date(arriveBy.getTime() - 48 * 3600000) : startDate,
  });
  const config: RoutePlanningConfig = {
    startPoint: start,
    destination,
    sailingMode: (planning?.sailingMode as SailingMode) ?? SailingMode.MIXED,
    windThreshold: settings.engineThresholdKts,
    avoidStorms: true,
    ensureDaytimeArrival,
    maxDailyDistance: 150,
    preferredWaypointInterval: 50,
    startDate,
    polar: (await getActivePolar()) ?? undefined,
    arriveBy,
    timeBufferPct: settings.bufferPct,
    planBPorts: p?.planBPorts ?? [],
    corridorWeather,
  };
  const planned = await planRoute(config);
  const label = forecastLabel(planned.passagePlan?.weatherSources ?? corridorWeather.sources ?? [], fetchedAt, getGribSummary());
  if (planned.passagePlan) planned.passagePlan.forecastLabel = label;
  const next: Route = {
    ...planned,
    name: `${label}: ${planned.name}`,
    checklist: route.checklist,
    planning: planning ?? { sailingMode: config.sailingMode, ensureDaytimeArrival, startDate: startDate.toISOString(), arriveBy: arriveBy?.toISOString() },
  };
  await addPlannedPassage(next);
  opLog('auto-route', 'Passage plan updated', `${label}, ${next.waypoints.length} waypoints, average ${next.passagePlan?.averageSpeedKts ?? '?'} kts`);
  return next;
}
