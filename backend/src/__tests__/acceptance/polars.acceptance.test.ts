/**
 * Feature: Polar Diagram cloud storage (README: "Save custom polars to user account",
 * "Browse public polar diagrams", "Clone and customize existing polars").
 */
import request from 'supertest';
import { ensureDefaultPolar } from '../../seed/defaultPolar';
import {
  app,
  auth,
  clearTestDb,
  connectTestDb,
  disconnectTestDb,
  registerUser,
  samplePolar,
} from './testHarness';

beforeAll(connectTestDb);
afterEach(clearTestDb);
afterAll(disconnectTestDb);

describe('Feature: Polar diagram storage', () => {
  it('AT-POLAR-01 a sailor can save a custom polar to their account', async () => {
    const user = await registerUser();
    const res = await request(app).post('/api/polars').set(auth(user)).send(samplePolar());

    expect(res.status).toBe(201);
    expect(res.body.polar).toMatchObject({ name: 'Test Cat Polar', isPublic: false, isDefault: false });
    expect(res.body.polar.polarData[0].curves).toHaveLength(2);
  });

  it('AT-POLAR-02 an incomplete polar is rejected with 400', async () => {
    const user = await registerUser();
    const { boatModel, ...missingModel } = samplePolar();
    const res = await request(app).post('/api/polars').set(auth(user)).send(missingModel);

    expect(boatModel).toBeDefined();
    expect(res.status).toBe(400);
  });

  it('AT-POLAR-03 private polars are visible only to their owner; public polars are browsable', async () => {
    const owner = await registerUser();
    const other = await registerUser();
    const priv = await request(app).post('/api/polars').set(auth(owner)).send(samplePolar({ name: 'Private' }));
    const pub = await request(app).post('/api/polars').set(auth(owner)).send(samplePolar({ name: 'Shared', isPublic: true }));

    await request(app).get(`/api/polars/${priv.body.polar._id}`).set(auth(other)).expect(404);
    await request(app).get(`/api/polars/${pub.body.polar._id}`).set(auth(other)).expect(200);

    const browse = await request(app).get('/api/polars').set(auth(other));
    expect(browse.body.userPolars).toHaveLength(0);
    expect(browse.body.publicPolars.map((p: any) => p.name)).toEqual(['Shared']);
  });

  it('AT-POLAR-04 a public polar can be cloned into the sailor\'s own account and customised', async () => {
    const owner = await registerUser();
    const cloner = await registerUser();
    const pub = await request(app).post('/api/polars').set(auth(owner)).send(samplePolar({ name: 'Shared', isPublic: true }));

    const clone = await request(app).post(`/api/polars/${pub.body.polar._id}/clone`).set(auth(cloner));
    expect(clone.status).toBe(201);
    expect(clone.body.polar).toMatchObject({ name: 'Shared (Copy)', isPublic: false, isDefault: false });

    const edit = await request(app)
      .put(`/api/polars/${clone.body.polar._id}`)
      .set(auth(cloner))
      .send({ name: 'My tuned polar' });
    expect(edit.status).toBe(200);

    // Original is unchanged
    const original = await request(app).get(`/api/polars/${pub.body.polar._id}`).set(auth(owner));
    expect(original.body.polar.name).toBe('Shared');
  });

  it('AT-POLAR-05 private polars cannot be cloned and non-owners cannot edit or delete', async () => {
    const owner = await registerUser();
    const other = await registerUser();
    const priv = await request(app).post('/api/polars').set(auth(owner)).send(samplePolar());
    const id = priv.body.polar._id;

    await request(app).post(`/api/polars/${id}/clone`).set(auth(other)).expect(404);
    await request(app).put(`/api/polars/${id}`).set(auth(other)).send({ name: 'x' }).expect(404);
    await request(app).delete(`/api/polars/${id}`).set(auth(other)).expect(404);
    await request(app).delete(`/api/polars/${id}`).set(auth(owner)).expect(200);
  });

  it('AT-POLAR-06 searching public polars by boat model is case-insensitive and safe against regex input', async () => {
    const owner = await registerUser();
    await request(app).post('/api/polars').set(auth(owner)).send(samplePolar({ boatModel: 'Lagoon 440', isPublic: true }));

    const hit = await request(app).get('/api/polars/search/lagoon').set(auth(owner));
    expect(hit.status).toBe(200);
    expect(hit.body.polars).toHaveLength(1);

    const hostile = await request(app).get(`/api/polars/search/${encodeURIComponent('(a+)+$[')}`).set(auth(owner));
    expect(hostile.status).toBe(200);
    expect(hostile.body.polars).toHaveLength(0);
  });

  it('AT-POLAR-07 the factory Lagoon 440 polar is available after seeding (idempotent seed)', async () => {
    await request(app).get('/api/polars/default/lagoon440').expect(404);

    const source = { ...samplePolar(), name: 'Lagoon 440 - Factory Standard', boatModel: 'Lagoon 440' };
    expect(await ensureDefaultPolar(source as any)).toBe('created');
    expect(await ensureDefaultPolar(source as any)).toBe('exists');

    const res = await request(app).get('/api/polars/default/lagoon440');
    expect(res.status).toBe(200);
    expect(res.body.polar).toMatchObject({ boatModel: 'Lagoon 440', isDefault: true, isPublic: true });
  });
});
