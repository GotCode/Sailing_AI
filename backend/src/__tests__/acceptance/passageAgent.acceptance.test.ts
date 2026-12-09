/**
 * Feature: v3.1 passage agent on the server.
 *  #9 NOAA GRIB filter (resolution, variables, passage days + 1) and a new GRIB every 24 h that
 *     re-evaluates the passage and tells the user to update the plan.
 * NOAA is replaced with a fake, so nothing leaves the machine.
 * (v3.1.2: the NWS storm and hurricane warnings, item #8, were removed.)
 */
import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { app, auth, clearTestDb, connectTestDb, disconnectTestDb, registerUser } from './testHarness';
import AgentPassage from '../../models/AgentPassage';
import { AgentDeps, evaluateForecastChange, forecastAtPoints, runAgentTick } from '../../services/passageAgent';
import { validateGfsRequest, windUrl } from '../../services/gfsGrib';
import { uniformWindGrib } from '../../../../__tests__/acceptance/gribEncoder';

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(disconnectTestDb);

const NOW = new Date('2026-12-08T06:00:00Z');
const H = 3600000;

const passage = (over: Record<string, unknown> = {}) => ({
  routeId: 'r1',
  name: 'Key West to Havana',
  points: [
    { latitude: 24.55, longitude: -81.8, eta: new Date(NOW.getTime() + 6 * H).toISOString(), plannedWindKts: 12, name: 'Key West' },
    { latitude: 24.0, longitude: -82.0, eta: new Date(NOW.getTime() + 12 * H).toISOString(), plannedWindKts: 12, name: 'Mid' },
  ],
  departure: NOW.toISOString(),
  eta: new Date(NOW.getTime() + 12 * H).toISOString(),
  area: { south: 20, north: 28, west: -86, east: -78 },
  gribHours: 48,
  variables: ['wind', 'gust'],
  resolution: '0p50',
  ...over,
});

function fakeDeps(opts: { windKts?: number; cycle?: string } = {}) {
  const pushes: string[] = [];
  let now = NOW;
  const deps: AgentDeps = {
    now: () => now,
    downloadGrib: async () => {
      const grid = { ni: 9, nj: 9, la1: 20, lo1: -86 + 360, di: 1, dj: 1, scan: 0x40 };
      const data = uniformWindGrib(
        [0, 6, 12, 18].map((h) => ({ hours: h, speedKts: opts.windKts ?? 12, fromDeg: 90 })),
        NOW,
        grid
      );
      return { data: Buffer.from(data), cycle: opts.cycle ?? '2026-12-08T00Z', steps: 4, waveSteps: 0, missingSteps: [] };
    },
    notify: async (_u, title, body) => {
      pushes.push(`${title}: ${body}`);
    },
  };
  return { deps, pushes, setNow: (d: Date) => (now = d) };
}

describe('Feature: passage agent (v3.1)', () => {
  it('AT-V31-AGENT-01 registering a passage needs sign-in and valid points', async () => {
    expect((await request(app).put('/api/agent/passage').send(passage())).status).toBe(401);
    const user = await registerUser();
    const bad = await request(app).put('/api/agent/passage').set(auth(user)).send(passage({ points: [{ latitude: 99, longitude: 0 }] }));
    expect(bad.status).toBe(400);
    const ok = await request(app).put('/api/agent/passage').set(auth(user)).send(passage());
    expect(ok.status).toBe(200);
    expect(ok.body).toMatchObject({ registered: true, routeId: 'r1' });
    expect(ok.body).not.toHaveProperty('alerts');
    const status = await request(app).get('/api/agent/status').set(auth(user));
    expect(status.body.registered).toBe(true);
  });

  it('AT-V313-AGENT-01 tracking starts at the departure time: no GRIB before it, the first at departure', async () => {
    const user = await registerUser();
    const departs = new Date(Date.now() + 30 * H);
    const pts = passage().points.map((p, i) => ({ ...p, eta: new Date(departs.getTime() + (i + 1) * 6 * H).toISOString() }));
    const res = await request(app)
      .put('/api/agent/passage')
      .set(auth(user))
      .send(passage({ departure: departs.toISOString(), eta: new Date(departs.getTime() + 12 * H).toISOString(), points: pts }));
    expect(res.status).toBe(200);
    expect(res.body.waitingForDeparture).toBe(true);
    expect(new Date(res.body.nextGribAt).getTime()).toBe(departs.getTime());
    const { deps, setNow } = fakeDeps();
    let fetched = 0;
    const counting: AgentDeps = { ...deps, downloadGrib: async (...a) => (fetched++, deps.downloadGrib(...a)) };
    setNow(new Date(departs.getTime() - H)); // an hour before departure: nothing yet
    await runAgentTick(counting);
    expect(fetched).toBe(0);
    setNow(new Date(departs.getTime() + 60000)); // the passage has started
    await runAgentTick(counting);
    expect(fetched).toBe(1);
    const agent = await AgentPassage.findOne({ userId: user.id });
    expect(agent!.lastGribCycle).toBeDefined();
    expect(agent!.nextGribAt!.getTime() - (departs.getTime() + 60000)).toBe(24 * H);
  });

  it('AT-V313-AGENT-02 a new departure time before tracking started moves the start; one already departed starts now', async () => {
    const user = await registerUser();
    const first = new Date(Date.now() + 30 * H);
    await request(app).put('/api/agent/passage').set(auth(user)).send(passage({ departure: first.toISOString() }));
    const later = new Date(Date.now() + 50 * H);
    const moved = await request(app).put('/api/agent/passage').set(auth(user)).send(passage({ departure: later.toISOString() }));
    expect(new Date(moved.body.nextGribAt).getTime()).toBe(later.getTime());
    const past = await request(app).put('/api/agent/passage').set(auth(user)).send(passage({ routeId: 'r2', departure: new Date(Date.now() - H).toISOString() }));
    expect(past.body.waitingForDeparture).toBe(false);
    expect(past.body.nextGribAt).toBeNull();
  });

  it('AT-V31-AGENT-04 a new GRIB that changes the wind tells the user to update the passage plan; 24 h later it runs again', async () => {
    const user = await registerUser();
    await request(app).put('/api/agent/passage').set(auth(user)).send(passage());
    const { deps, pushes } = fakeDeps({ windKts: 30 });
    await runAgentTick(deps);
    const agent = await AgentPassage.findOne({});
    expect(agent!.gribUpdate).toMatchObject({ significant: true, acknowledged: false, cycle: '2026-12-08T00Z' });
    expect(agent!.gribUpdate!.message).toContain('update the passage plan');
    expect(agent!.nextGribAt!.getTime() - NOW.getTime()).toBe(24 * H);
    expect(pushes.some((p) => p.startsWith('Update your passage plan'))).toBe(true);

    const status = await request(app).get('/api/agent/status').set(auth(user));
    expect(status.body.gribUpdate.significant).toBe(true);
    const ack = await request(app).post('/api/agent/grib-update/ack').set(auth(user));
    expect(ack.body.gribUpdate.acknowledged).toBe(true);
  });

  it('AT-V31-AGENT-05 an unchanged forecast is not reported as an update', async () => {
    const user = await registerUser();
    await request(app).put('/api/agent/passage').set(auth(user)).send(passage());
    const { deps, pushes } = fakeDeps({ windKts: 13 });
    await runAgentTick(deps);
    const agent = await AgentPassage.findOne({});
    expect(agent!.gribUpdate).toMatchObject({ significant: false, acknowledged: true });
    expect(pushes).toHaveLength(0);
  });

  it('AT-V31-AGENT-06 the forecast at each waypoint is read from the GRIB at its planned time', async () => {
    const grib = uniformWindGrib([{ hours: 6, speedKts: 20, fromDeg: 270 }], NOW, { ni: 9, nj: 9, la1: 20, lo1: 274, di: 1, dj: 1, scan: 0x40 });
    const f = forecastAtPoints(grib, [{ latitude: 24, longitude: -82, eta: new Date(NOW.getTime() + 6 * H), plannedWindKts: 10 }]);
    expect(f).toHaveLength(1);
    expect(f[0].windKts).toBeCloseTo(20, 0);
    expect(evaluateForecastChange(f).significant).toBe(true);
  });

  it('AT-V31-AGENT-07 the passage is no longer watched a day after its ETA; DELETE stops it', async () => {
    const user = await registerUser();
    await request(app).put('/api/agent/passage').set(auth(user)).send(passage());
    const { deps, setNow } = fakeDeps();
    setNow(new Date(NOW.getTime() + 40 * H));
    await runAgentTick(deps);
    expect((await AgentPassage.findOne({}))!.active).toBe(false);
    await request(app).put('/api/agent/passage').set(auth(user)).send(passage());
    const del = await request(app).delete('/api/agent/passage').set(auth(user));
    expect(del.body.registered).toBe(false);
  });

  it('AT-V31-GRIB-01 the GRIB endpoint takes the NOAA filter resolution and variables, up to 384 h', () => {
    const req = validateGfsRequest({ south: '20', north: '28', west: '-86', east: '-78', hours: '300', res: '0p25', vars: 'gust,pressure' });
    expect(typeof req).toBe('object');
    expect((req as any).variables).toEqual(['wind', 'gust', 'pressure']);
    const url = windUrl(new Date('2026-12-08T00:00:00Z'), 300, req as any);
    expect(url).toContain('filter_gfs_0p25.pl');
    expect(url).toContain('var_UGRD=on');
    expect(url).toContain('var_PRMSL=on');
    expect(validateGfsRequest({ south: '20', north: '28', west: '-86', east: '-78', hours: '300' })).toMatch(/hours must be 0-168/);
    expect(validateGfsRequest({ south: '20', north: '28', west: '-86', east: '-78', res: '2p00' })).toMatch(/res must be/);
    expect(validateGfsRequest({ south: '20', north: '28', west: '-86', east: '-78', vars: 'snow' })).toMatch(/Unknown GRIB variable/);
  });

});
