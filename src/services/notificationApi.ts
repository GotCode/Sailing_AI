// Notification API service for calling backend notification endpoints

import axios from 'axios';
import { WeatherAlert } from './weatherMonitoringService';

const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000/api';

// Store auth token (should be set after login)
let authToken: string | null = null;

export function setAuthToken(token: string) {
  authToken = token;
}

export function clearAuthToken() {
  authToken = null;
}

/**
 * Send push notification via backend
 */
export async function sendPushNotification(
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<{ success: boolean; error?: string }> {
  if (!authToken) {
    console.warn('No auth token set for push notifications');
    return { success: false, error: 'Not authenticated' };
  }

  try {
    const response = await axios.post(
      `${API_BASE_URL}/notifications/push`,
      { title, body, data },
      {
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 10000,
      }
    );

    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Failed to send push notification:', errorMessage);
    return { success: false, error: errorMessage };
  }
}

/**
 * Send SMS notification via backend
 */
export async function sendSMSNotification(
  message: string
): Promise<{ success: boolean; error?: string }> {
  if (!authToken) {
    console.warn('No auth token set for SMS notifications');
    return { success: false, error: 'Not authenticated' };
  }

  try {
    const response = await axios.post(
      `${API_BASE_URL}/notifications/sms`,
      { message },
      {
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 10000,
      }
    );

    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Failed to send SMS notification:', errorMessage);
    return { success: false, error: errorMessage };
  }
}

/**
 * Send a WhatsApp message to the signed-in user's registered phone number.
 * The user must have opted in to WhatsApp (see saveNotificationSettings).
 */
export async function sendWhatsAppNotification(
  message: string
): Promise<{ success: boolean; error?: string }> {
  if (!authToken) {
    console.warn('No auth token set for WhatsApp notifications');
    return { success: false, error: 'Not authenticated' };
  }

  try {
    await axios.post(
      `${API_BASE_URL}/notifications/whatsapp`,
      { message },
      {
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 15000,
      }
    );

    return { success: true };
  } catch (error) {
    const errorMessage = describeError(error);
    console.error('Failed to send WhatsApp notification:', errorMessage);
    return { success: false, error: errorMessage };
  }
}

/**
 * Save the phone number and the SMS/WhatsApp opt-ins on the user's profile.
 * The backend sends SMS and WhatsApp only to the number saved here, and only
 * for the channels the user opted in to. An empty phone number clears it.
 */
export async function saveNotificationSettings(settings: {
  phoneNumber: string;
  sms: boolean;
  whatsapp: boolean;
}): Promise<{ success: boolean; error?: string }> {
  if (!authToken) {
    return { success: false, error: 'Not authenticated' };
  }

  try {
    await axios.put(
      `${API_BASE_URL}/auth/profile`,
      {
        phoneNumber: settings.phoneNumber.trim(),
        notificationPreferences: { sms: settings.sms, whatsapp: settings.whatsapp },
      },
      {
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 10000,
      }
    );
    return { success: true };
  } catch (error) {
    return { success: false, error: describeError(error) };
  }
}

/** The backend's `error` message when there is one, else the transport error. */
function describeError(error: unknown): string {
  if (axios.isAxiosError(error) && typeof error.response?.data?.error === 'string') {
    return error.response.data.error;
  }
  return error instanceof Error ? error.message : 'Unknown error';
}

/**
 * Send weather alert notification (push, plus SMS and WhatsApp for critical).
 * `channels` limits which channels the backend may use; the user's saved
 * notification preferences still apply on the backend.
 */
export async function sendWeatherAlert(
  alert: WeatherAlert,
  channels: { push: boolean; sms: boolean; whatsapp: boolean } = {
    push: true,
    sms: true,
    whatsapp: true,
  }
): Promise<{ success: boolean; error?: string }> {
  if (!authToken) {
    console.warn('No auth token set for weather alerts');
    return { success: false, error: 'Not authenticated' };
  }

  try {
    const response = await axios.post(
      `${API_BASE_URL}/notifications/weather-alert`,
      { alert, channels },
      {
        headers: {
          Authorization: `Bearer ${authToken}`,
          'Content-Type': 'application/json',
        },
        timeout: 10000,
      }
    );

    return { success: true };
  } catch (error) {
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    console.error('Failed to send weather alert:', errorMessage);
    return { success: false, error: errorMessage };
  }
}
