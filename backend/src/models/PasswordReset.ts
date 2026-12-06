import mongoose, { Document, Schema, Types } from 'mongoose';

/**
 * A password-reset request. Only the SHA-256 hash of the emailed token is stored, so a copy of
 * the database can't be used to reset anyone's password. Single use (usedAt) and short-lived
 * (expiresAt); MongoDB removes expired requests automatically (TTL index).
 */
export interface IPasswordReset extends Document {
  userId: Types.ObjectId;
  tokenHash: string;
  expiresAt: Date;
  usedAt?: Date;
  createdAt: Date;
}

const PasswordResetSchema = new Schema<IPasswordReset>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// Delete a request 24 hours after it expires (kept that long for the per-account request limit)
PasswordResetSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 24 * 60 * 60 });

export default mongoose.model<IPasswordReset>('PasswordReset', PasswordResetSchema);
