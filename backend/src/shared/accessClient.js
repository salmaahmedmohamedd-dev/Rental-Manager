if (process.env.ACCESS_SERVICE_URL) {
  module.exports = require('./accessClient.http'); // Access service over HTTP when its address is set
} else {
// BOUNDARY to the access/property service (owner: Miriam).
// The Tenancy service never reads her tables anywhere else: every question it needs answered
// ("does this unit exist?", "which properties may this user see?") goes through this file.
//
// TEMPORARY IMPLEMENTATION: plain SQL against the `access` schema, so the service works
// before Miriam's service exists. When it does, replace each function body with an HTTP call
// (for example GET /internal/units/:id, PATCH /internal/units/:id/status). The controllers,
// repositories and tests do not change, because they only use the functions exported here.
const db = require('../db/pool');

const unique = (ids) => [...new Set(ids.map(String))];

async function getUnit(id) {
  const r = await db.query('select id, property_id, unit_number, status from access.units where id = $1', [id]);
  const u = r.rows[0];
  return u ? { id: u.id, propertyId: u.property_id, unitNumber: u.unit_number, status: u.status } : null;
}

async function getUnitsByIds(ids) {
  const list = unique(ids);
  if (!list.length) return new Map();
  const r = await db.query('select id, property_id, unit_number, status from access.units where id = any($1::uuid[])', [list]);
  return new Map(r.rows.map((u) => [u.id, { id: u.id, propertyId: u.property_id, unitNumber: u.unit_number, status: u.status }]));
}

async function getPropertiesByIds(ids) {
  const list = unique(ids);
  if (!list.length) return new Map();
  const r = await db.query('select id, name from access.properties where id = any($1::uuid[])', [list]);
  return new Map(r.rows.map((p) => [p.id, { id: p.id, name: p.name }]));
}

/** Unit ids whose unit number contains the given text (used by the tenant search). */
async function unitIdsByNumber(text) {
  const escaped = String(text).replace(/[\\%_]/g, '\\$&');
  const r = await db.query("select id from access.units where unit_number ilike $1 escape '\\'", [`%${escaped}%`]);
  return r.rows.map((u) => u.id);
}

/** Atomic "Vacant -> Occupied". Returns false when somebody else got the unit first. */
async function claimUnit(id) {
  const r = await db.query("update access.units set status = 'Occupied', updated_at = now() where id = $1 and status = 'Vacant'", [id]);
  return r.rowCount === 1;
}

/** "Occupied -> Vacant" (lease terminated, or a failed lease creation is rolled back). */
async function releaseUnit(id) {
  const r = await db.query("update access.units set status = 'Vacant', updated_at = now() where id = $1 and status = 'Occupied'", [id]);
  return r.rowCount === 1;
}

/** Property ids the user may access (landlord: owned, manager: assigned). */
async function accessiblePropertyIds(user) {
  const r = user.role === 'landlord'
    ? await db.query('select id from access.properties where landlord_id = $1 and not archived', [user.id])
    : await db.query('select p.id from access.properties p join access.property_managers m on m.property_id = p.id where m.user_id = $1 and not p.archived', [user.id]);
  return r.rows.map((p) => p.id);
}

async function canAccessProperty(user, propertyId) {
  const ids = await accessiblePropertyIds(user);
  return ids.includes(String(propertyId));
}

/** Landlord + assigned managers of a property. */
async function getPropertyRecipients(propertyId) {
  const r = await db.query(
    `select landlord_id as id from access.properties where id = $1
     union select user_id from access.property_managers where property_id = $1`, [propertyId]);
  return r.rows.map((x) => x.id);
}

async function getUserEmail(userId) {
  const r = await db.query('select email from access.users where id = $1', [userId]);
  return r.rows[0] ? r.rows[0].email : null;
}

module.exports = {
  getUnit, getUnitsByIds, getPropertiesByIds, unitIdsByNumber,
  claimUnit, releaseUnit, accessiblePropertyIds, canAccessProperty,
  getPropertyRecipients, getUserEmail,
};

}
