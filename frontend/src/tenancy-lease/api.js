// All calls go to the real backend. JWT is read from localStorage (set by the login page).
const BASE = import.meta.env.VITE_API_URL || '';

async function request(path, { method = 'GET', body, form } = {}) {
  const headers = { Authorization: `Bearer ${localStorage.getItem('token') || ''}` };
  if (body) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE}/api${path}`, { method, headers, body: form || (body ? JSON.stringify(body) : undefined) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.errors ? data.errors.join(', ') : data.message || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}
const qs = (o) => { const p = new URLSearchParams(Object.entries(o).filter(([, v]) => v)); return p.toString() ? `?${p}` : ''; };

export const tenantsApi = {
  search: (filters = {}) => request(`/tenants${qs(filters)}`),
  get: (id) => request(`/tenants/${id}`),
  create: (body) => request('/tenants', { method: 'POST', body }),
  update: (id, body) => request(`/tenants/${id}`, { method: 'PUT', body }),
};
export const leasesApi = {
  list: (status) => request(`/leases${qs({ status })}`),
  get: (id) => request(`/leases/${id}`),
  expiring: (days) => request(`/leases/expiring?days=${days}`),
  create: (body) => request('/leases', { method: 'POST', body }),
  renew: (id, body) => request(`/leases/${id}`, { method: 'PATCH', body: { action: 'renew', ...body } }),
  terminate: (id, reason) => request(`/leases/${id}`, { method: 'PATCH', body: { action: 'terminate', reason } }),
  documentUrl: (id) => request(`/leases/${id}/document`),
  uploadDocument: (id, file) => { const f = new FormData(); f.append('document', file); return request(`/leases/${id}/document`, { method: 'POST', form: f }); },
};
export const notificationsApi = {
  list: (unread) => request(`/notifications${unread ? '?unread=true' : ''}`),
  markRead: (id) => request(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllRead: () => request('/notifications/read-all', { method: 'PATCH' }),
};
// Shared with Miriam's service: properties and their units (used to fill dropdowns)
export const propertiesApi = {
  list: () => request('/properties'),
  units: (propertyId) => request(`/properties/${propertyId}/units`),
};
