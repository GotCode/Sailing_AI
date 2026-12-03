import request from 'supertest';
import app from '../server';
import { generateToken } from '../middleware/auth';
import User from '../models/User';
import WeatherMonitor from '../models/WeatherMonitor';

jest.mock('../models/User', () => ({ __esModule: true, default: { findById: jest.fn(), updateOne: jest.fn() } }));
jest.mock('../models/WeatherMonitor', () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findOneAndUpdate: jest.fn(), updateMany: jest.fn(), create: jest.fn() },
}));

const mockedUser = User as unknown as { findById: jest.Mock };
const mockedMonitor = WeatherMonitor as unknown as Record<'findOne' | 'findOneAndUpdate' | 'updateMany' | 'create', jest.Mock>;

const token = generateToken('64b7f0000000000000000001');
const auth = { Authorization: `Bearer ${token}` };

const route = {
  id: 'route-1',
  name: 'Bermuda to Nassau',
  waypoints: [
    { id: 'w1', name: 'Bermuda', latitude: 32.3, longitude: -64.8, order: 0 },
    { id: 'w2', name: 'Nassau', coordinates: { latitude: 25.06, longitude: -77.345 }, order: 1 },
  ],
};
const position = { latitude: 32.3, longitude: -64.8, sogKnots: 6.5 };

function user(overrides: Record<string, unknown> = {}) {
  return {
    _id: '64b7f0000000000000000001',
    notificationPreferences: { push: true, sms: false, email: false },
    pushTokens: ['ExponentPushToken[abc]'],
    weatherMonitoringConfig: { checkInIntervalMinutes: 20 },
    ...overrides,
  };
}

const originalKey = process.env.WINDY_API_KEY;
beforeEach(() => {
  jest.resetAllMocks();
  process.env.WINDY_API_KEY = 'test-windy-key-0123456789';
});
afterAll(() => {
  process.env.WINDY_API_KEY = originalKey;
});

describe('/api/monitor', () => {
  it('requires authentication', async () => {
    const res = await request(app).post('/api/monitor/start').send({ route, position });
    expect(res.status).toBe(401);
  });

  it('refuses to start when the server has no forecast key, rather than monitoring nothing', async () => {
    delete process.env.WINDY_API_KEY;
    const res = await request(app).post('/api/monitor/start').set(auth).send({ route, position });
    expect(res.status).toBe(503);
    expect(mockedMonitor.create).not.toHaveBeenCalled();
  });

  it.each([
    [{ route, position: { latitude: 95, longitude: 0 } }, /position/],
    [{ route, position: { ...position, sogKnots: -1 } }, /sogKnots/],
    [{ route: { name: 'x', waypoints: [] }, position }, /non-empty/],
    [{ route: { name: 'x', waypoints: [{ name: 'bad', latitude: 'a' }] }, position }, /invalid coordinates/],
  ])('rejects invalid input %#', async (body, message) => {
    const res = await request(app).post('/api/monitor/start').set(auth).send(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
  });

  it('starts a passage: replaces any running one and schedules an immediate check', async () => {
    mockedUser.findById.mockResolvedValue(user());
    mockedMonitor.updateMany.mockResolvedValue({});
    mockedMonitor.create.mockImplementation(async (doc: Record<string, unknown>) => ({ _id: 'm1', alerts: [], ...doc }));

    const res = await request(app).post('/api/monitor/start').set(auth).send({ route, position });

    expect(res.status).toBe(201);
    expect(mockedMonitor.updateMany).toHaveBeenCalledWith(
      { userId: '64b7f0000000000000000001', status: 'active' },
      expect.objectContaining({ $set: expect.objectContaining({ status: 'stopped' }) })
    );
    const created = mockedMonitor.create.mock.calls[0][0];
    expect(created.nextCheckAt.getTime()).toBeLessThanOrEqual(Date.now());
    // The boat is at the first waypoint, so it counts as reached.
    expect(created.waypoints.map((w: { arrived: boolean }) => w.arrived)).toEqual([true, false]);
    // Contact deadline = 3 x the profile's 20 minute check-in interval.
    expect(created.contactDeadlineAt.getTime() - created.lastCheckInAt.getTime()).toBe(60 * 60000);
    expect(res.body.monitor.checkInIntervalMinutes).toBe(20);
    expect(res.body.monitor.summary.destinationName).toBe('Nassau');
    expect(res.body.warnings).toEqual([]);
  });

  it('makes waypoint ids safe to use in stored alert keys', async () => {
    mockedUser.findById.mockResolvedValue(user());
    mockedMonitor.updateMany.mockResolvedValue({});
    mockedMonitor.create.mockImplementation(async (doc: Record<string, unknown>) => ({ _id: 'm1', alerts: [], ...doc }));
    const odd = { ...route, waypoints: [{ ...route.waypoints[0], id: 'wpt.1.5' }, { ...route.waypoints[1], id: '$x' }] };
    await request(app).post('/api/monitor/start').set(auth).send({ route: odd, position });
    const ids = mockedMonitor.create.mock.calls[0][0].waypoints.map((w: { id: string }) => w.id);
    expect(ids).toEqual(['wpt_1_5', '_x']);
  });

  it('warns when no device can receive push notifications', async () => {
    mockedUser.findById.mockResolvedValue(user({ pushTokens: [] }));
    mockedMonitor.updateMany.mockResolvedValue({});
    mockedMonitor.create.mockImplementation(async (doc: Record<string, unknown>) => ({ _id: 'm1', alerts: [], ...doc }));
    const res = await request(app).post('/api/monitor/start').set(auth).send({ route, position });
    expect(res.body.warnings[0]).toMatch(/No device is registered/);
  });

  it('records a check-in and clears a lost-contact warning', async () => {
    const now = Date.now();
    const existing = {
      _id: 'm1',
      waypoints: [
        { id: 'w1', name: 'Bermuda', latitude: 32.3, longitude: -64.8, order: 0, arrived: true },
        { id: 'w2', name: 'Nassau', latitude: 25.06, longitude: -77.345, order: 1, arrived: false },
      ],
      position: { latitude: 32.3, longitude: -64.8, recordedAt: new Date(now - 3600000) },
    };
    mockedUser.findById.mockResolvedValue(user());
    mockedMonitor.findOne.mockReturnValue({ sort: jest.fn().mockResolvedValue(existing) });
    mockedMonitor.findOneAndUpdate.mockImplementation(async (_f: unknown, update: { $set: object }) => ({
      ...existing,
      ...update.$set,
      status: 'active',
      alerts: [],
    }));

    const res = await request(app)
      .post('/api/monitor/check-in')
      .set(auth)
      .send({ position: { latitude: 32.2, longitude: -64.9 } });

    expect(res.status).toBe(200);
    const [, update] = mockedMonitor.findOneAndUpdate.mock.calls[0];
    expect(update.$unset).toEqual({ contactLostNotifiedAt: '' });
    expect(update.$set.derivedSpeedKnots).toBeGreaterThan(0);
    expect(update.$set.contactDeadlineAt.getTime() - update.$set.lastCheckInAt.getTime()).toBe(60 * 60000);
    expect(res.body.monitor.summary.speedSource).toBe('derived');
  });

  it('returns 404 on check-in when nothing is being monitored', async () => {
    mockedUser.findById.mockResolvedValue(user());
    mockedMonitor.findOne.mockReturnValue({ sort: jest.fn().mockResolvedValue(null) });
    const res = await request(app).post('/api/monitor/check-in').set(auth).send({ position });
    expect(res.status).toBe(404);
  });

  it('limits manual checks to one every 5 minutes', async () => {
    mockedUser.findById.mockResolvedValue(user());
    mockedMonitor.findOne.mockReturnValue({
      sort: jest.fn().mockResolvedValue({ _id: 'm1', lastCheckAt: new Date(Date.now() - 60000) }),
    });
    const res = await request(app).post('/api/monitor/check-now').set(auth).send();
    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toBeDefined();
  });
});

describe('PUT /api/auth/profile weather monitoring settings', () => {
  it('rejects invalid settings without saving', async () => {
    const save = jest.fn();
    mockedUser.findById.mockResolvedValue({ ...user(), save });
    const res = await request(app)
      .put('/api/auth/profile')
      .set(auth)
      .send({ weatherMonitoringConfig: { checkInIntervalMinutes: 2 } });
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual(['checkInIntervalMinutes must be between 5 and 360']);
    expect(save).not.toHaveBeenCalled();
  });

  it('saves a partial update merged with existing settings', async () => {
    const doc: Record<string, unknown> = { ...user(), save: jest.fn() };
    mockedUser.findById.mockResolvedValue(doc);
    mockedMonitor.updateMany.mockResolvedValue({});
    const res = await request(app)
      .put('/api/auth/profile')
      .set(auth)
      .send({ weatherMonitoringConfig: { intervalHours: 3 } });
    expect(res.status).toBe(200);
    expect(res.body.user.weatherMonitoringConfig).toMatchObject({ intervalHours: 3, checkInIntervalMinutes: 20 });
    expect(doc.save).toHaveBeenCalled();
    // The running passage picks up the shorter interval.
    expect(mockedMonitor.updateMany).toHaveBeenCalled();
  });
});
