const { query } = require('../lib/db');

async function findByEmail(email) {
  const rows = await query(
    'select id, name, email, password_hash, role, status from access.users where lower(email) = lower($1)', [email]
  );
  return rows[0] || null;
}

module.exports = { findByEmail };
