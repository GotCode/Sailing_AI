/**
 * Feature: Cloud Backend & User Accounts (README: "User Authentication", "Multi-User Support",
 * "Profile Management").
 */
import request from 'supertest';
import { app, auth, clearTestDb, connectTestDb, disconnectTestDb, registerUser } from './testHarness';

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(disconnectTestDb);

describe('Feature: User authentication', () => {
  it('AT-AUTH-01 a new sailor can register and receives a JWT and public profile', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'Skipper@Example.com', password: 'Passw0rd!sail', name: 'Skipper' });

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.token.split('.')).toHaveLength(3); // JWT shape
    expect(res.body.user).toMatchObject({ email: 'skipper@example.com', name: 'Skipper' });
    expect(res.body.user).not.toHaveProperty('password');
  });

  it('AT-AUTH-02 an email can only be registered once', async () => {
    const user = await registerUser();
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: user.email, password: 'another-pass', name: 'Dup' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/already registered/i);
  });

  it.each([
    ['invalid email', { email: 'not-an-email', password: 'Passw0rd!sail', name: 'X' }],
    ['short password', { email: 'short@example.com', password: '123', name: 'X' }],
    ['11-character password', { email: 'eleven@example.com', password: 'Abcdefgh1!x', name: 'X' }],
    ['password over 72 bytes (bcrypt limit)', { email: 'long@example.com', password: 'é'.repeat(37), name: 'X' }],
    ['missing name', { email: 'noname@example.com', password: 'Passw0rd!sail', name: '' }],
  ])('AT-AUTH-03 registration rejects %s', async (_label, payload) => {
    const res = await request(app).post('/api/auth/register').send(payload);
    expect(res.status).toBe(400);
  });

  it('AT-AUTH-03b passwords need at least 12 characters', async () => {
    const res = await request(app)
      .post('/api/auth/register')
      .send({ email: 'twelve@example.com', password: 'Abcdefgh1!xy', name: 'Twelve' });
    expect(res.status).toBe(201);

    const short = await request(app)
      .post('/api/auth/register')
      .send({ email: 'short2@example.com', password: 'Abcdefgh1!x', name: 'Short' });
    expect(JSON.stringify(short.body)).toMatch(/at least 12 characters/);
  });

  it('AT-AUTH-04 a registered sailor can log in', async () => {
    const user = await registerUser();
    const res = await request(app).post('/api/auth/login').send({ email: user.email, password: user.password });

    expect(res.status).toBe(200);
    expect(typeof res.body.token).toBe('string');
    expect(res.body.user.email).toBe(user.email);
  });

  it('AT-AUTH-05 wrong password and unknown email give the same 401 (no account enumeration)', async () => {
    const user = await registerUser();
    const wrongPassword = await request(app).post('/api/auth/login').send({ email: user.email, password: 'nope-nope' });
    const unknownEmail = await request(app).post('/api/auth/login').send({ email: 'ghost@example.com', password: 'nope-nope' });

    expect(wrongPassword.status).toBe(401);
    expect(unknownEmail.status).toBe(401);
    expect(wrongPassword.body.error).toBe(unknownEmail.body.error);
  });

  it('AT-AUTH-06 protected endpoints require a valid token', async () => {
    const noToken = await request(app).get('/api/auth/profile');
    const badToken = await request(app).get('/api/auth/profile').set('Authorization', 'Bearer not.a.jwt');

    expect(noToken.status).toBe(401);
    expect(badToken.status).toBe(401);
  });
});

describe('Feature: Profile management', () => {
  it('AT-PROF-01 profile has sensible defaults and never exposes the password hash', async () => {
    const user = await registerUser();
    const res = await request(app).get('/api/auth/profile').set(auth(user));

    expect(res.status).toBe(200);
    expect(res.body.user).not.toHaveProperty('password');
    expect(res.body.user.notificationPreferences).toMatchObject({ push: true, sms: false });
    expect(res.body.user.weatherMonitoringConfig).toMatchObject({
      intervalHours: 6,
      forecastDays: 3,
      avoidStorms: true,
      ensureDaytimeArrival: true,
    });
  });

  it('AT-PROF-02 notification preferences and monitoring settings are persisted', async () => {
    const user = await registerUser();
    const update = {
      name: 'Captain Nemo',
      phoneNumber: '+15555550100',
      notificationPreferences: { push: true, sms: true, email: false },
      weatherMonitoringConfig: {
        intervalHours: 3,
        forecastDays: 5,
        maxWindSpeed: 30,
        maxWaveHeight: 2.5,
        avoidStorms: true,
        ensureDaytimeArrival: false,
      },
    };

    const put = await request(app).put('/api/auth/profile').set(auth(user)).send(update);
    expect(put.status).toBe(200);

    const get = await request(app).get('/api/auth/profile').set(auth(user));
    expect(get.body.user).toMatchObject(update);
  });

  it('AT-PROF-03 a device push token is registered once (idempotent)', async () => {
    const user = await registerUser();
    const token = 'ExponentPushToken[abc123]';

    await request(app).post('/api/auth/push-token').set(auth(user)).send({ token }).expect(200);
    await request(app).post('/api/auth/push-token').set(auth(user)).send({ token }).expect(200);

    const profile = await request(app).get('/api/auth/profile').set(auth(user));
    expect(profile.body.user.pushTokens).toEqual([token]);
  });

  it('AT-PROF-04 push token registration requires a token', async () => {
    const user = await registerUser();
    const res = await request(app).post('/api/auth/push-token').set(auth(user)).send({});
    expect(res.status).toBe(400);
  });
});

describe('Feature: Profile sync and device registration', () => {
  it('AT-PROF-05 profile updates are partial: unspecified settings are kept', async () => {
    const user = await registerUser();
    await request(app)
      .put('/api/auth/profile')
      .set(auth(user))
      .send({ weatherMonitoringConfig: { maxWindSpeed: 30, arrivalStartHour: 7, arrivalEndHour: 17 } })
      .expect(200);

    const res = await request(app).get('/api/auth/profile').set(auth(user));
    expect(res.body.user.weatherMonitoringConfig).toMatchObject({
      maxWindSpeed: 30,
      arrivalStartHour: 7,
      arrivalEndHour: 17,
      intervalHours: 6, // default kept
      avoidStorms: true,
    });
  });

  it.each([
    ['phone not in international format', { phoneNumber: '555-0100' }],
    ['invalid alert email', { alertEmail: 'not-an-email' }],
    ['monitoring interval out of range', { weatherMonitoringConfig: { intervalHours: 0 } }],
    ['non-boolean preference', { notificationPreferences: { sms: 'yes' } }],
  ])('AT-PROF-06 profile update rejects %s', async (_label, payload) => {
    const user = await registerUser();
    await request(app).put('/api/auth/profile').set(auth(user)).send(payload).expect(400);
  });

  it('AT-PROF-07 only real Expo push tokens can be registered', async () => {
    const user = await registerUser();
    await request(app).post('/api/auth/push-token').set(auth(user)).send({ token: 'abc' }).expect(400);
  });

  it('AT-PROF-08 a device moves with the person signed in: the previous account stops receiving its alerts', async () => {
    const first = await registerUser();
    const second = await registerUser();
    const token = 'ExponentPushToken[shared-phone]';

    await request(app).post('/api/auth/push-token').set(auth(first)).send({ token }).expect(200);
    await request(app).post('/api/auth/push-token').set(auth(second)).send({ token }).expect(200);

    const a = await request(app).get('/api/auth/profile').set(auth(first));
    const b = await request(app).get('/api/auth/profile').set(auth(second));
    expect(a.body.user.pushTokens).toEqual([]);
    expect(b.body.user.pushTokens).toEqual([token]);
  });

  it('AT-PROF-09 signing out unregisters the device', async () => {
    const user = await registerUser();
    const token = 'ExponentPushToken[my-phone]';
    await request(app).post('/api/auth/push-token').set(auth(user)).send({ token }).expect(200);
    await request(app).delete('/api/auth/push-token').set(auth(user)).send({ token }).expect(200);
    const res = await request(app).get('/api/auth/profile').set(auth(user));
    expect(res.body.user.pushTokens).toEqual([]);
  });

  it('AT-PROF-10 at most 10 devices are kept per account (oldest dropped)', async () => {
    const user = await registerUser();
    for (let i = 0; i < 12; i++) {
      await request(app).post('/api/auth/push-token').set(auth(user)).send({ token: `ExponentPushToken[device-${i}]` }).expect(200);
    }
    const res = await request(app).get('/api/auth/profile').set(auth(user));
    expect(res.body.user.pushTokens).toHaveLength(10);
    expect(res.body.user.pushTokens[0]).toBe('ExponentPushToken[device-2]');
  });
});
