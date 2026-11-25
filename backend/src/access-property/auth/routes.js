// Public auth API of the Access & Property service (owner: Miriam).
//   POST /api/auth/register  { name, email, password }  -> 201 { token, user }   (creates a landlord account)
//   POST /api/auth/login     { email, password }        -> 200 { token, user }
//   GET  /api/auth/me        Authorization: Bearer <token> -> 200 { user }
// Tokens come from shared/auth.signToken, so every service accepts them with shared/auth.authenticate.
// Managers and tenants do not register themselves: the landlord creates their accounts (user management).
const express = require('express');
const db = require('../../db/pool');
const { signToken, authenticate } = require('../../shared/auth');
const { hashPassword, verifyPassword, DUMMY_HASH } = require('./password');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res).catch(next);

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normEmail = (v) => String(v || '').trim().toLowerCase();

const userDto = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, status: u.status, landlordId: u.landlord_id || null });

// ---- simple login rate limit: 10 failed attempts per email+IP per 15 minutes (per Lambda container)
const WINDOW_MS = 15 * 60 * 1000, MAX_FAILS = 10;
const fails = new Map();
const keyOf = (req, email) => `${req.ip}|${email}`;
function tooManyFails(key) {
  const f = fails.get(key);
  if (!f) return false;
  if (Date.now() - f.first > WINDOW_MS) { fails.delete(key); return false; }
  return f.count >= MAX_FAILS;
}
function recordFail(key) {
  const f = fails.get(key);
  if (!f || Date.now() - f.first > WINDOW_MS) fails.set(key, { first: Date.now(), count: 1 });
  else f.count += 1;
}

// ---------------------------------------------------------------- register (landlords)
router.post('/register', wrap(async (req, res) => {
  const name = String(req.body?.name || '').trim();
  const email = normEmail(req.body?.email);
  const password = String(req.body?.password || '');

  const errors = [];
  if (!name || name.length > 100) errors.push('name is required (max 100 characters)');
  if (!EMAIL_RE.test(email) || email.length > 254) errors.push('a valid email is required');
  if (password.length < 8 || password.length > 128) errors.push('password must be 8-128 characters');
  if (errors.length) return res.status(400).json({ message: 'Invalid input', errors });

  const passwordHash = await hashPassword(password);
  try {
    const r = await db.query(
      `insert into access.users (name, email, password_hash, role) values ($1, $2, $3, 'landlord')
       returning id, name, email, role, status, landlord_id`, [name, email, passwordHash]);
    const user = r.rows[0];
    res.status(201).json({ token: signToken(user), user: userDto(user) });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ message: 'An account with this email already exists' });
    throw err;
  }
}));

// ---------------------------------------------------------------- login (all roles)
router.post('/login', wrap(async (req, res) => {
  const email = normEmail(req.body?.email);
  const password = String(req.body?.password || '');
  if (!email || !password) return res.status(400).json({ message: 'Email and password are required' });

  const key = keyOf(req, email);
  if (tooManyFails(key)) return res.status(429).json({ message: 'Too many failed attempts, try again later' });

  const r = await db.query(
    'select id, name, email, role, status, landlord_id, password_hash from access.users where email = $1', [email]);
  const user = r.rows[0];
  const ok = await verifyPassword(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok) {
    recordFail(key);
    return res.status(401).json({ message: 'Invalid email or password' });
  }
  if (user.status !== 'active') return res.status(403).json({ message: 'This account is suspended' });

  fails.delete(key);
  res.json({ token: signToken(user), user: userDto(user) });
}));

// ---------------------------------------------------------------- current user
router.get('/me', authenticate, wrap(async (req, res) => {
  const r = await db.query('select id, name, email, role, status, landlord_id from access.users where id = $1', [req.user.id]);
  const user = r.rows[0];
  if (!user || user.status !== 'active') return res.status(401).json({ message: 'Account not available' });
  res.json({ user: userDto(user) });
}));

module.exports = router;
