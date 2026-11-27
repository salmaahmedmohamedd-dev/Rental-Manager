const crypto = require('crypto');
const { AppError } = require('../lib/errors');

function requireInternalSecret(req, res, next) {
  const expected = process.env.INTERNAL_JOBS_SECRET || '';
  const given = req.get('x-internal-secret') || '';
  const ok = expected.length > 0 && given.length === expected.length
    && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!ok) return next(new AppError(401, 'UNAUTHORIZED', 'This route is only for the team\'s services.'));
  return next();
}

module.exports = { requireInternalSecret };
