import mongoose, { Document, Schema } from 'mongoose';

export interface IWaypoint {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  order: number;
  arrived?: boolean;
  arrivalTime?: Date;
  // Planning details kept so a route looks the same on every device
  sailConfiguration?: string;
  useEngine?: boolean;
  estimatedArrival?: Date;
  legDistance?: number;
  legTime?: number;
  distanceFromStart?: number;
  elapsedTime?: number;
  cog?: number;
  sog?: number;
  routingNote?: string;
  weatherSource?: string;
  forecastBeyondRange?: boolean;
}

/** Plan B (bail-out) port */
export interface IPlanBPort {
  name: string;
  latitude: number;
  longitude: number;
  note?: string;
}

/** Passage timing and weather summary from the app's planner */
export interface IPassagePlan {
  departure?: Date;
  eta?: Date;
  passageHours?: number;
  bufferPct?: number;
  bufferedHours?: number;
  latestArrival?: Date;
  arriveBy?: Date;
  arrivalInDaylight?: boolean;
  weatherSources?: string[];
  legsBeyondForecast?: number;
  staleWeather?: boolean;
  planBPorts?: IPlanBPort[];
  notes?: string[];
  /** v3.1: sailed distance, average speed and the forecast the route was planned with */
  distanceNm?: number;
  averageSpeedKts?: number;
  forecastLabel?: string;
}

/** Pre-departure checklist item */
export interface IChecklistItem {
  id: string;
  label: string;
  category?: string;
  critical?: boolean;
  done: boolean;
}

export interface IRoute extends Document {
  userId: mongoose.Types.ObjectId;
  /** The app's own id for the route, used to make uploads idempotent */
  clientId?: string;
  name: string;
  startDate?: Date;
  waypoints: IWaypoint[];
  passagePlan?: IPassagePlan;
  checklist?: IChecklistItem[];
  active: boolean;
  completed: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const WaypointSchema = new Schema<IWaypoint>({
  id: { type: String, required: true },
  name: { type: String, required: true },
  latitude: { type: Number, required: true },
  longitude: { type: Number, required: true },
  order: { type: Number, required: true },
  arrived: { type: Boolean, default: false },
  arrivalTime: { type: Date },
  sailConfiguration: { type: String, maxlength: 500 },
  useEngine: { type: Boolean },
  estimatedArrival: { type: Date },
  legDistance: { type: Number },
  legTime: { type: Number },
  distanceFromStart: { type: Number },
  elapsedTime: { type: Number },
  cog: { type: Number },
  sog: { type: Number },
  routingNote: { type: String, maxlength: 300 },
  weatherSource: { type: String, maxlength: 20 },
  forecastBeyondRange: { type: Boolean },
});

const PlanBPortSchema = new Schema<IPlanBPort>(
  {
    name: { type: String, required: true, maxlength: 80 },
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    note: { type: String, maxlength: 200 },
  },
  { _id: false }
);

const PassagePlanSchema = new Schema<IPassagePlan>(
  {
    departure: { type: Date },
    eta: { type: Date },
    passageHours: { type: Number },
    bufferPct: { type: Number, min: 0, max: 100 },
    bufferedHours: { type: Number },
    latestArrival: { type: Date },
    arriveBy: { type: Date },
    arrivalInDaylight: { type: Boolean },
    weatherSources: [{ type: String, maxlength: 20 }],
    legsBeyondForecast: { type: Number },
    staleWeather: { type: Boolean },
    planBPorts: [PlanBPortSchema],
    notes: [{ type: String, maxlength: 300 }],
    distanceNm: { type: Number, min: 0 },
    averageSpeedKts: { type: Number, min: 0 },
    forecastLabel: { type: String, maxlength: 80 },
  },
  { _id: false }
);

const ChecklistItemSchema = new Schema<IChecklistItem>(
  {
    id: { type: String, required: true, maxlength: 50 },
    label: { type: String, required: true, maxlength: 200 },
    category: { type: String, maxlength: 30 },
    critical: { type: Boolean },
    done: { type: Boolean, default: false },
  },
  { _id: false }
);

const RouteSchema = new Schema<IRoute>(
  {
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    clientId: {
      type: String,
      maxlength: 100,
    },
    name: {
      type: String,
      required: true,
    },
    startDate: { type: Date },
    waypoints: [WaypointSchema],
    passagePlan: { type: PassagePlanSchema },
    checklist: [ChecklistItemSchema],
    active: {
      type: Boolean,
      default: false,
    },
    completed: {
      type: Boolean,
      default: false,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes for performance
RouteSchema.index({ userId: 1, updatedAt: -1 });
RouteSchema.index(
  { userId: 1, clientId: 1 },
  { unique: true, partialFilterExpression: { clientId: { $type: 'string' } } }
);
RouteSchema.index({ userId: 1, active: 1 });
RouteSchema.index({ userId: 1, completed: 1 });
RouteSchema.index({ active: 1, completed: 1 });

export default mongoose.model<IRoute>('Route', RouteSchema);
