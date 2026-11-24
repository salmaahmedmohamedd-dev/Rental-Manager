// HTTP version of accessClient.js (same exports, same return values), for when the Access
// service is running. Swap it in with:  module.exports = require('./accessClient.http');
// Needs ACCESS_SERVICE_URL (e.g. http://localhost:5000 or the API Gateway URL) and INTERNAL_SECRET.
const base = () => (process.env.ACCESS_SERVICE_URL || 'http://localhost:5000').replace(/\/$/, '');

async function call(method, path) {
  const res = await fetch(`${base()}/internal${path}`, {
    method,
    headers: { 'x-internal-secret': process.env.INTERNAL_SECRET || process.env.INTERNAL_JOBS_SECRET || '' },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`access service ${method} ${path} -> ${res.status}`);
  return res.json();
}

const unique = (ids) => [...new Set(ids.map(String))];
const qs = (ids) => encodeURIComponent(unique(ids).join(','));

async function getUnit(id) { return call('GET', `/units/${encodeURIComponent(id)}`); }

async function getUnitsByIds(ids) {
  if (!unique(ids).length) return new Map();
  const rows = await call('GET', `/units?ids=${qs(ids)}`);
  return new Map((rows || []).map((u) => [u.id, u]));
}

async function getPropertiesByIds(ids) {
  if (!unique(ids).length) return new Map();
  const rows = await call('GET', `/properties?ids=${qs(ids)}`);
  return new Map((rows || []).map((p) => [p.id, p]));
}

async function unitIdsByNumber(text) {
  return (await call('GET', `/units?number=${encodeURIComponent(String(text))}`)) || [];
}

async function claimUnit(id) { return Boolean((await call('POST', `/units/${encodeURIComponent(id)}/claim`))?.claimed); }
async function releaseUnit(id) { return Boolean((await call('POST', `/units/${encodeURIComponent(id)}/release`))?.released); }

async function accessiblePropertyIds(user) {
  return (await call('GET', `/users/${encodeURIComponent(user.id)}/properties`)) || [];
}

async function canAccessProperty(user, propertyId) {
  const r = await call('GET', `/users/${encodeURIComponent(user.id)}/properties/${encodeURIComponent(propertyId)}`);
  return Boolean(r && r.allowed);
}

async function getPropertyRecipients(propertyId) {
  return (await call('GET', `/properties/${encodeURIComponent(propertyId)}/recipients`)) || [];
}

async function getUserEmail(userId) {
  const r = await call('GET', `/users/${encodeURIComponent(userId)}/email`);
  return r ? r.email : null;
}

module.exports = {
  getUnit, getUnitsByIds, getPropertiesByIds, unitIdsByNumber,
  claimUnit, releaseUnit, accessiblePropertyIds, canAccessProperty,
  getPropertyRecipients, getUserEmail,
};
