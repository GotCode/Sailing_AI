// Device push-token registration (gap G-03).
//
// After sign-in the app asks for notification permission, gets this device's Expo push token
// and registers it with the backend (POST /auth/push-token), so weather alerts reach the phone
// even when the app is closed. On sign-out the token is unregistered.
//
// Requirements: a development or production build (Expo Go on Android can't receive pushes
// since SDK 53), a physical device, and the EAS project id (EAS_PROJECT_ID / `eas init`).
// Web is not supported: alerts are shown in-app there.
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest, FetchLike } from './apiClient';

export const PUSH_TOKEN_STORAGE = 'expo_push_token';
export const WEATHER_ALERT_CHANNEL = 'weather-alerts';

export type PushRegistrationResult =
  | { status: 'registered'; token: string }
  | { status: 'denied' }
  | { status: 'unsupported'; reason: string }
  | { status: 'error'; reason: string };

/** The parts of expo-notifications we use (injectable for tests). */
export interface NotificationsApi {
  getPermissionsAsync(): Promise<{ status: string; granted?: boolean }>;
  requestPermissionsAsync(): Promise<{ status: string; granted?: boolean }>;
  getExpoPushTokenAsync(options: { projectId: string }): Promise<{ data: string }>;
  setNotificationChannelAsync?(id: string, channel: Record<string, unknown>): Promise<unknown>;
  setNotificationHandler?(handler: unknown): void;
  AndroidImportance?: { MAX: number; HIGH: number };
}

export interface PushDeps {
  platform: string;
  isDevice: boolean;
  notifications: NotificationsApi | null;
  projectId?: string;
  fetchImpl?: FetchLike;
}

// Literal require() calls (Metro needs static module names); guarded so Jest / Expo Go /
// web builds without the native modules degrade to "unsupported" instead of crashing.
function loadNotifications(): NotificationsApi | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return require('expo-notifications') as NotificationsApi;
  } catch {
    return null;
  }
}

function loadIsDevice(): boolean {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    return !!require('expo-device').isDevice;
  } catch {
    return false;
  }
}

export function defaultPushDeps(): PushDeps {
  const extra = (Constants.expoConfig?.extra ?? {}) as { eas?: { projectId?: string } };
  return {
    platform: Platform.OS,
    isDevice: loadIsDevice(),
    notifications: Platform.OS === 'web' ? null : loadNotifications(),
    projectId: extra.eas?.projectId ?? (Constants as any).easConfig?.projectId,
  };
}

/** Show alerts as banners with sound even while the app is open. Call once at start-up. */
export function configureForegroundNotifications(deps: PushDeps = defaultPushDeps()): void {
  deps.notifications?.setNotificationHandler?.({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

export async function registerDeviceForPush(authToken: string, deps: PushDeps = defaultPushDeps()): Promise<PushRegistrationResult> {
  if (deps.platform === 'web') return { status: 'unsupported', reason: 'Push notifications are not available on web' };
  if (!deps.notifications) return { status: 'unsupported', reason: 'expo-notifications is not available in this build' };
  if (!deps.isDevice) return { status: 'unsupported', reason: 'Push notifications need a physical device' };

  try {
    const N = deps.notifications;
    if (deps.platform === 'android' && N.setNotificationChannelAsync) {
      // Alerts get their own high-importance channel (sound + heads-up)
      await N.setNotificationChannelAsync(WEATHER_ALERT_CHANNEL, {
        name: 'Weather alerts',
        importance: N.AndroidImportance?.MAX ?? 5,
        sound: 'default',
        vibrationPattern: [0, 400, 200, 400],
      });
    }

    let permission = await N.getPermissionsAsync();
    if (permission.status !== 'granted') {
      permission = await N.requestPermissionsAsync();
    }
    if (permission.status !== 'granted') return { status: 'denied' };

    if (!deps.projectId) return { status: 'error', reason: 'EAS project id is not configured (run `eas init`)' };

    const { data: token } = await N.getExpoPushTokenAsync({ projectId: deps.projectId });
    await apiRequest('/auth/push-token', { method: 'POST', token: authToken, body: { token }, fetchImpl: deps.fetchImpl });
    await AsyncStorage.setItem(PUSH_TOKEN_STORAGE, token);
    return { status: 'registered', token };
  } catch (error) {
    return { status: 'error', reason: (error as Error).message };
  }
}

/** Stop alerts going to this device (on sign-out). Never throws. */
export async function unregisterDeviceFromPush(authToken: string, fetchImpl?: FetchLike): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(PUSH_TOKEN_STORAGE);
    if (!token) return;
    await apiRequest('/auth/push-token', { method: 'DELETE', token: authToken, body: { token }, fetchImpl });
    await AsyncStorage.removeItem(PUSH_TOKEN_STORAGE);
  } catch (error) {
    console.warn('Could not unregister push token:', (error as Error).message);
  }
}
