/**
 * A minimal software WebAuthn authenticator for acceptance tests.
 *
 * It produces genuine registration (attestation "none") and authentication (ES256) responses
 * exactly as a platform authenticator would, so the server's real verification code is
 * exercised end-to-end without a browser or device.
 */
import crypto from 'crypto';

// ---- tiny CBOR encoder (just what WebAuthn needs) ----------------------------------------
type CborValue = number | string | Buffer | Map<CborValue, CborValue>;

function head(major: number, length: number): Buffer {
  if (length < 24) return Buffer.from([(major << 5) | length]);
  if (length < 0x100) return Buffer.from([(major << 5) | 24, length]);
  if (length < 0x10000) {
    const b = Buffer.alloc(3);
    b[0] = (major << 5) | 25;
    b.writeUInt16BE(length, 1);
    return b;
  }
  const b = Buffer.alloc(5);
  b[0] = (major << 5) | 26;
  b.writeUInt32BE(length, 1);
  return b;
}

export function cborEncode(value: CborValue): Buffer {
  if (typeof value === 'number') {
    return value >= 0 ? head(0, value) : head(1, -1 - value);
  }
  if (typeof value === 'string') {
    const bytes = Buffer.from(value, 'utf8');
    return Buffer.concat([head(3, bytes.length), bytes]);
  }
  if (Buffer.isBuffer(value)) {
    return Buffer.concat([head(2, value.length), value]);
  }
  const parts: Buffer[] = [head(5, value.size)];
  value.forEach((v, k) => {
    parts.push(cborEncode(k), cborEncode(v));
  });
  return Buffer.concat(parts);
}

// ---- helpers -----------------------------------------------------------------------------
const sha256 = (data: Buffer | string) => crypto.createHash('sha256').update(data).digest();
const b64url = (buf: Buffer) => buf.toString('base64url');
const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n, 0);
  return b;
};

const FLAG_UP = 0x01; // user present
const FLAG_UV = 0x04; // user verified
const FLAG_AT = 0x40; // attested credential data included

export interface SoftAuthenticatorOptions {
  rpId: string;
  origin: string;
}

export class SoftAuthenticator {
  readonly credentialId = crypto.randomBytes(16);
  private readonly keys = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  private counter = 0;
  private userHandle = '';

  constructor(private readonly opts: SoftAuthenticatorOptions) {}

  get id(): string {
    return b64url(this.credentialId);
  }

  /** COSE_Key for the EC2 P-256 public key (alg ES256 = -7) */
  private cosePublicKey(): Buffer {
    const jwk = this.keys.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
    return cborEncode(
      new Map<CborValue, CborValue>([
        [1, 2], // kty: EC2
        [3, -7], // alg: ES256
        [-1, 1], // crv: P-256
        [-2, Buffer.from(jwk.x, 'base64url')],
        [-3, Buffer.from(jwk.y, 'base64url')],
      ])
    );
  }

  /** navigator.credentials.create() equivalent */
  createCredential(options: { challenge: string; user: { id: string } }, overrides: { origin?: string; flags?: number } = {}) {
    this.userHandle = options.user.id;
    const clientDataJSON = Buffer.from(
      JSON.stringify({
        type: 'webauthn.create',
        challenge: options.challenge,
        origin: overrides.origin ?? this.opts.origin,
        crossOrigin: false,
      })
    );
    const authData = Buffer.concat([
      sha256(this.opts.rpId),
      Buffer.from([overrides.flags ?? FLAG_UP | FLAG_UV | FLAG_AT]),
      u32(this.counter),
      Buffer.alloc(16), // AAGUID (none)
      Buffer.from([0, this.credentialId.length]),
      this.credentialId,
      this.cosePublicKey(),
    ]);
    const attestationObject = cborEncode(
      new Map<CborValue, CborValue>([
        ['fmt', 'none'],
        ['attStmt', new Map()],
        ['authData', authData],
      ])
    );
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64url(clientDataJSON),
        attestationObject: b64url(attestationObject),
        transports: ['internal', 'hybrid'],
      },
    };
  }

  /** navigator.credentials.get() equivalent */
  getAssertion(
    options: { challenge: string },
    overrides: { origin?: string; signWith?: crypto.KeyObject; reuseCounter?: boolean; userHandle?: string } = {}
  ) {
    if (!overrides.reuseCounter) this.counter += 1;
    const clientDataJSON = Buffer.from(
      JSON.stringify({
        type: 'webauthn.get',
        challenge: options.challenge,
        origin: overrides.origin ?? this.opts.origin,
        crossOrigin: false,
      })
    );
    const authenticatorData = Buffer.concat([
      sha256(this.opts.rpId),
      Buffer.from([FLAG_UP | FLAG_UV]),
      u32(this.counter),
    ]);
    // ES256 signature over authenticatorData || SHA-256(clientDataJSON), DER-encoded
    const signature = crypto.sign(
      'sha256',
      Buffer.concat([authenticatorData, sha256(clientDataJSON)]),
      overrides.signWith ?? this.keys.privateKey
    );
    return {
      id: this.id,
      rawId: this.id,
      type: 'public-key',
      authenticatorAttachment: 'platform',
      clientExtensionResults: {},
      response: {
        clientDataJSON: b64url(clientDataJSON),
        authenticatorData: b64url(authenticatorData),
        signature: b64url(signature),
        userHandle: overrides.userHandle ?? this.userHandle,
      },
    };
  }
}
