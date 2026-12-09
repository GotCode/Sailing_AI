/**
 * Feature: v3.1 passage agent on the server.
 *  #8 NWS storm and hurricane warnings for the route, checked every N hours (default 12) and every
 *     hour while a hurricane warning is active.
 *  #9 NOAA GRIB filter (resolution, variables, passage days + 1) and a new GRIB every 24 h that
 *     re-evaluates the passage and tells the user to update the plan.
 * NWS and NOAA are replaced with fakes, so nothing leaves the machine.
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
  stormCheckHours: 12,
  ...over,
});

const feature = (event: string, severity = /Statement|Advisory/.test(event) ? 'Minor' : 'Severe') => ({
  id: `urn:${event}`,
  properties: { id: `urn:${event}`, event, severity, headline: `${event} for the Florida Keys`, areaDesc: 'Florida Keys' },
});

function fakeDeps(opts: { events?: string[]; windKts?: number; cycle?: string } = {}) {
  const pushes: string[] = [];
  let now = NOW;
  const deps: AgentDeps = {
    now: () => now,
    fetchJson: async () => ({ ok: true, status: 200, json: async () => ({ features: (opts.events ?? []).map((e) => feature(e)) }) }),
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
    expect(ok.body).toMatchObject({ registered: true, routeId: 'r1', stormCheckHours: 12 });
    const status = await request(app).get('/api/agent/status').set(auth(user));
    expect(status.body.registered).toBe(true);
  });

  it('AT-V31-AGENT-02 storm warnings are filtered, pushed once, and the check runs every 12 h', async () => {
    const user = await registerUser();
    await request(app).put('/api/agent/passage').set(auth(user)).send(passage({ variables: ['wind'] }));
    const { deps, pushes } = fakeDeps({ events: ['Gale Warning', 'Beach Hazards Statement'] });
    await runAgentTick(deps);
    const agent = await AgentPassage.findOne({});
    expect(agent!.alerts.map((a) => a.event)).toEqual(['Gale Warning']);
    expect(agent!.hurricaneMode).toBe(false);
    expect(agent!.nextStormCheckAt!.getTime() - NOW.getTime()).toBe(12 * H);
    expect(pushes.filter((p) => p.includes('Gale Warning'))).toHaveLength(1);
    // The same warning on the next check is not pushed again
    agent!.nextStormCheckAt = NOW;
    await agent!.save();
    await runAgentTick(deps);
    expect(pushes.filter((p) => p.includes('Gale Warning'))).toHaveLength(1);
  });

  it('AT-V31-AGENT-03 with a hurricane warning for the region the check runs every hour', async () => {
    const user = await registerUser();
    await request(app).put('/api/agent/passage').set(auth(user)).send(passage());
    const { deps, pushes } = fakeDeps({ events: ['Hurricane Warning'] });
    await runAgentTick(deps);
    const agent = await AgentPassage.findOne({});
    expect(agent!.hurricaneMode).toBe(true);
    expect(agent!.nextStormCheckAt!.getTime() - NOW.getTime()).toBe(1 * H);
    expect(pushes[0]).toContain('Hurricane Warning');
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
    await request(app).put('/api/agent/passage').set(auth(user)).send(passage({ stormAlerts: false }));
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

  it('AT-V31-SHARED-01 the server uses the same NWS, NOAA filter and GRIB code as the app', () => {
    for (const f of ['nwsAlerts.ts', 'noaaGribFilter.ts', 'grib.ts']) {
      const app = fs.readFileSync(path.join(__dirname, '../../../../src/utils', f), 'utf8');
      const server = fs.readFileSync(path.join(__dirname, '../../shared', f), 'utf8');
      expect(server.replace(/\r\n/g, '\n')).toBe(app.replace(/\r\n/g, '\n'));
    }
  });
});
