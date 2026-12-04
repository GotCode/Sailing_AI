/**
 * Feature: Account security in the app - 12-character password minimum and passkey sign-in.
 * The OS passkey sheet is replaced by a fake client and the backend by a fetch stub, so these
 * tests check what the app sends and how it handles the server's answers.
 */
import { MIN_PASSWORD_LENGTH, validateNewPassword } from '../../src/utils/passwordPolicy';
import { deletePasskey, listPasskeys, registerPasskey, signInWithPasskey } from '../../src/services/passkeyApi';
import type { PasskeyClient } from '../../src/services/passkeyTypes';

describe('Feature: Password policy', () => {
  it('AT-SEC-01 new passwords need at least 12 characters', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(12);
    expect(validateNewPassword('Abcdefgh1!x')).toMatch(/at least 12 characters/);
    expect(validateNewPassword('Abcdefgh1!xy')).toBeNull();
  });

  it('AT-SEC-02 length counts characters, not bytes, and the 72-byte bcrypt limit is enforced', () => {
    expect(validateNewPassword('ééééééééééé')).not.toBeNull(); // 11 chars (22 bytes)
    expect(validateNewPassword('éééééééééééé')).toBeNull(); // 12 chars
    expect(validateNewPassword('é'.repeat(37))).toMatch(/too long/); // 74 bytes
  });
});

// ---- passkey flow -------------------------------------------------------------------------
type Call = { url: string; method: string; headers: Record<string, string>; body?: any };

function stubFetch(responses: Record<string, { status?: number; body: unknown }>) {
  const calls: Call[] = [];
  (global as any).fetch = jest.fn(async (url: string, init: any = {}) => {
    const method = init.method || 'GET';
    calls.push({ url, method, headers: init.headers || {}, body: init.body ? JSON.parse(init.body) : undefined });
    const key = `${method} ${url.replace(/^.*\/api/, '')}`;
    const r = responses[key];
    if (!r) throw new Error(`Unexpected request ${key}`);
    return {
      ok: (r.status ?? 200) < 400,
      status: r.status ?? 200,
      json: async () => r.body,
    };
  });
  return calls;
}

const fakeClient = (): PasskeyClient & { created: any[]; got: any[] } => {
  const created: any[] = [];
  const got: any[] = [];
  return {
    created,
    got,
    isPasskeySupported: async () => true,
    createPasskey: async (options) => {
      created.push(options);
      return {
        id: 'cred-1',
        rawId: 'cred-1',
        type: 'public-key',
        clientExtensionResults: {},
        response: { clientDataJSON: 'cdj', attestationObject: 'ao', transports: ['internal'] },
      };
    },
    getPasskey: async (options) => {
      got.push(options);
      return {
        id: 'cred-1',
        rawId: 'cred-1',
        type: 'public-key',
        clientExtensionResults: {},
        response: { clientDataJSON: 'cdj', authenticatorData: 'ad', signature: 'sig', userHandle: 'uh' },
      };
    },
  };
};

describe('Feature: Passkeys in the app', () => {
  it('AT-SEC-03 adding a passkey passes the server options to the OS and returns the result with the same challenge', async () => {
    const options = { challenge: 'c1', rp: { id: 'localhost', name: 'Sailing AI' } };
    const calls = stubFetch({
      'POST /auth/passkeys/register/options': { body: { challengeId: 'ch-1', options } },
      'POST /auth/passkeys/register/verify': { status: 201, body: { passkey: { id: 'p1', name: 'My iPhone' } } },
    });
    const client = fakeClient();

    const passkey = await registerPasskey('jwt-123', 'My iPhone', client);

    expect(passkey.name).toBe('My iPhone');
    expect(client.created).toEqual([options]);
    expect(calls.every((c) => c.headers.Authorization === 'Bearer jwt-123')).toBe(true);
    expect(calls[1].body).toMatchObject({ challengeId: 'ch-1', name: 'My iPhone', response: { id: 'cred-1' } });
  });

  it('AT-SEC-04 passkey sign-in needs no email or password and returns the session', async () => {
    const calls = stubFetch({
      'POST /auth/passkeys/login/options': { body: { challengeId: 'ch-2', options: { challenge: 'c2', rpId: 'localhost' } } },
      'POST /auth/passkeys/login/verify': {
        body: { token: 'jwt-new', user: { id: 'u1', email: 'skipper@example.com', name: 'Skipper' } },
      },
    });
    const client = fakeClient();

    const session = await signInWithPasskey(client);

    expect(session.token).toBe('jwt-new');
    expect(client.got).toEqual([{ challenge: 'c2', rpId: 'localhost' }]);
    expect(calls[0].body).toBeUndefined(); // nothing identifying is sent to start sign-in
    expect(calls.some((c) => c.headers.Authorization)).toBe(false);
    expect(calls[1].body).toMatchObject({ challengeId: 'ch-2', response: { id: 'cred-1' } });
  });

  it('AT-SEC-05 a rejected passkey surfaces the server message', async () => {
    stubFetch({
      'POST /auth/passkeys/login/options': { body: { challengeId: 'ch-3', options: { challenge: 'c3' } } },
      'POST /auth/passkeys/login/verify': { status: 401, body: { error: 'Passkey sign-in failed' } },
    });
    await expect(signInWithPasskey(fakeClient())).rejects.toThrow('Passkey sign-in failed');
  });

  it('AT-SEC-06 if the user cancels the OS prompt nothing is sent to the server', async () => {
    const calls = stubFetch({
      'POST /auth/passkeys/login/options': { body: { challengeId: 'ch-4', options: { challenge: 'c4' } } },
    });
    const client = fakeClient();
    client.getPasskey = async () => {
      const e = new Error('The operation was cancelled');
      e.name = 'NotAllowedError';
      throw e;
    };
    await expect(signInWithPasskey(client)).rejects.toThrow(/cancelled/);
    expect(calls).toHaveLength(1);
  });

  it('AT-SEC-07 passkeys can be listed and removed', async () => {
    const calls = stubFetch({
      'GET /auth/passkeys': { body: { passkeys: [{ id: 'p1', name: 'iPad' }] } },
      'DELETE /auth/passkeys/p1': { body: { success: true } },
    });
    expect((await listPasskeys('jwt')).map((p) => p.name)).toEqual(['iPad']);
    await deletePasskey('jwt', 'p1');
    expect(calls.map((c) => c.method)).toEqual(['GET', 'DELETE']);
  });
});
