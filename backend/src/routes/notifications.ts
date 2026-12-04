import express from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import User from '../models/User';
import { Expo, ExpoPushMessage } from 'expo-server-sdk';
import rateLimit from 'express-rate-limit';
import { tryConsumeMessage } from '../utils/messageBudget';
import { getWhatsAppConfig, sendWhatsAppTemplate, WhatsAppError } from '../services/whatsapp';

const router = express.Router();
const expo = new Expo();

// All notification routes need a signed-in user, and are rate-limited per user
// (not per IP) so one account can't flood push/WhatsApp. WhatsApp additionally has
// a per-user hourly budget (utils/messageBudget) because Meta charges per message.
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

// WhatsApp configuration. WhatsApp is optional: missing, placeholder or invalid
// settings turn it off with a warning instead of failing at startup.
const whatsApp = getWhatsAppConfig();
if (whatsApp.warning) {
  console.warn(whatsApp.warning);
}
const whatsAppConfig = whatsApp.config;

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

// Send a WhatsApp test message (the weather-alert template, with test content),
// so the user can check their number and the template before a real alert.
router.post('/whatsapp', async (req: AuthRequest, res) => {
  try {
    if (!whatsAppConfig) {
      return res.status(503).json({ error: 'WhatsApp is not configured on the server' });
    }

    const user = await User.findById(req.userId);
    if (!user || !user.phoneNumber) {
      return res.status(400).json({ error: 'No WhatsApp number saved for this account' });
    }

    if (!user.notificationPreferences.whatsapp) {
      return res.status(400).json({ error: 'WhatsApp notifications are turned off for this account' });
    }

    if (!tryConsumeMessage(req.userId as string)) {
      return res.status(429).json({ error: 'WhatsApp message limit reached. Please try again later.' });
    }

    const messageId = await sendWhatsAppTemplate(whatsAppConfig, user.phoneNumber, [
      'Test',
      'WhatsApp weather alerts are set up for Lagoon 440 Sailing.',
    ]);

    res.json({ success: true, messageId });
  } catch (error) {
    console.error('Send WhatsApp error:', error);
    if (error instanceof WhatsAppError) {
      return res.status(502).json({ error: `Could not send the WhatsApp message. ${error.message}` });
    }
    res.status(500).json({ error: 'Failed to send WhatsApp message' });
  }
});

// Send weather alert (push, plus WhatsApp for critical alerts if enabled)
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
    // `sms` is the channel name used by app versions before 2.4.0
    const allowWhatsApp = (channels?.whatsapp ?? channels?.sms) !== false;
    const alertType = alert.type.slice(0, 40);

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const results: any = { push: null, whatsapp: null };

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

    // Send WhatsApp for critical alerts
    if (
      allowWhatsApp &&
      alert.severity === 'critical' &&
      user.notificationPreferences.whatsapp &&
      user.phoneNumber &&
      whatsAppConfig
    ) {
      if (!tryConsumeMessage(req.userId as string)) {
        // Over budget: the push (above) still goes out
        results.whatsapp = { success: false, error: 'WhatsApp message limit reached' };
      } else {
        try {
          const details = [alert.message, alert.recommendation].filter(Boolean).join(' ');
          const messageId = await sendWhatsAppTemplate(whatsAppConfig, user.phoneNumber, [
            `CRITICAL ${alertType}`,
            details,
          ]);
          results.whatsapp = { success: true, messageId };
        } catch (error) {
          console.error('WhatsApp error:', error);
          results.whatsapp = { success: false, error: String((error as Error).message ?? error) };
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
