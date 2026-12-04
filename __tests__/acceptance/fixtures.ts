import { Route, Waypoint } from '../../src/types/sailing';

export function waypoint(id: string, name: string, latitude: number, longitude: number, order: number): Waypoint {
  return { id, name, latitude, longitude, coordinates: { latitude, longitude }, order };
}

/** Miami -> Bimini -> Cat Cay: a realistic 3-waypoint Bahamas passage. */
export function bahamasRoute(): Route {
  const now = new Date('2026-06-01T08:00:00Z');
  return {
    id: 'route-bahamas',
    name: 'Miami & Bimini',
    waypoints: [
      waypoint('wp-1', 'Miami', 25.7617, -80.1918, 0),
      waypoint('wp-2', 'Bimini', 25.7259, -79.2973, 1),
      waypoint('wp-3', 'Cat Cay', 25.5539, -79.2756, 2),
    ],
    createdAt: now,
    updatedAt: now,
  };
}

/** Move a coordinate north by a distance in nautical miles (1 nm = 1/60 degree latitude). */
export function northOf(lat: number, lon: number, nm: number) {
  return { latitude: lat + nm / 60, longitude: lon };
}
