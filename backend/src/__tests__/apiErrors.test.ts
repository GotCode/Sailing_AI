import request from 'supertest';
import type { Express } from 'express';

// The User model is mocked so these tests need no MongoDB.
const mockFindOne = jest.fn();
const mockSave = jest.fn();
jest.mock('../models/User', () => {
  const MockUser: any = jest.fn().mockImplementation((fields: Record<string, unknown>) => ({
    ...fields,
    _id: { toString: () => 'user-id-1' },
    save: mockSave,
  }));
  MockUser.findOne = (...args: unknown[]) => mockFindOne(...args);
  return { __esModule: true, default: MockUser };
});

/** A fresh app per test, so the in-memory rate limiters start empty. */
function loadApp(): Express {
  let app!: Express;
  jest.isolateModules(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    app = require('../server').default;
  });
  return app;
}

const newUser = { name: 'Sailor', email: 'sailor@example.com', password: 'secret123-sail' };

describe('API errors the app can show', () => {
  let errorSpy: jest.SpyInstance;

  beforeEach(() => {
    mockFindOne.mockReset().mockResolvedValue(null);
    mockSave.mockReset().mockResolvedValue(undefined);
    errorSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  afterEach(() => {
    errorSpy.mockRestore();
  });

  it('returns a readable error message for invalid registration input', async () => {
    const res = await request(loadApp())
      .post('/api/auth/register')
      .send({ name: 'Sailor', email: 'not-an-email', password: '123' });

    expect(res.status).toBe(400);
    expect(res.body.error).toContain('Please enter a valid email address.');
    expect(res.body.error).toContain('Password must be at least 12 characters long.');
    expect(Array.isArray(res.body.errors)).toBe(true);
  });

  it('answers a malformed JSON body with a 400 JSON error', async () => {
    const res = await request(loadApp())
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": ');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Invalid request body: not valid JSON' });
  });

  it('answers an unknown API path with a 404 JSON error', async () => {
    const res = await request(loadApp()).get('/api/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.error).toContain('Not found');
  });

  it('registers a user and returns a token', async () => {
    const res = await request(loadApp()).post('/api/auth/register').send(newUser);

    expect(res.status).toBe(201);
    expect(typeof res.body.token).toBe('string');
    expect(mockSave).toHaveBeenCalledTimes(1);
  });

  it('does not save the user when no token can be issued', async () => {
    const secret = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;
    try {
      const res = await request(loadApp()).post('/api/auth/register').send(newUser);

      expect(res.status).toBe(500);
      expect(res.body.error).toContain('Registration failed');
      expect(mockSave).not.toHaveBeenCalled();
    } finally {
      process.env.JWT_SECRET = secret;
    }
  });

  it('reports a duplicate email from a racing registration as already registered', async () => {
    mockSave.mockRejectedValue(Object.assign(new Error('E11000 duplicate key'), { code: 11000 }));

    const res = await request(loadApp()).post('/api/auth/register').send(newUser);

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: 'Email already registered' });
  });
});
