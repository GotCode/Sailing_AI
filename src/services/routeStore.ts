// Offline-first route storage with cloud sync (gap G-02).
//
// - Routes are always saved to the device first (AsyncStorage `routes_<userId>`), so saving
//   works at sea with no connection.
// - Each change is queued (`routeSyncQueue_<userId>`) and pushed to the backend when online.
//   Uploads carry the route's own id as `clientId`, so retries never create duplicates.
// - After pushing, the server's list is pulled: routes saved on another device appear here,
//   routes deleted elsewhere disappear, and local routes with unsent edits are never
//   overwritten.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Route, Waypoint } from '../types/sailing';
import { ApiError, FetchLike, apiRequest, isNetworkError } from './apiClient';
import { getSession, isCloudEnabled } from './session';

export type SyncOp = { op: 'upsert'; routeId: string } | { op: 'delete'; routeId: string; serverId?: string };

export interface SyncResult {
  pushed: number;
  pulled: number;
  removed: number;
  pending: number;
  offline: boolean;
}

const routesKey = (userId: string) => `routes_${userId || 'guest'}`;
const queueKey = (userId: string) => `routeSyncQueue_${userId || 'guest'}`;

type Listener = () => void;
const listeners = new Set<Listener>();
/** Re-read routes when a sync brings in changes (returns an unsubscribe function). */
export function onRoutesChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
const notify = () => listeners.forEach((l) => l());

// ---------------------------------------------------------------- local storage
export async function listRoutes(userId: string): Promise<Route[]> {
  const raw = await AsyncStorage.getItem(routesKey(userId));
  return raw ? (JSON.parse(raw) as Route[]) : [];
}

async function writeRoutes(userId: string, routes: Route[]): Promise<void> {
  await AsyncStorage.setItem(routesKey(userId), JSON.stringify(routes));
}

export async function getSyncQueue(userId: string): Promise<SyncOp[]> {
  const raw = await AsyncStorage.getItem(queueKey(userId));
  return raw ? (JSON.parse(raw) as SyncOp[]) : [];
}

async function writeQueue(userId: string, queue: SyncOp[]): Promise<void> {
  await AsyncStorage.setItem(queueKey(userId), JSON.stringify(queue));
}

async function removeOp(userId: string, op: SyncOp): Promise<void> {
  const queue = await getSyncQueue(userId);
  const index = queue.findIndex((q) => JSON.stringify(q) === JSON.stringify(op));
  if (index >= 0) {
    queue.splice(index, 1);
    await writeQueue(userId, queue);
  }
}

async function enqueue(userId: string, op: SyncOp): Promise<void> {
  let queue = await getSyncQueue(userId);
  if (op.op === 'delete') {
    // A delete supersedes any pending upload of the same route
    queue = queue.filter((q) => q.routeId !== op.routeId);
  } else if (queue.some((q) => q.op === 'upsert' && q.routeId === op.routeId)) {
    return; // already queued; the latest local copy is sent
  }
  queue.push(op);
  await writeQueue(userId, queue);
}

/** Save (create or update) a route on the device and queue it for the cloud. */
export async function saveRoute(userId: string, route: Route): Promise<Route> {
  const routes = await listRoutes(userId);
  const index = routes.findIndex((r) => r.id === route.id);
  // Revision counter (not a timestamp: two saves can land in the same millisecond)
  const revision = (index >= 0 ? routes[index].localRevision ?? 0 : route.localRevision ?? 0) + 1;
  const saved: Route = { ...route, updatedAt: new Date(), localRevision: revision };
  if (index >= 0) routes[index] = { ...routes[index], ...saved };
  else routes.push(saved);
  await writeRoutes(userId, routes);
  if (isCloudEnabled()) {
    await enqueue(userId, { op: 'upsert', routeId: route.id });
    void requestSync();
  }
  return saved;
}

/** Delete a route from the device and (when signed in) from the cloud. */
export async function deleteRoute(userId: string, routeId: string): Promise<void> {
  const routes = await listRoutes(userId);
  const route = routes.find((r) => r.id === routeId);
  await writeRoutes(userId, routes.filter((r) => r.id !== routeId));
  if (isCloudEnabled()) {
    await enqueue(userId, { op: 'delete', routeId, serverId: route?.serverId });
    void requestSync();
  }
}

// ---------------------------------------------------------------- mapping
export function toServerRoute(route: Route) {
  return {
    clientId: route.id,
    name: route.name.slice(0, 200),
    startDate: route.startDate ? new Date(route.startDate).toISOString() : null,
    waypoints: route.waypoints.map((w, i) => ({
      id: w.id || `wp-${i + 1}`,
      name: w.name || `Waypoint ${i + 1}`,
      latitude: w.latitude,
      longitude: w.longitude,
      order: w.order ?? i,
      arrived: w.arrived,
      arrivalTime: w.arrivalTime,
      sailConfiguration: w.sailConfiguration?.slice(0, 500),
      useEngine: w.useEngine,
      estimatedArrival: w.estimatedArrival,
      legDistance: w.legDistance,
      legTime: w.legTime,
      distanceFromStart: w.distanceFromStart,
      elapsedTime: w.elapsedTime,
      cog: w.cog,
      sog: w.sog,
      routingNote: w.routingNote?.slice(0, 300),
      weatherSource: w.weatherSource,
      forecastBeyondRange: w.forecastBeyondRange,
    })),
    ...(route.passagePlan
      ? {
          passagePlan: {
            ...route.passagePlan,
            planBPorts: (route.passagePlan.planBPorts ?? []).slice(0, 10),
            notes: (route.passagePlan.notes ?? []).slice(0, 20).map((n) => n.slice(0, 300)),
          },
        }
      : {}),
    ...(route.checklist ? { checklist: route.checklist.slice(0, 50) } : {}),
  };
}

export function fromServerRoute(server: any): Route {
  const toDate = (v: unknown) => (v ? new Date(v as string) : undefined);
  const waypoints: Waypoint[] = (server.waypoints || []).map((w: any) => ({
    ...w,
    _id: undefined,
    coordinates: { latitude: w.latitude, longitude: w.longitude },
    arrivalTime: toDate(w.arrivalTime),
    estimatedArrival: toDate(w.estimatedArrival),
  }));
  waypoints.forEach((w: any) => delete w._id);
  return {
    id: server.clientId || `server-${server._id}`,
    serverId: String(server._id),
    name: server.name,
    waypoints,
    createdAt: new Date(server.createdAt),
    updatedAt: new Date(server.updatedAt),
    startDate: toDate(server.startDate),
    syncedAt: server.updatedAt,
    ...(server.passagePlan
      ? {
          passagePlan: {
            ...server.passagePlan,
            departure: toDate(server.passagePlan.departure),
            eta: toDate(server.passagePlan.eta),
            latestArrival: toDate(server.passagePlan.latestArrival),
            arriveBy: toDate(server.passagePlan.arriveBy),
            planBPorts: server.passagePlan.planBPorts ?? [],
            weatherSources: server.passagePlan.weatherSources ?? [],
            notes: server.passagePlan.notes ?? [],
          },
        }
      : {}),
    ...(Array.isArray(server.checklist) && server.checklist.length > 0 ? { checklist: server.checklist } : {}),
  };
}

// ---------------------------------------------------------------- sync
let inFlight: Promise<SyncResult> | null = null;

/** Sync now using the signed-in session (no-op in demo mode). Concurrent calls share one run. */
export function requestSync(options: { fetchImpl?: FetchLike } = {}): Promise<SyncResult | null> {
  const session = getSession();
  if (!session || !isCloudEnabled()) return Promise.resolve(null);
  if (!inFlight) {
    inFlight = syncRoutes(session.userId, session.token, options).finally(() => {
      inFlight = null;
    });
  }
  return inFlight;
}

export async function syncRoutes(userId: string, token: string, options: { fetchImpl?: FetchLike } = {}): Promise<SyncResult> {
  const api = <T>(path: string, method = 'GET', body?: unknown) =>
    apiRequest<T>(path, { method, token, body, fetchImpl: options.fetchImpl });

  const result: SyncResult = { pushed: 0, pulled: 0, removed: 0, pending: 0, offline: false };

  // 1) Push queued local changes, oldest first. The queue and routes are re-read for every
  //    operation, so routes saved while a sync is running are never lost.
  for (;;) {
    const queue = await getSyncQueue(userId);
    if (queue.length === 0) break;
    const op = queue[0];
    let keepOp = false;
    try {
      if (op.op === 'upsert') {
        const route = (await listRoutes(userId)).find((r) => r.id === op.routeId);
        if (route) {
          const sentRevision = route.localRevision ?? 0;
          const payload = toServerRoute(route);
          let saved: { route: any };
          if (route.serverId) {
            try {
              saved = await api(`/routes/${route.serverId}`, 'PUT', payload);
            } catch (e) {
              if (e instanceof ApiError && e.status === 404) saved = await api('/routes', 'POST', payload);
              else throw e;
            }
          } else {
            saved = await api('/routes', 'POST', payload);
          }
          // Record the cloud id on the latest local copy
          const routes = await listRoutes(userId);
          const latest = routes.find((r) => r.id === op.routeId);
          if (latest) {
            latest.serverId = String(saved.route._id);
            latest.syncedAt = saved.route.updatedAt;
            // Edited again while uploading? Keep the op so the newer version is sent too.
            keepOp = (latest.localRevision ?? 0) !== sentRevision;
            await writeRoutes(userId, routes);
          }
          result.pushed += 1;
        }
      } else if (op.serverId) {
        try {
          await api(`/routes/${op.serverId}`, 'DELETE');
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 404)) throw e;
        }
        result.pushed += 1;
      }
    } catch (e) {
      if (isNetworkError(e) || (e instanceof ApiError && (e.status >= 500 || e.status === 401))) {
        result.offline = isNetworkError(e);
        break; // keep the queue; try again later
      }
      // Rejected by the server (e.g. invalid route): drop it so one bad route can't block the rest
      console.warn(`Route sync: dropping ${op.op} for ${op.routeId}:`, (e as Error).message);
    }
    if (!keepOp) await removeOp(userId, op);
  }

  result.pending = (await getSyncQueue(userId)).length;
  if (result.pending > 0) return result;

  // 2) Pull the server's copy and merge
  const serverRoutes: any[] = [];
  try {
    for (let page = 1; ; page++) {
      const res = await api<{ routes: any[]; pagination: { pages: number } }>(`/routes?page=${page}&limit=100`);
      serverRoutes.push(...res.routes);
      if (page >= (res.pagination?.pages ?? 1)) break;
    }
  } catch (e) {
    result.offline = isNetworkError(e);
    return result;
  }

  // Something was saved while we were downloading: push it first, merge next time
  if ((await getSyncQueue(userId)).length > 0) return result;
  const routes = await listRoutes(userId);

  const serverById = new Map(serverRoutes.map((s) => [String(s._id), s]));
  const byClientId = new Map(serverRoutes.filter((s) => s.clientId).map((s) => [s.clientId as string, s]));
  const consumed = new Set<string>();
  const merged: Route[] = [];

  for (const local of routes) {
    const server = (local.serverId && serverById.get(local.serverId)) || byClientId.get(local.id);
    if (server) {
      consumed.add(String(server._id));
      if (server.updatedAt !== local.syncedAt) {
        merged.push(fromServerRoute(server)); // changed on another device
        result.pulled += 1;
      } else {
        merged.push({ ...local, serverId: String(server._id) });
      }
    } else if (local.serverId) {
      result.removed += 1; // was synced, now gone from the server: deleted on another device
    } else {
      merged.push(local); // never uploaded (e.g. created in demo mode)
    }
  }
  for (const server of serverRoutes) {
    if (!consumed.has(String(server._id))) {
      merged.push(fromServerRoute(server));
      result.pulled += 1;
    }
  }

  await writeRoutes(userId, merged);
  if (result.pulled > 0 || result.removed > 0) notify();
  return result;
}
