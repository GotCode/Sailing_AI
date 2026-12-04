/**
 * Shared harness for backend acceptance tests.
 *
 * Database strategy:
 *  - Default: an ephemeral in-memory MongoDB (mongodb-memory-server). Nothing touches real data.
 *  - CI / offline: set MONGODB_URI_TEST to a dedicated *test* database
 *    (e.g. the `mongo` service from deploy/docker-compose.yml). The harness refuses any
 *    URI whose database name does not contain "test" so production data can't be wiped.
 */
import mongoose from 'mongoose';
import request from 'supertest';
import type { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../../server';

let memoryServer: MongoMemoryServer | null = null;
let userCounter = 0;

export { app };

export async function connectTestDb(): Promise<void> {
  const external = process.env.MONGODB_URI_TEST;
  let uri: string;

  if (external) {
    const dbName = new URL(external).pathname.replace('/', '');
    if (!/test/i.test(dbName)) {
      throw new Error(`Refusing to run acceptance tests against non-test database "${dbName}"`);
    }
    uri = external;
  } else {
    // Loaded lazily so unit tests don't need the binary
    const { MongoMemoryServer } = await import('mongodb-memory-server');
    memoryServer = await MongoMemoryServer.create();
    uri = memoryServer.getUri('lagoon440_acceptance_test');
  }

  await mongoose.connect(uri);
}

export async function clearTestDb(): Promise<void> {
  const collections = mongoose.connection.collections;
  for (const name of Object.keys(collections)) {
    await collections[name].deleteMany({});
  }
}

export async function disconnectTestDb(): Promise<void> {
  await clearTestDb();
  await mongoose.disconnect();
  if (memoryServer) {
    await memoryServer.stop();
    memoryServer = null;
  }
}

export interface TestUser {
  token: string;
  id: string;
  email: string;
  password: string;
  name: string;
}

export async function registerUser(overrides: Partial<{ name: string; phoneNumber: string }> = {}): Promise<TestUser> {
  userCounter += 1;
  const email = `sailor${userCounter}_${Date.now()}@example.com`;
  const password = 'Passw0rd!sail';
  const name = overrides.name ?? `Test Sailor ${userCounter}`;

  const res = await request(app)
    .post('/api/auth/register')
    .send({ email, password, name, ...overrides });

  if (res.status !== 201) {
    throw new Error(`Registration failed (${res.status}): ${JSON.stringify(res.body)}`);
  }

  return { token: res.body.token, id: String(res.body.user.id), email, password, name };
}

export const auth = (user: TestUser) => ({ Authorization: `Bearer ${user.token}` });

/** Two-waypoint passage used across route tests (Miami -> Bimini). */
export function samplePassage(name = 'Miami-Bimini') {
  return {
    name,
    waypoints: [
      { id: 'wp-1', name: 'Miami', latitude: 25.7617, longitude: -80.1918, order: 0 },
      { id: 'wp-2', name: 'Bimini', latitude: 25.7259, longitude: -79.2973, order: 1 },
    ],
  };
}

/** Minimal valid polar document for polar API tests. */
export function samplePolar(overrides: Record<string, unknown> = {}) {
  return {
    name: 'Test Cat Polar',
    boatType: 'Catamaran',
    boatModel: 'Test Cat 40',
    description: 'Acceptance test polar',
    length: 12.2,
    beam: 6.8,
    displacement: 10.5,
    sailArea: { main: 50, jib: 40 },
    polarData: [
      {
        sailConfig: 'Main + Jib',
        windRange: { min: 6, max: 25 },
        curves: [
          { tws: 10, points: [{ twa: 60, speed: 6.1 }, { twa: 90, speed: 7.2 }, { twa: 150, speed: 6.0 }] },
          { tws: 20, points: [{ twa: 60, speed: 8.0 }, { twa: 90, speed: 9.4 }, { twa: 150, speed: 8.6 }] },
        ],
      },
    ],
    isPublic: false,
    ...overrides,
  };
}
