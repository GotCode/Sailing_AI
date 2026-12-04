import request from 'supertest';
import type { Express } from 'express';
import { parseTrustProxy, stripPort } from '../config/trustProxy';

/**
 * Loads a fresh copy of the app (and so fresh in-memory rate-limit stores)
 * with the given TRUST_PROXY value.
 */
function loadApp(trustProxy: string | undefined): Express {
  const previous = process.env.TRUST_PROXY;
  if (trustProxy === undefined) {
    delete process.env.TRUST_PROXY;
  } else {
    process.env.TRUST_PROXY = trustProxy;
  }
  let app!: Express;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    app = require('../server').default;
  });
  if (previous === undefined) {
    delete process.env.TRUST_PROXY;
  } else {
    process.env.TRUST_PROXY = previous;
  }
  return app;
}

// An invalid email fails validation with 400 before any database access, but
// still counts against the limiter (which runs first), so no MongoDB is needed.
const badLogin = { email: 'not-an-email', password: 'x' };
const LOGIN_LIMIT = 5;

async function login(app: Express, forwardedFor?: string) {
  const req = request(app).post('/api/auth/login').send(badLogin);
  return forwardedFor ? req.set('X-Forwarded-For', forwardedFor) : req;
}

describe('login rate limiting per client', () => {
  let errorSpy: jest.SpyInstance;
  const previousEnable = process.env.ENABLE_RATE_LIMIT_IN_TESTS;

  // Rate limits are skipped under NODE_ENV=test so the acceptance suites can sign
  // in many times; this suite tests the limits themselves, so it turns them on.
  beforeAll(() => {
    process.env.ENABLE_RATE_LIMIT_IN_TESTS = 'true';
  });

  afterAll(() => {
    if (previousEnable === undefined) delete process.env.ENABLE_RATE_LIMIT_IN_TESTS;
    else process.env.ENABLE_RATE_LIMIT_IN_TESTS = previousEnable;
  });

  beforeEach(() => {
    // express-rate-limit logs validation warnings via console.error in the
    // "trust proxy off" case; keep test output clean.
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('gives different X-Forwarded-For clients separate limits when TRUST_PROXY=1', async () => {
    const app = loadApp('1');

    for (let i = 0; i < LOGIN_LIMIT; i++) {
      const res = await login(app, '203.0.113.10');
      expect(res.status).toBe(400);
    }
    const blocked = await login(app, '203.0.113.10');
    expect(blocked.status).toBe(429);

    // A different client is unaffected by the first client's lockout.
    const other = await login(app, '198.51.100.20');
    expect(other.status).toBe(400);
    expect(other.headers['ratelimit-remaining']).toBe(String(LOGIN_LIMIT - 1));
  });

  it('uses only the right-most hop, so a client cannot spoof its address', async () => {
    const app = loadApp('1');

    // The App Service front end appends the real client address; anything to
    // its left was supplied by the client and must be ignored.
    for (let i = 0; i < LOGIN_LIMIT; i++) {
      await login(app, `10.0.0.${i}, 203.0.113.10`);
    }
    const blocked = await login(app, '10.0.0.99, 203.0.113.10');
    expect(blocked.status).toBe(429);
  });

  it('ignores the source port Azure may append to the client address', async () => {
    const app = loadApp('1');

    for (let i = 0; i < LOGIN_LIMIT; i++) {
      await login(app, `203.0.113.10:${50000 + i}`);
    }
    const blocked = await login(app, '203.0.113.10:60000');
    expect(blocked.status).toBe(429);
  });

  it('ignores X-Forwarded-For when trust proxy is off (local default)', async () => {
    const app = loadApp(undefined);

    for (let i = 0; i < LOGIN_LIMIT; i++) {
      await login(app, `203.0.113.${i}`);
    }
    // All requests come from the same socket, so they share one bucket.
    const blocked = await login(app, '198.51.100.20');
    expect(blocked.status).toBe(429);
  });
});

describe('parseTrustProxy', () => {
  it.each([
    [undefined, false],
    ['', false],
    ['false', false],
    ['0', false],
    ['1', 1],
    [' 2 ', 2],
    ['loopback', ['loopback']],
    ['10.0.0.0/8, 172.16.0.1', ['10.0.0.0/8', '172.16.0.1']],
  ])('parses %p as %p', (input, expected) => {
    expect(parseTrustProxy(input)).toEqual(expected);
  });

  it.each(['true', 'TRUE', '11'])('rejects %p', (input) => {
    expect(() => parseTrustProxy(input)).toThrow();
  });
});

describe('stripPort', () => {
  it.each([
    ['203.0.113.10:54321', '203.0.113.10'],
    ['203.0.113.10', '203.0.113.10'],
    ['[2001:db8::1]:443', '2001:db8::1'],
    ['2001:db8::1', '2001:db8::1'],
    ['::ffff:127.0.0.1', '::ffff:127.0.0.1'],
  ])('maps %p to %p', (input, expected) => {
    expect(stripPort(input)).toBe(expected);
  });
});
