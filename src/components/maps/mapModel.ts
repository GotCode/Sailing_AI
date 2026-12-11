// Platform-independent map model shared by the native and web Google map components.
// Keeping the geometry/styling decisions here means both renderers draw the same thing
// and the logic can be unit-tested without a map SDK.
import { Waypoint } from '../../types/sailing';

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface StormLocation {
  lat: number;
  lon: number;
  type: 'storm' | 'squall';
}

export interface GoogleRouteMapProps {
  waypoints: Waypoint[];
  currentWaypointIndex?: number;
  /** Boat position (live GPS or simulation) */
  boatPosition?: LatLng;
  stormLocations?: StormLocation[];
  mapType?: 'standard' | 'satellite' | 'hybrid' | 'terrain';
  height?: number;
  /** Called if the map SDK fails to load (bad key, offline) so the caller can fall back */
  onError?: (message: string) => void;
  /** Called with the waypoint's index in `waypoints` when its marker is clicked or tapped */
  onWaypointPress?: (index: number) => void;
  /**
   * Map rotation (v3.1.4): 0 = North Up; a course (degrees true) = Course Up. Phones rotate
   * always; the web map only with a vector Map ID (EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID).
   */
  heading?: number;
}

export type MarkerRole = 'start' | 'end' | 'current' | 'passed' | 'upcoming';

export interface MarkerModel {
  id: string;
  /** Index of the waypoint in the `waypoints` given to the map */
  waypointIndex: number;
  position: LatLng;
  title: string;
  description: string;
  role: MarkerRole;
  color: string;
}

export interface SegmentModel {
  id: string;
  path: [LatLng, LatLng];
  mode: 'sail' | 'motor';
  color: string;
  dashed: number[];
}

export interface HazardModel {
  id: string;
  center: LatLng;
  radiusMeters: number;
  type: 'storm' | 'squall';
  strokeColor: string;
  fillColor: string;
}

export const MAP_COLORS = {
  start: '#4CAF50',
  end: '#F44336',
  current: '#FF9800',
  passed: '#9E9E9E',
  upcoming: '#2196F3',
  sail: '#2196F3',
  motor: '#4CAF50',
  boat: '#7B1FA2',
};

const NM_TO_METERS = 1852;
/** Display radius for hazards: storm cells ~15 nm, squalls ~5 nm. */
export const HAZARD_RADIUS_NM = { storm: 15, squall: 5 };

function roleFor(index: number, count: number, currentIndex: number): MarkerRole {
  if (index === 0) return 'start';
  if (index === count - 1) return 'end';
  if (index === currentIndex) return 'current';
  if (index < currentIndex) return 'passed';
  return 'upcoming';
}

function isValid(p: LatLng): boolean {
  return Number.isFinite(p.latitude) && Number.isFinite(p.longitude) && Math.abs(p.latitude) <= 90 && Math.abs(p.longitude) <= 180;
}

export function buildMarkers(waypoints: Waypoint[], currentWaypointIndex = 0): MarkerModel[] {
  const valid = waypoints.map((wp, waypointIndex) => ({ wp, waypointIndex })).filter(({ wp }) => isValid(wp));
  return valid.map(({ wp, waypointIndex }, index) => {
    const role = roleFor(index, valid.length, currentWaypointIndex);
    const details: string[] = [];
    if (wp.estimatedArrival) details.push(`ETA ${new Date(wp.estimatedArrival).toLocaleString()}`);
    if (wp.useEngine) details.push('Engine');
    else if (wp.sailConfiguration) details.push(wp.sailConfiguration);
    if (wp.weatherForecast) details.push(`${Math.round(wp.weatherForecast.windSpeed)} kts`);
    return {
      id: wp.id || `wp-${index}`,
      waypointIndex,
      position: { latitude: wp.latitude, longitude: wp.longitude },
      title: `${index + 1}. ${wp.name}`,
      description: details.join(' • '),
      role,
      color: MAP_COLORS[role],
    };
  });
}

export function buildSegments(waypoints: Waypoint[]): SegmentModel[] {
  const valid = waypoints.filter((wp) => isValid(wp));
  const segments: SegmentModel[] = [];
  for (let i = 0; i < valid.length - 1; i++) {
    const to = valid[i + 1];
    const mode: 'sail' | 'motor' = to.useEngine ? 'motor' : 'sail';
    segments.push({
      id: `seg-${i}`,
      path: [
        { latitude: valid[i].latitude, longitude: valid[i].longitude },
        { latitude: to.latitude, longitude: to.longitude },
      ],
      mode,
      color: mode === 'sail' ? MAP_COLORS.sail : MAP_COLORS.motor,
      dashed: mode === 'sail' ? [12, 6] : [4, 6],
    });
  }
  return segments;
}

export function buildHazards(storms: StormLocation[] = []): HazardModel[] {
  return storms
    .filter((s) => isValid({ latitude: s.lat, longitude: s.lon }))
    .map((s, i) => ({
      id: `hazard-${i}`,
      center: { latitude: s.lat, longitude: s.lon },
      radiusMeters: HAZARD_RADIUS_NM[s.type] * NM_TO_METERS,
      type: s.type,
      strokeColor: s.type === 'storm' ? '#F44336' : '#FF9800',
      fillColor: s.type === 'storm' ? 'rgba(244,67,54,0.25)' : 'rgba(255,152,0,0.25)',
    }));
}

/** All points the camera should frame (route + boat + hazards). */
export function framingPoints(props: Pick<GoogleRouteMapProps, 'waypoints' | 'boatPosition' | 'stormLocations'>): LatLng[] {
  const pts: LatLng[] = props.waypoints.filter(isValid).map((w) => ({ latitude: w.latitude, longitude: w.longitude }));
  if (props.boatPosition && isValid(props.boatPosition)) pts.push(props.boatPosition);
  (props.stormLocations || []).forEach((s) => pts.push({ latitude: s.lat, longitude: s.lon }));
  return pts.filter(isValid);
}
