/**
 * Feature: Weather History (README: "Track and compare forecast accuracy vs actual conditions").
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

const location = { latitude: 25.7617, longitude: -80.1918 };

function record(overrides: Record<string, unknown> = {}) {
  return {
    timestamp: new Date('2026-06-01T12:00:00Z').toISOString(),
    location,
    forecast: { windSpeed: 15, windDirection: 350, gustSpeed: 20, waveHeight: 1.2 },
    ...overrides,
  };
}

describe('Feature: Weather history & forecast accuracy', () => {
  it('AT-WX-01 forecasts are recorded and can be filtered by route', async () => {
    const user = await registerUser();
    const route = await request(app).post('/api/routes').set(auth(user)).send(samplePassage());
    const routeId = route.body.route._id;

    await request(app).post('/api/weather/history').set(auth(user)).send(record({ routeId })).expect(201);
    await request(app).post('/api/weather/history').set(auth(user)).send(record()).expect(201);

    const all = await request(app).get('/api/weather/history').set(auth(user));
    const forRoute = await request(app).get(`/api/weather/history?routeId=${routeId}`).set(auth(user));

    expect(all.body.pagination.total).toBe(2);
    expect(forRoute.body.pagination.total).toBe(1);
  });

  it('AT-WX-02 an incomplete weather record is rejected with 400', async () => {
    const user = await registerUser();
    const res = await request(app)
      .post('/api/weather/history')
      .set(auth(user))
      .send({ location, forecast: { windSpeed: 10 } }); // no timestamp, partial forecast

    expect(res.status).toBe(400);
  });

  it('AT-WX-03 accuracy compares forecast vs actual, treating compass directions as circular', async () => {
    const user = await registerUser();
    await request(app)
      .post('/api/weather/history')
      .set(auth(user))
      .send(record({ actualConditions: { windSpeed: 18, windDirection: 10, boatSpeed: 7, heading: 90 } }))
      .expect(201);

    const res = await request(app).get('/api/weather/accuracy').set(auth(user));

    expect(res.status).toBe(200);
    expect(res.body.accuracy).toHaveLength(1);
    expect(res.body.accuracy[0].windSpeedError).toBe(3);
    expect(res.body.accuracy[0].windDirectionError).toBe(20); // 350° -> 10° is 20°, not 340°
    expect(res.body.summary).toMatchObject({ sampleSize: 1, averageWindSpeedError: 3, averageWindDirectionError: 20 });
  });

  it('AT-WX-04 weather history is private and deletion is scoped to the requesting sailor', async () => {
    const a = await registerUser();
    const b = await registerUser();
    await request(app).post('/api/weather/history').set(auth(a)).send(record()).expect(201);
    await request(app).post('/api/weather/history').set(auth(b)).send(record()).expect(201);

    await request(app).delete('/api/weather/history').set(auth(a)).expect(200);

    const aHist = await request(app).get('/api/weather/history').set(auth(a));
    const bHist = await request(app).get('/api/weather/history').set(auth(b));
    expect(aHist.body.pagination.total).toBe(0);
    expect(bHist.body.pagination.total).toBe(1);
  });
});

describe('Feature: Recording conditions actually sailed', () => {
  it('AT-WX-05 actual conditions are attached to a stored forecast and feed the accuracy report', async () => {
    const user = await registerUser();
    const created = await request(app).post('/api/weather/history').set(auth(user)).send(record()).expect(201);
    const id = created.body.weatherHistory._id;

    await request(app)
      .patch(`/api/weather/history/${id}`)
      .set(auth(user))
      .send({ actualConditions: { windSpeed: 20, windDirection: 5, boatSpeed: 7.5, heading: 90 } })
      .expect(200);

    const accuracy = await request(app).get('/api/weather/accuracy').set(auth(user));
    expect(accuracy.body.summary).toMatchObject({ sampleSize: 1, averageWindSpeedError: 5, averageWindDirectionError: 15 });
  });

  it('AT-WX-06 another sailor cannot change my records, and bad values are rejected', async () => {
    const owner = await registerUser();
    const other = await registerUser();
    const created = await request(app).post('/api/weather/history').set(auth(owner)).send(record()).expect(201);
    const id = created.body.weatherHistory._id;
    const actual = { actualConditions: { windSpeed: 12, windDirection: 10 } };

    await request(app).patch(`/api/weather/history/${id}`).set(auth(other)).send(actual).expect(404);
    await request(app)
      .patch(`/api/weather/history/${id}`)
      .set(auth(owner))
      .send({ actualConditions: { windSpeed: -3, windDirection: 400 } })
      .expect(400);
  });
});
