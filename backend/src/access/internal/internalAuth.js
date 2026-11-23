// Protects /internal routes: only other services that know the shared secret may call them.
// The secret comes from Secrets Manager / env (INTERNAL_SECRET), never from the code.
const crypto = require('crypto');

function internalAuth(req, res, next) {
  const expected = process.env.INTERNAL_SECRET || '';
  const given = req.get('x-internal-secret') || '';

  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  const ok = expected.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!ok) return res.status(401).json({ error: 'invalid internal secret' });
  next();
}

module.exports = { internalAuth };
