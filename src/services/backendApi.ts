// Shared client for the Sailing AI backend.
// AuthContext sets the token on sign-in and clears it on sign-out, so every service
// that talks to the backend sends the signed-in user's credentials.

import axios, { AxiosError, AxiosRequestConfig } from 'axios';

export const API_BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'http://localhost:3000/api';

let authToken: string | null = null;

export function setAuthToken(token: string | null) {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

/** Error from the backend with the HTTP status (0 = network failure) and the server's message. */
export class BackendError extends Error {
  constructor(message: string, public status: number, public details?: unknown) {
    super(message);
    this.name = 'BackendError';
  }
}

export async function backendRequest<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  data?: unknown,
  options: { timeoutMs?: number } = {}
): Promise<T> {
  if (!authToken) {
    throw new BackendError('Not signed in to the Sailing AI server', 401);
  }
  const config: AxiosRequestConfig = {
    method,
    url: `${API_BASE_URL}${path}`,
    data,
    timeout: options.timeoutMs ?? 15000,
    headers: { Authorization: `Bearer ${authToken}`, 'Content-Type': 'application/json' },
  };
  try {
    const response = await axios.request<T>(config);
    return response.data;
  } catch (error) {
    const axiosError = error as AxiosError<{ error?: string; details?: unknown }>;
    if (axiosError.response) {
      throw new BackendError(
        axiosError.response.data?.error || `Server error (${axiosError.response.status})`,
        axiosError.response.status,
        axiosError.response.data?.details
      );
    }
    throw new BackendError('Cannot reach the Sailing AI server. Check your internet connection.', 0);
  }
}
