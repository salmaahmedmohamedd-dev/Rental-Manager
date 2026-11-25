// Public Properties & Units API of the Access & Property service (owner: Miriam).
// Everything needs a JWT. Who sees what:
//   landlord -> the properties they own          (can create / edit / archive, add units)
//   manager  -> the properties assigned to them   (can view and edit units, change unit status)
//   tenant   -> nothing here (403)
//
//   GET    /api/properties                     list + unit counts
//   POST   /api/properties                     { name, address, type?, area? }          landlord
//          (fills area + coordinates from the address and auto-assigns a manager - features 1 and 3)
//   GET    /api/properties/:id                 one property + unit counts
//   PUT    /api/properties/:id                 { name?, address?, type?, area? }        landlord
//   DELETE /api/properties/:id                 archive (409 if a unit is Occupied)       landlord
//   GET    /api/properties/:id/units           units of a property (?status=Vacant)
//   POST   /api/properties/:id/units           { unitNumber, floor?, rooms?, sizeSqm?, monthlyRent }   landlord
//   GET    /api/units/:id                      one unit
//   PUT    /api/units/:id                      { unitNumber?, floor?, rooms?, sizeSqm?, monthlyRent? } landlord, manager
//   PATCH  /api/units/:id/status               { status: 'Vacant' | 'Under Maintenance' }               landlord, manager
//          ('Occupied' is only set by the Tenancy service when a lease is created - see /internal/units/:id/claim)
const express = require('express');
const db = require('../../db/pool');
const { authenticate, authorize } = require('../../shared/auth');
const { geocode } = require('../lib/geocode');
const { assignProperty } = require('../managers/assign');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const staff = authorize('landlord', 'manager');
const landlordOnly = authorize('landlord');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ['Vacant', 'Occupied', 'Under Maintenance'];

router.use(['/properties', '/units'], authenticate, staff);
// Malformed ids -> 404 instead of a database error.
router.param('id', (req, res, next, id) => (UUID_RE.test(id) ? next() : res.status(404).json({ message: 'Not found' })));

// ---------------------------------------------------------------- output shapes
// Both `id` and `_id`, like Salma's presenters, so her lease page works unchanged.
const num = (v) => (v === null || v === undefined ? null : Number(v));
const propertyDto = (p) => ({
  _id: p.id, id: p.id, name: p.name, address: p.address, type: p.type, area: p.area,
  latitude: num(p.latitude), longitude: num(p.longitude), landlordId: p.landlord_id, archived: p.archived,
  managers: p.managers || [],
  units: { total: Number(p.total || 0), vacant: Number(p.vacant || 0), occupied: Number(p.occupied || 0), maintenance: Number(p.maintenance || 0) },
  createdAt: p.created_at, updatedAt: p.updated_at,
});
const unitDto = (u) => ({
  _id: u.id, id: u.id, propertyId: u.property_id, unitNumber: u.unit_number, floor: u.floor, rooms: u.rooms,
  sizeSqm: num(u.size_sqm), monthlyRent: num(u.monthly_rent), status: u.status, vacantSince: u.vacant_since,
  createdAt: u.created_at, updatedAt: u.updated_at,
});

// ---------------------------------------------------------------- access rules
// Ids of the (not archived) properties this user may see.
const ACCESSIBLE = `
  select p.id from access.properties p
   where not p.archived and (
         (p.landlord_id = $1 and $2 = 'landlord')
      or ($2 = 'manager' and exists (select 1 from access.property_managers pm where pm.property_id = p.id and pm.user_id = $1)))`;

const PROPERTY_SELECT = `
  select p.*,
         count(u.id) as total,
         count(u.id) filter (where u.status = 'Vacant') as vacant,
         count(u.id) filter (where u.status = 'Occupied') as occupied,
         count(u.id) filter (where u.status = 'Under Maintenance') as maintenance,
         (select coalesce(json_agg(json_build_object('id', m.id, 'name', m.name) order by m.name), '[]')
            from access.property_managers pm join access.users m on m.id = pm.user_id
           where pm.property_id = p.id) as managers
    from access.properties p
    left join access.units u on u.property_id = p.id`;

async function loadProperty(user, id) {
  const r = await db.query(`${PROPERTY_SELECT} where p.id = $3 and p.id in (${ACCESSIBLE}) group by p.id`, [user.id, user.role, id]);
  return r.rows[0] || null;
}
async function loadUnit(user, id) {
  const r = await db.query(`select u.* from access.units u where u.id = $3 and u.property_id in (${ACCESSIBLE})`, [user.id, user.role, id]);
  return r.rows[0] || null;
}

// ---------------------------------------------------------------- validation
const text = (v) => (v === undefined || v === null ? undefined : String(v).trim());
function checkProperty(body, partial) {
  const out = {}, errors = [];
  for (const [key, max, required] of [['name', 100, true], ['address', 200, true], ['type', 50, false], ['area', 100, false]]) {
    const v = text(body[key]);
    if (v === undefined) { if (required && !partial) errors.push(`${key} is required`); continue; }
    if (required && !v) { errors.push(`${key} is required`); continue; }
    if (v.length > max) { errors.push(`${key} must be at most ${max} characters`); continue; }
    out[key] = v || null;
  }
  return { out, errors };
}
function checkUnit(body, partial) {
  const out = {}, errors = [];
  const unitNumber = text(body.unitNumber);
  if (unitNumber !== undefined) {
    if (!unitNumber || unitNumber.length > 20) errors.push('unitNumber is required (max 20 characters)');
    else out.unit_number = unitNumber;
  } else if (!partial) errors.push('unitNumber is required');

  const numbers = [['floor', 'floor', -5, 200, true], ['rooms', 'rooms', 0, 50, true], ['sizeSqm', 'size_sqm', 1, 100000, false]];
  for (const [key, col, min, max, int] of numbers) {
    if (body[key] === undefined || body[key] === null || body[key] === '') continue;
    const n = Number(body[key]);
    if (!Number.isFinite(n) || n < min || n > max || (int && !Number.isInteger(n))) errors.push(`${key} must be ${int ? 'a whole number' : 'a number'} between ${min} and ${max}`);
    else out[col] = n;
  }
  if (body.monthlyRent !== undefined) {
    const n = Number(body.monthlyRent);
    if (!Number.isFinite(n) || n <= 0 || n > 10000000) errors.push('monthlyRent must be greater than 0');
    else out.monthly_rent = Math.round(n * 100) / 100;
  } else if (!partial) errors.push('monthlyRent is required');
  return { out, errors };
}
const bad = (res, errors) => res.status(400).json({ message: 'Invalid input', errors });

// Builds "a = $4, b = $5" for an UPDATE.
function setClause(fields, start) {
  const keys = Object.keys(fields);
  return { sql: keys.map((k, i) => `${k} = $${start + i}`).join(', '), values: keys.map((k) => fields[k]) };
}

// ================================================================ properties
router.get('/properties', wrap(async (req, res) => {
  const r = await db.query(`${PROPERTY_SELECT} where p.id in (${ACCESSIBLE}) group by p.id order by p.name`, [req.user.id, req.user.role]);
  res.json(r.rows.map(propertyDto));
}));

router.post('/properties', landlordOnly, wrap(async (req, res) => {
  const { out, errors } = checkProperty(req.body || {}, false);
  if (errors.length) return bad(res, errors);
  const geo = await geocode(out.address);   // null when the address is not found or Nominatim is down
  const r = await db.query(
    `insert into access.properties (name, address, type, area, latitude, longitude, landlord_id)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [out.name, out.address, out.type ?? null, out.area ?? geo?.area ?? null, geo?.latitude ?? null, geo?.longitude ?? null, req.user.id]);
  const assignment = await db.tx((c) => assignProperty(c, r.rows[0].id));
  res.status(201).json({ ...propertyDto(await loadProperty(req.user, r.rows[0].id)), assignment });
}));

router.get('/properties/:id', wrap(async (req, res) => {
  const p = await loadProperty(req.user, req.params.id);
  if (!p) return res.status(404).json({ message: 'Property not found' });
  res.json(propertyDto(p));
}));

router.put('/properties/:id', landlordOnly, wrap(async (req, res) => {
  if (!(await loadProperty(req.user, req.params.id))) return res.status(404).json({ message: 'Property not found' });
  const { out, errors } = checkProperty(req.body || {}, true);
  if (errors.length) return bad(res, errors);
  if (out.address) {   // new address -> new coordinates (and area, unless the landlord typed one)
    const geo = await geocode(out.address);
    out.latitude = geo?.latitude ?? null;
    out.longitude = geo?.longitude ?? null;
    if (out.area === undefined && geo?.area) out.area = geo.area;
  }
  if (Object.keys(out).length) {
    const s = setClause(out, 2);
    await db.query(`update access.properties set ${s.sql}, updated_at = now() where id = $1`, [req.params.id, ...s.values]);
  }
  res.json(propertyDto(await loadProperty(req.user, req.params.id)));
}));

// Archive instead of delete: leases and payments in the other services still point at this property.
// Not allowed while a unit is Occupied (it has an active lease). Done in one statement, so a lease
// created at the same moment cannot slip through between the check and the update.
router.delete('/properties/:id', landlordOnly, wrap(async (req, res) => {
  if (!(await loadProperty(req.user, req.params.id))) return res.status(404).json({ message: 'Property not found' });
  const r = await db.query(
    `update access.properties p set archived = true, updated_at = now()
      where p.id = $1 and not exists (select 1 from access.units u where u.property_id = p.id and u.status = 'Occupied')
      returning id`, [req.params.id]);
  if (!r.rowCount) return res.status(409).json({ message: 'This property has occupied units. End their leases before archiving it.' });
  res.json({ archived: true });
}));

// ================================================================ units
router.get('/properties/:id/units', wrap(async (req, res) => {
  if (!(await loadProperty(req.user, req.params.id))) return res.status(404).json({ message: 'Property not found' });
  const status = req.query.status;
  if (status !== undefined && !STATUSES.includes(status)) return bad(res, [`status must be one of: ${STATUSES.join(', ')}`]);
  const r = await db.query(
    `select * from access.units where property_id = $1 and ($2::text is null or status = $2)
      order by length(unit_number), unit_number`, [req.params.id, status ?? null]);
  res.json(r.rows.map(unitDto));
}));

router.post('/properties/:id/units', landlordOnly, wrap(async (req, res) => {
  if (!(await loadProperty(req.user, req.params.id))) return res.status(404).json({ message: 'Property not found' });
  const { out, errors } = checkUnit(req.body || {}, false);
  if (errors.length) return bad(res, errors);
  try {
    const r = await db.query(
      `insert into access.units (property_id, unit_number, floor, rooms, size_sqm, monthly_rent, status, vacant_since)
       values ($1, $2, $3, $4, $5, $6, 'Vacant', now()) returning *`,
      [req.params.id, out.unit_number, out.floor ?? null, out.rooms ?? null, out.size_sqm ?? null, out.monthly_rent]);
    res.status(201).json(unitDto(r.rows[0]));
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ message: `Unit ${out.unit_number} already exists in this property` });
    throw err;
  }
}));

router.get('/units/:id', wrap(async (req, res) => {
  const u = await loadUnit(req.user, req.params.id);
  if (!u) return res.status(404).json({ message: 'Unit not found' });
  res.json(unitDto(u));
}));

router.put('/units/:id', wrap(async (req, res) => {
  if (!(await loadUnit(req.user, req.params.id))) return res.status(404).json({ message: 'Unit not found' });
  if (req.body?.status !== undefined) return bad(res, ['use PATCH /api/units/:id/status to change the status']);
  const { out, errors } = checkUnit(req.body || {}, true);
  if (errors.length) return bad(res, errors);
  if (!Object.keys(out).length) return res.json(unitDto(await loadUnit(req.user, req.params.id)));
  const s = setClause(out, 2);
  try {
    const r = await db.query(`update access.units set ${s.sql}, updated_at = now() where id = $1 returning *`, [req.params.id, ...s.values]);
    res.json(unitDto(r.rows[0]));
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ message: `Unit ${out.unit_number} already exists in this property` });
    throw err;
  }
}));

// Staff may only switch between Vacant and Under Maintenance. Occupied belongs to leases:
// an Occupied unit cannot be changed here, and nobody can set Occupied by hand.
router.patch('/units/:id/status', wrap(async (req, res) => {
  const to = req.body?.status;
  if (to !== 'Vacant' && to !== 'Under Maintenance') return bad(res, ["status must be 'Vacant' or 'Under Maintenance' (Occupied is set by leases)"]);
  const before = await loadUnit(req.user, req.params.id);
  if (!before) return res.status(404).json({ message: 'Unit not found' });
  const r = await db.query(
    `update access.units
        set status = $2,
            vacant_since = case when $2 = 'Vacant' and status <> 'Vacant' then now() when $2 = 'Vacant' then vacant_since else null end,
            updated_at = now()
      where id = $1 and status <> 'Occupied' returning *`, [req.params.id, to]);
  if (!r.rowCount) return res.status(409).json({ message: 'This unit is Occupied by a lease. End the lease first.' });
  res.json(unitDto(r.rows[0]));
}));

module.exports = router;
