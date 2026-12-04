import mongoose, { Document, Schema } from 'mongoose';

/**
 * Short-lived, single-use WebAuthn challenge. Consumed with findOneAndDelete on verification,
 * and removed automatically by MongoDB's TTL monitor after it expires.
 */
export const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface IWebAuthnChallenge extends Document {
  challenge: string;
  type: 'registration' | 'authentication';
  userId?: mongoose.Types.ObjectId;
  expiresAt: Date;
}

const WebAuthnChallengeSchema = new Schema<IWebAuthnChallenge>({
  challenge: { type: String, required: true },
  type: { type: String, enum: ['registration', 'authentication'], required: true },
  userId: { type: Schema.Types.ObjectId, ref: 'User' },
  expiresAt: { type: Date, required: true, default: () => new Date(Date.now() + CHALLENGE_TTL_MS) },
});

WebAuthnChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export default mongoose.model<IWebAuthnChallenge>('WebAuthnChallenge', WebAuthnChallengeSchema);
