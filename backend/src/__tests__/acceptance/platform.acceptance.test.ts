/**
 * Feature: Azure-hosted API platform behaviour (health probe, error handling, security headers).
 */
import request from 'supertest';
import { app, connectTestDb, disconnectTestDb } from './testHarness';

beforeAll(connectTestDb);
afterAll(disconnectTestDb);

describe('Feature: API platform', () => {
  it('AT-PLAT-01 health probe reports healthy when the database is connected', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'healthy', database: { connected: true } });
  });

  it('AT-PLAT-02 unknown API paths return JSON 404', async () => {
    const res = await request(app).get('/api/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: 'Not found: GET /api/does-not-exist' });
  });

  it('AT-PLAT-03 malformed JSON bodies return 400, not 500', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email": "broken"');
    expect(res.status).toBe(400);
  });

  it('AT-PLAT-04 the server does not advertise its framework', async () => {
    const res = await request(app).get('/api/health');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
