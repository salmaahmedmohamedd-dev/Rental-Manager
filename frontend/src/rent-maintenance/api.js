import { getToken, logout } from './session.js';

const TEAM_BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/$/, '');
const BASE = (import.meta.env.VITE_RM_API_URL || TEAM_BASE).replace(/\/$/, '');

export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details || {};
  }
}

export async function api(path, { method = 'GET', body, query, team = false } = {}) {
  const url = new URL((team ? TEAM_BASE : BASE) + path);
  for (const [key, value] of Object.entries(query || {})) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
  }
  const headers = {};
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'NETWORK', 'Cannot reach the server. Is the API running?');
  }

  const data = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    const error = data?.error || { message: data?.message };
    if (response.status === 401 && path !== '/api/auth/login') {
      logout();
      window.location.assign('/');
    }
    throw new ApiError(response.status, error.code || 'ERROR', error.message || `Request failed (${response.status}).`, error.details);
  }
  return data;
}
