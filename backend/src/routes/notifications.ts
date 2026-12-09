import express from 'express';
import { authMiddleware, AuthRequest } from '../middleware/auth';
import User, { IUser } from '../models/User';
import { Expo, ExpoPushMessage, ExpoPushTicket } from 'expo-server-sdk';
import { handleRouteError } from '../utils/errors';
import { getMailer, sendAlertEmail } from '../services/mailer';
import rateLimit from 'express-rate-limit';
import { tryConsumeMessage } from '../utils/messageBudget';
import {
  alertContent,
  getZernioConfig,
  MessagingChannel,
  sendSms,
  sendWhatsAppTemplate,
  ZernioConfig,
  ZernioError,
} from '../services/zernio';
import {
  getMetaWhatsAppConfig,
  MetaWhatsAppConfig,
  MetaWhatsAppError,
  sendMetaWhatsAppTemplate,
} from '../services/metaWhatsApp';

const router = express.Router();
const expo = new Expo();

// All notification routes need a signed-in user, and are rate-limited per user
// (not per IP) so one account can't flood push/SMS/WhatsApp. SMS and WhatsApp
// additionally share a per-user hourly budget (utils/messageBudget) because each
// message is charged.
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

/** Android notification channel created by the app for weather alerts */
export const WEATHER_ALERT_CHANNEL = 'weather-alerts';

// Zernio configuration: SMS, and the secondary WhatsApp channel. Messaging is optional: missing,
// placeholder or invalid settings turn a channel off with a warning instead of
// failing at startup.
const zernio = getZernioConfig();
zernio.warnings.forEach((warning) => console.warn(warning));
const zernioConfig: ZernioConfig | null = zernio.config;

// Meta WhatsApp Cloud API: the primary WhatsApp channel. Zernio WhatsApp is the
// secondary one, used when Meta isn't configured or a Meta send fails.
const meta = getMetaWhatsAppConfig();
meta.warnings.forEach((warning) => console.warn(warning));
const metaConfig: MetaWhatsAppConfig | null = meta.config;

const CHANNEL_NAMES: Record<MessagingChannel, string> = { sms: 'SMS', whatsapp: 'WhatsApp' };

/** Which service delivered a message: SMS is always Zernio; WhatsApp is Meta or Zernio. */
export type MessagingProvider = 'meta' | 'zernio';

function channelConfigured(channel: MessagingChannel): boolean {
  return channel === 'sms' ? !!zernioConfig?.sms : !!metaConfig || !!zernioConfig?.whatsapp;
}

/**
 * Sends one alert on `channel`; the caller checked that the channel is configured.
 * WhatsApp goes to Meta first and to Zernio if Meta is not configured or the Meta
 * send fails, so a critical alert still gets through when one provider is down.
 * (After a Meta timeout the user may, rarely, get the alert twice; a duplicate is
 * preferred over a missed critical alert.) Throws only if every provider failed.
 */
async function sendOnChannel(
  channel: MessagingChannel,
  to: string,
  content: ReturnType<typeof alertContent>
): Promise<{ messageId: string; provider: MessagingProvider }> {
  if (channel === 'sms') {
    const messageId = await sendSms(zernioConfig as ZernioConfig, to, content.smsText);
    return { messageId, provider: 'zernio' };
  }

  let metaError: Error | null = null;
  if (metaConfig) {
    try {
      const messageId = await sendMetaWhatsAppTemplate(metaConfig, to, content.templateParams);
      return { messageId, provider: 'meta' };
    } catch (error) {
      metaError = error as Error;
      if (!zernioConfig?.whatsapp) throw error;
      console.warn(`Meta WhatsApp failed, sending through Zernio instead: ${metaError.message}`);
    }
  }

  try {
    const messageId = await sendWhatsAppTemplate(zernioConfig as ZernioConfig, to, content.templateParams);
    return { messageId, provider: 'zernio' };
  } catch (error) {
    if (metaError) {
      throw new ZernioError(`${metaError.message}. Backup (Zernio) also failed: ${(error as Error).message}`);
    }
    throw error;
  }
}

export interface PushResult {
  success: boolean;
  sent: number;
  tickets: ExpoPushTicket[];
  removedTokens: number;
}

/**
 * Send one message per registered device and clean up dead tokens:
 * tokens that aren't valid Expo tokens, and tokens Expo reports as DeviceNotRegistered
 * (app uninstalled / token rotated), are removed from the user.
 */
export async function sendPushToUser(user: IUser, build: (to: string) => ExpoPushMessage): Promise<PushResult> {
  const stale = new Set<string>(user.pushTokens.filter((t) => !Expo.isExpoPushToken(t)));
  const messages = user.pushTokens.filter((t) => Expo.isExpoPushToken(t)).map(build);
  const tickets: ExpoPushTicket[] = [];
  let failedChunks = 0;

  for (const chunk of expo.chunkPushNotifications(messages)) {
    try {
      const ticketChunk = await expo.sendPushNotificationsAsync(chunk);
      ticketChunk.forEach((ticket, i) => {
        tickets.push(ticket);
        if (ticket.status === 'error' && ticket.details?.error === 'DeviceNotRegistered') {
          stale.add(String(chunk[i].to));
        }
      });
    } catch (error) {
      failedChunks += 1;
      console.error('Error sending push notification chunk:', error);
    }
  }

  if (stale.size > 0) {
    await User.updateOne({ _id: user._id }, { $pull: { pushTokens: { $in: [...stale] } } });
  }

  return { success: failedChunks === 0, sent: messages.length, tickets, removedTokens: stale.size };
}

// Send push notification
router.post('/push', async (req: AuthRequest, res) => {
  try {
    const { title, body, data } = req.body;
    if (typeof title !== 'string' || typeof body !== 'string') {
      return res.status(400).json({ error: 'title and body are required' });
    }

    const user = await User.findById(req.userId);
    if (!user || user.pushTokens.length === 0) {
      return res.status(400).json({ error: 'No push tokens registered for user' });
    }

    if (!user.notificationPreferences.push) {
      return res.status(400).json({ error: 'Push notifications disabled for user' });
    }

    const result = await sendPushToUser(user, (to) => ({ to, sound: 'default', title, body, data }));
    res.json({ success: result.success, tickets: result.tickets, removedTokens: result.removedTokens });
  } catch (error) {
    handleRouteError(res, error, 'Failed to send push notification');
  }
});

// Send a test message on one channel (SMS or WhatsApp) to the user's saved number,
// so they can check the number (and, for WhatsApp, the template) before a real alert.
const testMessageRoute = (channel: MessagingChannel) => async (req: AuthRequest, res: express.Response) => {
  const name = CHANNEL_NAMES[channel];
  try {
    if (!channelConfigured(channel)) {
      return res.status(503).json({ error: `${name} is not configured on the server` });
    }

    const user = await User.findById(req.userId);
    if (!user || !user.phoneNumber) {
      return res.status(400).json({ error: 'No phone number saved for this account' });
    }

    if (!user.notificationPreferences[channel]) {
      return res.status(400).json({ error: `${name} alerts are turned off for this account` });
    }

    if (!tryConsumeMessage(req.userId as string)) {
      return res.status(429).json({ error: 'Message limit reached (5 per hour). Please try again later.' });
    }

    const content = alertContent('TEST', `${name} weather alerts are set up for Lagoon 440 Sailing.`);
    const { messageId, provider } = await sendOnChannel(channel, user.phoneNumber, content);

    res.json({ success: true, messageId, provider });
  } catch (error) {
    console.error(`Send ${name} error:`, error);
    if (error instanceof ZernioError || error instanceof MetaWhatsAppError) {
      return res.status(502).json({ error: `Could not send the ${name} message. ${error.message}` });
    }
    res.status(500).json({ error: `Failed to send ${name} message` });
  }
};

router.post('/sms', testMessageRoute('sms'));
router.post('/whatsapp', testMessageRoute('whatsapp'));

/**
 * Send a weather alert on every channel the sailor enabled:
 *   push     - all severities, to every registered device (Android channel "weather-alerts")
 *   SMS      - critical alerts only (charged per message)
 *   WhatsApp - critical alerts only (Meta first, Zernio as backup)
 *   email    - high and critical alerts, to the alert email or the account email
 */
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
    const allowed: Record<MessagingChannel, boolean> = {
      sms: channels?.sms !== false,
      whatsapp: channels?.whatsapp !== false,
    };
    const alertType = alert.type.slice(0, 40);

    const user = await User.findById(req.userId);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const results: any = { push: null, sms: null, whatsapp: null, email: null };
    const severity: string = alert.severity;

    // Send push notification
    if (allowPush && user.notificationPreferences.push && user.pushTokens.length > 0) {
      const push = await sendPushToUser(user, (to) => ({
        to,
        sound: 'default',
        title: `Weather Alert: ${alertType}`,
        body: alert.message,
        data: { alert },
        priority: 'high',
        channelId: WEATHER_ALERT_CHANNEL,
      }));
      results.push = { success: push.success, sent: push.sent, removedTokens: push.removedTokens };
    }

    // Send SMS and/or WhatsApp for critical alerts, on each channel the user turned on
    if (alert.severity === 'critical' && user.phoneNumber) {
      const content = alertContent(alertType, alert.message, alert.recommendation);
      for (const channel of ['sms', 'whatsapp'] as const) {
        if (!allowed[channel] || !user.notificationPreferences[channel] || !channelConfigured(channel)) {
          continue;
        }
        if (!tryConsumeMessage(req.userId as string)) {
          // Over budget: the push (above) still goes out
          results[channel] = { success: false, error: 'Message limit reached' };
          continue;
        }
        try {
          const { messageId, provider } = await sendOnChannel(channel, user.phoneNumber, content);
          results[channel] = { success: true, messageId, provider };
        } catch (error) {
          console.error(`${CHANNEL_NAMES[channel]} error:`, error);
          results[channel] = { success: false, error: (error as Error).message ?? String(error) };
        }
      }
    }

    // Email for high and critical alerts
    if ((severity === 'high' || severity === 'critical') && user.notificationPreferences.email && getMailer()) {
      const lines = [
        `${severity.toUpperCase()} weather alert (${alertType})`,
        '',
        alert.message,
      ];
      if (alert.recommendation) lines.push('', `Recommendation: ${alert.recommendation}`);
      if (alert.location?.latitude !== undefined && alert.location?.longitude !== undefined) {
        lines.push('', `Position: ${Number(alert.location.latitude).toFixed(4)}, ${Number(alert.location.longitude).toFixed(4)}`);
      }
      lines.push('', '—', 'You receive this because email alerts are enabled in your Sailing AI profile.');

      results.email = await sendAlertEmail({
        to: user.alertEmail || user.email,
        subject: `[Sailing AI] ${severity.toUpperCase()}: ${alertType} — ${alert.message}`,
        text: lines.join('\n'),
      });
    }

    res.json({ success: true, results });
  } catch (error) {
    handleRouteError(res, error, 'Failed to send weather alert');
  }
});

export default router;
