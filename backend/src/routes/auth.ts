import express, { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { body, validationResult } from 'express-validator';
import rateLimit from 'express-rate-limit';
import User from '../models/User';
import { generateToken, authMiddleware, AuthRequest } from '../middleware/auth';
import { clientIpKey } from '../config/trustProxy';
import { E164_PATTERN } from '../services/zernio';

const router = express.Router();

// Sends a 400 when request validation failed. `error` is a readable summary the
// app shows to the user; `errors` keeps the per-field detail.
const rejectInvalid = (req: Request, res: Response): boolean => {
  const errors = validationResult(req);
  if (errors.isEmpty()) {
    return false;
  }
  const details = errors.array();
  const messages = Array.from(new Set(details.map((e) => String(e.msg))));
  res.status(400).json({ error: messages.join(' '), errors: details });
  return true;
};

// MongoDB duplicate-key error (for example, two registrations racing for one email)
const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: number }).code === 11000;

// Rate limiters to prevent brute force attacks.
// Keyed per client IP; behind a proxy this relies on the `trust proxy` setting
// in server.ts (TRUST_PROXY env var) so req.ip is the client, not the proxy.
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Limit each IP to 5 requests per windowMs
  message: {
    error: 'Too many authentication attempts. Please try again after 15 minutes.',
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: clientIpKey,
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3, // Limit each IP to 3 registration attempts per hour
  message: {
    error: 'Too many registration attempts. Please try again after 1 hour.',
  },
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: clientIpKey,
});

// Register
router.post(
  '/register',
  registerLimiter,
  [
    body('email').isEmail().withMessage('Please enter a valid email address.').normalizeEmail(),
    body('password')
      .isLength({ min: 6 })
      .withMessage('Password must be at least 6 characters long.'),
    body('name').trim().isLength({ min: 1 }).withMessage('Please enter your name.'),
    body('phoneNumber')
      .optional({ values: 'falsy' })
      .matches(E164_PATTERN)
      .withMessage('Enter the phone number with + and country code, e.g. +15551234567.'),
  ],
  async (req: Request, res: Response) => {
    if (rejectInvalid(req, res)) {
      return;
    }

    try {
      const { email, password, name, phoneNumber } = req.body;

      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return res.status(400).json({ error: 'Email already registered' });
      }

      const hashedPassword = await bcrypt.hash(password, 10);

      const user = new User({
        email,
        password: hashedPassword,
        name,
        phoneNumber,
      });

      // Issue the token before saving: if it cannot be issued, no account is
      // created, so the user can simply try again.
      const token = generateToken((user._id as any).toString());

      await user.save();

      res.status(201).json({
        token,
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
        },
      });
    } catch (error) {
      if (isDuplicateKeyError(error)) {
        return res.status(400).json({ error: 'Email already registered' });
      }
      console.error('Registration error:', error);
      res.status(500).json({ error: 'Registration failed: server error. Please try again later.' });
    }
  }
);

// Login
router.post(
  '/login',
  authLimiter,
  [
    body('email').isEmail().withMessage('Please enter a valid email address.').normalizeEmail(),
    body('password').exists().withMessage('Please enter your password.'),
  ],
  async (req: Request, res: Response) => {
    if (rejectInvalid(req, res)) {
      return;
    }

    try {
      const { email, password } = req.body;

      const user = await User.findOne({ email });
      if (!user) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const isPasswordValid = await bcrypt.compare(password, user.password);
      if (!isPasswordValid) {
        return res.status(401).json({ error: 'Invalid email or password' });
      }

      const token = generateToken((user._id as any).toString());

      res.json({
        token,
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
        },
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Login failed: server error. Please try again later.' });
    }
  }
);

// Get user profile
router.get('/profile', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const user = await User.findById(req.userId).select('-password');
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json({ user });
  } catch (error) {
    console.error('Profile fetch error:', error);
    res.status(500).json({ error: 'Failed to fetch profile' });
  }
});

// Update user profile
router.put('/profile', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const { name, phoneNumber, notificationPreferences, weatherMonitoringConfig } = req.body;

    // Phone number for SMS/WhatsApp alerts: E.164 (e.g. +15551234567), or empty to remove it
    let normalizedPhone: string | undefined;
    if (phoneNumber !== undefined) {
      normalizedPhone = typeof phoneNumber === 'string' ? phoneNumber.replace(/[\s()-]/g, '') : '';
      if (normalizedPhone && !E164_PATTERN.test(normalizedPhone)) {
        return res.status(400).json({
          error: 'Enter the phone number with + and country code, e.g. +15551234567.',
        });
      }
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (name) user.name = name;
    if (normalizedPhone !== undefined) user.phoneNumber = normalizedPhone || undefined;
    if (notificationPreferences && typeof notificationPreferences === 'object') {
      // Update only the channels sent, so one setting doesn't reset the others
      for (const channel of ['push', 'sms', 'whatsapp', 'email'] as const) {
        if (typeof notificationPreferences[channel] === 'boolean') {
          user.notificationPreferences[channel] = notificationPreferences[channel];
        }
      }
    }
    if ((user.notificationPreferences.sms || user.notificationPreferences.whatsapp) && !user.phoneNumber) {
      return res.status(400).json({ error: 'Add a phone number to turn on SMS or WhatsApp alerts.' });
    }
    if (weatherMonitoringConfig) user.weatherMonitoringConfig = weatherMonitoringConfig;

    await user.save();

    res.json({
      user: {
        id: user._id,
        email: user.email,
        name: user.name,
        phoneNumber: user.phoneNumber,
        notificationPreferences: user.notificationPreferences,
        weatherMonitoringConfig: user.weatherMonitoringConfig,
      },
    });
  } catch (error) {
    console.error('Profile update error:', error);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// Register push token
router.post('/push-token', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const { token } = req.body;

    if (!token) {
      return res.status(400).json({ error: 'Push token is required' });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (!user.pushTokens.includes(token)) {
      user.pushTokens.push(token);
      await user.save();
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Push token registration error:', error);
    res.status(500).json({ error: 'Failed to register push token' });
  }
});

export default router;
