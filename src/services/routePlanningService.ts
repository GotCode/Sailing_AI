// Automated Route Planning Service for Lagoon 440
// Generates optimal sailing routes considering weather, wind patterns, and sailing preferences

import {
  GPSCoordinates,
  Route,
  Waypoint,
  RoutePlanningConfig,
  SailingMode,
  WindForecast,
  RouteCorridorWeather,
  StormHandlingConfig,
  ComfortRouting,
  PassagePlanSummary
} from '../types/sailing';
import {
  calculateDistance,
  calculateBearing,
  recommendSailConfiguration,
  assessPreventer,
  evaluateStormTactic,
  DEFAULT_SEA_ROOM_NM,
  normalizeTWA,
  planComfortRouting
} from '../utils/sailingCalculations';
import { getReefingRecommendation } from '../data/lagoon440Polar';
import { getPointForecast } from './weatherSource';
import { forecastAt } from '../utils/forecastSeries';
import { nearestPlanB } from '../utils/planB';
import { formatCoordsDM } from '../utils/coordinateParser';
import { daylightStatus, daylightWindow, formatHour, formatUtc, localSolarHour } from '../utils/sun';
import AsyncStorage from '@react-native-async-storage/async-storage';

const STORM_HANDLING_CONFIG_STORAGE = 'storm_handling_config';

/** Planning speeds (knots): motoring speed, and bounds for polar-derived sailing speeds */
const MOTORING_SPEED_KTS = 6;
/** Speed used for a leg with no forecast at all */
const DEFAULT_PLANNING_SPEED_KTS = 6;
const MIN_PLANNING_SPEED_KTS = 2.5;
const MAX_PLANNING_SPEED_KTS = 10;

const DEFAULT_STORM_CONFIG: StormHandlingConfig = {
  hasParachuteSeaAnchor: false,
  hasJordanSeriesDrogue: false,
  autopilotReliable: true,
  defaultSeaRoomNm: DEFAULT_SEA_ROOM_NM,
};

async function loadStormConfig(): Promise<StormHandlingConfig> {
  try {
    const stored = await AsyncStorage.getItem(STORM_HANDLING_CONFIG_STORAGE);
    if (stored) return { ...DEFAULT_STORM_CONFIG, ...JSON.parse(stored) };
  } catch (e) {
    console.warn('Failed to load storm config, using defaults');
  }
  return DEFAULT_STORM_CONFIG;
}

const HOUR_MS = 3600000;

/**
 * Sunrise and sunset for the solar day at the location nearest to `time` (shared, tested
 * maths in src/utils/sun.ts; UTC, so the phone's time zone does not matter).
 * Polar day: the whole solar day (noon - 12 h to noon + 12 h) counts as light.
 * Polar night: sunrise = sunset = solar noon (no daylight; the planner then aims for noon).
 */
function calculateSunriseSunset(coordinates: GPSCoordinates, time: Date): { sunrise: Date; sunset: Date } {
  const day = daylightWindow(time, coordinates);
  if (day.sunrise && day.sunset) return { sunrise: day.sunrise, sunset: day.sunset };
  const noon = day.solarNoon.getTime();
  return day.polar === 'day'
    ? { sunrise: new Date(noon - 12 * HOUR_MS), sunset: new Date(noon + 12 * HOUR_MS) }
    : { sunrise: new Date(noon), sunset: new Date(noon) };
}

/**
 * Check if a time is during daylight hours at the location (sunrise to sunset, no margin:
 * the planner adds its own 1-hour buffers).
 */
function isDaylight(time: Date, coordinates: GPSCoordinates): boolean {
  return daylightStatus(time, coordinates, 0).inDaylight;
}

/**
 * Calculate intermediate point along great circle route
 */
function intermediatePoint(
  start: GPSCoordinates,
  end: GPSCoordinates,
  fraction: number
): GPSCoordinates {
  const lat1 = (start.latitude * Math.PI) / 180;
  const lon1 = (start.longitude * Math.PI) / 180;
  const lat2 = (end.latitude * Math.PI) / 180;
  const lon2 = (end.longitude * Math.PI) / 180;

  const d = Math.acos(
    Math.sin(lat1) * Math.sin(lat2) +
    Math.cos(lat1) * Math.cos(lat2) * Math.cos(lon2 - lon1)
  );

  const a = Math.sin((1 - fraction) * d) / Math.sin(d);
  const b = Math.sin(fraction * d) / Math.sin(d);

  const x = a * Math.cos(lat1) * Math.cos(lon1) + b * Math.cos(lat2) * Math.cos(lon2);
  const y = a * Math.cos(lat1) * Math.sin(lon1) + b * Math.cos(lat2) * Math.sin(lon2);
  const z = a * Math.sin(lat1) + b * Math.sin(lat2);

  const lat = Math.atan2(z, Math.sqrt(x * x + y * y));
  const lon = Math.atan2(y, x);

  return {
    latitude: (lat * 180) / Math.PI,
    longitude: (lon * 180) / Math.PI,
  };
}

/** Default time buffer added to the passage time (G-24), % of passage time. */
export const DEFAULT_TIME_BUFFER_PCT = 20;
/** Forecast range asked for at each corridor point (hours). */
export const CORRIDOR_FORECAST_HOURS = 168;

/**
 * Fetch the forecast along the route corridor: the whole forecast series at each point (so the
 * planner can look up the wind for when the boat is actually there, G-20) from whatever source
 * is available (GRIB on the device, Windy, or Open-Meteo; see weatherSource.ts).
 * `forecast` on each point is the forecast at `departure` (default now); the maximum wind and
 * waves are the worst within the forecast range from departure.
 */
export async function fetchRouteCorridorWeather(
  start: GPSCoordinates,
  end: GPSCoordinates,
  intervalNm: number = 50,
  options: { departure?: Date; hours?: number } = {}
): Promise<RouteCorridorWeather> {
  const departure = options.departure ?? new Date();
  const hours = options.hours ?? CORRIDOR_FORECAST_HOURS;
  const windowEnd = departure.getTime() + hours * HOUR_MS;
  const totalDistance = calculateDistance(start, end);
  const numPoints = Math.max(2, Math.ceil(totalDistance / intervalNm) + 1);

  const weatherPoints: RouteCorridorWeather['weatherPoints'] = [];
  const sources = new Set<string>();
  const errors: string[] = [];

  let maxWindSpeed = 0;
  let totalWindSpeed = 0;
  let maxWaveHeight = 0;
  let totalWaveHeight = 0;

  for (let i = 0; i < numPoints; i++) {
    const fraction = i / (numPoints - 1);
    const coordinates = intermediatePoint(start, end, fraction);
    const distance = totalDistance * fraction;

    try {
      const result = await getPointForecast(coordinates, hours);
      const at = forecastAt(result.forecasts, departure);
      if (!at || result.error) {
        errors.push(`Point ${i + 1}: ${result.error ?? 'no forecast'}`);
        continue;
      }
      const forecast = at.forecast;
      weatherPoints.push({ coordinates, forecast, distance, series: result.forecasts, source: result.source, stale: result.stale });
      if (result.source) sources.add(result.source);

      totalWindSpeed += forecast.windSpeed;
      totalWaveHeight += forecast.waveHeight;
      maxWindSpeed = Math.max(maxWindSpeed, forecast.windSpeed);
      maxWaveHeight = Math.max(maxWaveHeight, forecast.waveHeight);
      for (const f of result.forecasts) {
        const t = new Date(f.timestamp).getTime();
        if (t >= departure.getTime() - 3 * HOUR_MS && t <= windowEnd) {
          maxWindSpeed = Math.max(maxWindSpeed, f.windSpeed);
          maxWaveHeight = Math.max(maxWaveHeight, f.waveHeight);
        }
      }
    } catch (error: any) {
      console.error(`Failed to fetch weather for point ${i}:`, error);
      errors.push(`Point ${i + 1}: ${error?.message ?? error}`);
    }
  }

  return {
    startPoint: start,
    endPoint: end,
    weatherPoints,
    averageWindSpeed: weatherPoints.length > 0 ? totalWindSpeed / weatherPoints.length : 0,
    maxWindSpeed,
    averageWaveHeight: weatherPoints.length > 0 ? totalWaveHeight / weatherPoints.length : 0,
    maxWaveHeight,
    sources: [...sources],
    errors,
  };
}

/**
 * Calculate required departure time to ensure daylight arrival
 */
function calculateDepartureForDaylightArrival(
  destination: GPSCoordinates,
  totalSailingTimeHours: number,
  preferredDeparture: Date,
  startPoint?: GPSCoordinates
): { departureTime: Date; adjustedForDaylight: boolean; message?: string } {
  // Get sunset at destination for the estimated arrival day
  const estimatedArrival = new Date(preferredDeparture.getTime() + totalSailingTimeHours * HOUR_MS);

  const { sunrise, sunset } = calculateSunriseSunset(destination, estimatedArrival);

  // Check if arrival is during daylight
  if (isDaylight(estimatedArrival, destination)) {
    return {
      departureTime: preferredDeparture,
      adjustedForDaylight: false,
    };
  }

  // Calculate the target arrival time (midday to allow buffer)
  const targetArrival = new Date(estimatedArrival);

  // If arriving before sunrise, adjust to arrive at sunrise + 1 hour buffer
  if (estimatedArrival < sunrise) {
    const arrivalAfterSunrise = new Date(sunrise.getTime() + HOUR_MS);
    const hoursToDelay = (arrivalAfterSunrise.getTime() - estimatedArrival.getTime()) / HOUR_MS;
    const adjustedDeparture = new Date(preferredDeparture.getTime() + hoursToDelay * HOUR_MS);
    return {
      departureTime: adjustedDeparture,
      adjustedForDaylight: true,
      message: `Departure delayed by ${hoursToDelay.toFixed(1)} hours to ensure arrival after sunrise`,
    };
  }

  // If arriving after sunset, adjust to arrive 1 hour before sunset
  if (estimatedArrival > sunset) {
    // Option 1: Leave earlier same day to arrive before sunset
    const arrivalBeforeSunset = new Date(sunset.getTime() - HOUR_MS);
    const hoursToAdvance = (estimatedArrival.getTime() - arrivalBeforeSunset.getTime()) / HOUR_MS;
    const adjustedDeparture = new Date(preferredDeparture.getTime() - hoursToAdvance * HOUR_MS);

    // Check if adjusted departure is still reasonable (not before 04:00 local time at the
    // start; local solar time, so the phone's time zone doesn't matter)
    const departureHour = startPoint
      ? localSolarHour(adjustedDeparture, startPoint.longitude)
      : adjustedDeparture.getHours();
    if (departureHour >= 4) {
      // Depart earlier same day
      return {
        departureTime: adjustedDeparture,
        adjustedForDaylight: true,
        message: `Departure advanced by ${hoursToAdvance.toFixed(1)} hours to arrive before sunset`,
      };
    }

    // Option 2: Delay departure to next day for daylight arrival
    const { sunrise: nextSunrise } = calculateSunriseSunset(destination, new Date(estimatedArrival.getTime() + 24 * HOUR_MS));
    const targetArrivalNextDay = new Date(nextSunrise.getTime() + HOUR_MS);
    const delayHours = (targetArrivalNextDay.getTime() - estimatedArrival.getTime()) / HOUR_MS;
    const delayedDeparture = new Date(preferredDeparture.getTime() + delayHours * HOUR_MS);

    return {
      departureTime: delayedDeparture,
      adjustedForDaylight: true,
      message: `Departure delayed to next day for daylight arrival`,
    };
  }

  return {
    departureTime: preferredDeparture,
    adjustedForDaylight: false,
  };
}

/**
 * Post-process waypoints to ensure daylight arrival at the destination.
 * Uses the endpoint's local solar time (sunrise/sunset at destination coordinates).
 * Strategy:
 *   1. All waypoints use maximum speed (wind conditions may deteriorate near end).
 *   2. If destination arrival is outside daylight, only throttle waypoints within 10nm of endpoint.
 *   3. If throttling to >= 2 knots is sufficient, slow those legs down to arrive at sunrise + 1hr.
 *   4. If throttling isn't enough (need to wait too long), inject a Heave-To waypoint
 *      at ~10nm from destination. The boat waits there until sailing the last 10nm
 *      at full speed would arrive at sunrise + 1hr.
 */
function adjustForDaylightArrival(
  waypoints: Waypoint[],
  startPoint: GPSCoordinates,
  destination: GPSCoordinates,
  departureTime: Date,
  averageSpeed: number
): Waypoint[] {
  if (waypoints.length < 2) return waypoints;

  const destWP = waypoints[waypoints.length - 1];
  if (!destWP.estimatedArrival) return waypoints;

  // Check daylight at destination using destination's coordinates (local solar time)
  const arrivalTime = new Date(destWP.estimatedArrival);
  const { sunrise, sunset } = calculateSunriseSunset(destination, arrivalTime);

  if (isDaylight(arrivalTime, destination)) return waypoints; // Already arriving in daylight

  // Determine the next available daylight arrival window
  let targetArrival: Date;
  if (arrivalTime.getTime() > sunset.getTime()) {
    // Arriving after sunset → target next day's sunrise + 1hr buffer
    const nextDay = new Date(arrivalTime.getTime() + 24 * HOUR_MS);
    const { sunrise: nextSunrise } = calculateSunriseSunset(destination, nextDay);
    targetArrival = new Date(nextSunrise.getTime() + 3600000);
  } else {
    // Arriving before sunrise → target this day's sunrise + 1hr buffer
    targetArrival = new Date(sunrise.getTime() + 3600000);
  }

  const delayHours = (targetArrival.getTime() - arrivalTime.getTime()) / 3600000;
  if (delayHours <= 0) return waypoints;

  const totalDist = destWP.distanceFromStart || 0;
  const throttleZone = Math.min(10, totalDist * 0.9); // 10nm, but max 90% of route
  const zoneStartDist = totalDist - throttleZone;

  // Find the last waypoint AT or BEFORE the throttle zone boundary
  let zoneEntryIdx = 0;
  for (let i = waypoints.length - 2; i >= 0; i--) {
    if ((waypoints[i].distanceFromStart || 0) <= zoneStartDist) {
      zoneEntryIdx = i;
      break;
    }
  }

  // Distance from zone entry waypoint to destination
  const entryDist = waypoints[zoneEntryIdx].distanceFromStart || 0;
  const distFromEntry = totalDist - entryDist;
  const timeAtFullSpeed = distFromEntry / averageSpeed;
  const neededTime = timeAtFullSpeed + delayHours;
  const throttledSpd = distFromEntry / neededTime;

  const MIN_THROTTLE_SPEED = 2; // knots — below this, heave-to is more practical

  if (throttledSpd >= MIN_THROTTLE_SPEED) {
    // === THROTTLE APPROACH ===
    // Slow down legs within 10nm of endpoint to delay arrival into daylight
    const modified = waypoints.map(wp => ({ ...wp }));
    let cumTime = modified[zoneEntryIdx].elapsedTime || 0;

    for (let i = zoneEntryIdx + 1; i < modified.length; i++) {
      const newLegTime = (modified[i].legDistance || 0) / throttledSpd;
      modified[i].legTime = newLegTime;
      modified[i].sog = throttledSpd;
      modified[i].isThrottled = true;
      modified[i].throttledSpeed = throttledSpd;
      cumTime += newLegTime;
      modified[i].elapsedTime = cumTime;
      modified[i].estimatedArrival = new Date(departureTime.getTime() + cumTime * 3600000);
    }

    console.log(`Daylight throttle: slowed last ${distFromEntry.toFixed(1)}nm from ${averageSpeed} to ${throttledSpd.toFixed(1)} kts (delay ${delayHours.toFixed(1)}h)`);
    return modified;
  } else {
    // === HEAVE-TO APPROACH ===
    // Inject a Heave-To waypoint at ~10nm from destination; boat waits for daylight there
    const modified = waypoints.map(wp => ({ ...wp }));

    // Heave-to coordinates at zone boundary
    const htFraction = totalDist > 0 ? Math.max(0.01, zoneStartDist / totalDist) : 0;
    const htCoords = intermediatePoint(startPoint, destination, htFraction);

    // Leg from zone entry to heave-to
    const htLegDist = zoneStartDist - entryDist;
    const htLegTime = htLegDist > 0 ? htLegDist / averageSpeed : 0;
    const htElapsed = (modified[zoneEntryIdx].elapsedTime || 0) + htLegTime;
    const htArrival = new Date(departureTime.getTime() + htElapsed * 3600000);

    // Time to sail the remaining throttle zone at full speed
    const sailRemaining = throttleZone / averageSpeed;

    // Depart heave-to so that sailing the remaining distance arrives at targetArrival
    const htDepartTime = new Date(targetArrival.getTime() - sailRemaining * 3600000);
    const waitHours = Math.max(0, (htDepartTime.getTime() - htArrival.getTime()) / 3600000);

    const htBearing = calculateBearing(modified[zoneEntryIdx].coordinates, htCoords);

    const heaveToWP: Waypoint = {
      id: 'waypoint-heave-to',
      name: '⚓ Heave-To (Wait for Daylight)',
      latitude: htCoords.latitude,
      longitude: htCoords.longitude,
      coordinates: htCoords,
      order: 0,
      arrived: false,
      estimatedArrival: htArrival,
      sailConfiguration: 'Heave-To',
      useEngine: false,
      elapsedTime: htElapsed,
      legTime: htLegTime,
      distanceFromStart: zoneStartDist,
      legDistance: htLegDist,
      cog: htBearing,
      sog: 0,
      isHeaveTo: true,
      heaveToWaitHours: waitHours,
    };

    // Rebuild waypoints: before zone + heave-to + in-zone waypoints + destination
    const before = modified.slice(0, zoneEntryIdx + 1);
    const inZone = modified.slice(zoneEntryIdx + 1, modified.length - 1);
    const dest = modified[modified.length - 1];

    // Shift in-zone waypoints' timing by the wait period
    for (const wp of inZone) {
      const origElapsed = wp.elapsedTime || 0;
      wp.elapsedTime = origElapsed + waitHours;
      wp.estimatedArrival = new Date(departureTime.getTime() + wp.elapsedTime * 3600000);
    }

    // Destination arrives exactly at target
    dest.elapsedTime = htElapsed + waitHours + sailRemaining;
    dest.estimatedArrival = new Date(targetArrival);
    dest.legTime = inZone.length > 0
      ? (dest.distanceFromStart || 0) - (inZone[inZone.length - 1].distanceFromStart || 0)
      : throttleZone;
    dest.legTime = dest.legTime / averageSpeed;

    const result = [...before, heaveToWP, ...inZone, dest];

    // Reassign order and IDs
    for (let i = 0; i < result.length; i++) {
      result[i].order = i + 1;
      result[i].id = `waypoint-${i + 1}`;
    }
    result[0].name = 'Start';
    result[result.length - 1].name = 'Destination';

    console.log(`Daylight heave-to: waiting ${waitHours.toFixed(1)}h at ${zoneStartDist.toFixed(1)}nm from start, then sailing ${throttleZone.toFixed(1)}nm to destination`);
    return result;
  }
}

interface PassageSimulation {
  waypoints: Waypoint[];
  totalHours: number;
  legsBeyondForecast: number;
  sources: Set<string>;
  staleWeather: boolean;
}

/** Nearest corridor weather point to a position. */
function nearestCorridorPoint(corridor: RouteCorridorWeather, coordinates: GPSCoordinates) {
  let nearest: RouteCorridorWeather['weatherPoints'][number] | undefined;
  let minDist = Infinity;
  for (const wp of corridor.weatherPoints) {
    const dist = calculateDistance(coordinates, wp.coordinates);
    if (dist < minDist) {
      minDist = dist;
      nearest = wp;
    }
  }
  return nearest;
}

/** The point's forecast at a time (its whole series when it has one, else its single forecast). */
function pointForecastAt(point: RouteCorridorWeather['weatherPoints'][number] | undefined, time: Date) {
  if (!point) return undefined;
  return forecastAt(point.series && point.series.length > 0 ? point.series : [point.forecast], time);
}

/**
 * Sail the passage leg by leg from `departureTime`. Each leg uses the forecast for the time the
 * boat is half-way along it (G-20), and the polar speed for that wind (G-22).
 */
function simulatePassage(config: RoutePlanningConfig, corridor: RouteCorridorWeather, departureTime: Date): PassageSimulation {
  const { startPoint, destination, sailingMode, windThreshold, avoidStorms, preferredWaypointInterval } = config;
  const totalDistance = calculateDistance(startPoint, destination);
  const bearing = calculateBearing(startPoint, destination);
  const numWaypoints = Math.max(2, Math.ceil(totalDistance / preferredWaypointInterval) + 1);

  const waypoints: Waypoint[] = [];
  const sources = new Set<string>();
  let legsBeyondForecast = 0;
  let staleWeather = false;
  let cumulativeTime = 0; // hours
  let cumulativeDistance = 0; // nautical miles

  for (let i = 0; i < numWaypoints; i++) {
    const fraction = i / (numWaypoints - 1);
    const coordinates = intermediatePoint(startPoint, destination, fraction);

    let legDistance = 0;
    let legBearing = bearing;
    if (i > 0) {
      const prev = waypoints[i - 1].coordinates;
      legDistance = calculateDistance(prev, coordinates);
      legBearing = calculateBearing(prev, coordinates);
    }

    const point = nearestCorridorPoint(corridor, coordinates);

    /** How the leg is sailed in a given forecast */
    const sailLeg = (weather: WindForecast | undefined) => {
      let sailConfig;
      let useEngine = false;
      let sailDescription = '';
      let legSpeed = DEFAULT_PLANNING_SPEED_KTS;
      let routing: ComfortRouting | undefined;
      let comfortLevel: Waypoint['comfortLevel'];
      if (weather) {
        const courseTWA = normalizeTWA(weather.windDirection - legBearing);
        if (weather.windSpeed < windThreshold) {
          useEngine = true;
          legSpeed = MOTORING_SPEED_KTS;
        } else {
          // Storm avoidance forces the comfort plan; otherwise the chosen mode applies.
          // In MIXED mode, uncomfortable conditions reduce speed (comfort sail plan) and/or add
          // distance (tacking wider / gybing downwind) - see planComfortRouting.
          const legMode = avoidStorms && weather.windSpeed > 40 ? SailingMode.COMFORT : sailingMode;
          routing = planComfortRouting(courseTWA, weather.windSpeed, weather.waveHeight, legMode);
          const rec = recommendSailConfiguration(weather.windSpeed, routing.sailedTWA, legMode, config.polar, {
            waveHeight: weather.waveHeight,
          });
          sailConfig = rec.configuration;
          sailDescription = rec.description;
          comfortLevel = rec.comfort?.level;
          legSpeed = Math.min(MAX_PLANNING_SPEED_KTS, Math.max(MIN_PLANNING_SPEED_KTS, rec.expectedSpeed));
        }
      }
      const distanceFactor = routing?.distanceFactor ?? 1;
      const legTime = legDistance > 0 ? (legDistance * distanceFactor) / legSpeed : 0;
      return { sailConfig, useEngine, sailDescription, legSpeed, routing, comfortLevel, distanceFactor, legTime };
    };

    // First guess with the forecast at the start of the leg, then use the forecast for the
    // middle of the leg (when the boat is actually there).
    const legStart = new Date(departureTime.getTime() + cumulativeTime * HOUR_MS);
    let at = pointForecastAt(point, legStart);
    let leg = sailLeg(at?.forecast);
    if (i > 0 && leg.legTime > 0) {
      const mid = new Date(legStart.getTime() + (leg.legTime / 2) * HOUR_MS);
      const atMid = pointForecastAt(point, mid);
      if (atMid) {
        at = atMid;
        leg = sailLeg(atMid.forecast);
      }
    }
    const nearestWeather = at?.forecast;
    if (point?.source) sources.add(point.source);
    if (point?.stale) staleWeather = true;
    if (i > 0 && at?.beyondRange) legsBeyondForecast++;

    cumulativeTime += leg.legTime;
    cumulativeDistance += legDistance;
    const estimatedArrival = new Date(departureTime.getTime() + cumulativeTime * HOUR_MS);

    // Sail configuration string with reefing info
    let sailConfigString = 'Engine';
    const sailConfig = leg.sailConfig;
    if (!leg.useEngine && sailConfig) {
      const sails = [];
      if (sailConfig.mainSail) {
        if (sailConfig.reefLevel && sailConfig.reefLevel > 0) {
          const reefLabels = ['', 'R1', 'R2', 'R3'];
          sails.push(`Main(${reefLabels[sailConfig.reefLevel]})`);
        } else {
          sails.push('Main');
        }
      }
      if (sailConfig.jib) {
        if (sailConfig.headsailReef && sailConfig.headsailReef > 0) {
          const reefLabels = ['', 'R1', 'R2', 'Storm'];
          sails.push(`Jib(${reefLabels[sailConfig.headsailReef]})`);
        } else {
          sails.push('Jib');
        }
      }
      if (sailConfig.asymmetrical) sails.push('Asym');
      if (sailConfig.spinnaker) sails.push('Spin');
      if (sailConfig.codeZero) sails.push('Code0');
      if (sailConfig.stormJib) sails.push('StormJib');
      sailConfigString = sails.length > 0 ? sails.join('+') : 'Main+Jib';

      if (nearestWeather && nearestWeather.windSpeed >= 15) {
        const { reefingAdvice } = getReefingRecommendation(nearestWeather.windSpeed);
        sailConfigString += ` [${reefingAdvice}]`;
      }
    } else if (!leg.useEngine && !nearestWeather) {
      sailConfigString = 'No forecast';
    }

    // Assess whether a preventer should be rigged for this leg
    let usePreventer = false;
    let preventerReason = '';
    if (!leg.useEngine && nearestWeather) {
      const twa = normalizeTWA(nearestWeather.windDirection - legBearing);
      const preventerCheck = assessPreventer(twa, nearestWeather.windSpeed, nearestWeather.waveHeight, leg.sailDescription);
      usePreventer = preventerCheck.usePreventer;
      preventerReason = preventerCheck.reason;
    }

    waypoints.push({
      id: `waypoint-${i + 1}`,
      name: i === 0 ? 'Start' : i === numWaypoints - 1 ? 'Destination' : `Waypoint ${i}`,
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      coordinates,
      order: i + 1,
      arrived: false,
      estimatedArrival,
      sailConfiguration: sailConfigString,
      useEngine: leg.useEngine,
      usePreventer,
      preventerReason,
      weatherForecast: nearestWeather ? { ...nearestWeather, direction: nearestWeather.windDirection } : undefined,
      // Tide / ocean current at the waypoint (v3.1.4) when the forecast has it
      ...(nearestWeather?.currentSpeed !== undefined
        ? { currentSpeed: nearestWeather.currentSpeed, currentDirection: nearestWeather.currentDirection ?? 0 }
        : {}),
      forecastTime: nearestWeather ? new Date(nearestWeather.timestamp) : undefined,
      forecastBeyondRange: i > 0 && at?.beyondRange ? true : undefined,
      weatherSource: point?.source,
      elapsedTime: cumulativeTime,
      legTime: leg.legTime,
      distanceFromStart: cumulativeDistance,
      legDistance,
      cog: legBearing,
      sog: leg.legSpeed,
      comfortLevel: leg.comfortLevel,
      routingTactic: leg.routing?.tactic,
      sailedDistanceFactor: Math.round(leg.distanceFactor * 1000) / 1000,
      routingNote: leg.routing?.note,
      nearestPlanB: nearestPlanB(coordinates, config.planBPorts),
    });
  }

  return { waypoints, totalHours: cumulativeTime, legsBeyondForecast, sources, staleWeather };
}

/** Departures closer than this are treated as the same (stops the timing iterations). */
const DEPARTURE_TOLERANCE_MS = 5 * 60000;

/**
 * Generate a sailing route with waypoints.
 *
 * Timing (G-20, G-22, G-24): the passage is sailed leg by leg with the forecast for when the
 * boat is there and the polar speed in that wind. The departure time then comes from:
 *  - `arriveBy`: leave early enough that the passage plus the time buffer ends by then;
 *  - otherwise `startDate`, moved for a daylight arrival when `ensureDaytimeArrival` is on.
 * Because the forecast (and so the speed) depends on when you leave, the departure is
 * recalculated until it settles (at most 4 times).
 */
export async function planRoute(config: RoutePlanningConfig): Promise<Route> {
  const { startPoint, destination, ensureDaytimeArrival } = config;
  const bufferPct = Math.min(100, Math.max(0, config.timeBufferPct ?? DEFAULT_TIME_BUFFER_PCT));
  const preferredDeparture = config.startDate ? new Date(config.startDate) : new Date();

  const corridorWeather =
    config.corridorWeather ??
    (await fetchRouteCorridorWeather(startPoint, destination, config.preferredWaypointInterval, {
      departure: config.arriveBy ? new Date(config.arriveBy.getTime() - 48 * HOUR_MS) : preferredDeparture,
    }));

  const notes: string[] = [];
  let departureTime = preferredDeparture;
  let sim = simulatePassage(config, corridorWeather, departureTime);

  if (config.arriveBy) {
    const arriveBy = new Date(config.arriveBy);
    for (let k = 0; k < 4; k++) {
      const needed = sim.totalHours * (1 + bufferPct / 100);
      const next = new Date(arriveBy.getTime() - needed * HOUR_MS);
      const settled = Math.abs(next.getTime() - departureTime.getTime()) < DEPARTURE_TOLERANCE_MS;
      departureTime = next;
      sim = simulatePassage(config, corridorWeather, departureTime);
      if (settled) break;
    }
    notes.push(
      `Leave by ${formatUtc(departureTime)} to arrive by ${formatUtc(arriveBy)} (passage ${sim.totalHours.toFixed(1)} h + ${bufferPct}% buffer)`
    );
    if (departureTime.getTime() < Date.now()) {
      notes.push('The departure needed for this arrival time is already past: choose a later arrival');
    }
    if (ensureDaytimeArrival && !isDaylight(arriveBy, destination)) {
      const { sunrise, sunset } = calculateSunriseSunset(destination, arriveBy);
      notes.push(daylightMessage(arriveBy, destination, sunrise, sunset).replace(/^Arrival/, 'Requested arrival'));
    }
  } else if (ensureDaytimeArrival) {
    for (let k = 0; k < 4; k++) {
      const result = calculateDepartureForDaylightArrival(destination, sim.totalHours, preferredDeparture, startPoint);
      const settled = Math.abs(result.departureTime.getTime() - departureTime.getTime()) < DEPARTURE_TOLERANCE_MS;
      if (k === 0 && result.message) notes.push(result.message);
      if (settled) break;
      departureTime = result.departureTime;
      sim = simulatePassage(config, corridorWeather, departureTime);
    }
  }

  // Post-process: adjust for daylight arrival at the destination (throttle in the last 10 nm,
  // or heave to), at the speed the boat actually makes on the final leg.
  let finalWaypoints = sim.waypoints;
  if (ensureDaytimeArrival && !config.arriveBy) {
    const lastLeg = sim.waypoints[sim.waypoints.length - 1];
    const approachSpeed = Math.max(MIN_PLANNING_SPEED_KTS, lastLeg?.sog ?? DEFAULT_PLANNING_SPEED_KTS);
    finalWaypoints = adjustForDaylightArrival(sim.waypoints, startPoint, destination, departureTime, approachSpeed);
    if (finalWaypoints.some((w) => w.isHeaveTo)) notes.push('Heave-to before the destination to arrive in daylight');
    else if (finalWaypoints.some((w) => w.isThrottled)) notes.push('Slow down in the last 10 nm to arrive in daylight');
  }

  // Post-process: evaluate storm handling tactic for each waypoint
  const stormEquipment = await loadStormConfig();
  for (const wp of finalWaypoints) {
    if (wp.weatherForecast && wp.weatherForecast.windSpeed >= 25) {
      wp.stormHandling = evaluateStormTactic(
        wp.weatherForecast.windSpeed,
        wp.weatherForecast.waveHeight,
        0, // wavePeriod unknown from forecast data
        stormEquipment.defaultSeaRoomNm,
        stormEquipment
      );
    }
    if (wp.isHeaveTo && !wp.nearestPlanB) wp.nearestPlanB = nearestPlanB(wp.coordinates, config.planBPorts);
  }

  // Daylight arrival applies only to the final waypoint (the End Point), not to each waypoint
  // on the way (v3.1 #3): sailing through the night between waypoints is normal.
  const finalPoint = finalWaypoints[finalWaypoints.length - 1];
  const finalDaylight = finalDaylightWarning(finalWaypoints);
  if (finalDaylight && ensureDaytimeArrival && !config.arriveBy && finalPoint) notes.push(`${finalPoint.name}: ${finalDaylight}`);

  if (corridorWeather.weatherPoints.length === 0) {
    notes.push(`No forecast was available: planned at ${DEFAULT_PLANNING_SPEED_KTS} kt with no wind data`);
  }
  if (sim.legsBeyondForecast > 0) {
    notes.push(`${sim.legsBeyondForecast} leg(s) are sailed after the end of the forecast: the last forecast step was used`);
  }
  if (sim.staleWeather) notes.push('Only an out-of-date GRIB file was available for some points: get a new forecast');

  const destWP = finalWaypoints[finalWaypoints.length - 1];
  const eta = destWP.estimatedArrival ? new Date(destWP.estimatedArrival) : new Date(departureTime.getTime() + sim.totalHours * HOUR_MS);
  const passageHours = (eta.getTime() - departureTime.getTime()) / HOUR_MS;
  const bufferedHours = passageHours * (1 + bufferPct / 100);
  const passagePlan: PassagePlanSummary = {
    departure: departureTime,
    eta,
    passageHours,
    bufferPct,
    bufferedHours,
    latestArrival: new Date(departureTime.getTime() + bufferedHours * HOUR_MS),
    arriveBy: config.arriveBy ? new Date(config.arriveBy) : undefined,
    arrivalInDaylight: isDaylight(eta, destination),
    weatherSources: [...sim.sources],
    legsBeyondForecast: sim.legsBeyondForecast,
    staleWeather: sim.staleWeather || undefined,
    planBPorts: config.planBPorts ?? [],
    notes,
  };

  // Calculate total distance and estimated travel time for route name
  const totalDistance = calculateDistance(startPoint, destination);
  const routeTotalDistance = finalWaypoints.reduce((sum, wp) => sum + (wp.legDistance || 0), 0) || totalDistance;
  let routeTimeLabel = '';
  if (finalWaypoints.length >= 2 && finalWaypoints[0].estimatedArrival && destWP.estimatedArrival) {
    const totalHoursRaw = (destWP.estimatedArrival.getTime() - finalWaypoints[0].estimatedArrival.getTime()) / HOUR_MS;
    const days = Math.floor(totalHoursRaw / 24);
    const hours = Math.round(totalHoursRaw % 24);
    routeTimeLabel = days > 0 ? `${days}d ${hours}h` : `${hours}h`;
  }

  // Average speed over the whole passage (v3.1 #6)
  passagePlan.distanceNm = Math.round(routeTotalDistance * 10) / 10;
  passagePlan.averageSpeedKts = passageHours > 0 ? Math.round((routeTotalDistance / passageHours) * 10) / 10 : undefined;

  const startLabel = formatCoordsDM(startPoint.latitude, startPoint.longitude);
  const endLabel = formatCoordsDM(destination.latitude, destination.longitude);

  return {
    id: `route-${Date.now()}`,
    name: `From ${startLabel} TO ${endLabel} - ${finalWaypoints.length} waypoints, ${routeTotalDistance.toFixed(1)} nm${routeTimeLabel ? `, ${routeTimeLabel}` : ''}`,
    waypoints: finalWaypoints,
    createdAt: new Date(),
    updatedAt: new Date(),
    startDate: departureTime,
    passagePlan,
  };
}

/** Times in UTC and approximate local time at the waypoint, so the phone's time zone doesn't matter. */
function daylightMessage(arrival: Date, coordinates: GPSCoordinates, sunrise: Date, sunset: Date): string {
  const local = (t: Date) => formatHour(localSolarHour(t, coordinates.longitude));
  const when = `${formatUtc(arrival)} (about ${local(arrival)} local)`;
  if (sunrise.getTime() === sunset.getTime()) {
    return `Arrival at ${when} is in polar night: no daylight at this waypoint`;
  }
  return `Arrival at ${when} is outside daylight hours (sunrise ${formatUtc(sunrise)}, sunset ${formatUtc(sunset)}; about ${local(sunrise)} - ${local(sunset)} local)`;
}

/**
 * The daylight warning for a route: only the final waypoint (End Point) is checked, because
 * arriving at an intermediate waypoint at night is normal on a passage. Null when the final
 * arrival is in daylight or has no time.
 */
export function finalDaylightWarning(waypoints: Waypoint[]): string | null {
  const last = waypoints[waypoints.length - 1];
  if (!last?.estimatedArrival) return null;
  const v = validateDaylightArrival(last, last.coordinates ?? { latitude: last.latitude, longitude: last.longitude });
  return v.isValid ? null : v.message ?? 'Arrival outside daylight hours';
}

/**
 * Validate if waypoint arrival is during daylight
 */
export function validateDaylightArrival(
  waypoint: Waypoint,
  coordinates: GPSCoordinates
): { isValid: boolean; sunrise: Date; sunset: Date; message?: string } {
  if (!waypoint.estimatedArrival) {
    return {
      isValid: false,
      sunrise: new Date(),
      sunset: new Date(),
      message: 'No estimated arrival time set'
    };
  }

  const { sunrise, sunset } = calculateSunriseSunset(coordinates, waypoint.estimatedArrival);
  const isValid = isDaylight(waypoint.estimatedArrival, coordinates);

  return {
    isValid,
    sunrise,
    sunset,
    message: isValid
      ? undefined
      : daylightMessage(waypoint.estimatedArrival, coordinates, sunrise, sunset)
  };
}

/**
 * Re-plan route in response to a storm detected by weather monitoring.
 * Compares new route ETA to the original; if deviation > 24 hours,
 * returns `requiresConfirmation: true` so the UI can prompt the user.
 *
 * The re-plan uses the same config but forces the sailing mode
 * the user configured (comfort / speed / mixed), which affects
 * sail configuration recommendations and speed calculations.
 */
export async function replanRouteForStorm(
  originalRoute: Route,
  config: RoutePlanningConfig,
  stormWaypoints: Waypoint[]
): Promise<{
  newRoute: Route;
  deviationHours: number;
  requiresConfirmation: boolean;
  stormAlertSummary: string;
}> {
  // Build a summary of storm conditions encountered
  const stormSummary = stormWaypoints
    .filter(wp => wp.stormHandling && wp.stormHandling.severity !== 'normal')
    .map(wp => `${wp.name}: ${wp.stormHandling!.label} (${wp.weatherForecast?.windSpeed.toFixed(0) || '?'} kts, ${wp.weatherForecast?.waveHeight.toFixed(1) || '?'}m waves) — ${wp.stormHandling!.reason}`)
    .join('\n');

  // Re-plan with fresh weather data and the configured sailing mode
  const newRoute = await planRoute(config);

  // Calculate time deviation
  const origEnd = originalRoute.waypoints[originalRoute.waypoints.length - 1];
  const newEnd = newRoute.waypoints[newRoute.waypoints.length - 1];
  const origETA = origEnd.estimatedArrival ? new Date(origEnd.estimatedArrival).getTime() : 0;
  const newETA = newEnd.estimatedArrival ? new Date(newEnd.estimatedArrival).getTime() : 0;
  const deviationHours = Math.abs(newETA - origETA) / 3600000;

  return {
    newRoute,
    deviationHours,
    requiresConfirmation: deviationHours > 24,
    stormAlertSummary: stormSummary || 'Storm conditions detected along route.',
  };
}

// Singleton instance
let routePlanningServiceInstance: typeof routePlanningService | null = null;

export const routePlanningService = {
  planRoute,
  fetchRouteCorridorWeather,
  validateDaylightArrival,
  replanRouteForStorm,
};

export function getRoutePlanningService() {
  if (!routePlanningServiceInstance) {
    routePlanningServiceInstance = routePlanningService;
  }
  return routePlanningServiceInstance;
}
