import mongoose, { Document, Schema } from 'mongoose';
import { MonitorAlert, MonitorWaypoint, PassageSummary } from '../services/weather/types';

export type MonitorStatus = 'active' | 'stopped' | 'completed';

export interface IMonitorPosition {
  latitude: number;
  longitude: number;
  sogKnots?: number;
  cogDegrees?: number;
  recordedAt: Date;
}

/** One passage being watched by the weather monitoring agent. */
export interface IWeatherMonitor extends Document {
  userId: mongoose.Types.ObjectId;
  status: MonitorStatus;
  routeName: string;
  clientRouteId?: string;
  waypoints: MonitorWaypoint[];
  position: IMonitorPosition;
  /** Speed derived from the distance between the last two check-ins. */
  derivedSpeedKnots?: number;
  lastCheckInAt: Date;
  /** When the agent warns the user that the app has stopped checking in. */
  contactDeadlineAt: Date;
  contactLostNotifiedAt?: Date;
  nextCheckAt: Date;
  lastCheckAt?: Date;
  lastCheckStatus?: 'ok' | 'partial' | 'failed';
  lastCheckError?: string;
  consecutiveFailures: number;
  failureNotified: boolean;
  alerts: MonitorAlert[];
  /** alert key → severity rank already sent to the user. */
  notified: Map<string, number>;
  summary?: PassageSummary;
  leaseOwner?: string;
  leaseUntil?: Date;
  startedAt: Date;
  endedAt?: Date;
  endReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const LatLonSchema = new Schema({ latitude: Number, longitude: Number }, { _id: false });

const WaypointSchema = new Schema(
  {
    id: { type: String, required: true },
    name: { type: String, required: true },
    latitude: { type: Number, required: true },
    longitude: { type: Number, required: true },
    order: { type: Number, required: true },
    arrived: { type: Boolean, default: false },
    arrivalTime: { type: Date },
  },
  { _id: false }
);

const AlertSchema = new Schema(
  {
    key: { type: String, required: true },
    type: { type: String, required: true },
    severity: { type: String, required: true },
    location: { type: LatLonSchema, required: true },
    locationLabel: String,
    distanceNm: Number,
    startsAt: Date,
    peakAt: Date,
    message: { type: String, required: true },
    recommendation: String,
    stormHandling: { type: Schema.Types.Mixed },
  },
  { _id: false }
);

const WeatherMonitorSchema = new Schema<IWeatherMonitor>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: { type: String, enum: ['active', 'stopped', 'completed'], default: 'active' },
    routeName: { type: String, required: true },
    clientRouteId: { type: String },
    waypoints: { type: [WaypointSchema], default: [] },
    position: {
      latitude: { type: Number, required: true },
      longitude: { type: Number, required: true },
      sogKnots: Number,
      cogDegrees: Number,
      recordedAt: { type: Date, required: true },
    },
    derivedSpeedKnots: Number,
    lastCheckInAt: { type: Date, required: true },
    contactDeadlineAt: { type: Date, required: true },
    contactLostNotifiedAt: Date,
    nextCheckAt: { type: Date, required: true },
    lastCheckAt: Date,
    lastCheckStatus: { type: String, enum: ['ok', 'partial', 'failed'] },
    lastCheckError: String,
    consecutiveFailures: { type: Number, default: 0 },
    failureNotified: { type: Boolean, default: false },
    alerts: { type: [AlertSchema], default: [] },
    notified: { type: Map, of: Number, default: {} },
    summary: {
      distanceRemainingNm: Number,
      speedKnots: Number,
      speedSource: String,
      etaAt: Date,
      nextWaypointName: String,
      destinationName: String,
    },
    leaseOwner: String,
    leaseUntil: Date,
    startedAt: { type: Date, required: true },
    endedAt: Date,
    endReason: String,
  },
  { timestamps: true }
);

// The agent looks for active monitors that are due; the app looks up its user's monitor.
WeatherMonitorSchema.index({ status: 1, nextCheckAt: 1 });
WeatherMonitorSchema.index({ status: 1, contactDeadlineAt: 1 });
WeatherMonitorSchema.index({ userId: 1, status: 1, startedAt: -1 });

export default mongoose.model<IWeatherMonitor>('WeatherMonitor', WeatherMonitorSchema);
