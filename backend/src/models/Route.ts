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
}

export interface IRoute extends Document {
  userId: mongoose.Types.ObjectId;
  /** The app's own id for the route, used to make uploads idempotent */
  clientId?: string;
  name: string;
  startDate?: Date;
  waypoints: IWaypoint[];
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
});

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
