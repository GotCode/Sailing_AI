import mongoose, { Document, Schema } from 'mongoose';

/**
 * A passage watched by the server's passage agent (v3.1 #9): one per user, registered by the
 * app when a passage is made active. The agent fetches a new NOAA GRIB every 24 hours and
 * re-checks the passage with it.
 */
export interface IAgentPoint {
  latitude: number;
  longitude: number;
  eta?: Date;
  plannedWindKts?: number;
  name?: string;
}

export interface IGribUpdate {
  cycle: string;
  at: Date;
  message: string;
  changes: string[];
  significant: boolean;
  acknowledged: boolean;
}

export interface IAgentPassage extends Document {
  userId: mongoose.Types.ObjectId;
  active: boolean;
  routeId: string;
  name: string;
  points: IAgentPoint[];
  departure?: Date;
  eta?: Date;
  area: { south: number; north: number; west: number; east: number };
  gribHours: number;
  variables: string[];
  resolution: string;
  gribRefresh: boolean;
  lastGribAt?: Date;
  lastGribCycle?: string;
  nextGribAt?: Date;
  lastGribError?: string;
  gribUpdate?: IGribUpdate | null;
  createdAt: Date;
  updatedAt: Date;
}

const PointSchema = new Schema<IAgentPoint>(
  {
    latitude: { type: Number, required: true, min: -90, max: 90 },
    longitude: { type: Number, required: true, min: -180, max: 180 },
    eta: { type: Date },
    plannedWindKts: { type: Number, min: 0, max: 200 },
    name: { type: String, maxlength: 80 },
  },
  { _id: false }
);

const AgentPassageSchema = new Schema<IAgentPassage>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    active: { type: Boolean, default: true },
    routeId: { type: String, required: true, maxlength: 100 },
    name: { type: String, required: true, maxlength: 120 },
    points: { type: [PointSchema], validate: [(v: unknown[]) => v.length >= 2 && v.length <= 200, 'A passage needs 2-200 points'] },
    departure: { type: Date },
    eta: { type: Date },
    area: {
      south: { type: Number, required: true },
      north: { type: Number, required: true },
      west: { type: Number, required: true },
      east: { type: Number, required: true },
    },
    gribHours: { type: Number, min: 24, max: 384 },
    variables: [{ type: String, maxlength: 20 }],
    resolution: { type: String, enum: ['0p25', '0p50', '1p00'], default: '0p25' },
    gribRefresh: { type: Boolean, default: true },
    lastGribAt: { type: Date },
    lastGribCycle: { type: String, maxlength: 20 },
    nextGribAt: { type: Date },
    lastGribError: { type: String, maxlength: 500 },
    gribUpdate: {
      type: new Schema<IGribUpdate>(
        {
          cycle: String,
          at: Date,
          message: { type: String, maxlength: 500 },
          changes: [{ type: String, maxlength: 300 }],
          significant: Boolean,
          acknowledged: Boolean,
        },
        { _id: false }
      ),
      default: null,
    },
  },
  { timestamps: true }
);

AgentPassageSchema.index({ active: 1, nextGribAt: 1 });

export default mongoose.model<IAgentPassage>('AgentPassage', AgentPassageSchema);
