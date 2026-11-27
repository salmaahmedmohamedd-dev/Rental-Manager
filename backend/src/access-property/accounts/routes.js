// Tenant login accounts (Access & Property service - Miriam).
// Tenants do not register themselves: the landlord (or one of the landlord's managers) creates
// their login. The returned user id is what the Tenancy service stores as the tenant's userId,
// so the tenant can then log in and see their own notifications.
//
//   GET   /api/accounts/tenants            tenant accounts of the landlord          landlord, manager
//   POST  /api/accounts/tenants            { name, email, password }                 landlord, manager
//   PATCH /api/accounts/tenants/:id        { status: 'active' | 'suspended' }        landlord, manager
const express = require('express');
const db = require('../../db/pool');
const { authenticate, authorize } = require('../../shared/auth');
const { hashPassword } = require('../auth/password');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

router.use('/accounts/tenants', authenticate, authorize('landlord', 'manager'));
router.param('id', (req, res, next, id) => (UUID_RE.test(id) ? next() : res.status(404).json({ message: 'Not found' })));

/** The landlord whose tenants this user manages: the landlord themself, or a manager's landlord. */
async function landlordOf(user) {
  if (user.role === 'landlord') return user.id;
  const r = await db.query("select landlord_id from access.users where id = $1 and role = 'manager' and status = 'active'", [user.id]);
  return r.rows[0]?.landlord_id || null;
}
const dto = (u) => ({ id: u.id, _id: u.id, userId: u.id, name: u.name, email: u.email, status: u.status, createdAt: u.created_at });

router.get('/accounts/tenants', wrap(async (req, res) => {
  const landlordId = await landlordOf(req.user);
  if (!landlordId) return res.json([]);
  const r = await db.query(
    "select id, name, email, status, created_at from access.users where role = 'tenant' and landlord_id = $1 order by name", [landlordId]);
  res.json(r.rows.map(dto));
}));

router.post('/accounts/tenants', wrap(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const errors = [];
  if (!name || name.length > 100) errors.push('name is required (max 100 characters)');
  if (!EMAIL_RE.test(email) || email.length > 254) errors.push('a valid email is required');
  if (password.length < 8 || password.length > 128) errors.push('password must be 8-128 characters');
  if (errors.length) return res.status(400).json({ message: 'Invalid input', errors });

  const landlordId = await landlordOf(req.user);
  if (!landlordId) return res.status(403).json({ message: 'Forbidden' });
  try {
    const r = await db.query(
      `insert into access.users (name, email, password_hash, role, landlord_id) values ($1, $2, $3, 'tenant', $4)
       returning id, name, email, status, created_at`, [name, email, await hashPassword(password), landlordId]);
    res.status(201).json(dto(r.rows[0]));
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ message: 'An account with this email already exists' });
    throw err;
  }
}));

router.patch('/accounts/tenants/:id', wrap(async (req, res) => {
  const status = req.body?.status;
  if (status !== 'active' && status !== 'suspended') return res.status(400).json({ message: 'Invalid input', errors: ["status must be 'active' or 'suspended'"] });
  const landlordId = await landlordOf(req.user);
  const r = await db.query(
    `update access.users set status = $3, updated_at = now() where id = $1 and role = 'tenant' and landlord_id = $2
     returning id, name, email, status, created_at`, [req.params.id, landlordId, status]);
  if (!r.rowCount) return res.status(404).json({ message: 'Tenant account not found' });
  res.json(dto(r.rows[0]));
}));

module.exports = router;
