/**
 * Feature: Reset a forgotten password from an emailed link or code, then sign in straight away.
 * The backend is replaced by a fetch stub, so these tests check what the app sends, how it reads
 * links and codes, and how it handles the server's answers.
 */
import {
  normalizeResetCode,
  parseResetToken,
  requestPasswordReset,
  resetPassword,
  verifyResetToken,
} from '../../src/services/passwordReset';
import { validateNewPassword } from '../../src/utils/passwordPolicy';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_abcde'; // 43 base64url characters

type Call = { url: string; method: string; body?: any };

function stubFetch(status: number, body: unknown) {
  const calls: Call[] = [];
  const fetchImpl = jest.fn(async (url: string, init: any = {}) => {
    calls.push({ url, method: init.method, body: init.body ? JSON.parse(init.body) : undefined });
    return { ok: status < 400, status, json: async () => body };
  });
  return { fetchImpl, calls };
}

describe('Feature: Reading a reset link or code', () => {
  it('AT-PWRESET-01 the token is read from the web link the email contains', () => {
    expect(TOKEN).toHaveLength(43);
    expect(parseResetToken(`https://sailing.example.com/?reset=${TOKEN}`)).toBe(TOKEN);
    expect(parseResetToken(`http://localhost:8081/?utm=x&reset=${TOKEN}#top`)).toBe(TOKEN);
    expect(parseResetToken(`sailingai://reset?reset=${TOKEN}`)).toBe(TOKEN);
  });

  it('AT-PWRESET-02 links without a well-formed token are ignored', () => {
    expect(parseResetToken('https://sailing.example.com/')).toBeNull();
    expect(parseResetToken(null)).toBeNull();
    expect(parseResetToken('https://sailing.example.com/?reset=short')).toBeNull();
    expect(parseResetToken(`https://sailing.example.com/?reset=${TOKEN}x`)).toBeNull();
    expect(parseResetToken('https://sailing.example.com/?reset=%E0%A4%A')).toBeNull(); // bad escape
  });

  it('AT-PWRESET-03 a pasted code is cleaned up: spaces, line breaks or the whole link', () => {
    expect(normalizeResetCode(`  ${TOKEN}\n`)).toBe(TOKEN);
    expect(normalizeResetCode(`${TOKEN.slice(0, 20)} ${TOKEN.slice(20)}`)).toBe(TOKEN);
    expect(normalizeResetCode(`https://sailing.example.com/?reset=${TOKEN}`)).toBe(TOKEN);
    expect(normalizeResetCode('not a code')).toBeNull();
    expect(normalizeResetCode('')).toBeNull();
  });
});

describe('Feature: Asking for a reset and setting a new password', () => {
  it('AT-PWRESET-04 asking for a link posts the trimmed email and returns the server message', async () => {
    const { fetchImpl, calls } = stubFetch(200, { message: 'If an account exists, a reset link is on its way.' });
    const message = await requestPasswordReset('  sailor@example.com ', fetchImpl);
    expect(message).toMatch(/reset link is on its way/);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toMatch(/\/api\/auth\/password\/forgot$/);
    expect(calls[0].method).toBe('POST');
    expect(calls[0].body).toEqual({ email: 'sailor@example.com' });
  });

  it('AT-PWRESET-05 the server error is shown as is (e.g. no email service configured)', async () => {
    const { fetchImpl } = stubFetch(503, { error: 'Password reset is unavailable: no email service is set up.' });
    await expect(requestPasswordReset('sailor@example.com', fetchImpl)).rejects.toThrow(/no email service/);
  });

  it('AT-PWRESET-06 offline: a clear message instead of a crash', async () => {
    const fetchImpl = jest.fn(async () => {
      throw new TypeError('Network request failed');
    });
    await expect(requestPasswordReset('sailor@example.com', fetchImpl)).rejects.toThrow(/internet connection/);
    await expect(verifyResetToken(TOKEN, fetchImpl)).rejects.toThrow(/internet connection/);
  });

  it('AT-PWRESET-07 a link is checked before the user types a new password', async () => {
    const ok = stubFetch(200, { valid: true, expiresAt: new Date().toISOString() });
    expect(await verifyResetToken(TOKEN, ok.fetchImpl)).toBe(true);
    expect(ok.calls[0].url).toMatch(/\/api\/auth\/password\/reset\/verify$/);
    expect(ok.calls[0].body).toEqual({ token: TOKEN });

    const expired = stubFetch(400, { valid: false, error: 'This reset link or code is invalid or has expired.' });
    expect(await verifyResetToken(TOKEN, expired.fetchImpl)).toBe(false);
  });

  it('AT-PWRESET-08 resetting returns a session for immediate sign-in, with the passkey count', async () => {
    const session = { token: 'jwt-token', user: { id: 'u1', email: 'sailor@example.com', name: 'Sailor' }, passkeyCount: 2 };
    const { fetchImpl, calls } = stubFetch(200, session);
    const result = await resetPassword(TOKEN, 'New-harbour-pass-2026', fetchImpl);
    expect(result).toEqual(session);
    expect(calls[0].url).toMatch(/\/api\/auth\/password\/reset$/);
    expect(calls[0].body).toEqual({ token: TOKEN, password: 'New-harbour-pass-2026' });
  });

  it('AT-PWRESET-09 a used or expired link is reported with the server message', async () => {
    const { fetchImpl } = stubFetch(400, { error: 'This reset link or code is invalid or has expired. Please ask for a new one.' });
    await expect(resetPassword(TOKEN, 'New-harbour-pass-2026', fetchImpl)).rejects.toThrow(/ask for a new one/);
  });

  it('AT-PWRESET-10 new passwords follow the same rules as registration', () => {
    expect(validateNewPassword('Abcdefgh1!x')).toMatch(/at least 12/);
    expect(validateNewPassword('é'.repeat(37))).toMatch(/too long/);
    expect(validateNewPassword('New-harbour-pass-2026')).toBeNull();
  });
});
