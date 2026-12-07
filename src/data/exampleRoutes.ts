/**
 * Onboarding example: Copenhagen → Oslo through the Øresund, Kattegat, Skagerrak and the
 * Oslofjord (about 270 nm). Waypoints are approximate positions in open water to show how
 * the app works; they are NOT for navigation. Check charts and pilot books for a real passage.
 */
import { PlanBPort, Route, Waypoint } from '../types/sailing';

export const EXAMPLE_ROUTE_ID = 'example-copenhagen-oslo';
export const EXAMPLE_DISCLAIMER = 'Example only, not for navigation: positions are approximate. Check charts before sailing.';

const POINTS: [string, number, number][] = [
  ['Copenhagen (Langelinie)', 55.695, 12.605],
  ['Øresund, north of Helsingør', 56.08, 12.6],
  ['Kattegat south', 56.6, 12.0],
  ['Kattegat north', 57.4, 11.4],
  ['Skagerrak, off Marstrand', 58.0, 11.0],
  ['Off the Koster islands', 58.8, 10.8],
  ['Færder (Oslofjord entrance)', 59.0, 10.55],
  ['Oslofjord, off Horten', 59.4, 10.56],
  ['Drøbak narrows', 59.67, 10.6],
  ['Oslo (Aker Brygge)', 59.9085, 10.726],
];

export const EXAMPLE_PLAN_B_PORTS: PlanBPort[] = [
  { name: 'Helsingør', latitude: 56.0389, longitude: 12.6136, note: 'Marina; Øresund narrows' },
  { name: 'Gothenburg (Långedrag)', latitude: 57.67, longitude: 11.85, note: 'All facilities' },
  { name: 'Skagen', latitude: 57.718, longitude: 10.594, note: 'Fishing and guest harbour' },
  { name: 'Strömstad', latitude: 58.937, longitude: 11.17, note: 'Guest harbour' },
];

export const EXAMPLE_START = { name: POINTS[0][0], latitude: POINTS[0][1], longitude: POINTS[0][2] };
export const EXAMPLE_DESTINATION = {
  name: POINTS[POINTS.length - 1][0],
  latitude: POINTS[POINTS.length - 1][1],
  longitude: POINTS[POINTS.length - 1][2],
};

/** The example passage as a route with waypoints, ready for the Route tab. */
export function exampleCopenhagenOsloRoute(startDate: Date = new Date()): Route {
  const waypoints: Waypoint[] = POINTS.map(([name, latitude, longitude], i) => ({
    id: `example-wp-${i + 1}`,
    name,
    latitude,
    longitude,
    coordinates: { latitude, longitude },
    order: i + 1,
    arrived: false,
  }));
  const now = new Date();
  return {
    id: EXAMPLE_ROUTE_ID,
    name: 'Example: Copenhagen → Oslo',
    waypoints,
    createdAt: now,
    updatedAt: now,
    startDate,
    passagePlan: {
      departure: startDate,
      eta: startDate,
      passageHours: 0,
      bufferPct: 20,
      bufferedHours: 0,
      latestArrival: startDate,
      weatherSources: [],
      legsBeyondForecast: 0,
      planBPorts: EXAMPLE_PLAN_B_PORTS,
      notes: [EXAMPLE_DISCLAIMER],
    },
  };
}
