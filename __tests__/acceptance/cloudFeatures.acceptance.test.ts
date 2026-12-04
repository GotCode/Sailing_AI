/**
 * Features: profile settings sync (G-08), cloud polar library (G-06), weather history upload (G-07).
 * The backend is replaced by a recording fetch stub.
 */
jest.mock('../../src/config/api', () => ({ API_URL: 'http://server/api', DEMO_MODE: false }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { setSession } from '../../src/services/session';
import {
  MONITORING_SETTINGS_STORAGE,
  MonitoringSettings,
  loadMonitoringSettings,
  saveMonitoringSettings,
  toServerProfile,
} from '../../src/services/profileSync';
import {
  copyPublicPolar,
  fromServerPolar,
  getActivePolar,
  listCloudPolars,
  savePolarToCloud,
  setActivePolar,
} from '../../src/services/polarCloud';
import { actualConditionsFrom, fetchForecastAccuracy, uploadActualConditions, uploadForecast } from '../../src/services/weatherHistorySync';
import { LAGOON_440_POLAR } from '../../src/data/lagoon440Polar';

type Handler = (body: any) => { status?: number; body: any } | 'offline';
function backend(routes: Record<string, Handler>) {
  const calls: Array<{ key: string; body: any; auth?: string }> = [];
  const fetchImpl = async (url: string, init: any = {}) => {
    const key = `${init.method || 'GET'} ${url.replace('http://server/api', '')}`;
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ key, body, auth: init.headers?.Authorization });
    const handler = routes[key];
    if (!handler) throw new Error(`Unexpected ${key}`);
    const r = handler(body);
    if (r === 'offline') throw new TypeError('Network request failed');
    return { ok: (r.status ?? 200) < 400, status: r.status ?? 200, json: async () => r.body };
  };
  return { calls, fetchImpl };
}

const defaults: MonitoringSettings = {
  intervalHours: 4,
  forecastDays: 3,
  maxWindSpeed: 35,
  maxWaveHeight: 3,
  avoidStorms: true,
  ensureDaytimeArrival: true,
  arrivalStartHour: 6,
  arrivalEndHour: 17,
  notifyViaPush: true,
  notifyViaSMS: false,
  notifyViaEmail: false,
  phoneNumber: '',
  email: '',
  playSoundAndConfirm: true,
};

beforeEach(async () => {
  await AsyncStorage.clear();
  setSession({ token: 'jwt', userId: 'u1' });
});

describe('Feature: Monitoring & notification settings follow the account (G-08)', () => {
  it('AT-PSYNC-01 saving settings stores them on the device and in the profile', async () => {
    const api = backend({ 'PUT /auth/profile': () => ({ body: { user: {} } }) });
    const settings = { ...defaults, maxWindSpeed: 28, notifyViaSMS: true, phoneNumber: '+15555550100' };

    expect(await saveMonitoringSettings(settings, api)).toEqual({ synced: true });
    expect(JSON.parse((await AsyncStorage.getItem(MONITORING_SETTINGS_STORAGE))!)).toMatchObject({ maxWindSpeed: 28 });
    expect(api.calls[0]).toMatchObject({
      key: 'PUT /auth/profile',
      auth: 'Bearer jwt',
      body: {
        notificationPreferences: { push: true, email: false },
        weatherMonitoringConfig: { maxWindSpeed: 28, arrivalEndHour: 17 },
      },
    });
    // The phone number and SMS/WhatsApp switches have their own Save button
    // (notificationApi.saveMessagingSettings), so this sync never overwrites them.
    expect(api.calls[0].body).not.toHaveProperty('phoneNumber');
    expect(api.calls[0].body.notificationPreferences).not.toHaveProperty('sms');
  });

  it('AT-PSYNC-02 a new device loads the settings saved on the account', async () => {
    const api = backend({
      'GET /auth/profile': () => ({
        body: {
          user: {
            phoneNumber: '+15555550100',
            alertEmail: 'crew@example.com',
            notificationPreferences: { push: true, sms: true, email: true },
            weatherMonitoringConfig: { intervalHours: 2, maxWaveHeight: 2.5, arrivalStartHour: 7 },
          },
        },
      }),
    });
    const loaded = await loadMonitoringSettings(defaults, api);
    expect(loaded).toMatchObject({
      intervalHours: 2,
      maxWaveHeight: 2.5,
      arrivalStartHour: 7,
      maxWindSpeed: 35, // not on the server -> device default kept
      notifyViaEmail: true,
      email: 'crew@example.com',
    });
  });

  it('AT-PSYNC-03 changes made offline are kept and uploaded on the next load', async () => {
    let online = false;
    const api = backend({
      'PUT /auth/profile': () => (online ? { body: { user: {} } } : 'offline'),
      'GET /auth/profile': () => ({ body: { user: { weatherMonitoringConfig: { maxWindSpeed: 99 } } } }),
    });
    expect(await saveMonitoringSettings({ ...defaults, maxWindSpeed: 22 }, api)).toEqual({ synced: false });

    online = true;
    const loaded = await loadMonitoringSettings(defaults, api);
    expect(loaded.maxWindSpeed).toBe(22); // device change wins, server copy not pulled over it
    expect(api.calls.map((c) => c.key)).toEqual(['PUT /auth/profile', 'PUT /auth/profile']);
  });

  it('AT-PSYNC-04 a setting the server rejects is reported to the user', async () => {
    const api = backend({
      'PUT /auth/profile': () => ({ status: 400, body: { error: 'Enter a valid alert email address.' } }),
    });
    const result = await saveMonitoringSettings({ ...defaults, email: 'not-an-email' }, api);
    expect(result.synced).toBe(false);
    expect(result.error).toMatch(/valid alert email/);
  });

  it('AT-PSYNC-05 the email field maps to the alert email used by the server', () => {
    expect(toServerProfile({ ...defaults, email: ' crew@example.com ' }).alertEmail).toBe('crew@example.com');
  });
});

describe('Feature: Cloud polar library (G-06)', () => {
  const serverDoc = (over: any = {}) => ({
    _id: '64b000000000000000000001',
    name: 'Tuned Lagoon',
    boatType: 'Catamaran',
    boatModel: 'Lagoon 440',
    length: 13.61,
    beam: 7.7,
    displacement: 12,
    sailArea: { main: 54, jib: 40, _id: 'x' },
    polarData: LAGOON_440_POLAR.polarData,
    createdAt: '2026-06-01T00:00:00Z',
    updatedAt: '2026-06-01T00:00:00Z',
    isPublic: false,
    ...over,
  });

  it('AT-PCLOUD-01 saving a polar sends the boat data without local ids', async () => {
    const api = backend({ 'POST /polars': (body) => ({ status: 201, body: { polar: serverDoc({ name: body.name }) } }) });
    const saved = await savePolarToCloud('jwt', { ...LAGOON_440_POLAR, name: 'My polar' }, true, api);
    expect(saved.id).toBe('64b000000000000000000001');
    expect(api.calls[0].body).toMatchObject({ name: 'My polar', boatModel: 'Lagoon 440', isPublic: true });
    expect(api.calls[0].body).not.toHaveProperty('id');
    expect(api.calls[0].body).not.toHaveProperty('createdAt');
  });

  it('AT-PCLOUD-02 my polars and the public library are listed separately', async () => {
    const api = backend({
      'GET /polars': () => ({ body: { userPolars: [serverDoc()], publicPolars: [serverDoc({ _id: 'p2', name: 'Shared', isPublic: true })] } }),
    });
    const { mine, library } = await listCloudPolars('jwt', api);
    expect(mine.map((p) => p.name)).toEqual(['Tuned Lagoon']);
    expect(library.map((p) => p.name)).toEqual(['Shared']);
    expect(library[0].createdAt).toBeInstanceOf(Date);
  });

  it('AT-PCLOUD-03 a public polar can be copied to my account', async () => {
    const api = backend({ 'POST /polars/p2/clone': () => ({ status: 201, body: { polar: serverDoc({ _id: 'p3', name: 'Shared (Copy)' }) } }) });
    expect((await copyPublicPolar('jwt', 'p2', api)).name).toBe('Shared (Copy)');
  });

  it('AT-PCLOUD-04 the chosen polar is remembered and can be reset to the factory polar', async () => {
    expect(await getActivePolar()).toBeNull();
    const chosen = fromServerPolar(serverDoc());
    await setActivePolar(chosen);
    expect((await getActivePolar())?.name).toBe('Tuned Lagoon');
    await setActivePolar(null);
    expect(await getActivePolar()).toBeNull();
  });
});

describe('Feature: Weather history in the cloud (G-07)', () => {
  const forecast = { timestamp: new Date(), windSpeed: 15, windDirection: 350, direction: 350, gustSpeed: 20, waveHeight: 1.2 };

  it('AT-WHIST-01 each checked forecast is stored on the account (with its route when synced)', async () => {
    const api = backend({ 'POST /weather/history': () => ({ status: 201, body: { weatherHistory: { _id: 'h1' } } }) });
    const id = await uploadForecast(
      { timestamp: new Date('2026-06-01T12:00:00Z'), location: { latitude: 25, longitude: -80 }, forecast, routeServerId: '64b000000000000000000009' },
      api
    );
    expect(id).toBe('h1');
    expect(api.calls[0].body).toMatchObject({
      routeId: '64b000000000000000000009',
      forecast: { windSpeed: 15, windDirection: 350, gustSpeed: 20, waveHeight: 1.2 },
    });
  });

  it('AT-WHIST-02 local-only route ids are not sent as route references', async () => {
    const api = backend({ 'POST /weather/history': () => ({ status: 201, body: { weatherHistory: { _id: 'h2' } } }) });
    await uploadForecast({ timestamp: new Date(), location: { latitude: 25, longitude: -80 }, forecast, routeServerId: 'route-123' }, api);
    expect(api.calls[0].body.routeId).toBeUndefined();
  });

  it('AT-WHIST-03 actual conditions are derived from heading + true wind angle and uploaded', async () => {
    const api = backend({ 'PATCH /weather/history/h1': () => ({ body: { weatherHistory: {} } }) });
    const data = {
      gpsCoordinates: { latitude: 25, longitude: -80 },
      heading: 300,
      windSpeed: 18,
      trueWindAngle: 80,
      boatHeading: 300,
      boatSpeed: 7,
      timestamp: new Date(),
    };
    expect(actualConditionsFrom(data)).toEqual({ windSpeed: 18, windDirection: 20, boatSpeed: 7, heading: 300 });
    expect(await uploadActualConditions('h1', data, api)).toBe(true);
    expect(api.calls[0].body).toEqual({ actualConditions: { windSpeed: 18, windDirection: 20, boatSpeed: 7, heading: 300 } });
  });

  it('AT-WHIST-04 offline uploads fail quietly and nothing is sent in demo mode', async () => {
    const offline = backend({ 'POST /weather/history': () => 'offline' });
    expect(await uploadForecast({ timestamp: new Date(), location: { latitude: 0, longitude: 0 }, forecast }, offline)).toBeNull();

    setSession({ token: 'demo-token-1', userId: 'demo' });
    const api = backend({});
    expect(await uploadForecast({ timestamp: new Date(), location: { latitude: 0, longitude: 0 }, forecast }, api)).toBeNull();
    expect(api.calls).toHaveLength(0);
  });

  it('AT-WHIST-05 the forecast accuracy summary is available to the app', async () => {
    const api = backend({
      'GET /weather/accuracy': () => ({ body: { accuracy: [], summary: { sampleSize: 4, averageWindSpeedError: 2.5, averageWindDirectionError: 12 } } }),
    });
    expect(await fetchForecastAccuracy(api)).toEqual({ sampleSize: 4, averageWindSpeedError: 2.5, averageWindDirectionError: 12 });
  });
});
