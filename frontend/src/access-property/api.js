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

// Properties & units (Access & Property service).
export const propertyApi = {
  list: () => request('/properties'),
  get: (id) => request(`/properties/${id}`),
  create: (body) => request('/properties', { method: 'POST', body }),
  update: (id, body) => request(`/properties/${id}`, { method: 'PUT', body }),
  archive: (id) => request(`/properties/${id}`, { method: 'DELETE' }),
  units: (id) => request(`/properties/${id}/units`),
  addUnit: (id, body) => request(`/properties/${id}/units`, { method: 'POST', body }),
};
export const unitApi = {
  update: (id, body) => request(`/units/${id}`, { method: 'PUT', body }),
  setStatus: (id, status) => request(`/units/${id}/status`, { method: 'PATCH', body: { status } }),
};
export const isLandlord = () => localStorage.getItem('role') === 'landlord';

// Feature 3: managers + automatic assignment
export const managerApi = {
  list: () => request('/managers'),
  create: (body) => request('/managers', { method: 'POST', body }),
  update: (id, body) => request(`/managers/${id}`, { method: 'PATCH', body }),
  assign: (propertyId, managerId) => request(`/properties/${propertyId}/manager`, { method: 'POST', body: managerId ? { managerId } : {} }),
};
// Feature 2: long-vacant units
export const vacancyApi = { list: () => request('/vacancies') };
// Feature 1: rent suggestion
export const rentApi = { suggest: (unitId) => request(`/units/${unitId}/rent-suggestion`) };

// Tenant login accounts (created by the landlord or a manager)
export const tenantAccountApi = {
  list: () => request('/accounts/tenants'),
  create: (body) => request('/accounts/tenants', { method: 'POST', body }),
  setStatus: (id, status) => request(`/accounts/tenants/${id}`, { method: 'PATCH', body: { status } }),
};
export const isTenant = () => localStorage.getItem('role') === 'tenant';
