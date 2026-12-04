/**
 * Feature: Push delivery to registered devices (gap G-03).
 * The Expo push service is replaced by a test double so we can see exactly what would be sent
 * and simulate Expo's responses (e.g. DeviceNotRegistered after an app is uninstalled).
 */
const mockSend = jest.fn();

jest.mock('expo-server-sdk', () => {
  class Expo {
    static isExpoPushToken(token: unknown) {
      return typeof token === 'string' && /^Expo(nent)?PushToken\[.+\]$/.test(token);
    }
    chunkPushNotifications(messages: unknown[]) {
      return messages.length ? [messages] : [];
    }
    sendPushNotificationsAsync(chunk: unknown[]) {
      return mockSend(chunk);
    }
  }
  return { Expo };
});

import request from 'supertest';
import { app, auth, clearTestDb, connectTestDb, disconnectTestDb, registerUser } from './testHarness';

beforeAll(connectTestDb);
afterEach(async () => {
  mockSend.mockReset();
  await clearTestDb();
});
afterAll(disconnectTestDb);

const phone = 'ExponentPushToken[phone]';
const tablet = 'ExponentPushToken[tablet]';

async function userWithDevices() {
  const user = await registerUser();
  for (const token of [phone, tablet]) {
    await request(app).post('/api/auth/push-token').set(auth(user)).send({ token }).expect(200);
  }
  return user;
}

describe('Feature: Push alerts reach every registered device', () => {
  it('AT-PUSH-01 a weather alert is sent to every device as a high-priority alert on the weather channel', async () => {
    const user = await userWithDevices();
    mockSend.mockResolvedValue([{ status: 'ok', id: 't1' }, { status: 'ok', id: 't2' }]);

    const res = await request(app)
      .post('/api/notifications/weather-alert')
      .set(auth(user))
      .send({ alert: { type: 'storm', severity: 'critical', message: '45 kts ahead' } });

    expect(res.status).toBe(200);
    expect(res.body.results.push).toMatchObject({ success: true, sent: 2, removedTokens: 0 });
    const sent = mockSend.mock.calls[0][0] as any[];
    expect(sent.map((m) => m.to).sort()).toEqual([phone, tablet].sort());
    expect(sent[0]).toMatchObject({ priority: 'high', channelId: 'weather-alerts', sound: 'default' });
    expect(sent[0].title).toMatch(/storm/);
  });

  it('AT-PUSH-02 devices Expo reports as no longer registered are removed automatically', async () => {
    const user = await userWithDevices();
    mockSend.mockImplementation(async (chunk: any[]) =>
      chunk.map((m) =>
        m.to === tablet
          ? { status: 'error', message: 'not registered', details: { error: 'DeviceNotRegistered' } }
          : { status: 'ok', id: 'ok' }
      )
    );

    const res = await request(app).post('/api/notifications/push').set(auth(user)).send({ title: 'T', body: 'B' });
    expect(res.body.removedTokens).toBe(1);

    const profile = await request(app).get('/api/auth/profile').set(auth(user));
    expect(profile.body.user.pushTokens).toEqual([phone]);
  });

  it('AT-PUSH-03 other delivery errors do not remove the device', async () => {
    const user = await userWithDevices();
    mockSend.mockResolvedValue([
      { status: 'error', message: 'rate limited', details: { error: 'MessageRateExceeded' } },
      { status: 'ok', id: 'ok' },
    ]);
    await request(app).post('/api/notifications/push').set(auth(user)).send({ title: 'T', body: 'B' }).expect(200);
    const profile = await request(app).get('/api/auth/profile').set(auth(user));
    expect(profile.body.user.pushTokens).toHaveLength(2);
  });

  it('AT-PUSH-04 an Expo outage is reported as a failed push, not a server error', async () => {
    const user = await userWithDevices();
    mockSend.mockRejectedValue(new Error('ECONNRESET'));
    const res = await request(app)
      .post('/api/notifications/weather-alert')
      .set(auth(user))
      .send({ alert: { type: 'squall', severity: 'high', message: 'Gusts 35 kts' } });
    expect(res.status).toBe(200);
    expect(res.body.results.push).toMatchObject({ success: false, sent: 2 });
  });
});
