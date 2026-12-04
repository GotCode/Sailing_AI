// Weather-monitoring & notification settings, saved on the device and synced to the account
// profile (gap G-08), so the cloud AI agent uses the same thresholds and contact details as
// the app, and settings follow the sailor to a new device.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { apiRequest, FetchLike, isNetworkError } from './apiClient';
import { getSession, isCloudEnabled } from './session';

export const MONITORING_SETTINGS_STORAGE = 'monitoring_settings';
const PENDING_FLAG = 'monitoring_settings_pending';

export interface MonitoringSettings {
  intervalHours: number;
  forecastDays: number;
  maxWindSpeed: number;
  maxWaveHeight: number;
  avoidStorms: boolean;
  ensureDaytimeArrival: boolean;
  arrivalStartHour: number;
  arrivalEndHour: number;
  notifyViaPush: boolean;
  notifyViaSMS: boolean;
  notifyViaEmail: boolean;
  phoneNumber: string;
  email: string; // alert email ('' = use the account email)
  playSoundAndConfirm: boolean;
}

/**
 * The phone number and the SMS/WhatsApp switches are NOT sent here: they are saved explicitly
 * (with validation feedback and a test message) by notificationApi.saveMessagingSettings, and
 * the backend only updates the fields it receives.
 */
export function toServerProfile(s: MonitoringSettings) {
  return {
    alertEmail: s.email.trim(),
    notificationPreferences: { push: s.notifyViaPush, email: s.notifyViaEmail },
    weatherMonitoringConfig: {
      intervalHours: s.intervalHours,
      forecastDays: s.forecastDays,
      maxWindSpeed: s.maxWindSpeed,
      maxWaveHeight: s.maxWaveHeight,
      avoidStorms: s.avoidStorms,
      ensureDaytimeArrival: s.ensureDaytimeArrival,
      arrivalStartHour: s.arrivalStartHour,
      arrivalEndHour: s.arrivalEndHour,
    },
  };
}

export function fromServerProfile(user: any, base: MonitoringSettings): MonitoringSettings {
  const prefs = user?.notificationPreferences ?? {};
  const cfg = user?.weatherMonitoringConfig ?? {};
  const pick = <T>(value: T | undefined, fallback: T) => (value === undefined || value === null ? fallback : value);
  return {
    ...base,
    intervalHours: pick(cfg.intervalHours, base.intervalHours),
    forecastDays: pick(cfg.forecastDays, base.forecastDays),
    maxWindSpeed: pick(cfg.maxWindSpeed, base.maxWindSpeed),
    maxWaveHeight: pick(cfg.maxWaveHeight, base.maxWaveHeight),
    avoidStorms: pick(cfg.avoidStorms, base.avoidStorms),
    ensureDaytimeArrival: pick(cfg.ensureDaytimeArrival, base.ensureDaytimeArrival),
    arrivalStartHour: pick(cfg.arrivalStartHour, base.arrivalStartHour),
    arrivalEndHour: pick(cfg.arrivalEndHour, base.arrivalEndHour),
    notifyViaPush: pick(prefs.push, base.notifyViaPush),
    notifyViaSMS: pick(prefs.sms, base.notifyViaSMS),
    notifyViaEmail: pick(prefs.email, base.notifyViaEmail),
    phoneNumber: pick(user?.phoneNumber, ''),
    email: pick(user?.alertEmail, ''),
  };
}

/**
 * Load settings: the device copy, refreshed from the account when online. If the device has
 * changes that never reached the server (made offline), those are pushed instead.
 */
export async function loadMonitoringSettings(
  defaults: MonitoringSettings,
  options: { fetchImpl?: FetchLike } = {}
): Promise<MonitoringSettings> {
  const raw = await AsyncStorage.getItem(MONITORING_SETTINGS_STORAGE);
  const local: MonitoringSettings = raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
  const session = getSession();
  if (!session || !isCloudEnabled()) return local;

  try {
    if ((await AsyncStorage.getItem(PENDING_FLAG)) === 'true') {
      await apiRequest('/auth/profile', { method: 'PUT', token: session.token, body: toServerProfile(local), fetchImpl: options.fetchImpl });
      await AsyncStorage.removeItem(PENDING_FLAG);
      return local;
    }
    const { user } = await apiRequest<{ user: any }>('/auth/profile', { token: session.token, fetchImpl: options.fetchImpl });
    const merged = fromServerProfile(user, local);
    await AsyncStorage.setItem(MONITORING_SETTINGS_STORAGE, JSON.stringify(merged));
    return merged;
  } catch {
    return local; // offline: use the device copy
  }
}

/** Save on the device and to the account. Offline changes are retried on the next load. */
export async function saveMonitoringSettings(
  settings: MonitoringSettings,
  options: { fetchImpl?: FetchLike } = {}
): Promise<{ synced: boolean; error?: string }> {
  await AsyncStorage.setItem(MONITORING_SETTINGS_STORAGE, JSON.stringify(settings));
  const session = getSession();
  if (!session || !isCloudEnabled()) return { synced: false };
  try {
    await apiRequest('/auth/profile', { method: 'PUT', token: session.token, body: toServerProfile(settings), fetchImpl: options.fetchImpl });
    await AsyncStorage.removeItem(PENDING_FLAG);
    return { synced: true };
  } catch (error) {
    if (isNetworkError(error)) {
      await AsyncStorage.setItem(PENDING_FLAG, 'true');
      return { synced: false };
    }
    // Rejected (e.g. phone number not in +international format): tell the user
    return { synced: false, error: (error as Error).message };
  }
}
