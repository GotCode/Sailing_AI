/**
 * Feature: Notifications (README: "Push & SMS Notifications", "Smart Routing: only critical alerts via SMS").
 *
 * No real push/SMS traffic is generated: Zernio/Meta credentials are removed in setupTests and
 * only invalid (non-Expo) push tokens are used, which the API filters before sending.
 */
import request from 'supertest';
import User from '../../models/User';
import { getMailer } from '../../services/mailer';
import { app, auth, clearTestDb, connectTestDb, disconnectTestDb, registerUser } from './testHarness';

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(disconnectTestDb);

const criticalAlert = {
  type: 'storm',
  severity: 'critical',
  message: 'Storm system 45 kts ahead of waypoint 3',
  recommendation: 'Heave-to or divert',
};

describe('Feature: Push & SMS notifications', () => {
  it('AT-NOTIF-01 push fails clearly when the sailor has no registered device', async () => {
    const user = await registerUser();
    const res = await request(app).post('/api/notifications/push').set(auth(user)).send({ title: 'T', body: 'B' });

    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/no push tokens/i);
  });

  it('AT-NOTIF-02 push requires a title and body', async () => {
    const user = await registerUser();
    const res = await request(app).post('/api/notifications/push').set(auth(user)).send({});
    expect(res.status).toBe(400);
  });

  it('AT-NOTIF-03 push honours the sailor\'s opt-out', async () => {
    const user = await registerUser();
    await request(app).post('/api/auth/push-token').set(auth(user)).send({ token: 'ExponentPushToken[x]' });
    await request(app)
      .put('/api/auth/profile')
      .set(auth(user))
      .send({ notificationPreferences: { push: false, sms: false, email: false } });

    const res = await request(app).post('/api/notifications/push').set(auth(user)).send({ title: 'T', body: 'B' });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/disabled/i);
  });

  it('AT-NOTIF-04 invalid device tokens (legacy data) are never sent to and are cleaned up', async () => {
    const user = await registerUser();
    await User.updateOne({ email: user.email }, { $push: { pushTokens: 'not-an-expo-token' } });

    const res = await request(app).post('/api/notifications/push').set(auth(user)).send({ title: 'T', body: 'B' });
    expect(res.status).toBe(200);
    expect(res.body.tickets).toEqual([]);
    expect(res.body.removedTokens).toBe(1);

    const profile = await request(app).get('/api/auth/profile').set(auth(user));
    expect(profile.body.user.pushTokens).toEqual([]);
  });

  it('AT-NOTIF-05 SMS reports 503 when the SMS provider is not configured', async () => {
    const user = await registerUser({ phoneNumber: '+15555550100' });
    const res = await request(app).post('/api/notifications/sms').set(auth(user)).send({ message: 'hello' });
    expect(res.status).toBe(503);
  });

  it('AT-NOTIF-06 weather alerts require a type and message', async () => {
    const user = await registerUser();
    const res = await request(app).post('/api/notifications/weather-alert').set(auth(user)).send({ alert: {} });
    expect(res.status).toBe(400);
  });

  it('AT-NOTIF-07 a weather alert is accepted and reports per-channel results', async () => {
    const user = await registerUser();
    const res = await request(app)
      .post('/api/notifications/weather-alert')
      .set(auth(user))
      .send({ alert: criticalAlert });

    expect(res.status).toBe(200);
    // No device registered, SMS/WhatsApp and email not configured -> nothing sent on any channel
    expect(res.body.results).toEqual({ push: null, sms: null, whatsapp: null, email: null });
  });

  it('AT-NOTIF-08 notification endpoints require authentication', async () => {
    await request(app).post('/api/notifications/weather-alert').send({ alert: criticalAlert }).expect(401);
  });
});

describe('Feature: Email weather alerts', () => {
  const saved = process.env.SMTP_URL;
  beforeEach(() => {
    process.env.SMTP_URL = 'json'; // nodemailer JSON transport: builds the email, sends nothing
  });
  afterEach(() => {
    if (saved === undefined) delete process.env.SMTP_URL;
    else process.env.SMTP_URL = saved;
    jest.restoreAllMocks();
  });

  async function emailUser(prefs: { email: boolean }, extra: Record<string, unknown> = {}) {
    const user = await registerUser();
    await request(app)
      .put('/api/auth/profile')
      .set(auth(user))
      .send({ notificationPreferences: { push: false, sms: false, ...prefs }, ...extra })
      .expect(200);
    return user;
  }

  it('AT-EMAIL-01 high and critical alerts are emailed to the account address', async () => {
    const user = await emailUser({ email: true });
    const sendMail = jest.spyOn(getMailer()!, 'sendMail');

    const res = await request(app).post('/api/notifications/weather-alert').set(auth(user)).send({ alert: criticalAlert });

    expect(res.body.results.email).toMatchObject({ success: true });
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mail = sendMail.mock.calls[0][0] as any;
    expect(mail.to).toBe(user.email);
    expect(mail.subject).toMatch(/CRITICAL/);
    expect(mail.text).toContain('Heave-to or divert');
    expect(mail.html).toBeUndefined(); // plain text only
  });

  it('AT-EMAIL-02 a separate alert address is used when set', async () => {
    const user = await emailUser({ email: true }, { alertEmail: 'Crew@Example.com' });
    const sendMail = jest.spyOn(getMailer()!, 'sendMail');
    await request(app).post('/api/notifications/weather-alert').set(auth(user)).send({ alert: criticalAlert });
    expect((sendMail.mock.calls[0][0] as any).to).toBe('crew@example.com');
  });

  it('AT-EMAIL-03 low/medium alerts and opted-out users get no email', async () => {
    const optedIn = await emailUser({ email: true });
    const medium = await request(app)
      .post('/api/notifications/weather-alert')
      .set(auth(optedIn))
      .send({ alert: { ...criticalAlert, severity: 'medium' } });
    expect(medium.body.results.email).toBeNull();

    const optedOut = await emailUser({ email: false });
    const critical = await request(app).post('/api/notifications/weather-alert').set(auth(optedOut)).send({ alert: criticalAlert });
    expect(critical.body.results.email).toBeNull();
  });

  it('AT-EMAIL-04 line breaks in alert text cannot inject email headers', async () => {
    const user = await emailUser({ email: true });
    const sendMail = jest.spyOn(getMailer()!, 'sendMail');
    await request(app)
      .post('/api/notifications/weather-alert')
      .set(auth(user))
      .send({ alert: { ...criticalAlert, message: 'Storm\r\nBcc: attacker@example.com' } });
    const subject = (sendMail.mock.calls[0][0] as any).subject as string;
    expect(subject).not.toMatch(/[\r\n]/);
  });
});
