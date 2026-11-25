// Managers API (landlord only) - part of FEATURE 3.
//   GET   /api/managers                 managers with workload, limit and utilisation
//   POST  /api/managers                 { name, email, password, maxWorkload? } -> creates the account,
//                                        then gives unassigned properties to the managers who have room
//   PATCH /api/managers/:id             { maxWorkload?, status? ('active'|'suspended') }
//                                        suspending re-assigns that manager's properties
//   POST  /api/properties/:id/manager   { managerId? } -> auto-assign (or assign the chosen manager)
const express = require('express');
const db = require('../../db/pool');
const { authenticate, authorize } = require('../../shared/auth');
const { hashPassword } = require('../auth/password');
const { assignProperty, assignUnassigned, releaseManager, candidates, DEFAULT_MAX } = require('./assign');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const bad = (res, errors) => res.status(400).json({ message: 'Invalid input', errors });

router.use(['/managers', '/properties/:id/manager'], authenticate, authorize('landlord'));
router.param('id', (req, res, next, id) => (UUID_RE.test(id) ? next() : res.status(404).json({ message: 'Not found' })));

function checkMax(v, errors) {
  if (v === undefined || v === null || v === '') return undefined;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 1000) { errors.push('maxWorkload must be a whole number from 1 to 1000'); return undefined; }
  return n;
}

async function managerList(landlordId) {
  const active = await candidates(db, landlordId);
  const suspended = await db.query(
    `select id, name, email from access.users where role = 'manager' and status = 'suspended' and landlord_id = $1 order by name`, [landlordId]);
  return [
    ...active.map((m) => ({
      id: m.id, _id: m.id, name: m.name, email: m.email, status: 'active',
      workload: m.workload, maxWorkload: m.max_workload, properties: m.properties,
      utilisation: Math.round(m.utilisation * 100), overloaded: m.workload > m.max_workload,
    })),
    ...suspended.rows.map((m) => ({ id: m.id, _id: m.id, name: m.name, email: m.email, status: 'suspended', workload: 0, properties: 0 })),
  ];
}

router.get('/managers', wrap(async (req, res) => res.json(await managerList(req.user.id))));

router.post('/managers', wrap(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const errors = [];
  if (!name || name.length > 100) errors.push('name is required (max 100 characters)');
  if (!EMAIL_RE.test(email) || email.length > 254) errors.push('a valid email is required');
  if (password.length < 8 || password.length > 128) errors.push('password must be 8-128 characters');
  const max = checkMax(req.body?.maxWorkload, errors) ?? DEFAULT_MAX;
  if (errors.length) return bad(res, errors);

  const passwordHash = await hashPassword(password);
  try {
    const result = await db.tx(async (c) => {
      const r = await c.query(
        `insert into access.users (name, email, password_hash, role, landlord_id) values ($1, $2, $3, 'manager', $4) returning id`,
        [name, email, passwordHash, req.user.id]);
      await c.query('insert into access.manager_settings (manager_id, max_workload) values ($1, $2)', [r.rows[0].id, max]);
      return { id: r.rows[0].id, ...(await assignUnassigned(c, req.user.id)) };
    });
    const manager = (await managerList(req.user.id)).find((m) => m.id === result.id);
    res.status(201).json({ manager, propertiesAssigned: result.assigned });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ message: 'An account with this email already exists' });
    throw err;
  }
}));

router.patch('/managers/:id', wrap(async (req, res) => {
  const errors = [];
  const max = checkMax(req.body?.maxWorkload, errors);
  const status = req.body?.status;
  if (status !== undefined && status !== 'active' && status !== 'suspended') errors.push("status must be 'active' or 'suspended'");
  if (errors.length) return bad(res, errors);

  const found = await db.query(
    `select id, status from access.users where id = $1 and role = 'manager' and landlord_id = $2`, [req.params.id, req.user.id]);
  if (!found.rowCount) return res.status(404).json({ message: 'Manager not found' });

  const moved = await db.tx(async (c) => {
    if (max !== undefined) {
      await c.query(
        `insert into access.manager_settings (manager_id, max_workload) values ($1, $2)
         on conflict (manager_id) do update set max_workload = excluded.max_workload`, [req.params.id, max]);
    }
    if (status && status !== found.rows[0].status) {
      await c.query('update access.users set status = $2, updated_at = now() where id = $1', [req.params.id, status]);
      if (status === 'suspended') return releaseManager(c, req.params.id, req.user.id);
      return assignUnassigned(c, req.user.id);   // re-activated: may take unassigned properties
    }
    return null;
  });
  const manager = (await managerList(req.user.id)).find((m) => m.id === req.params.id);
  res.json({ manager, ...(moved ? { propertiesReassigned: moved.assigned, propertiesUnassigned: moved.unassigned } : {}) });
}));

router.post('/properties/:id/manager', wrap(async (req, res) => {
  const owned = await db.query('select 1 from access.properties where id = $1 and landlord_id = $2 and not archived', [req.params.id, req.user.id]);
  if (!owned.rowCount) return res.status(404).json({ message: 'Property not found' });
  const managerId = req.body?.managerId;
  if (managerId !== undefined && !UUID_RE.test(String(managerId))) return bad(res, ['managerId is not valid']);
  const result = await db.tx((c) => assignProperty(c, req.params.id, { managerId }));
  if (!result.manager) return res.status(409).json({ message: result.reason });
  res.json(result);
}));

module.exports = router;
