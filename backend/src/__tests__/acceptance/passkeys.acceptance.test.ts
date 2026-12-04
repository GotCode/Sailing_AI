/**
 * Feature: Passkey sign-in (WebAuthn). A software authenticator produces real attestation /
 * assertion responses so the server's verification is exercised end-to-end.
 *
 * Test environment (backend/.env.test): WEBAUTHN_RP_ID=localhost, WEBAUTHN_ORIGINS=http://localhost:8081
 */
import crypto from 'crypto';
import request from 'supertest';
import { app, auth, clearTestDb, connectTestDb, disconnectTestDb, registerUser, TestUser } from './testHarness';
import { SoftAuthenticator } from './softAuthenticator';

const RP_ID = 'localhost';
const ORIGIN = 'http://localhost:8081';

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(disconnectTestDb);

async function addPasskey(user: TestUser, authenticator = new SoftAuthenticator({ rpId: RP_ID, origin: ORIGIN }), name = 'iPhone') {
  const start = await request(app).post('/api/auth/passkeys/register/options').set(auth(user));
  expect(start.status).toBe(200);
  const credential = authenticator.createCredential(start.body.options);
  const finish = await request(app)
    .post('/api/auth/passkeys/register/verify')
    .set(auth(user))
    .send({ challengeId: start.body.challengeId, response: credential, name });
  return { start, finish, authenticator };
}

async function signIn(authenticator: SoftAuthenticator, overrides: Parameters<SoftAuthenticator['getAssertion']>[1] = {}) {
  const start = await request(app).post('/api/auth/passkeys/login/options');
  expect(start.status).toBe(200);
  const assertion = authenticator.getAssertion(start.body.options, overrides);
  return request(app)
    .post('/api/auth/passkeys/login/verify')
    .send({ challengeId: start.body.challengeId, response: assertion });
}

describe('Feature: Add a passkey to an account', () => {
  it('AT-PASSKEY-01 registration options require sign-in and demand a discoverable, user-verified passkey', async () => {
    await request(app).post('/api/auth/passkeys/register/options').expect(401);

    const user = await registerUser();
    const res = await request(app).post('/api/auth/passkeys/register/options').set(auth(user));

    expect(res.status).toBe(200);
    expect(typeof res.body.challengeId).toBe('string');
    expect(res.body.options.rp).toMatchObject({ id: RP_ID, name: 'Sailing AI Test' });
    expect(res.body.options.user.name).toBe(user.email);
    expect(res.body.options.user.id).not.toContain(user.id); // random handle, not the db id
    expect(res.body.options.authenticatorSelection).toMatchObject({ residentKey: 'required', userVerification: 'required' });
    expect(res.body.options.challenge.length).toBeGreaterThanOrEqual(32);
  });

  it('AT-PASSKEY-02 a passkey created on the device is verified, stored and listed (public key only)', async () => {
    const user = await registerUser();
    const { finish } = await addPasskey(user);

    expect(finish.status).toBe(201);
    expect(finish.body.passkey).toMatchObject({ name: 'iPhone' });
    expect(finish.body.passkey).not.toHaveProperty('publicKey');

    const list = await request(app).get('/api/auth/passkeys').set(auth(user));
    expect(list.body.passkeys).toHaveLength(1);
    expect(list.body.passkeys[0].name).toBe('iPhone');
  });

  it('AT-PASSKEY-03 a registration challenge can only be used once', async () => {
    const user = await registerUser();
    const { start, authenticator } = await addPasskey(user);

    const replay = await request(app)
      .post('/api/auth/passkeys/register/verify')
      .set(auth(user))
      .send({ challengeId: start.body.challengeId, response: authenticator.createCredential(start.body.options) });
    expect(replay.status).toBe(400);
  });

  it('AT-PASSKEY-04 a passkey created on a look-alike (phishing) origin is rejected', async () => {
    const user = await registerUser();
    const start = await request(app).post('/api/auth/passkeys/register/options').set(auth(user));
    const authenticator = new SoftAuthenticator({ rpId: RP_ID, origin: ORIGIN });
    const credential = authenticator.createCredential(start.body.options, { origin: 'https://sailing-ai.evil.example' });

    const res = await request(app)
      .post('/api/auth/passkeys/register/verify')
      .set(auth(user))
      .send({ challengeId: start.body.challengeId, response: credential });

    expect(res.status).toBe(400);
    const list = await request(app).get('/api/auth/passkeys').set(auth(user));
    expect(list.body.passkeys).toHaveLength(0);
  });

  it('AT-PASSKEY-05 a passkey without user verification (no biometric / PIN) is rejected', async () => {
    const user = await registerUser();
    const start = await request(app).post('/api/auth/passkeys/register/options').set(auth(user));
    const credential = new SoftAuthenticator({ rpId: RP_ID, origin: ORIGIN }).createCredential(start.body.options, {
      flags: 0x01 | 0x40, // UP + AT, but no UV
    });

    const res = await request(app)
      .post('/api/auth/passkeys/register/verify')
      .set(auth(user))
      .send({ challengeId: start.body.challengeId, response: credential });
    expect(res.status).toBe(400);
  });

  it('AT-PASSKEY-06 existing passkeys are excluded so the same device is not registered twice', async () => {
    const user = await registerUser();
    const { authenticator } = await addPasskey(user);

    const again = await request(app).post('/api/auth/passkeys/register/options').set(auth(user));
    expect(again.body.options.excludeCredentials.map((c: any) => c.id)).toEqual([authenticator.id]);
  });
});

describe('Feature: Sign in with a passkey (no password)', () => {
  it('AT-PASSKEY-07 sign-in options reveal no account information', async () => {
    const res = await request(app).post('/api/auth/passkeys/login/options');
    expect(res.status).toBe(200);
    expect(res.body.options.rpId).toBe(RP_ID);
    expect(res.body.options.userVerification).toBe('required');
    expect(res.body.options.allowCredentials ?? []).toEqual([]);
  });

  it('AT-PASSKEY-08 a registered passkey signs the sailor in and the token works', async () => {
    const user = await registerUser();
    const { authenticator } = await addPasskey(user);

    const res = await signIn(authenticator);
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(user.email);

    const profile = await request(app).get('/api/auth/profile').set('Authorization', `Bearer ${res.body.token}`);
    expect(profile.status).toBe(200);

    const list = await request(app).get('/api/auth/passkeys').set(auth(user));
    expect(list.body.passkeys[0].lastUsedAt).not.toBeNull();
  });

  it('AT-PASSKEY-09 a cloned authenticator (non-increasing signature counter) is rejected', async () => {
    const user = await registerUser();
    const { authenticator } = await addPasskey(user);
    expect((await signIn(authenticator)).status).toBe(200);

    const cloned = await signIn(authenticator, { reuseCounter: true });
    expect(cloned.status).toBe(401);
  });

  it('AT-PASSKEY-10 an assertion signed with the wrong key is rejected', async () => {
    const user = await registerUser();
    const { authenticator } = await addPasskey(user);
    const attackerKey = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey;

    expect((await signIn(authenticator, { signWith: attackerKey })).status).toBe(401);
  });

  it('AT-PASSKEY-11 an assertion for a phishing origin is rejected', async () => {
    const user = await registerUser();
    const { authenticator } = await addPasskey(user);
    expect((await signIn(authenticator, { origin: 'https://sailing-ai.evil.example' })).status).toBe(401);
  });

  it('AT-PASSKEY-12 an unknown passkey is rejected and sign-in challenges are single-use', async () => {
    const stranger = new SoftAuthenticator({ rpId: RP_ID, origin: ORIGIN });
    stranger.createCredential({ challenge: 'x', user: { id: 'nobody' } });
    expect((await signIn(stranger)).status).toBe(401);

    const user = await registerUser();
    const { authenticator } = await addPasskey(user);
    const start = await request(app).post('/api/auth/passkeys/login/options');
    const assertion = authenticator.getAssertion(start.body.options);
    await request(app).post('/api/auth/passkeys/login/verify').send({ challengeId: start.body.challengeId, response: assertion }).expect(200);
    await request(app).post('/api/auth/passkeys/login/verify').send({ challengeId: start.body.challengeId, response: assertion }).expect(400);
  });

  it('AT-PASSKEY-13 a passkey presenting another user\'s handle is rejected', async () => {
    const user = await registerUser();
    const { authenticator } = await addPasskey(user);
    expect((await signIn(authenticator, { userHandle: Buffer.from('someone-else').toString('base64url') })).status).toBe(401);
  });
});

describe('Feature: Manage passkeys', () => {
  it('AT-PASSKEY-14 passkeys can be renamed and removed only by their owner; removed passkeys stop working', async () => {
    const owner = await registerUser();
    const other = await registerUser();
    const { finish, authenticator } = await addPasskey(owner);
    const id = finish.body.passkey.id;

    await request(app).patch(`/api/auth/passkeys/${id}`).set(auth(other)).send({ name: 'Mine now' }).expect(404);
    await request(app).delete(`/api/auth/passkeys/${id}`).set(auth(other)).expect(404);

    const renamed = await request(app).patch(`/api/auth/passkeys/${id}`).set(auth(owner)).send({ name: 'Chart-table iPad' });
    expect(renamed.body.passkey.name).toBe('Chart-table iPad');

    await request(app).delete(`/api/auth/passkeys/${id}`).set(auth(owner)).expect(200);
    expect((await signIn(authenticator)).status).toBe(401);
  });
});

describe('Feature: Native app domain association', () => {
  const saved = { ...process.env };
  afterEach(() => {
    process.env = { ...saved };
  });

  it('AT-PASSKEY-15 association files are 404 until configured', async () => {
    delete process.env.APPLE_TEAM_ID;
    delete process.env.ANDROID_CERT_SHA256;
    await request(app).get('/.well-known/apple-app-site-association').expect(404);
    await request(app).get('/.well-known/assetlinks.json').expect(404);
  });

  it('AT-PASSKEY-16 association files list the iOS app and Android signing certificate', async () => {
    const fingerprint = Array.from({ length: 32 }, (_, i) => i.toString(16).padStart(2, '0').toUpperCase()).join(':');
    process.env.APPLE_TEAM_ID = 'ABCDE12345';
    process.env.ANDROID_CERT_SHA256 = fingerprint;

    const aasa = await request(app).get('/.well-known/apple-app-site-association');
    expect(aasa.body).toEqual({ webcredentials: { apps: ['ABCDE12345.com.sailing.lagoon440'] } });

    const links = await request(app).get('/.well-known/assetlinks.json');
    expect(links.body[0].relation).toContain('delegate_permission/common.get_login_creds');
    expect(links.body[0].target).toMatchObject({
      namespace: 'android_app',
      package_name: 'com.sailing.lagoon440',
      sha256_cert_fingerprints: [fingerprint],
    });
  });
});
