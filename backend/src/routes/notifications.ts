import express from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import User from '../models/User';
import { Expo, ExpoPushMessage } from 'expo-server-sdk';
import twilio from 'twilio';
import rateLimit from 'express-rate-limit';
import { tryConsumeSms } from '../utils/smsBudget';
import { getTwilioConfig } from '../config/env';

const router = express.Router();
const expo = new Expo();

// All notification routes need a signed-in user, and are rate-limited per user
// (not per IP) so one account can't flood push/SMS. SMS additionally has a
// per-user hourly budget (utils/smsBudget) because Twilio charges per message.
export const NOTIFICATION_LIMIT = 30; // requests per user per window
const notificationLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: NOTIFICATION_LIMIT,
  keyGenerator: (req) => `user:${(req as AuthRequest).userId}`,
  message: { error: 'Too many notifications. Please try again later.' },
  standardHeaders: true,
  legacyHeaders: false,
});

router.use(authMiddleware, notificationLimiter);

const ALERT_SEVERITIES = ['low', 'medium', 'high', 'critical'];

// Twilio configuration. SMS is optional: missing, placeholder or invalid settings
// turn it off with a warning instead of crashing the server at startup.
const createTwilioClient = () => {
  const { config, warning } = getTwilioConfig();
  if (warning) {
    console.warn(warning);
  }
  if (!config) {
    return null;
  }
  try {
    return twilio(config.accountSid, config.authToken);
  } catch (error) {
    console.warn(`SMS disabled: Twilio rejected its settings (${(error as Error).message}).`);
    return null;
  }
};

const twilioClient = createTwilioClient();
const TWILIO_PHONE_NUMBER = process.env.TWILIO_PHONE_NUMBER?.trim();

// Send push notification
router.post('/push', async (req: AuthRequest, res) => {
  try {
    const { title, body, data } = req.body;

    const user = await User.findById(req.userId);
    if (!user || user.pushTokens.length === 0) {
      return res.status(400).json({ error: 'No push tokens registered for user' });
    }

    if (!user.notificationPreferences.push) {
      return res.status(400).json({ error: 'Push notifications disabled for user' });
    }

    const messages: ExpoPushMessage[] = user.pushTokens
      .filter((token) => Expo.isExpoPushToken(token))
      .map((token) => ({
        to: token,
        sound: 'default',
        title,
        body,
        data,
      }));

    const chunks = expo.chunkPushNotifications(messages);
    const tickets = [];

    for (const chunk of chunks) {
      try {
        const ticketChunk = await expo.sendPushNotificationsAsync(chunk);
        tickets.push(...ticketChunk);
      } catch (error) {
        console.error('Error sending push notification chunk:', error);
      }
    }

    res.json({ success: true, tickets });
  } catch (error) {
    console.error('Send push notification error:', error);
    res.status(500).json({ error: 'Failed to send push notification' });
  }
});

// Send SMS notification
router.post('/sms', async (req: AuthRequest, res) => {
  try {
    const { message } = req.body;

    if (!twilioClient) {
      return res.status(503).json({ error: 'SMS service not configured' });
    }

    const user = await User.findById(req.userId);
    if (!user || !user.phoneNumber) {
      return res.status(400).json({ error: 'No phone number registered for user' });
    }

    if (!user.notificationPreferences.sms) {
      return res.status(400).json({ error: 'SMS notifications disabled for user' });
    }

    if (!tryConsumeSms(req.userId as string)) {
      return res.status(429).json({ error: 'SMS limit reached. Please try again later.' });
    }

    const result = await twilioClient.messages.create({
      body: message,
      from: TWILIO_PHONE_NUMBER,
      to: user.phoneNumber,
    });

    res.json({ success: true, messageId: result.sid });
  } catch (error) {
    console.error('Send SMS error:', error);
    res.status(500).json({ error: 'Failed to send SMS' });
  }
});

// Send weather alert (push + SMS if enabled)
router.post('/weather-alert', async (req: AuthRequest, res) => {
  try {
    const { alert, channels } = req.body ?? {};

    if (
      !alert ||
      typeof alert !== 'object' ||
      typeof alert.type !== 'string' ||
      typeof alert.message !== 'string' ||
      !ALERT_SEVERITIES.includes(alert.severity)
    ) {
      return res.status(400).json({ error: 'Invalid alert: type, message and severity are required' });
    }

    // The app may restrict channels; the user's saved preferences still apply.
    const allowPush = channels?.push !== false;
    const allowSms = channels?.sms !== false;
    const alertType = alert.type.slice(0, 40);

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const results: any = { push: null, sms: null };

    // Send push notification
    if (allowPush && user.notificationPreferences.push && user.pushTokens.length > 0) {
      const messages: ExpoPushMessage[] = user.pushTokens
        .filter((token) => Expo.isExpoPushToken(token))
        .map((token) => ({
          to: token,
          sound: 'default',
          title: `Weather Alert: ${alertType}`,
          body: alert.message,
          data: { alert },
          priority: 'high',
        }));

      const chunks = expo.chunkPushNotifications(messages);
      for (const chunk of chunks) {
        try {
          const tickets = await expo.sendPushNotificationsAsync(chunk);
          results.push = { success: true, tickets };
        } catch (error) {
          console.error('Push notification error:', error);
          results.push = { success: false, error: String(error) };
        }
      }
    }

    // Send SMS for critical alerts
    if (
      allowSms &&
      alert.severity === 'critical' &&
      user.notificationPreferences.sms &&
      user.phoneNumber &&
      twilioClient
    ) {
      if (!tryConsumeSms(req.userId as string)) {
        // Over budget: the push (above) still goes out
        results.sms = { success: false, error: 'SMS limit reached' };
      } else {
        try {
          const result = await twilioClient.messages.create({
            body: `CRITICAL WEATHER ALERT: ${alert.message}. ${alert.recommendation || ''}`,
            from: TWILIO_PHONE_NUMBER,
            to: user.phoneNumber,
          });
          results.sms = { success: true, messageId: result.sid };
        } catch (error) {
          console.error('SMS error:', error);
          results.sms = { success: false, error: String(error) };
        }
      }
    }

    res.json({ success: true, results });
  } catch (error) {
    console.error('Send weather alert error:', error);
    res.status(500).json({ error: 'Failed to send weather alert' });
  }
});

export default router;
