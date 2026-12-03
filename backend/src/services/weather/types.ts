// Shared types for the server-side weather monitoring agent.

export interface LatLon {
  latitude: number;
  longitude: number;
}

/** One forecast time step at a location. Wave fields are null when no wave data is available. */
export interface ForecastPoint {
  timestamp: Date;
  windSpeed: number; // knots
  windDirection: number; // degrees, direction the wind blows FROM
  gustSpeed: number; // knots
  waveHeight: number | null; // metres
  wavePeriod: number | null; // seconds
}

export interface ForecastProvider {
  /** Forecast steps from now until `hours` ahead. Throws on failure. */
  getForecast(location: LatLon, hours: number): Promise<ForecastPoint[]>;
}

export type AlertType =
  | 'storm'
  | 'high_wind'
  | 'high_waves'
  | 'squall'
  | 'daytime_arrival'
  | 'storm_handling';

export type AlertSeverity = 'low' | 'medium' | 'high' | 'critical';

export const SEVERITY_RANK: Record<AlertSeverity, number> = {
  low: 1,
  medium: 2,
  high: 3,
  critical: 4,
};

export type StormTactic = 'normal' | 'heave-to' | 'run-off' | 'motor';

export interface StormHandlingRecommendation {
  tactic: StormTactic;
  label: string;
  reason: string;
  details: string[];
  severity: 'normal' | 'caution' | 'danger';
}

export interface StormHandlingEquipment {
  hasParachuteSeaAnchor: boolean;
  hasJordanSeriesDrogue: boolean;
  autopilotReliable: boolean;
  defaultSeaRoomNm: number;
}

export interface MonitorAlert {
  /** Stable identity (type + place) used to avoid re-notifying the same alert. */
  key: string;
  type: AlertType;
  severity: AlertSeverity;
  location: LatLon;
  locationLabel: string;
  /** Distance along the route from the boat to this point, nautical miles. */
  distanceNm: number;
  /** Forecast time the condition starts, and the time it peaks. */
  startsAt?: Date;
  peakAt?: Date;
  message: string;
  recommendation?: string;
  stormHandling?: StormHandlingRecommendation;
}

/** The user's monitoring settings, after defaults and bounds are applied. */
export interface MonitoringSettings {
  intervalHours: number;
  forecastDays: number;
  maxWindSpeed: number;
  maxWaveHeight: number;
  avoidStorms: boolean;
  ensureDaytimeArrival: boolean;
  /** How often the app reports its position to the agent and fetches status. */
  checkInIntervalMinutes: number;
  /** Send a short passage summary after each weather check. */
  passageUpdates: boolean;
  stormHandling: StormHandlingEquipment;
}

export interface MonitorWaypoint {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  order: number;
  arrived: boolean;
  arrivalTime?: Date;
}

export interface PassageSummary {
  distanceRemainingNm: number;
  speedKnots: number;
  speedSource: 'reported' | 'derived' | 'assumed';
  etaAt: Date | null;
  nextWaypointName: string | null;
  destinationName: string | null;
}
