import mongoose, { Document, Schema } from 'mongoose';

/** A WebAuthn credential (passkey) registered to a user. Only the PUBLIC key is stored. */
export interface IPasskey extends Document {
  userId: mongoose.Types.ObjectId;
  /** base64url credential id, as sent by the authenticator */
  credentialId: string;
  /** COSE-encoded public key */
  publicKey: Buffer;
  /** signature counter, used to detect cloned authenticators */
  counter: number;
  transports: string[];
  /** 'singleDevice' | 'multiDevice' (synced passkey) */
  deviceType: string;
  backedUp: boolean;
  aaguid?: string;
  name: string;
  lastUsedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const PasskeySchema = new Schema<IPasskey>(
  {
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    credentialId: { type: String, required: true, unique: true },
    publicKey: { type: Buffer, required: true },
    counter: { type: Number, required: true, default: 0 },
    transports: [{ type: String }],
    deviceType: { type: String, default: 'singleDevice' },
    backedUp: { type: Boolean, default: false },
    aaguid: { type: String },
    name: { type: String, required: true, maxlength: 64 },
    lastUsedAt: { type: Date },
  },
  { timestamps: true }
);

export default mongoose.model<IPasskey>('Passkey', PasskeySchema);
