/**
 * Feature: Route Sync (README: "Routes saved to cloud, accessible from any device",
 * "Multi-User Support", "Route Activation").
 */
import request from 'supertest';
import {
  app,
  auth,
  clearTestDb,
  connectTestDb,
  disconnectTestDb,
  registerUser,
  samplePassage,
} from './testHarness';

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(disconnectTestDb);

describe('Feature: Cloud route storage', () => {
  it('AT-ROUTE-01 a sailor can save a route with waypoints to the cloud', async () => {
    const user = await registerUser();
    const res = await request(app).post('/api/routes').set(auth(user)).send(samplePassage());

    expect(res.status).toBe(201);
    expect(res.body.route.name).toBe('Miami-Bimini');
    expect(res.body.route.waypoints).toHaveLength(2);
    expect(res.body.route.active).toBe(false);
    expect(res.body.route.completed).toBe(false);
  });

  it('AT-ROUTE-02 a route must contain at least two waypoints', async () => {
    const user = await registerUser();
    const passage = samplePassage();
    const res = await request(app)
      .post('/api/routes')
      .set(auth(user))
      .send({ ...passage, waypoints: [passage.waypoints[0]] });

    expect(res.status).toBe(400);
  });

  it('AT-ROUTE-03 waypoints with impossible coordinates are rejected', async () => {
    const user = await registerUser();
    const passage = samplePassage();
    passage.waypoints[1].latitude = 123.4; // > 90
    const res = await request(app).post('/api/routes').set(auth(user)).send(passage);

    expect(res.status).toBe(400);
  });

  it('AT-ROUTE-04 routes are listed most-recently-updated first with pagination', async () => {
    const user = await registerUser();
    for (const name of ['Leg A', 'Leg B', 'Leg C']) {
      await request(app).post('/api/routes').set(auth(user)).send(samplePassage(name)).expect(201);
      await new Promise((r) => setTimeout(r, 15)); // distinct updatedAt timestamps
    }

    const res = await request(app).get('/api/routes?page=1&limit=2').set(auth(user));

    expect(res.status).toBe(200);
    expect(res.body.routes.map((r: any) => r.name)).toEqual(['Leg C', 'Leg B']);
    expect(res.body.pagination).toMatchObject({ page: 1, limit: 2, total: 3, pages: 2 });
  });

  it('AT-ROUTE-05 a saved route can be fetched, edited (rename + reorder) and deleted', async () => {
    const user = await registerUser();
    const created = await request(app).post('/api/routes').set(auth(user)).send(samplePassage());
    const id = created.body.route._id;

    const fetched = await request(app).get(`/api/routes/${id}`).set(auth(user));
    expect(fetched.status).toBe(200);

    const reversed = [...created.body.route.waypoints].reverse().map((wp: any, i: number) => ({ ...wp, order: i }));
    const updated = await request(app)
      .put(`/api/routes/${id}`)
      .set(auth(user))
      .send({ name: 'Bimini-Miami', waypoints: reversed });
    expect(updated.status).toBe(200);
    expect(updated.body.route.name).toBe('Bimini-Miami');
    expect(updated.body.route.waypoints[0].name).toBe('Bimini');

    await request(app).delete(`/api/routes/${id}`).set(auth(user)).expect(200);
    await request(app).get(`/api/routes/${id}`).set(auth(user)).expect(404);
  });

  it('AT-ROUTE-06 a malformed route id returns 404, not a server error', async () => {
    const user = await registerUser();
    const res = await request(app).get('/api/routes/not-an-object-id').set(auth(user));
    expect(res.status).toBe(404);
  });

  it('AT-ROUTE-07 sailors cannot see or change each other\'s routes', async () => {
    const owner = await registerUser();
    const intruder = await registerUser();
    const created = await request(app).post('/api/routes').set(auth(owner)).send(samplePassage());
    const id = created.body.route._id;

    await request(app).get(`/api/routes/${id}`).set(auth(intruder)).expect(404);
    await request(app).put(`/api/routes/${id}`).set(auth(intruder)).send({ name: 'Hijacked' }).expect(404);
    await request(app).delete(`/api/routes/${id}`).set(auth(intruder)).expect(404);
    await request(app).post(`/api/routes/${id}/activate`).set(auth(intruder)).expect(404);

    const intruderList = await request(app).get('/api/routes').set(auth(intruder));
    expect(intruderList.body.routes).toHaveLength(0);

    const ownerView = await request(app).get(`/api/routes/${id}`).set(auth(owner));
    expect(ownerView.body.route.name).toBe('Miami-Bimini');
  });

  it('AT-ROUTE-08 only one route is active for navigation at a time', async () => {
    const user = await registerUser();
    const a = await request(app).post('/api/routes').set(auth(user)).send(samplePassage('A'));
    const b = await request(app).post('/api/routes').set(auth(user)).send(samplePassage('B'));

    await request(app).post(`/api/routes/${a.body.route._id}/activate`).set(auth(user)).expect(200);
    await request(app).post(`/api/routes/${b.body.route._id}/activate`).set(auth(user)).expect(200);

    const list = await request(app).get('/api/routes').set(auth(user));
    const active = list.body.routes.filter((r: any) => r.active).map((r: any) => r.name);
    expect(active).toEqual(['B']);
  });

  it('AT-ROUTE-09 activating a non-existent route leaves the current active route untouched', async () => {
    const user = await registerUser();
    const a = await request(app).post('/api/routes').set(auth(user)).send(samplePassage('A'));
    await request(app).post(`/api/routes/${a.body.route._id}/activate`).set(auth(user)).expect(200);

    await request(app).post('/api/routes/000000000000000000000000/activate').set(auth(user)).expect(404);

    const stillActive = await request(app).get(`/api/routes/${a.body.route._id}`).set(auth(user));
    expect(stillActive.body.route.active).toBe(true);
  });

  it('AT-ROUTE-10 route endpoints require authentication', async () => {
    await request(app).get('/api/routes').expect(401);
    await request(app).post('/api/routes').send(samplePassage()).expect(401);
  });
});
