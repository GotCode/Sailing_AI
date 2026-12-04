/**
 * Passkey (WebAuthn) registration and sign-in.
 *
 *   POST   /api/auth/passkeys/register/options   (auth)   -> { challengeId, options }
 *   POST   /api/auth/passkeys/register/verify    (auth)   { challengeId, response, name? } -> { passkey }
 *   POST   /api/auth/passkeys/login/options      (public) -> { challengeId, options }
 *   POST   /api/auth/passkeys/login/verify       (public) { challengeId, response } -> { token, user }
 *   GET    /api/auth/passkeys                    (auth)   -> { passkeys }
 *   PATCH  /api/auth/passkeys/:id                (auth)   { name }
 *   DELETE /api/auth/passkeys/:id                (auth)
 *
 * Security properties:
 *  - User verification (biometric / device PIN) is required for both ceremonies.
 *  - Challenges are random, server-generated, single-use and expire after 5 minutes.
 *  - Origin and RP ID are checked, so a passkey can't be phished by a look-alike site.
 *  - Sign-in uses discoverable credentials: no email is asked for, so the endpoint can't be
 *    used to discover which accounts exist.
 *  - Signature counters are enforced to detect cloned authenticators.
 */
import crypto from 'crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { body, param, validationResult } from 'express-validator';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
} from '@simplewebauthn/server';
import type {
  AuthenticationResponseJSON,
  AuthenticatorTransportFuture,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { authMiddleware, AuthRequest, generateToken } from '../middleware/auth';
import User, { IUser } from '../models/User';
import Passkey, { IPasskey } from '../models/Passkey';
import WebAuthnChallenge from '../models/WebAuthnChallenge';
import { getWebAuthnConfig } from '../config/webauthn';
import { handleRouteError } from '../utils/errors';

const router = express.Router();

const passkeyLoginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.PASSKEY_RATE_LIMIT_MAX || 20),
  message: { error: 'Too many passkey sign-in attempts. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => process.env.NODE_ENV === 'test' && process.env.ENABLE_RATE_LIMIT_IN_TESTS !== 'true',
});

function rejectInvalid(req: express.Request, res: express.Response): boolean {
  const errors = validationResult(req);
  if (!errors.isEmpty()) {
    res.status(400).json({ errors: errors.array() });
    return true;
  }
  return false;
}

function serializePasskey(p: IPasskey) {
  return {
    id: String(p._id),
    name: p.name,
    deviceType: p.deviceType,
    backedUp: p.backedUp,
    transports: p.transports,
    createdAt: p.createdAt,
    lastUsedAt: p.lastUsedAt ?? null,
  };
}

/** Stable random WebAuthn user handle (never the database id or email). */
async function ensureWebAuthnUserId(user: IUser): Promise<string> {
  if (!user.webauthnUserId) {
    user.webauthnUserId = crypto.randomBytes(32).toString('base64url');
    await user.save();
  }
  return user.webauthnUserId;
}

// Copy into a plain Uint8Array (SimpleWebAuthn's types don't accept Node Buffers directly)
const toUint8Array = (buf: Buffer) => Uint8Array.from(buf);

// ---------------------------------------------------------------------------
// Registration (adding a passkey to a signed-in account)
// ---------------------------------------------------------------------------

router.post('/register/options', authMiddleware, async (req: AuthRequest, res: express.Response) => {
  try {
    const cfg = getWebAuthnConfig();
    const user = await User.findById(req.userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const webauthnUserId = await ensureWebAuthnUserId(user);
    const existing = await Passkey.find({ userId: user._id });

    const options = await generateRegistrationOptions({
      rpName: cfg.rpName,
      rpID: cfg.rpId,
      userName: user.email,
      userDisplayName: user.name,
      userID: toUint8Array(Buffer.from(webauthnUserId, 'base64url')),
      attestationType: 'none',
      excludeCredentials: existing.map((p) => ({
        id: p.credentialId,
        transports: p.transports as AuthenticatorTransportFuture[],
      })),
      authenticatorSelection: {
        residentKey: 'required',
        userVerification: 'required',
      },
      supportedAlgorithmIDs: [-7, -257], // ES256, RS256
    });

    const challenge = await WebAuthnChallenge.create({
      challenge: options.challenge,
      type: 'registration',
      userId: user._id,
    });

    res.json({ challengeId: String(challenge._id), options });
  } catch (error) {
    handleRouteError(res, error, 'Failed to start passkey registration');
  }
});

router.post(
  '/register/verify',
  authMiddleware,
  [
    body('challengeId').isMongoId(),
    body('response').isObject(),
    body('response.id').isString().isLength({ min: 1, max: 1024 }),
    body('name').optional().isString().trim().isLength({ min: 1, max: 64 }),
  ],
  async (req: AuthRequest, res: express.Response) => {
    if (rejectInvalid(req, res)) return;
    try {
      const cfg = getWebAuthnConfig();
      const { challengeId, name } = req.body as { challengeId: string; name?: string };
      const response = req.body.response as RegistrationResponseJSON;

      // Single use: consumed whether or not verification succeeds
      const challenge = await WebAuthnChallenge.findOneAndDelete({
        _id: challengeId,
        type: 'registration',
        userId: req.userId,
        expiresAt: { $gt: new Date() },
      });
      if (!challenge) {
        return res.status(400).json({ error: 'Passkey challenge expired or invalid. Please try again.' });
      }

      let verification;
      try {
        verification = await verifyRegistrationResponse({
          response,
          expectedChallenge: challenge.challenge,
          expectedOrigin: cfg.origins,
          expectedRPID: cfg.rpId,
          requireUserVerification: true,
        });
      } catch (err) {
        console.warn('Passkey registration rejected:', (err as Error).message);
        return res.status(400).json({ error: 'Passkey registration could not be verified' });
      }

      if (!verification.verified || !verification.registrationInfo) {
        return res.status(400).json({ error: 'Passkey registration could not be verified' });
      }

      const { credential, credentialDeviceType, credentialBackedUp, aaguid } = verification.registrationInfo;

      if (await Passkey.exists({ credentialId: credential.id })) {
        return res.status(409).json({ error: 'This passkey is already registered' });
      }

      const count = await Passkey.countDocuments({ userId: req.userId });
      const passkey = await Passkey.create({
        userId: req.userId,
        credentialId: credential.id,
        publicKey: Buffer.from(credential.publicKey),
        counter: credential.counter,
        transports: credential.transports ?? response.response?.transports ?? [],
        deviceType: credentialDeviceType,
        backedUp: credentialBackedUp,
        aaguid,
        name: name || `Passkey ${count + 1}`,
      });

      res.status(201).json({ passkey: serializePasskey(passkey) });
    } catch (error) {
      handleRouteError(res, error, 'Failed to register passkey');
    }
  }
);

// ---------------------------------------------------------------------------
// Sign-in with a passkey (no password)
// ---------------------------------------------------------------------------

router.post('/login/options', passkeyLoginLimiter, async (_req, res: express.Response) => {
  try {
    const cfg = getWebAuthnConfig();
    const options = await generateAuthenticationOptions({
      rpID: cfg.rpId,
      userVerification: 'required',
      allowCredentials: [], // discoverable credentials: the authenticator offers the user's passkeys
    });
    const challenge = await WebAuthnChallenge.create({ challenge: options.challenge, type: 'authentication' });
    res.json({ challengeId: String(challenge._id), options });
  } catch (error) {
    handleRouteError(res, error, 'Failed to start passkey sign-in');
  }
});

router.post(
  '/login/verify',
  passkeyLoginLimiter,
  [
    body('challengeId').isMongoId(),
    body('response').isObject(),
    body('response.id').isString().isLength({ min: 1, max: 1024 }),
  ],
  async (req: express.Request, res: express.Response) => {
    if (rejectInvalid(req, res)) return;
    const failed = () => res.status(401).json({ error: 'Passkey sign-in failed' });
    try {
      const cfg = getWebAuthnConfig();
      const { challengeId } = req.body as { challengeId: string };
      const response = req.body.response as AuthenticationResponseJSON;

      const challenge = await WebAuthnChallenge.findOneAndDelete({
        _id: challengeId,
        type: 'authentication',
        expiresAt: { $gt: new Date() },
      });
      if (!challenge) {
        return res.status(400).json({ error: 'Passkey challenge expired or invalid. Please try again.' });
      }

      const passkey = await Passkey.findOne({ credentialId: response.id });
      if (!passkey) return failed();

      const user = await User.findById(passkey.userId);
      if (!user) return failed();

      // The user handle, when the authenticator returns one, must belong to the passkey's owner
      const userHandle = response.response?.userHandle;
      if (userHandle && userHandle !== user.webauthnUserId) return failed();

      let verification;
      try {
        verification = await verifyAuthenticationResponse({
          response,
          expectedChallenge: challenge.challenge,
          expectedOrigin: cfg.origins,
          expectedRPID: cfg.rpId,
          credential: {
            id: passkey.credentialId,
            publicKey: toUint8Array(passkey.publicKey),
            counter: passkey.counter,
            transports: passkey.transports as AuthenticatorTransportFuture[],
          },
          requireUserVerification: true,
        });
      } catch (err) {
        console.warn('Passkey sign-in rejected:', (err as Error).message);
        return failed();
      }

      if (!verification.verified) return failed();

      passkey.counter = verification.authenticationInfo.newCounter;
      passkey.lastUsedAt = new Date();
      await passkey.save();

      const token = generateToken(String(user._id));
      res.json({
        token,
        user: { id: user._id, email: user.email, name: user.name },
        passkey: { id: String(passkey._id), name: passkey.name },
      });
    } catch (error) {
      handleRouteError(res, error, 'Passkey sign-in failed');
    }
  }
);

// ---------------------------------------------------------------------------
// Management
// ---------------------------------------------------------------------------

router.get('/', authMiddleware, async (req: AuthRequest, res: express.Response) => {
  try {
    const passkeys = await Passkey.find({ userId: req.userId }).sort({ createdAt: 1 });
    res.json({ passkeys: passkeys.map(serializePasskey) });
  } catch (error) {
    handleRouteError(res, error, 'Failed to list passkeys');
  }
});

router.patch(
  '/:id',
  authMiddleware,
  [param('id').isMongoId(), body('name').isString().trim().isLength({ min: 1, max: 64 })],
  async (req: AuthRequest, res: express.Response) => {
    if (rejectInvalid(req, res)) return;
    try {
      const passkey = await Passkey.findOneAndUpdate(
        { _id: req.params.id, userId: req.userId },
        { name: req.body.name },
        { new: true }
      );
      if (!passkey) return res.status(404).json({ error: 'Passkey not found' });
      res.json({ passkey: serializePasskey(passkey) });
    } catch (error) {
      handleRouteError(res, error, 'Failed to rename passkey');
    }
  }
);

router.delete('/:id', authMiddleware, async (req: AuthRequest, res: express.Response) => {
  try {
    const passkey = await Passkey.findOneAndDelete({ _id: req.params.id, userId: req.userId });
    if (!passkey) return res.status(404).json({ error: 'Passkey not found' });
    res.json({ success: true });
  } catch (error) {
    handleRouteError(res, error, 'Failed to delete passkey');
  }
});

export default router;
