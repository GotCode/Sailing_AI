/**
 * Feature: NOAA GFS GRIB for the route area (G-27), and the passage plan / Plan B ports /
 * pre-departure checklist stored with routes (G-24, G-25, G-26).
 *
 * NOAA NOMADS is replaced with a fake HTTP client, so nothing leaves the machine.
 */
import request from 'supertest';
import { app, auth, clearTestDb, connectTestDb, disconnectTestDb, registerUser, samplePassage } from './testHarness';
import {
  candidateCycles,
  clearGfsCache,
  forecastSteps,
  setGfsFetcher,
  windUrl,
  waveUrl,
  validateGfsRequest,
} from '../../services/gfsGrib';

beforeAll(connectTestDb);
afterEach(async () => {
  await clearTestDb();
  setGfsFetcher(null);
  clearGfsCache();
});
afterAll(disconnectTestDb);

/** A fake GRIB message: enough for the server, which only checks the "GRIB" header. */
const fakeGrib = (tag: string) => Buffer.concat([Buffer.from('GRIB'), Buffer.alloc(12), Buffer.from(tag), Buffer.from('7777')]);

function fakeNomads(options: { publishedCycles?: string[]; htmlFor?: RegExp; failWaves?: boolean } = {}) {
  const calls: string[] = [];
  setGfsFetcher(async (url: string) => {
    calls.push(url);
    const published = (options.publishedCycles ?? []).some((c) => url.includes(c));
    const isWave = url.includes('filter_gfswave');
    if (!published || (isWave && options.failWaves)) return { ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    const body = options.htmlFor?.test(url) ? Buffer.from('<html>data file is not present</html>') : fakeGrib(isWave ? 'W' : 'A');
    return { ok: true, status: 200, arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.byteLength) };
  });
  return calls;
}

const area = 'south=52&north=63&west=4&east=19';

describe('Feature: NOAA GFS GRIB download for a route', () => {
  it('AT-GFS-01 downloading needs a signed-in user', async () => {
    await request(app).get(`/api/weather/gfs-grib?${area}`).expect(401);
  });

  it('AT-GFS-02 the area and range are validated', async () => {
    const user = await registerUser();
    const bad = ['south=60&north=50&west=4&east=19', 'south=0&north=60&west=4&east=19', 'south=52&north=63&west=-100&east=19', `${area}&hours=500`, 'north=63&west=4&east=19'];
    for (const q of bad) {
      const res = await request(app).get(`/api/weather/gfs-grib?${q}`).set(auth(user));
      expect(res.status).toBe(400);
      expect(res.body.error).toBeTruthy();
    }
  });

  it('AT-GFS-03 wind and wave GRIB for each forecast step come back as one GRIB2 file', async () => {
    const user = await registerUser();
    const now = new Date();
    const cycle = candidateCycles(now)[0];
    const ymd = cycle.toISOString().slice(0, 10).replace(/-/g, '');
    const calls = fakeNomads({ publishedCycles: [`gfs.${ymd}%2F${String(cycle.getUTCHours()).padStart(2, '0')}`] });

    const res = await request(app)
      .get(`/api/weather/gfs-grib?${area}&hours=24`)
      .set(auth(user))
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on('data', (c: Buffer) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/octet-stream/);
    const steps = forecastSteps(24); // 0,3,...,24
    expect(res.headers['x-gfs-steps']).toBe(String(steps.length));
    expect(res.headers['x-gfs-wave-steps']).toBe(String(steps.length));
    const body = res.body as Buffer;
    expect(body.subarray(0, 4).toString()).toBe('GRIB');
    expect(body.toString('latin1').split('GRIB').length - 1).toBe(steps.length * 2);
    // The area asked for is passed to NOAA
    expect(calls.every((u) => u.includes('toplat=63.00') && u.includes('bottomlat=52.00') && u.includes('leftlon=4.00') && u.includes('rightlon=19.00'))).toBe(true);
  });

  it('AT-GFS-04 when the newest cycle is not out yet, the previous one is used; NOAA error pages are not GRIB', async () => {
    const user = await registerUser();
    const [newest, previous] = candidateCycles(new Date());
    const tag = (c: Date) => `gfs.${c.toISOString().slice(0, 10).replace(/-/g, '')}%2F${String(c.getUTCHours()).padStart(2, '0')}`;
    fakeNomads({ publishedCycles: [tag(previous)], htmlFor: /f012/ });
    const res = await request(app).get(`/api/weather/gfs-grib?${area}&hours=12&waves=false`).set(auth(user));
    expect(res.status).toBe(200);
    expect(res.headers['x-gfs-cycle']).toBe(`${previous.toISOString().slice(0, 10)}T${String(previous.getUTCHours()).padStart(2, '0')}Z`);
    expect(res.headers['x-gfs-steps']).toBe('4'); // 0,3,6,9 (12 was an HTML error page)
    expect(res.headers['x-gfs-wave-steps']).toBe('0');
    expect(newest.getTime()).toBeGreaterThan(previous.getTime());
  });

  it('AT-GFS-05 with no recent cycle at NOAA the API answers 502 with a message', async () => {
    const user = await registerUser();
    fakeNomads({ publishedCycles: [] });
    const res = await request(app).get(`/api/weather/gfs-grib?${area}`).set(auth(user));
    expect(res.status).toBe(502);
    expect(res.body.error).toMatch(/not available/);
  });

  it('AT-GFS-06 NOMADS URLs ask for 10 m wind, surface gusts and wave height for the cycle and step', () => {
    const req = validateGfsRequest({ south: '52', north: '63', west: '4', east: '19', hours: '120' });
    expect(typeof req).toBe('object');
    const c = new Date(Date.UTC(2026, 11, 6, 12));
    const w = windUrl(c, 6, req as any);
    expect(w).toContain('filter_gfs_1p00.pl?dir=%2Fgfs.20261206%2F12%2Fatmos&file=gfs.t12z.pgrb2.1p00.f006');
    expect(w).toContain('var_UGRD=on&var_VGRD=on&var_GUST=on&lev_10_m_above_ground=on&lev_surface=on');
    expect(waveUrl(c, 54, req as any)).toContain('gfswave.t12z.global.0p25.f054.grib2&var_HTSGW=on');
    expect(forecastSteps(120)).toEqual([0, 3, 6, 9, 12, 15, 18, 21, 24, 27, 30, 33, 36, 39, 42, 45, 48, 54, 60, 66, 72, 78, 84, 90, 96, 102, 108, 114, 120]);
    expect(candidateCycles(new Date('2026-12-06T16:59:00Z'))[0].toISOString()).toBe('2026-12-06T06:00:00.000Z');
    expect(candidateCycles(new Date('2026-12-06T17:00:00Z'))[0].toISOString()).toBe('2026-12-06T12:00:00.000Z');
  });
});

describe('Feature: passage plan, Plan B ports and checklist stored with a route', () => {
  const plan = {
    departure: '2027-06-01T06:00:00.000Z',
    eta: '2027-06-02T10:00:00.000Z',
    passageHours: 28,
    bufferPct: 20,
    bufferedHours: 33.6,
    latestArrival: '2027-06-02T15:36:00.000Z',
    arrivalInDaylight: true,
    weatherSources: ['grib'],
    legsBeyondForecast: 0,
    planBPorts: [
      { name: 'Helsingør', latitude: 56.0389, longitude: 12.6136, note: 'Marina' },
      { name: 'Skagen', latitude: 57.718, longitude: 10.594 },
    ],
    notes: ['Example only'],
  };
  const checklist = [
    { id: 'epirb', label: 'EPIRB armed', category: 'safety', critical: true, done: true },
    { id: 'liferaft', label: 'Life raft', category: 'safety', critical: true, done: false },
  ];

  it('AT-ROUTE-11 the passage plan, Plan B ports and checklist are saved and returned', async () => {
    const user = await registerUser();
    const created = await request(app)
      .post('/api/routes')
      .set(auth(user))
      .send({ ...samplePassage(), passagePlan: plan, checklist })
      .expect(201);
    const id = created.body.route._id;
    const got = await request(app).get(`/api/routes/${id}`).set(auth(user)).expect(200);
    expect(got.body.route.passagePlan.planBPorts.map((p: any) => p.name)).toEqual(['Helsingør', 'Skagen']);
    expect(got.body.route.passagePlan.bufferPct).toBe(20);
    expect(got.body.route.checklist.find((i: any) => i.id === 'epirb').done).toBe(true);

    // Ticking an item later updates only the checklist
    const ticked = checklist.map((i) => ({ ...i, done: true }));
    const put = await request(app).put(`/api/routes/${id}`).set(auth(user)).send({ checklist: ticked }).expect(200);
    expect(put.body.route.checklist.every((i: any) => i.done)).toBe(true);
    expect(put.body.route.passagePlan.planBPorts).toHaveLength(2);
  });

  it('AT-ROUTE-12 invalid Plan B ports and buffers are refused', async () => {
    const user = await registerUser();
    const tooMany = Array.from({ length: 11 }, (_, i) => ({ name: `P${i}`, latitude: 1, longitude: 1 }));
    for (const passagePlan of [
      { ...plan, planBPorts: tooMany },
      { ...plan, planBPorts: [{ name: 'X', latitude: 95, longitude: 0 }] },
      { ...plan, bufferPct: 250 },
    ]) {
      await request(app).post('/api/routes').set(auth(user)).send({ ...samplePassage(), passagePlan }).expect(400);
    }
    await request(app).post('/api/routes').set(auth(user)).send({ ...samplePassage(), checklist: [{ id: 'x', label: 'x', done: 'maybe' }] }).expect(400);
  });
});
