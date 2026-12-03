import express, { Request, Response } from 'express';
import bcrypt from 'bcryptjs';
import { body, validationResult } from 'express-validator';
import rateLimit from 'express-rate-limit';
import User from '../models/User';
import { generateToken, authMiddleware, AuthRequest } from '../middleware/auth';
import { Expo } from 'expo-server-sdk';
import WeatherMonitor from '../models/WeatherMonitor';
import { mergeSettings, NUMERIC_BOUNDS, resolveSettings } from '../services/weather/config';

const MAX_PUSH_TOKENS = 10;

const router = express.Router();

// Rate limiters to prevent brute force attacks
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5, // Limit each IP to 5 requests per windowMs
  message: {
    error: 'Too many authentication attempts. Please try again after 15 minutes.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

const registerLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, // 1 hour
  max: 3, // Limit each IP to 3 registration attempts per hour
  message: {
    error: 'Too many registration attempts. Please try again after 1 hour.',
  },
  standardHeaders: true,
  legacyHeaders: false,
});

// Register
router.post(
  '/register',
  registerLimiter,
  [
    body('email').isEmail().normalizeEmail(),
    body('password').isLength({ min: 6 }),
    body('name').trim().isLength({ min: 1 }),
  ],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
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

      await user.save();

      const token = generateToken((user._id as any).toString());

      res.status(201).json({
        token,
        user: {
          id: user._id,
          email: user.email,
          name: user.name,
        },
      });
    } catch (error) {
      console.error('Registration error:', error);
      res.status(500).json({ error: 'Registration failed' });
    }
  }
);

// Login
router.post(
  '/login',
  authLimiter,
  [body('email').isEmail().normalizeEmail(), body('password').exists()],
  async (req: Request, res: Response) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      const { email, password } = req.body;

      const user = await User.findOne({ email });
      if (!user) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      const isPasswordValid = await bcrypt.compare(password, user.password);
      if (!isPasswordValid) {
        return res.status(401).json({ error: 'Invalid credentials' });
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
      res.status(500).json({ error: 'Login failed' });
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

    const profile = user.toObject();
    res.json({
      user: { ...profile, weatherMonitoringConfig: resolveSettings(user.weatherMonitoringConfig) },
      weatherMonitoringLimits: NUMERIC_BOUNDS,
    });
  } catch (error) {
    console.error('Profile fetch error:', error);
    res.status(500).json({ error: 'Failed to fetch profile' });
  }
});

// Update user profile
router.put('/profile', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const { name, phoneNumber, notificationPreferences, weatherMonitoringConfig } = req.body;

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    let monitoringSettings = resolveSettings(user.weatherMonitoringConfig);
    if (weatherMonitoringConfig !== undefined) {
      const merged = mergeSettings(monitoringSettings, weatherMonitoringConfig);
      if (merged.errors.length > 0) {
        return res.status(400).json({ error: 'Invalid weather monitoring settings', details: merged.errors });
      }
      monitoringSettings = merged.settings;
    }

    if (notificationPreferences !== undefined) {
      const prefs = notificationPreferences as Record<string, unknown>;
      const keys = ['push', 'sms', 'email'] as const;
      if (!prefs || typeof prefs !== 'object' || keys.some((k) => prefs[k] !== undefined && typeof prefs[k] !== 'boolean')) {
        return res.status(400).json({ error: 'notificationPreferences values must be true or false' });
      }
      for (const key of keys) {
        if (typeof prefs[key] === 'boolean') user.notificationPreferences[key] = prefs[key] as boolean;
      }
    }

    if (name) user.name = name;
    if (phoneNumber !== undefined) user.phoneNumber = phoneNumber;
    user.weatherMonitoringConfig = monitoringSettings;

    await user.save();

    // A shorter weather check interval takes effect on the running passage straight away.
    if (weatherMonitoringConfig !== undefined) {
      const soonest = new Date(Date.now() + monitoringSettings.intervalHours * 3600000);
      await WeatherMonitor.updateMany(
        { userId: user._id, status: 'active', nextCheckAt: { $gt: soonest } },
        { $set: { nextCheckAt: soonest } }
      );
    }

    res.json({
      user: {
        id: user._id,
        email: user.email,
        name: user.name,
        phoneNumber: user.phoneNumber,
        notificationPreferences: user.notificationPreferences,
        weatherMonitoringConfig: monitoringSettings,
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

    if (typeof token !== 'string' || !Expo.isExpoPushToken(token)) {
      return res.status(400).json({ error: 'A valid Expo push token is required' });
    }

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    if (!user.pushTokens.includes(token)) {
      // Keep the most recent devices only.
      user.pushTokens = [...user.pushTokens, token].slice(-MAX_PUSH_TOKENS);
      await user.save();
    }

    res.json({ success: true });
  } catch (error) {
    console.error('Push token registration error:', error);
    res.status(500).json({ error: 'Failed to register push token' });
  }
});

// Unregister a push token (e.g. on logout)
router.delete('/push-token', authMiddleware, async (req: AuthRequest, res) => {
  try {
    const { token } = req.body ?? {};
    if (typeof token !== 'string' || !token) {
      return res.status(400).json({ error: 'Push token is required' });
    }
    await User.updateOne({ _id: req.userId }, { $pull: { pushTokens: token } });
    res.json({ success: true });
  } catch (error) {
    console.error('Push token removal error:', error);
    res.status(500).json({ error: 'Failed to remove push token' });
  }
});

export default router;
