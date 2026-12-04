// Small authenticated JSON client for the Sailing AI backend.
import { API_URL } from '../config/api';

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'ApiError';
  }
}

export type FetchLike = (url: string, init?: any) => Promise<{ ok: boolean; status: number; json(): Promise<any> }>;

export async function apiRequest<T>(
  path: string,
  options: { method?: string; token?: string | null; body?: unknown; fetchImpl?: FetchLike } = {}
): Promise<T> {
  const doFetch: FetchLike = options.fetchImpl ?? ((url, init) => fetch(url, init) as any);
  const response = await doFetch(`${API_URL}${path}`, {
    method: options.method ?? 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = data?.error || data?.errors?.[0]?.msg || `Request failed (${response.status})`;
    throw new ApiError(message, response.status);
  }
  return data as T;
}

/** Network failure (offline at sea) vs. a server-side answer. */
export function isNetworkError(error: unknown): boolean {
  return !(error instanceof ApiError);
}
