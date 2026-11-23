// Internal API of the Access & Property service.
// Called by other services (Tenancy & Lease, Rent & Maintenance) with the x-internal-secret header.
// Mount it with:  app.use('/internal', internalAuth, createInternalRouter(pool));
//
// NOTE: check the response shapes against Salma's backend/src/shared/accessClient.js
// and adjust the res.json(...) lines if her stub expects different field names.

const express = require('express');

const MAX_IDS = 100;

// "a,b,c" -> ['a','b','c'] (trimmed, unique, max 100)
function parseIds(value) {
  if (!value) return [];
  return [...new Set(String(value).split(',').map(s => s.trim()).filter(Boolean))].slice(0, MAX_IDS);
}

// Column list kept in one place so every unit endpoint returns the same shape.
const UNIT_COLS = `id, property_id AS "propertyId", unit_number AS "unitNumber", floor, rooms,
  size_sqm AS "sizeSqm", monthly_rent AS "monthlyRent", status, vacant_since AS "vacantSince"`;

const PROPERTY_COLS = `id, name, address, area, type, landlord_id AS "landlordId",
  manager_id AS "managerId", archived`;

function createInternalRouter(pool) {
  const r = express.Router();
  const wrap = fn => (req, res, next) => fn(req, res).catch(next);

  // ---------- Units ----------

  // getUnit(id)
  r.get('/units/:id', wrap(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT ${UNIT_COLS} FROM access.units WHERE id::text = $1`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'unit not found' });
    res.json(rows[0]);
  }));

  // getUnitsByIds(ids)  ->  GET /internal/units?ids=a,b,c
  // unitIdsByNumber(n)  ->  GET /internal/units?number=...
  r.get('/units', wrap(async (req, res) => {
    if (req.query.ids !== undefined) {
      const ids = parseIds(req.query.ids);
      if (!ids.length) return res.json([]);
      const { rows } = await pool.query(
        `SELECT ${UNIT_COLS} FROM access.units WHERE id::text = ANY($1)`, [ids]);
      return res.json(rows);
    }
    if (req.query.number !== undefined) {
      const number = String(req.query.number).trim();
      if (!number) return res.json([]);
      const { rows } = await pool.query(
        `SELECT id FROM access.units WHERE unit_number ILIKE $1 ORDER BY unit_number LIMIT 50`,
        [`%${number}%`]);
      return res.json(rows.map(x => x.id));
    }
    res.status(400).json({ error: 'use ?ids= or ?number=' });
  }));

  // claimUnit(id): Vacant -> Occupied in ONE atomic UPDATE.
  // If two leases try at the same time, only one UPDATE matches status = 'Vacant'; the other gets 409.
  r.post('/units/:id/claim', wrap(async (req, res) => {
    const { rows } = await pool.query(
      `UPDATE access.units
          SET status = 'Occupied', vacant_since = NULL, updated_at = now()
        WHERE id::text = $1 AND status = 'Vacant'
        RETURNING ${UNIT_COLS}`, [req.params.id]);
    if (rows.length) return res.json(rows[0]);

    const exists = await pool.query(`SELECT status FROM access.units WHERE id::text = $1`, [req.params.id]);
    if (!exists.rows.length) return res.status(404).json({ error: 'unit not found' });
    res.status(409).json({ error: 'unit is not vacant', status: exists.rows[0].status });
  }));

  // releaseUnit(id): Occupied -> Vacant when a lease ends. Safe to call twice.
  r.post('/units/:id/release', wrap(async (req, res) => {
    const { rows } = await pool.query(
      `UPDATE access.units
          SET status = 'Vacant', vacant_since = now(), updated_at = now()
        WHERE id::text = $1 AND status = 'Occupied'
        RETURNING ${UNIT_COLS}`, [req.params.id]);
    if (rows.length) return res.json(rows[0]);

    const exists = await pool.query(`SELECT ${UNIT_COLS} FROM access.units WHERE id::text = $1`, [req.params.id]);
    if (!exists.rows.length) return res.status(404).json({ error: 'unit not found' });
    if (exists.rows[0].status === 'Vacant') return res.json(exists.rows[0]);   // already released
    res.status(409).json({ error: 'unit cannot be released', status: exists.rows[0].status });
  }));

  // ---------- Properties ----------

  // getPropertiesByIds(ids)
  r.get('/properties', wrap(async (req, res) => {
    const ids = parseIds(req.query.ids);
    if (!ids.length) return res.json([]);
    const { rows } = await pool.query(
      `SELECT ${PROPERTY_COLS} FROM access.properties WHERE id::text = ANY($1)`, [ids]);
    res.json(rows);
  }));

  // getPropertyRecipients(propertyId): landlord + assigned manager, active accounts only
  r.get('/properties/:id/recipients', wrap(async (req, res) => {
    const { rows } = await pool.query(
      `SELECT u.id, u.email, u.role
         FROM access.properties p
         JOIN access.users u ON u.id IN (p.landlord_id, p.manager_id)
        WHERE p.id::text = $1 AND u.status = 'active'`, [req.params.id]);
    if (!rows.length) {
      const exists = await pool.query(`SELECT 1 FROM access.properties WHERE id::text = $1`, [req.params.id]);
      if (!exists.rows.length) return res.status(404).json({ error: 'property not found' });
    }
    res.json(rows);
  }));

  // ---------- Users ----------

  // Property ids a user may access. Landlord: their own. Manager: assigned ones.
  // Tenants get [] here: their access comes from leases, which live in the Tenancy service.
  async function propertyIdsFor(userId) {
    const u = await pool.query(`SELECT role, status FROM access.users WHERE id::text = $1`, [userId]);
    if (!u.rows.length) return null;
    const { role, status } = u.rows[0];
    if (status !== 'active') return [];
    if (role === 'landlord') {
      const { rows } = await pool.query(
        `SELECT id FROM access.properties WHERE landlord_id::text = $1 AND NOT archived`, [userId]);
      return rows.map(x => x.id);
    }
    if (role === 'manager') {
      const { rows } = await pool.query(
        `SELECT id FROM access.properties WHERE manager_id::text = $1 AND NOT archived`, [userId]);
      return rows.map(x => x.id);
    }
    return [];
  }

  // accessiblePropertyIds(userId)
  r.get('/users/:id/properties', wrap(async (req, res) => {
    const ids = await propertyIdsFor(req.params.id);
    if (ids === null) return res.status(404).json({ error: 'user not found' });
    res.json(ids);
  }));

  // canAccessProperty(userId, propertyId) -> { allowed: true/false }
  r.get('/users/:id/properties/:propertyId', wrap(async (req, res) => {
    const ids = await propertyIdsFor(req.params.id);
    if (ids === null) return res.status(404).json({ error: 'user not found' });
    res.json({ allowed: ids.map(String).includes(String(req.params.propertyId)) });
  }));

  // getUserEmail(userId)
  r.get('/users/:id/email', wrap(async (req, res) => {
    const { rows } = await pool.query(`SELECT email FROM access.users WHERE id::text = $1`, [req.params.id]);
    if (!rows.length) return res.status(404).json({ error: 'user not found' });
    res.json({ email: rows[0].email });
  }));

  // Errors -> 500 without leaking SQL details
  r.use((err, req, res, next) => {
    console.error('[internal]', err);
    res.status(500).json({ error: 'internal error' });
  });

  return r;
}

module.exports = { createInternalRouter };
