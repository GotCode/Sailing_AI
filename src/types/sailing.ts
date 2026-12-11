// Types for Lagoon 440 Sailing Application

export interface GPSCoordinates {
  latitude: number;
  longitude: number;
}

export interface SailingData {
  gpsCoordinates: GPSCoordinates;
  heading: number; // degrees (0-360)
  windSpeed: number; // knots
  trueWindAngle: number; // degrees (0-360)
  boatHeading: number; // degrees (0-360)
  boatSpeed?: number; // knots
  timestamp: Date;
}

export interface TideData {
  speed: number; // knots
  direction: number; // degrees (0-360)
}

export interface WindForecast {
  timestamp: Date;
  windSpeed: number; // knots
  windDirection: number; // degrees
  direction: number; // degrees (alias for windDirection for compatibility)
  gustSpeed: number; // knots
  waveHeight: number; // meters
  /** Tide / ocean current (v3.1.4, Open-Meteo marine): speed in knots, direction it flows towards */
  currentSpeed?: number;
  currentDirection?: number;
}

export interface SailConfiguration {
  mainSail: boolean;
  jib: boolean;
  asymmetrical: boolean;
  spinnaker: boolean;
  codeZero: boolean;
  stormJib: boolean;
  reefLevel?: number; // 0 = full, 1 = 1st reef, 2 = 2nd reef, 3 = deep reef
  headsailReef?: number; // 0 = full, 1 = reefed (75%), 2 = heavily reefed (50%), 3 = storm jib
}

export interface SailRecommendation {
  configuration: SailConfiguration;
  expectedSpeed: number; // knots
  description: string;
  confidence: number; // 0-100
  reefingAdvice?: string; // Human-readable reefing recommendation
  comfort?: ComfortAssessment; // Ride comfort for these conditions
  effectiveMode?: SailingMode; // Mode actually applied (Mixed resolves to Speed / balanced / Comfort)
}

/** Ride-comfort assessment for a catamaran in given wind / sea / point of sail */
export interface ComfortAssessment {
  score: number; // 0 (very rough) - 100 (very comfortable)
  level: 'comfortable' | 'moderate' | 'uncomfortable';
  factors: string[]; // human-readable reasons that reduced comfort
}

/** How a leg is actually sailed when the rhumb line is too close to the wind for comfort/pointing */
export interface ComfortRouting {
  courseTWA: number; // TWA of the rhumb line (0-180)
  sailedTWA: number; // TWA actually sailed
  tactic: 'direct' | 'tack' | 'gybe';
  distanceFactor: number; // sailed distance / rhumb-line distance (>= 1)
  note?: string;
}

export enum SailingMode {
  SPEED = 'speed',
  COMFORT = 'comfort',
  MIXED = 'mixed'
}

export interface Waypoint {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  coordinates: GPSCoordinates;
  order: number;
  arrived?: boolean;
  arrivalTime?: Date;
  sailConfiguration?: string;
  useEngine?: boolean;
  estimatedArrival?: Date;
  weatherForecast?: WindForecast;
  elapsedTime?: number; // Cumulative elapsed time in hours from departure
  legTime?: number; // Time for this leg only in hours
  distanceFromStart?: number; // Cumulative distance in nautical miles
  legDistance?: number; // Distance for this leg only in nautical miles
  cog?: number; // Course over ground in degrees
  sog?: number; // Speed over ground in knots
  currentSpeed?: number; // Current speed in knots
  currentDirection?: number; // Current direction in degrees
  usePreventer?: boolean; // Whether a preventer line should be rigged
  preventerReason?: string; // Why preventer is recommended
  stormHandling?: StormHandlingRecommendation; // Heavy weather tactic recommendation
  isThrottled?: boolean; // Speed reduced to ensure daylight arrival
  throttledSpeed?: number; // Reduced speed in knots (original speed in sog before throttle)
  isHeaveTo?: boolean; // Heave-to waypoint: boat stops and waits for daylight
  heaveToWaitHours?: number; // Hours spent waiting at heave-to position
  comfortLevel?: 'comfortable' | 'moderate' | 'uncomfortable'; // Expected ride on this leg
  routingTactic?: 'direct' | 'tack' | 'gybe'; // How this leg is sailed
  sailedDistanceFactor?: number; // Extra distance sailed vs. rhumb line (1 = direct)
  routingNote?: string; // e.g. "Mixed: tacking at 60° for comfort (+38% distance)"
  forecastTime?: Date; // Forecast time used for this leg (when the boat sails it)
  forecastBeyondRange?: boolean; // Leg sailed after the end of the forecast: last step reused
  weatherSource?: string; // 'grib' | 'windy' | 'open-meteo'
  nearestPlanB?: PlanBDistance; // Nearest Plan B port from this waypoint
}

/** A Plan B (bail-out / alternate) port for a passage (G-25). */
export interface PlanBPort {
  name: string;
  latitude: number;
  longitude: number;
  note?: string;
}

export interface PlanBDistance {
  name: string;
  distanceNm: number;
  bearing: number; // degrees true from the waypoint
}

/** Pre-departure checklist item (G-26). */
export interface ChecklistItem {
  id: string;
  label: string;
  category: 'safety' | 'communications' | 'navigation' | 'boat' | 'crew' | 'weather';
  critical: boolean;
  done: boolean;
}

/** Passage timing, weather and safety summary kept with a planned route (G-20, G-22, G-24, G-25). */
export interface PassagePlanSummary {
  departure: Date;
  eta: Date; // Estimated arrival without the time buffer
  passageHours: number;
  bufferPct: number; // Time buffer, % of passage time (default 20)
  bufferedHours: number; // passageHours * (1 + bufferPct / 100)
  latestArrival: Date; // departure + bufferedHours
  arriveBy?: Date; // Arrival time asked for (departure worked back from it)
  arrivalInDaylight?: boolean;
  weatherSources: string[];
  legsBeyondForecast: number;
  staleWeather?: boolean;
  planBPorts: PlanBPort[];
  notes: string[];
  /** Sailed distance (nm) and average speed over the passage (kts) (v3.1 #6) */
  distanceNm?: number;
  averageSpeedKts?: number;
  /** Forecast the route was planned with, e.g. "NOAA GRIB 2026-12-08 06Z" or "Open-Meteo 2026-12-08 10:15 UTC" (v3.1 #10) */
  forecastLabel?: string;
}

export interface Route {
  id: string;
  name: string;
  waypoints: Waypoint[];
  createdAt: Date;
  updatedAt: Date;
  startDate?: Date; // Planned departure date
  serverId?: string; // Cloud id once synced (see services/routeStore.ts)
  syncedAt?: string; // Server updatedAt of the last synced copy
  localRevision?: number; // Incremented on every local save (sync conflict detection)
  passagePlan?: PassagePlanSummary; // Timing, weather sources and Plan B ports from the planner
  checklist?: ChecklistItem[]; // Pre-departure checklist for this passage
  /** "Server agent: new NOAA forecast": the server tracks this passage from its departure (v3.1.3) */
  serverNoaaTracking?: boolean;
  /** How "Auto Create Passage Route" made it, so it can be planned again with a new forecast (v3.1 #9) */
  planning?: { sailingMode: string; ensureDaytimeArrival: boolean; startDate?: string; arriveBy?: string };
}

export interface NavigationRecommendation {
  currentWaypoint: Waypoint;
  nextWaypoint: Waypoint;
  distance: number; // nautical miles
  bearing: number; // degrees
  sailConfiguration: SailConfiguration;
  recommendedHeading: number; // degrees
  estimatedTimeToArrival: number; // minutes
  windForecast: WindForecast;
}

export interface RouteCorridorWeather {
  startPoint: GPSCoordinates;
  endPoint: GPSCoordinates;
  weatherPoints: Array<{
    coordinates: GPSCoordinates;
    forecast: WindForecast; // Forecast at the planned departure time
    distance: number; // nm from start
    series?: WindForecast[]; // Whole forecast at this point, for leg-time lookups (G-20)
    source?: string; // 'grib' | 'windy' | 'open-meteo'
    stale?: boolean; // Only an out-of-date GRIB was available
  }>;
  averageWindSpeed: number;
  maxWindSpeed: number;
  averageWaveHeight: number;
  maxWaveHeight: number;
  sources?: string[]; // Weather sources used along the corridor
  errors?: string[]; // Points with no forecast
}

export interface RoutePlanningConfig {
  startPoint: GPSCoordinates;
  destination: GPSCoordinates;
  sailingMode: SailingMode;
  windThreshold: number; // knots - use engine below this
  avoidStorms: boolean;
  ensureDaytimeArrival: boolean;
  maxDailyDistance: number; // nautical miles
  preferredWaypointInterval: number; // nautical miles
  startDate?: Date;
  polar?: import('./polar').PolarDiagram; // polar to plan with (default: factory Lagoon 440)
  arriveBy?: Date; // Arrive by this time: departure is worked back from it (G-24)
  timeBufferPct?: number; // Time buffer, % of passage time (default 20)
  planBPorts?: PlanBPort[]; // Bail-out ports (G-25)
  corridorWeather?: RouteCorridorWeather; // Reuse weather already fetched (or loaded offline)
}

// ── Storm Handling ──────────────────────────────────────────────

export type StormTactic = 'heave-to' | 'run-off' | 'motor' | 'normal';

/** Persistent user equipment / preferences stored in AsyncStorage */
export interface StormHandlingConfig {
  hasParachuteSeaAnchor: boolean;  // bow-deployed sea anchor for heave-to
  hasJordanSeriesDrogue: boolean;  // stern drogue for run-off speed control
  autopilotReliable: boolean;      // can the autopilot handle storm steering?
  defaultSeaRoomNm: number;        // default assumed sea room downwind (nm)
}

/** Per-waypoint storm tactic recommendation */
export interface StormHandlingRecommendation {
  tactic: StormTactic;
  label: string;         // e.g. "HEAVE-TO" or "RUN OFF"
  reason: string;        // human-readable explanation
  details: string[];     // bullet-point factors
  severity: 'normal' | 'caution' | 'danger';
}
