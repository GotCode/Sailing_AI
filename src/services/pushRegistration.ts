// Registers this device for push notifications with the backend, so the weather
// monitoring agent can reach the user while the app is closed.

import { Platform } from 'react-native';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { backendRequest } from './backendApi';

// Show alerts even when the app is open.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

let registeredToken: string | null = null;

export type PushRegistrationResult =
  | { registered: true; token: string }
  | { registered: false; reason: string };

/** Ask for permission, get this device's Expo push token and send it to the backend. */
export async function registerForPushNotifications(): Promise<PushRegistrationResult> {
  if (Platform.OS === 'web') return { registered: false, reason: 'Push notifications are not available on the web' };
  if (!Device.isDevice) return { registered: false, reason: 'Push notifications need a physical device' };

  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('weather-alerts', {
        name: 'Weather alerts',
        importance: Notifications.AndroidImportance.MAX,
        sound: 'default',
      });
    }

    const current = await Notifications.getPermissionsAsync();
    const status = current.granted ? 'granted' : (await Notifications.requestPermissionsAsync()).status;
    if (status !== 'granted') return { registered: false, reason: 'Notification permission was not granted' };

    // Without an explicit ID, expo-notifications reads the EAS project ID from the app config.
    // EXPO_PUBLIC_EAS_PROJECT_ID overrides it (e.g. for Expo Go testing).
    const projectId = process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
    const { data: token } = await Notifications.getExpoPushTokenAsync(projectId ? { projectId } : undefined);
    await backendRequest('POST', '/auth/push-token', { token });
    registeredToken = token;
    return { registered: true, token };
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'Unknown error';
    console.warn('Push registration failed:', reason);
    return { registered: false, reason };
  }
}

/** Remove this device's token from the backend (call while still signed in). */
export async function unregisterPushNotifications(): Promise<void> {
  if (!registeredToken) return;
  try {
    await backendRequest('DELETE', '/auth/push-token', { token: registeredToken });
  } catch (error) {
    console.warn('Push token removal failed:', error instanceof Error ? error.message : error);
  } finally {
    registeredToken = null;
  }
}
