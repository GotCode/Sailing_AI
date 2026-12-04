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

/** Readable error from a failed backend call: the backend's own message when it sent one. */
function errorMessageFrom(error: unknown): string {
  if (axios.isAxiosError(error)) {
    const backendMessage = (error.response?.data as { error?: unknown } | undefined)?.error;
    if (typeof backendMessage === 'string' && backendMessage) {
      return backendMessage;
    }
    if (!error.response) {
      return `Cannot reach the server at ${API_BASE_URL}. Check that the backend is running.`;
    }
    return `Server error ${error.response.status}`;
  }
  return error instanceof Error ? error.message : 'Unknown error';
}

function authHeaders() {
  return {
    Authorization: `Bearer ${authToken}`,
    'Content-Type': 'application/json',
  };
}

export interface WhatsAppSettings {
  /** WhatsApp number in E.164 format, e.g. +15551234567; empty if none saved */
  phoneNumber: string;
  enabled: boolean;
}

/** Loads the WhatsApp number and on/off setting saved on the user's profile. */
export async function getWhatsAppSettings(): Promise<
  { success: true; settings: WhatsAppSettings } | { success: false; error: string }
> {
  if (!authToken) {
    return { success: false, error: 'Not signed in' };
  }
  try {
    const response = await axios.get(`${API_BASE_URL}/auth/profile`, {
      headers: authHeaders(),
      timeout: 10000,
    });
    const user = response.data?.user ?? {};
    return {
      success: true,
      settings: {
        phoneNumber: user.phoneNumber ?? '',
        enabled: user.notificationPreferences?.whatsapp === true,
      },
    };
  } catch (error) {
    return { success: false, error: errorMessageFrom(error) };
  }
}

/**
 * Saves the WhatsApp number and on/off setting on the user's profile; the backend
 * sends critical weather alerts on WhatsApp only to the number saved there.
 */
export async function saveWhatsAppSettings(
  settings: WhatsAppSettings
): Promise<{ success: boolean; error?: string }> {
  if (!authToken) {
    return { success: false, error: 'Not signed in' };
  }
  try {
    await axios.put(
      `${API_BASE_URL}/auth/profile`,
      {
        phoneNumber: settings.phoneNumber.trim(),
        notificationPreferences: { whatsapp: settings.enabled },
      },
      { headers: authHeaders(), timeout: 10000 }
    );
    return { success: true };
  } catch (error) {
    return { success: false, error: errorMessageFrom(error) };
  }
}

/** Sends a WhatsApp test message to the saved number, through the backend. */
export async function sendWhatsAppTestMessage(): Promise<{ success: boolean; error?: string }> {
  if (!authToken) {
    return { success: false, error: 'Not signed in' };
  }
  try {
    await axios.post(`${API_BASE_URL}/notifications/whatsapp`, {}, {
      headers: authHeaders(),
      timeout: 15000,
    });
    return { success: true };
  } catch (error) {
    const errorMessage = errorMessageFrom(error);
    console.error('Failed to send WhatsApp test message:', errorMessage);
    return { success: false, error: errorMessage };
  }
}

/**
 * Send weather alert notification (push, plus WhatsApp for critical alerts).
 * `channels` limits which channels the backend may use; the user's saved
 * notification preferences still apply on the backend.
 */
export async function sendWeatherAlert(
  alert: WeatherAlert,
  channels: { push: boolean; whatsapp: boolean } = { push: true, whatsapp: true }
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
