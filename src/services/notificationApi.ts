// Notification API service for calling backend notification endpoints.
// Weather alerts are sent by the backend's weather monitoring agent, not from the app.

import { backendRequest, BackendError } from './backendApi';

async function call(path: string, body: unknown): Promise<{ success: boolean; error?: string }> {
  try {
    await backendRequest('POST', path, body);
    return { success: true };
  } catch (error) {
    const message = error instanceof BackendError ? error.message : 'Unknown error';
    console.error(`Notification request ${path} failed:`, message);
    return { success: false, error: message };
  }
}

/** Send a push notification to the signed-in user's devices via the backend. */
export function sendPushNotification(
  title: string,
  body: string,
  data?: Record<string, unknown>
): Promise<{ success: boolean; error?: string }> {
  return call('/notifications/push', { title, body, data });
}

/** Send an SMS to the signed-in user's phone via the backend. */
export function sendSMSNotification(message: string): Promise<{ success: boolean; error?: string }> {
  return call('/notifications/sms', { message });
}
