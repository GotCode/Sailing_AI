/**
 * Feature: Device push-token registration (gap G-03). The OS notification APIs and the backend
 * are replaced by test doubles.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  NotificationsApi,
  PUSH_TOKEN_STORAGE,
  PushDeps,
  WEATHER_ALERT_CHANNEL,
  configureForegroundNotifications,
  registerDeviceForPush,
  unregisterDeviceFromPush,
} from '../../src/services/pushNotifications';

function fakeNotifications(permission: 'granted' | 'denied' | 'undetermined', afterRequest: 'granted' | 'denied' = 'granted') {
  const calls: Record<string, unknown[]> = { channel: [], request: [], token: [], handler: [] };
  const api: NotificationsApi = {
    getPermissionsAsync: async () => ({ status: permission }),
    requestPermissionsAsync: async () => {
      calls.request.push(true);
      return { status: afterRequest };
    },
    getExpoPushTokenAsync: async (opts) => {
      calls.token.push(opts);
      return { data: 'ExponentPushToken[device-123]' };
    },
    setNotificationChannelAsync: async (id, channel) => {
      calls.channel.push({ id, channel });
    },
    setNotificationHandler: (h) => {
      calls.handler.push(h);
    },
    AndroidImportance: { MAX: 5, HIGH: 4 },
  };
  return { api, calls };
}

function fakeBackend() {
  const requests: Array<{ url: string; method: string; body: any; auth?: string }> = [];
  const fetchImpl = async (url: string, init: any) => {
    requests.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers.Authorization });
    return { ok: true, status: 200, json: async () => ({ success: true }) };
  };
  return { requests, fetchImpl };
}

const deps = (over: Partial<PushDeps>): PushDeps => ({
  platform: 'android',
  isDevice: true,
  notifications: null,
  projectId: 'eas-project-uuid',
  ...over,
});

beforeEach(async () => {
  await AsyncStorage.clear();
});

describe('Feature: Register this device for weather alerts', () => {
  it('AT-PUSHREG-01 after permission is granted the device token is registered with the account', async () => {
    const { api, calls } = fakeNotifications('undetermined', 'granted');
    const backend = fakeBackend();

    const result = await registerDeviceForPush('jwt-1', deps({ notifications: api, fetchImpl: backend.fetchImpl }));

    expect(result).toEqual({ status: 'registered', token: 'ExponentPushToken[device-123]' });
    expect(calls.request).toHaveLength(1);
    expect(calls.token).toEqual([{ projectId: 'eas-project-uuid' }]);
    expect(backend.requests).toEqual([
      expect.objectContaining({ method: 'POST', auth: 'Bearer jwt-1', body: { token: 'ExponentPushToken[device-123]' } }),
    ]);
    expect(backend.requests[0].url).toMatch(/\/auth\/push-token$/);
    expect(await AsyncStorage.getItem(PUSH_TOKEN_STORAGE)).toBe('ExponentPushToken[device-123]');
  });

  it('AT-PUSHREG-02 Android gets a high-importance "weather-alerts" channel', async () => {
    const { api, calls } = fakeNotifications('granted');
    await registerDeviceForPush('jwt', deps({ notifications: api, fetchImpl: fakeBackend().fetchImpl }));
    expect(calls.channel).toEqual([expect.objectContaining({ id: WEATHER_ALERT_CHANNEL })]);
    expect((calls.channel[0] as any).channel.importance).toBe(5);
  });

  it('AT-PUSHREG-03 if the sailor declines, nothing is registered and they are not asked twice in one go', async () => {
    const { api, calls } = fakeNotifications('denied', 'denied');
    const backend = fakeBackend();
    const result = await registerDeviceForPush('jwt', deps({ notifications: api, fetchImpl: backend.fetchImpl }));
    expect(result).toEqual({ status: 'denied' });
    expect(calls.request).toHaveLength(1);
    expect(backend.requests).toHaveLength(0);
  });

  it('AT-PUSHREG-04 web, simulators and builds without the module are reported as unsupported', async () => {
    const { api } = fakeNotifications('granted');
    expect((await registerDeviceForPush('jwt', deps({ platform: 'web', notifications: api }))).status).toBe('unsupported');
    expect((await registerDeviceForPush('jwt', deps({ isDevice: false, notifications: api }))).status).toBe('unsupported');
    expect((await registerDeviceForPush('jwt', deps({ notifications: null }))).status).toBe('unsupported');
  });

  it('AT-PUSHREG-05 a missing EAS project id is a clear configuration error', async () => {
    const { api } = fakeNotifications('granted');
    const result = await registerDeviceForPush('jwt', deps({ notifications: api, projectId: undefined }));
    expect(result).toMatchObject({ status: 'error', reason: expect.stringMatching(/eas init/) } as any);
  });

  it('AT-PUSHREG-06 signing out unregisters the stored device token', async () => {
    await AsyncStorage.setItem(PUSH_TOKEN_STORAGE, 'ExponentPushToken[device-123]');
    const backend = fakeBackend();
    await unregisterDeviceFromPush('jwt-9', backend.fetchImpl);
    expect(backend.requests[0]).toMatchObject({ method: 'DELETE', body: { token: 'ExponentPushToken[device-123]' }, auth: 'Bearer jwt-9' });
    expect(await AsyncStorage.getItem(PUSH_TOKEN_STORAGE)).toBeNull();
  });

  it('AT-PUSHREG-07 alerts are shown as banners with sound while the app is open', async () => {
    const { api, calls } = fakeNotifications('granted');
    configureForegroundNotifications(deps({ notifications: api }));
    const behaviour = await (calls.handler[0] as any).handleNotification();
    expect(behaviour).toMatchObject({ shouldShowBanner: true, shouldPlaySound: true });
  });
});
