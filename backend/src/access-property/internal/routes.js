// Internal API of the Access & Property service (owner: Miriam).
// Called by the other services (Tenancy & Lease, Rent & Maintenance) instead of reading the
// `access` schema directly. Every route needs the x-internal-secret header (requireInternal below).
// Responses match the functions in backend/src/shared/accessClient.js one-to-one.
const express = require('express');
const db = require('../../db/pool');

const router = express.Router();
const MAX_IDS = 200;
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

/** "a,b,c" -> ['a','b','c'] (trimmed, unique, at most 200) */
const parseIds = (v) => [...new Set(String(v || '').split(',').map((s) => s.trim()).filter(Boolean))].slice(0, MAX_IDS);

const unitDto = (u) => ({ id: u.id, propertyId: u.property_id, unitNumber: u.unit_number, status: u.status });

// ---------------------------------------------------------------- guard
// Accepts either team secret: INTERNAL_SECRET (calls from the other services) or
// INTERNAL_JOBS_SECRET (scheduled jobs such as the Step Functions vacancy-check loop).
// Compared in constant time so the secret cannot be guessed from response timing.
const crypto = require('crypto');
function sameSecret(given, expected) {
  const a = Buffer.from(String(given || '')), b = Buffer.from(String(expected));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
function requireInternal(req, res, next) {
  const allowed = [process.env.INTERNAL_SECRET, process.env.INTERNAL_JOBS_SECRET].filter(Boolean);
  const given = req.headers['x-internal-secret'];
  if (!allowed.length || !allowed.some((s) => sameSecret(given, s))) return res.status(401).json({ message: 'Unauthorized' });
  next();
}
router.use(requireInternal);

// ---------------------------------------------------------------- units
// getUnit(id) -> unit | 404 (client returns null)
router.get('/units/:id', wrap(async (req, res) => {
  const r = await db.query('select id, property_id, unit_number, status from access.units where id = $1', [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ message: 'Unit not found' });
  res.json(unitDto(r.rows[0]));
}));

// getUnitsByIds(ids)     -> GET /internal/units?ids=a,b,c   -> [unit]   (client builds the Map)
// unitIdsByNumber(text)  -> GET /internal/units?number=12  -> [id]
router.get('/units', wrap(async (req, res) => {
  if (req.query.ids !== undefined) {
    const ids = parseIds(req.query.ids);
    if (!ids.length) return res.json([]);
    const r = await db.query('select id, property_id, unit_number, status from access.units where id = any($1::uuid[])', [ids]);
    return res.json(r.rows.map(unitDto));
  }
  if (req.query.number !== undefined) {
    const escaped = String(req.query.number).replace(/[\\%_]/g, '\\$&');
    const r = await db.query("select id from access.units where unit_number ilike $1 escape '\\'", [`%${escaped}%`]);
    return res.json(r.rows.map((u) => u.id));
  }
  res.status(400).json({ message: 'Use ?ids= or ?number=' });
}));

// claimUnit(id): atomic Vacant -> Occupied. Only one of two parallel calls can match status = 'Vacant'.
router.post('/units/:id/claim', wrap(async (req, res) => {
  const r = await db.query(
    "update access.units set status = 'Occupied', vacant_since = null, updated_at = now() where id = $1 and status = 'Vacant'",
    [req.params.id]);
  res.json({ claimed: r.rowCount === 1 });
}));

// releaseUnit(id): Occupied -> Vacant (lease ended, or a failed lease creation is rolled back).
router.post('/units/:id/release', wrap(async (req, res) => {
  const r = await db.query(
    "update access.units set status = 'Vacant', vacant_since = now(), updated_at = now() where id = $1 and status = 'Occupied'",
    [req.params.id]);
  res.json({ released: r.rowCount === 1 });
}));

// ---------------------------------------------------------------- properties
// getPropertiesByIds(ids) -> [{ id, name }]   (client builds the Map)
router.get('/properties', wrap(async (req, res) => {
  const ids = parseIds(req.query.ids);
  if (!ids.length) return res.json([]);
  const r = await db.query('select id, name from access.properties where id = any($1::uuid[])', [ids]);
  res.json(r.rows.map((p) => ({ id: p.id, name: p.name })));
}));

// getPropertyRecipients(propertyId) -> [userId]  (landlord + assigned managers)
router.get('/properties/:id/recipients', wrap(async (req, res) => {
  const r = await db.query(
    `select landlord_id as id from access.properties where id = $1
     union select user_id from access.property_managers where property_id = $1`, [req.params.id]);
  res.json(r.rows.map((x) => x.id));
}));

// ---------------------------------------------------------------- users
/** Property ids a user may access: landlord = owned, manager = assigned. Tenants: [] (their units come from leases). */
async function propertyIdsFor(userId) {
  const u = await db.query('select role, status from access.users where id = $1', [userId]);
  if (!u.rowCount) return null;
  const { role, status } = u.rows[0];
  if (status !== 'active') return [];
  let r;
  if (role === 'landlord') {
    r = await db.query('select id from access.properties where landlord_id = $1 and not archived', [userId]);
  } else if (role === 'manager') {
    r = await db.query(
      'select p.id from access.properties p join access.property_managers m on m.property_id = p.id where m.user_id = $1 and not p.archived',
      [userId]);
  } else {
    return [];
  }
  return r.rows.map((p) => p.id);
}

// accessiblePropertyIds(user) -> [propertyId]
router.get('/users/:id/properties', wrap(async (req, res) => {
  const ids = await propertyIdsFor(req.params.id);
  if (ids === null) return res.status(404).json({ message: 'User not found' });
  res.json(ids);
}));

// canAccessProperty(user, propertyId) -> { allowed }
router.get('/users/:id/properties/:propertyId', wrap(async (req, res) => {
  const ids = await propertyIdsFor(req.params.id);
  res.json({ allowed: Array.isArray(ids) && ids.includes(String(req.params.propertyId)) });
}));

// getUserEmail(userId) -> { email } | 404 (client returns null)
router.get('/users/:id/email', wrap(async (req, res) => {
  const r = await db.query('select email from access.users where id = $1', [req.params.id]);
  if (!r.rowCount) return res.status(404).json({ message: 'User not found' });
  res.json({ email: r.rows[0].email });
}));

// ---------------------------------------------------------------- jobs
// Daily vacancy check (feature 2). Triggered by EventBridge Scheduler / Step Functions with x-internal-secret.
// Safe to run more than once a day: each unit is alerted once per vacancy period.
router.post('/jobs/vacancy-check', wrap(async (_req, res) => {
  res.json({ ok: true, ...(await require('../vacancy/engine').runVacancyCheck()) });
}));

module.exports = router;
