/**
 * Feature: Route sync across devices (gap G-02) - offline-first storage with a sync queue.
 * The backend is an in-memory fake that behaves like /api/routes (incl. idempotent clientId).
 */
jest.mock('../../src/config/api', () => ({ API_URL: 'http://server/api', DEMO_MODE: false }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { deleteRoute, getSyncQueue, listRoutes, requestSync, saveRoute } from '../../src/services/routeStore';
import { setSession } from '../../src/services/session';
import { Route } from '../../src/types/sailing';
import { bahamasRoute } from './fixtures';

// ---- fake backend -------------------------------------------------------------------------
class FakeRouteServer {
  routes = new Map<string, any>();
  online = true;
  dropNextResponse = false; // request is processed but the reply is lost (flaky link)
  rejectNames = new Set<string>();
  beforeReply: (() => Promise<void>) | null = null; // runs once while a request is "in flight"
  private seq = 0;
  private clock = Date.parse('2026-06-01T00:00:00Z');

  private stamp() {
    this.clock += 1000;
    return new Date(this.clock).toISOString();
  }

  /** Simulate an edit/creation made from another device */
  upsertFromOtherDevice(route: Partial<any> & { name: string }) {
    const id = route._id ?? `srv${++this.seq}`;
    const existing = this.routes.get(id);
    const doc = { ...existing, ...route, _id: id, updatedAt: this.stamp(), createdAt: existing?.createdAt ?? this.stamp() };
    this.routes.set(id, doc);
    return doc;
  }

  fetch = async (url: string, init: any = {}) => {
    if (!this.online) throw new TypeError('Network request failed');
    const method = init.method || 'GET';
    const body = init.body ? JSON.parse(init.body) : undefined;
    const path = url.replace('http://server/api', '');
    if (this.beforeReply) {
      const hook = this.beforeReply;
      this.beforeReply = null;
      await hook();
    }
    const reply = (status: number, data: unknown) => {
      if (this.dropNextResponse) {
        this.dropNextResponse = false;
        throw new TypeError('Network request failed');
      }
      return { ok: status < 400, status, json: async () => data };
    };

    if (method === 'GET' && path.startsWith('/routes?')) {
      const page = Number(new URL(`http://x${path}`).searchParams.get('page'));
      const all = [...this.routes.values()];
      return reply(200, { routes: all.slice((page - 1) * 100, page * 100), pagination: { pages: Math.max(1, Math.ceil(all.length / 100)) } });
    }
    if (method === 'POST' && path === '/routes') {
      if (this.rejectNames.has(body.name)) return reply(400, { errors: [{ msg: 'A route needs at least 2 waypoints' }] });
      const existing = [...this.routes.values()].find((r) => r.clientId === body.clientId);
      if (existing) {
        Object.assign(existing, body, { updatedAt: this.stamp() });
        return reply(200, { route: existing });
      }
      const doc = { ...body, _id: `srv${++this.seq}`, createdAt: this.stamp(), updatedAt: this.stamp() };
      this.routes.set(doc._id, doc);
      return reply(201, { route: doc });
    }
    const m = path.match(/^\/routes\/([^/?]+)$/);
    if (m && method === 'PUT') {
      const doc = this.routes.get(m[1]);
      if (!doc) return reply(404, { error: 'Route not found' });
      Object.assign(doc, body, { updatedAt: this.stamp() });
      return reply(200, { route: doc });
    }
    if (m && method === 'DELETE') {
      if (!this.routes.delete(m[1])) return reply(404, { error: 'Route not found' });
      return reply(200, { success: true });
    }
    throw new Error(`Unexpected ${method} ${path}`);
  };
}

const USER = 'user-1';
let server: FakeRouteServer;

function route(id: string, name = `Passage ${id}`): Route {
  return { ...bahamasRoute(), id, name };
}

beforeEach(async () => {
  await AsyncStorage.clear();
  server = new FakeRouteServer();
  (global as any).fetch = server.fetch;
  setSession({ token: 'jwt-real', userId: USER });
});

describe('Feature: Offline-first route saving', () => {
  it('AT-SYNC-01 a route saved at sea is kept on the device and uploaded once back online', async () => {
    server.online = false;
    await saveRoute(USER, route('r1'));
    await requestSync();

    expect((await listRoutes(USER)).map((r) => r.id)).toEqual(['r1']);
    expect(await getSyncQueue(USER)).toEqual([{ op: 'upsert', routeId: 'r1' }]);
    expect(server.routes.size).toBe(0);

    server.online = true;
    const result = await requestSync();

    expect(result).toMatchObject({ pushed: 1, pending: 0, offline: false });
    expect(await getSyncQueue(USER)).toEqual([]);
    expect(server.routes.size).toBe(1);
    expect((await listRoutes(USER))[0].serverId).toBe([...server.routes.keys()][0]);
  });

  it('AT-SYNC-02 a lost reply never creates a duplicate route (idempotent upload)', async () => {
    server.dropNextResponse = true;
    await saveRoute(USER, route('r1'));
    await requestSync(); // server stored it, but the reply was lost
    expect(await getSyncQueue(USER)).toHaveLength(1);

    await requestSync(); // retry with the same clientId
    expect(server.routes.size).toBe(1);
    expect(await getSyncQueue(USER)).toEqual([]);
  });

  it('AT-SYNC-03 waypoint planning details survive the round trip', async () => {
    const r = route('r1');
    r.waypoints[1].sailConfiguration = 'Main(R1)+Jib';
    r.waypoints[1].estimatedArrival = new Date('2026-06-01T15:00:00Z');
    r.waypoints[1].routingNote = 'Mixed: tacking at 60°';
    await saveRoute(USER, r);
    await requestSync();

    // A fresh device pulls it down
    await AsyncStorage.clear();
    await requestSync();
    const pulled = (await listRoutes(USER))[0];

    expect(pulled.id).toBe('r1');
    expect(pulled.waypoints[1]).toMatchObject({
      name: 'Bimini',
      sailConfiguration: 'Main(R1)+Jib',
      routingNote: 'Mixed: tacking at 60°',
      coordinates: { latitude: 25.7259, longitude: -79.2973 },
    });
    expect(new Date(pulled.waypoints[1].estimatedArrival!).toISOString()).toBe('2026-06-01T15:00:00.000Z');
  });
});

describe('Feature: Routes follow the sailor across devices', () => {
  it('AT-SYNC-04 a route created on another device appears after sync', async () => {
    server.upsertFromOtherDevice({ name: 'From the iPad', clientId: 'ipad-1', waypoints: toServerWaypoints() });
    const result = await requestSync();
    expect(result?.pulled).toBe(1);
    expect((await listRoutes(USER)).map((r) => r.name)).toEqual(['From the iPad']);
  });

  it('AT-SYNC-05 a route deleted on another device disappears after sync', async () => {
    await saveRoute(USER, route('r1'));
    await requestSync();
    server.routes.clear(); // deleted from the iPad

    const result = await requestSync();
    expect(result?.removed).toBe(1);
    expect(await listRoutes(USER)).toEqual([]);
  });

  it('AT-SYNC-06 deleting here removes the route from the cloud', async () => {
    await saveRoute(USER, route('r1'));
    await requestSync();
    await deleteRoute(USER, 'r1');
    await requestSync();
    expect(server.routes.size).toBe(0);
    expect(await getSyncQueue(USER)).toEqual([]);
  });

  it('AT-SYNC-07 edits made elsewhere replace the local copy, but unsent local edits win', async () => {
    await saveRoute(USER, route('r1', 'Original'));
    await requestSync();
    const serverId = (await listRoutes(USER))[0].serverId!;

    server.upsertFromOtherDevice({ _id: serverId, name: 'Renamed on iPad' });
    await requestSync();
    expect((await listRoutes(USER))[0].name).toBe('Renamed on iPad');

    // Offline local edit, then the iPad edits again before we reconnect
    server.online = false;
    await saveRoute(USER, { ...(await listRoutes(USER))[0], name: 'Renamed on phone' });
    await requestSync();
    server.online = true;
    server.upsertFromOtherDevice({ _id: serverId, name: 'Renamed on iPad again' });
    await requestSync();

    expect((await listRoutes(USER))[0].name).toBe('Renamed on phone');
    expect(server.routes.get(serverId).name).toBe('Renamed on phone');
  });

  it('AT-SYNC-08 a route the server rejects does not block the others', async () => {
    server.rejectNames.add('Broken');
    await saveRoute(USER, route('bad', 'Broken'));
    await saveRoute(USER, route('good', 'Fine'));
    await requestSync();
    expect([...server.routes.values()].map((r) => r.name)).toEqual(['Fine']);
    expect(await getSyncQueue(USER)).toEqual([]);
  });

  it('AT-SYNC-10 an edit made while the route is uploading is uploaded too', async () => {
    await saveRoute(USER, route('r1', 'First draft'));
    server.beforeReply = async () => {
      await saveRoute(USER, { ...(await listRoutes(USER))[0], name: 'Final plan' });
    };
    await requestSync();
    await requestSync();

    expect([...server.routes.values()].map((r) => r.name)).toEqual(['Final plan']);
    expect(await getSyncQueue(USER)).toEqual([]);
  });

  it('AT-SYNC-09 demo mode keeps routes on the device only', async () => {
    setSession({ token: 'demo-token-123', userId: USER });
    await saveRoute(USER, route('r1'));
    expect(await getSyncQueue(USER)).toEqual([]);
    expect(await requestSync()).toBeNull();
    expect(server.routes.size).toBe(0);
  });
});

function toServerWaypoints() {
  return bahamasRoute().waypoints.map((w) => ({ id: w.id, name: w.name, latitude: w.latitude, longitude: w.longitude, order: w.order }));
}
