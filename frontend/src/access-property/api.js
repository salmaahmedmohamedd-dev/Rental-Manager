// Access & Property service (Miriam) - calls to /api/auth.
const BASE = import.meta.env.VITE_API_URL || '';

async function request(path, { method = 'GET', body } = {}) {
  const headers = {};
  const token = localStorage.getItem('token');
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}/api${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.errors ? data.errors.join(', ') : data.message || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export const authApi = {
  login: (email, password) => request('/auth/login', { method: 'POST', body: { email, password } }),
  register: (name, email, password) => request('/auth/register', { method: 'POST', body: { name, email, password } }),
  me: () => request('/auth/me'),
};

// Salma's pages read localStorage 'token' and 'role', so we save both here.
export function saveSession({ token, user }) {
  localStorage.setItem('token', token);
  localStorage.setItem('role', user.role);
  localStorage.setItem('user', JSON.stringify(user));
}
export function clearSession() {
  ['token', 'role', 'user'].forEach((k) => localStorage.removeItem(k));
}
export function currentUser() {
  try { return localStorage.getItem('token') ? JSON.parse(localStorage.getItem('user') || 'null') : null; } catch { return null; }
}
