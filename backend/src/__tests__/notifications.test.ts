import request from 'supertest';
import app from '../server';
import { generateToken } from '../middleware/auth';
import { NOTIFICATION_LIMIT } from '../routes/notifications';
import { tryConsumeMessage, resetMessageBudget, MESSAGE_LIMIT_PER_HOUR } from '../utils/messageBudget';

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';

// An invalid alert is rejected with 400 before any database access, but the
// per-user limiter (which runs first) still counts it, so no MongoDB is needed.
const invalidAlert = { alert: { type: 'high_wind' } };

function postAlert(token?: string) {
  const req = request(app).post('/api/notifications/weather-alert').send(invalidAlert);
  return token ? req.set('Authorization', `Bearer ${token}`) : req;
}

describe('notification routes', () => {
  it('require authentication', async () => {
    const res = await postAlert();
    expect(res.status).toBe(401);
  });

  it('reject a weather alert without type, message and severity', async () => {
    const res = await postAlert(generateToken('validation-user'));
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid alert/);
  });

  it('rate-limit per user, not per IP', async () => {
    const userA = generateToken('user-a');
    const userB = generateToken('user-b');

    for (let i = 0; i < NOTIFICATION_LIMIT; i++) {
      const res = await postAlert(userA);
      expect(res.status).toBe(400);
    }
    const blocked = await postAlert(userA);
    expect(blocked.status).toBe(429);

    // Same IP, different user: unaffected
    const other = await postAlert(userB);
    expect(other.status).toBe(400);
  });
});

describe('WhatsApp message budget', () => {
  beforeEach(() => resetMessageBudget());

  it('allows a limited number of WhatsApp messages per user per hour', () => {
    const now = Date.now();
    for (let i = 0; i < MESSAGE_LIMIT_PER_HOUR; i++) {
      expect(tryConsumeMessage('u1', now + i)).toBe(true);
    }
    expect(tryConsumeMessage('u1', now + MESSAGE_LIMIT_PER_HOUR)).toBe(false);
    expect(tryConsumeMessage('u2', now)).toBe(true);
  });

  it('frees budget after the hour has passed', () => {
    const now = Date.now();
    for (let i = 0; i < MESSAGE_LIMIT_PER_HOUR; i++) tryConsumeMessage('u1', now);
    expect(tryConsumeMessage('u1', now + 60 * 60 * 1000)).toBe(true);
  });
});
