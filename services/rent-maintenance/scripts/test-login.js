const express = require('express');
const bcrypt = require('bcryptjs');
const { query } = require('../lib/db');
const { signToken } = require('../lib/auth');

async function login(req, res) {
  const { email, password } = req.body || {};
  const details = {};
  if (typeof email !== 'string' || !email.trim()) details.email = 'Email is required.';
  if (typeof password !== 'string' || !password) details.password = 'Password is required.';
  if (Object.keys(details).length) {
    return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'Some fields are not valid.', details } });
  }
  const [user] = await query(
    'select id, name, email, password_hash, role, status from access.users where lower(email) = lower($1)', [email.trim()]
  );
  if (!user || !user.password_hash || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: { code: 'INVALID_CREDENTIALS', message: 'Email or password is incorrect.' } });
  }
  if (user.status !== 'active') {
    return res.status(403).json({ error: { code: 'ACCOUNT_SUSPENDED', message: 'This account is suspended.' } });
  }
  const publicUser = { id: user.id, name: user.name, email: user.email, role: user.role };
  return res.status(200).json({ token: signToken(publicUser), user: publicUser });
}

function withTestLogin(app) {
  const outer = express();
  outer.post('/api/auth/login', express.json(), (req, res, next) => login(req, res).catch(next));
  outer.use(app);
  return outer;
}

module.exports = { withTestLogin };
