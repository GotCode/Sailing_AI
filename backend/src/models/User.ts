import mongoose, { Document, Schema } from 'mongoose';

export interface IUser extends Document {
  email: string;
  password: string;
  name: string;
  /** Phone number for SMS/WhatsApp alerts, E.164 format, e.g. +15551234567 */
  phoneNumber?: string;
  /** Optional address for email alerts (defaults to the account email) */
  alertEmail?: string;
  notificationPreferences: {
    push: boolean;
    sms: boolean;
    whatsapp: boolean;
    email: boolean;
  };
  weatherMonitoringConfig: {
    intervalHours: number;
    forecastDays: number;
    maxWindSpeed: number;
    maxWaveHeight: number;
    avoidStorms: boolean;
    ensureDaytimeArrival: boolean;
    arrivalStartHour: number;
    arrivalEndHour: number;
  };
  pushTokens: string[];
  /** Random WebAuthn user handle (base64url); created when the first passkey is added */
  webauthnUserId?: string;
  /** Set when the password is reset: sign-in tokens issued before it are no longer accepted */
  passwordChangedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const UserSchema = new Schema<IUser>(
  {
    email: {
      type: String,
      required: true,
      // Unique index is declared once, below (UserSchema.index), not here as well
      lowercase: true,
      trim: true,
    },
    password: {
      type: String,
      required: true,
    },
    name: {
      type: String,
      required: true,
    },
    phoneNumber: {
      type: String,
    },
    alertEmail: {
      type: String,
      lowercase: true,
      trim: true,
    },
    notificationPreferences: {
      push: { type: Boolean, default: true },
      sms: { type: Boolean, default: false },
      whatsapp: { type: Boolean, default: false },
      email: { type: Boolean, default: true },
    },
    weatherMonitoringConfig: {
      intervalHours: { type: Number, default: 6 },
      forecastDays: { type: Number, default: 3 },
      maxWindSpeed: { type: Number, default: 25 },
      maxWaveHeight: { type: Number, default: 3 },
      avoidStorms: { type: Boolean, default: true },
      ensureDaytimeArrival: { type: Boolean, default: true },
      arrivalStartHour: { type: Number, default: 6 },
      arrivalEndHour: { type: Number, default: 18 },
    },
    pushTokens: [{ type: String }],
    webauthnUserId: { type: String, unique: true, sparse: true },
    passwordChangedAt: { type: Date },
  },
  {
    timestamps: true,
  }
);

// Indexes for performance
// (email is already indexed by `unique: true` on the field - declaring it again triggers a Mongoose warning)
UserSchema.index({ createdAt: -1 });

export default mongoose.model<IUser>('User', UserSchema);
