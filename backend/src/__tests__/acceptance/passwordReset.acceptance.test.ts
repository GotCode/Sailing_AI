/**
 * Feature: Reset a forgotten password by email, then sign in straight away.
 *
 * Email uses nodemailer's JSON transport (SMTP_URL=json): messages are built, nothing is sent.
 * Passkeys use the same software authenticator as the passkey suite.
 */
import request from 'supertest';
import PasswordReset from '../../models/PasswordReset';
import { getMailer } from '../../services/mailer';
import { RESET_REQUESTED_MESSAGE } from '../../routes/auth';
import { app, auth, clearTestDb, connectTestDb, disconnectTestDb, registerUser, TestUser } from './testHarness';
import { SoftAuthenticator } from './softAuthenticator';

const NEW_PASSWORD = 'New-harbour-pass-2026';
const savedSmtp = process.env.SMTP_URL;
const savedWebUrl = process.env.APP_WEB_URL;

beforeAll(connectTestDb);
beforeEach(() => {
  process.env.SMTP_URL = 'json';
  process.env.APP_WEB_URL = 'https://sailing.example.com';
});
afterEach(async () => {
  jest.restoreAllMocks();
  if (savedSmtp === undefined) delete process.env.SMTP_URL;
  else process.env.SMTP_URL = savedSmtp;
  if (savedWebUrl === undefined) delete process.env.APP_WEB_URL;
  else process.env.APP_WEB_URL = savedWebUrl;
  await clearTestDb();
});
afterAll(disconnectTestDb);

/** Reset emails are sent in the background; wait until `count` have been handed to the mailer. */
async function sentMails(spy: jest.SpyInstance, count: number) {
  for (let i = 0; i < 100 && spy.mock.calls.length < count; i++) {
    await new Promise((r) => setTimeout(r, 10));
  }
  return spy.mock.calls.map((c) => c[0] as { to: string; subject: string; text: string });
}

const tokenFrom = (text: string) => text.match(/\?reset=([A-Za-z0-9_-]{43})/)![1];

async function requestReset(user: TestUser) {
  const sendMail = jest.spyOn(getMailer()!, 'sendMail');
  const res = await request(app).post('/api/auth/password/forgot').send({ email: user.email });
  expect(res.status).toBe(200);
  const [mail] = await sentMails(sendMail, 1);
  return { res, mail, token: tokenFrom(mail.text), sendMail };
}

const reset = (token: string, password = NEW_PASSWORD) =>
  request(app).post('/api/auth/password/reset').send({ token, password });

describe('Feature: Ask for a password reset', () => {
  it('AT-RESET-01 a reset link and code are emailed to the account address; only a hash is stored', async () => {
    const user = await registerUser();
    const { res, mail, token } = await requestReset(user);

    expect(res.body).toEqual({ message: RESET_REQUESTED_MESSAGE });
    expect(mail.to).toBe(user.email);
    expect(mail.subject).toMatch(/reset your sailing ai password/i);
    expect(mail.text).toContain(`https://sailing.example.com/?reset=${token}`);
    expect(mail.text).toMatch(/expire in 30 minutes/);
    expect(mail.text).toMatch(/passkey/i);

    const stored = await PasswordReset.find().lean();
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored)).not.toContain(token);
    const minutes = (stored[0].expiresAt.getTime() - Date.now()) / 60000;
    expect(minutes).toBeGreaterThan(29);
    expect(minutes).toBeLessThanOrEqual(30);
  });

  it('AT-RESET-02 the reply is identical for unknown addresses, and nothing is sent', async () => {
    const user = await registerUser();
    const sendMail = jest.spyOn(getMailer()!, 'sendMail');
    const known = await request(app).post('/api/auth/password/forgot').send({ email: user.email });
    const unknown = await request(app).post('/api/auth/password/forgot').send({ email: 'nobody@example.com' });

    expect(unknown.status).toBe(known.status);
    expect(unknown.body).toEqual(known.body);
    await sentMails(sendMail, 1);
    expect(sendMail).toHaveBeenCalledTimes(1); // only the real account
    expect((sendMail.mock.calls[0][0] as any).to).toBe(user.email);
  });

  it('AT-RESET-03 at most 3 reset emails per account per hour; only the newest link works', async () => {
    const user = await registerUser();
    const sendMail = jest.spyOn(getMailer()!, 'sendMail');
    for (let i = 0; i < 4; i++) {
      const res = await request(app).post('/api/auth/password/forgot').send({ email: user.email });
      expect(res.body).toEqual({ message: RESET_REQUESTED_MESSAGE }); // same reply even when limited
    }
    const mails = await sentMails(sendMail, 3);
    await new Promise((r) => setTimeout(r, 50));
    expect(sendMail).toHaveBeenCalledTimes(3);

    const [first, , newest] = mails.map((m) => tokenFrom(m.text));
    expect((await reset(first)).status).toBe(400);
    expect((await reset(newest)).status).toBe(200);
  });

  it('AT-RESET-04 without an email service the server says so (same for every address)', async () => {
    delete process.env.SMTP_URL;
    const user = await registerUser();
    const a = await request(app).post('/api/auth/password/forgot').send({ email: user.email });
    const b = await request(app).post('/api/auth/password/forgot').send({ email: 'nobody@example.com' });
    expect(a.status).toBe(503);
    expect(b.status).toBe(503);
    expect(a.body).toEqual(b.body);
    expect(a.body.error).toMatch(/no email service/i);
  });

  it('AT-RESET-05 an invalid email address is refused', async () => {
    const res = await request(app).post('/api/auth/password/forgot').send({ email: 'not-an-email' });
    expect(res.status).toBe(400);
  });
});

describe('Feature: Set a new password and sign in immediately', () => {
  it('AT-RESET-06 the new password signs the user in at once; the old password stops working', async () => {
    const user = await registerUser();
    const { token } = await requestReset(user);

    const check = await request(app).post('/api/auth/password/reset/verify').send({ token });
    expect(check.status).toBe(200);
    expect(check.body.valid).toBe(true);

    const res = await reset(token);
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ email: user.email, name: user.name });
    expect(res.body.user).not.toHaveProperty('password');

    // Signed in: the returned token works straight away
    const profile = await request(app).get('/api/auth/profile').set({ Authorization: `Bearer ${res.body.token}` });
    expect(profile.status).toBe(200);
    expect(profile.body.user.email).toBe(user.email);

    expect((await request(app).post('/api/auth/login').send({ email: user.email, password: NEW_PASSWORD })).status).toBe(200);
    expect((await request(app).post('/api/auth/login').send({ email: user.email, password: user.password })).status).toBe(401);
  });

  it('AT-RESET-07 a reset link works only once', async () => {
    const user = await registerUser();
    const { token } = await requestReset(user);
    expect((await reset(token)).status).toBe(200);

    const again = await reset(token, 'Another-pass-2026!');
    expect(again.status).toBe(400);
    expect(again.body.error).toMatch(/invalid or has expired/);
    expect((await request(app).post('/api/auth/password/reset/verify').send({ token })).status).toBe(400);
  });

  it('AT-RESET-08 an expired link is refused', async () => {
    const user = await registerUser();
    const { token } = await requestReset(user);
    await PasswordReset.updateMany({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    expect((await reset(token)).status).toBe(400);
    expect((await request(app).post('/api/auth/password/reset/verify').send({ token })).status).toBe(400);
    // The old password is unchanged
    expect((await request(app).post('/api/auth/login').send({ email: user.email, password: user.password })).status).toBe(200);
  });

  it.each([
    ['11 characters', 'Abcdefgh1!x'],
    ['over 72 bytes', 'é'.repeat(37)],
  ])('AT-RESET-09 a new password of %s is refused and the link stays usable', async (_label, weak) => {
    const user = await registerUser();
    const { token } = await requestReset(user);

    const res = await reset(token, weak);
    expect(res.status).toBe(400);
    expect((await reset(token)).status).toBe(200);
  });

  it('AT-RESET-10 made-up, malformed or missing tokens are refused', async () => {
    await registerUser();
    for (const token of ['A'.repeat(43), 'short', '', undefined, { $gt: '' }]) {
      const res = await request(app).post('/api/auth/password/reset').send({ token, password: NEW_PASSWORD });
      expect(res.status).toBe(400);
      const check = await request(app).post('/api/auth/password/reset/verify').send({ token });
      expect(check.status).toBe(400);
    }
  });

  it('AT-RESET-11 a reset signs out every other device (older sign-in tokens are revoked)', async () => {
    const user = await registerUser();
    await request(app).get('/api/auth/profile').set(auth(user)).expect(200);

    // JWT issue times are whole seconds: make sure the old token is from an earlier second
    await new Promise((r) => setTimeout(r, 1100));
    const { token } = await requestReset(user);
    const res = await reset(token);

    const old = await request(app).get('/api/auth/profile').set(auth(user));
    expect(old.status).toBe(401);
    expect(old.body.error).toMatch(/password was changed/i);
    await request(app).get('/api/auth/profile').set({ Authorization: `Bearer ${res.body.token}` }).expect(200);
  });

  it('AT-RESET-12 passkeys keep working after a reset, and the confirmation email mentions them', async () => {
    const user = await registerUser();
    const authenticator = new SoftAuthenticator({ rpId: 'localhost', origin: 'http://localhost:8081' });
    const start = await request(app).post('/api/auth/passkeys/register/options').set(auth(user));
    await request(app)
      .post('/api/auth/passkeys/register/verify')
      .set(auth(user))
      .send({ challengeId: start.body.challengeId, response: authenticator.createCredential(start.body.options), name: 'Laptop' })
      .expect(201);

    const { token, sendMail } = await requestReset(user);
    const res = await reset(token);
    expect(res.body.passkeyCount).toBe(1);

    const mails = await sentMails(sendMail, 2);
    expect(mails[1].subject).toMatch(/password was changed/i);
    expect(mails[1].text).toMatch(/1 passkey, which still work/);

    // Passkey sign-in still works, and its token is accepted
    const loginStart = await request(app).post('/api/auth/passkeys/login/options');
    const verify = await request(app)
      .post('/api/auth/passkeys/login/verify')
      .send({ challengeId: loginStart.body.challengeId, response: authenticator.getAssertion(loginStart.body.options) });
    expect(verify.status).toBe(200);
    const list = await request(app).get('/api/auth/passkeys').set({ Authorization: `Bearer ${verify.body.token}` });
    expect(list.status).toBe(200);
    expect(list.body.passkeys).toHaveLength(1);
  });
});
