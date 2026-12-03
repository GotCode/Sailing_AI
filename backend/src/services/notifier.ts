// Push (Expo) and SMS (Twilio) delivery shared by the notification routes and the monitoring agent.

import { Expo, ExpoPushMessage, ExpoPushTicket } from 'expo-server-sdk';
import twilio from 'twilio';
import User, { IUser } from '../models/User';

export interface PushContent {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  priority?: 'default' | 'normal' | 'high';
}

export interface DeliveryResult {
  sent: boolean;
  reason?: string;
}

export interface Notifier {
  push(user: IUser, content: PushContent): Promise<DeliveryResult>;
  sms(user: IUser, body: string): Promise<DeliveryResult>;
}

export class ExpoTwilioNotifier implements Notifier {
  private expo = new Expo();
  private twilioClient =
    process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN
      ? twilio(process.env.TWILIO_ACCOUNT_SID, process.env.TWILIO_AUTH_TOKEN)
      : null;
  private fromNumber = process.env.TWILIO_PHONE_NUMBER;

  get smsConfigured(): boolean {
    return !!this.twilioClient && !!this.fromNumber;
  }

  async push(user: IUser, content: PushContent): Promise<DeliveryResult> {
    if (!user.notificationPreferences?.push) return { sent: false, reason: 'Push notifications are turned off' };
    const tokens = (user.pushTokens || []).filter((t) => Expo.isExpoPushToken(t));
    if (tokens.length === 0) return { sent: false, reason: 'No device registered for push notifications' };

    const messages: ExpoPushMessage[] = tokens.map((to) => ({
      to,
      sound: 'default',
      title: content.title,
      body: content.body,
      data: content.data,
      priority: content.priority ?? 'high',
      channelId: 'weather-alerts', // created by the app on Android (src/services/pushRegistration.ts)
    }));

    const invalid: string[] = [];
    let delivered = 0;
    for (const chunk of this.expo.chunkPushNotifications(messages)) {
      let tickets: ExpoPushTicket[];
      try {
        tickets = await this.expo.sendPushNotificationsAsync(chunk);
      } catch (error) {
        console.error('Expo push request failed:', error instanceof Error ? error.message : error);
        continue;
      }
      tickets.forEach((ticket, i) => {
        if (ticket.status === 'ok') {
          delivered++;
        } else if (ticket.details?.error === 'DeviceNotRegistered') {
          invalid.push(chunk[i].to as string);
        } else {
          console.error('Expo push ticket error:', ticket.message);
        }
      });
    }

    if (invalid.length > 0) {
      // The app was uninstalled or the token expired: stop sending to it.
      await User.updateOne({ _id: user._id }, { $pull: { pushTokens: { $in: invalid } } }).catch((error) =>
        console.error('Failed to remove stale push tokens:', error)
      );
    }

    return delivered > 0 ? { sent: true } : { sent: false, reason: 'Push delivery failed' };
  }

  async sms(user: IUser, body: string): Promise<DeliveryResult> {
    if (!user.notificationPreferences?.sms) return { sent: false, reason: 'SMS notifications are turned off' };
    if (!user.phoneNumber) return { sent: false, reason: 'No phone number on profile' };
    if (!this.twilioClient || !this.fromNumber) return { sent: false, reason: 'SMS service not configured' };
    try {
      await this.twilioClient.messages.create({ body: body.slice(0, 320), from: this.fromNumber, to: user.phoneNumber });
      return { sent: true };
    } catch (error) {
      console.error('SMS send failed:', error instanceof Error ? error.message : error);
      return { sent: false, reason: 'SMS delivery failed' };
    }
  }
}

let defaultNotifier: ExpoTwilioNotifier | null = null;

export function getNotifier(): ExpoTwilioNotifier {
  if (!defaultNotifier) defaultNotifier = new ExpoTwilioNotifier();
  return defaultNotifier;
}
