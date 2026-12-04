// Cloud polar library (gap G-06): save custom polars to the account, browse public polars,
// copy them, and choose which polar the app uses for speed predictions and route planning.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PolarDiagram } from '../types/polar';
import { apiRequest, FetchLike } from './apiClient';

export const ACTIVE_POLAR_STORAGE = 'active_polar';

export interface CloudPolar extends PolarDiagram {
  isPublic?: boolean;
}

export function fromServerPolar(doc: any): CloudPolar {
  return {
    id: String(doc._id),
    name: doc.name,
    boatType: doc.boatType,
    boatModel: doc.boatModel,
    description: doc.description,
    length: doc.length,
    beam: doc.beam,
    displacement: doc.displacement,
    sailArea: doc.sailArea,
    polarData: doc.polarData,
    createdAt: new Date(doc.createdAt),
    updatedAt: new Date(doc.updatedAt),
    isDefault: doc.isDefault,
    isPublic: doc.isPublic,
    userId: doc.userId ? String(doc.userId) : undefined,
  };
}

export function toServerPolar(polar: PolarDiagram, isPublic: boolean) {
  const strip = (o: any): any =>
    Array.isArray(o) ? o.map(strip) : o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).filter(([k]) => k !== '_id').map(([k, v]) => [k, strip(v)])) : o;
  return {
    name: polar.name,
    boatType: polar.boatType,
    boatModel: polar.boatModel,
    description: polar.description,
    length: polar.length,
    beam: polar.beam,
    displacement: polar.displacement,
    sailArea: strip(polar.sailArea),
    polarData: strip(polar.polarData),
    isPublic,
  };
}

type Opts = { fetchImpl?: FetchLike };

export async function listCloudPolars(token: string, opts: Opts = {}) {
  const res = await apiRequest<{ userPolars: any[]; publicPolars: any[] }>('/polars', { token, fetchImpl: opts.fetchImpl });
  return { mine: res.userPolars.map(fromServerPolar), library: res.publicPolars.map(fromServerPolar) };
}

export async function savePolarToCloud(token: string, polar: PolarDiagram, isPublic = false, opts: Opts = {}) {
  const res = await apiRequest<{ polar: any }>('/polars', { method: 'POST', token, body: toServerPolar(polar, isPublic), fetchImpl: opts.fetchImpl });
  return fromServerPolar(res.polar);
}

export async function copyPublicPolar(token: string, id: string, opts: Opts = {}) {
  const res = await apiRequest<{ polar: any }>(`/polars/${encodeURIComponent(id)}/clone`, { method: 'POST', token, fetchImpl: opts.fetchImpl });
  return fromServerPolar(res.polar);
}

export async function deleteCloudPolar(token: string, id: string, opts: Opts = {}) {
  await apiRequest(`/polars/${encodeURIComponent(id)}`, { method: 'DELETE', token, fetchImpl: opts.fetchImpl });
}

// ---- active polar (used by sail recommendations and route planning) ----
export async function getActivePolar(): Promise<PolarDiagram | null> {
  const raw = await AsyncStorage.getItem(ACTIVE_POLAR_STORAGE);
  return raw ? (JSON.parse(raw) as PolarDiagram) : null;
}

/** Pass null to go back to the factory Lagoon 440 polar. */
export async function setActivePolar(polar: PolarDiagram | null): Promise<void> {
  if (polar) await AsyncStorage.setItem(ACTIVE_POLAR_STORAGE, JSON.stringify(polar));
  else await AsyncStorage.removeItem(ACTIVE_POLAR_STORAGE);
}
