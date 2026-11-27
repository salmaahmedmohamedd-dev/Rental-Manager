const { verifyToken } = require('../lib/auth');
const { AppError, forbidden } = require('../lib/errors');

function requireAuth(req, res, next) {
  const header = req.get('Authorization') || '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(new AppError(401, 'UNAUTHORIZED', 'Please log in first.'));
  }
  try {
    const payload = verifyToken(token);
    const id = payload.id || payload.sub;
    if (!id || !['landlord', 'manager', 'tenant'].includes(payload.role)) throw new Error('bad token');
    req.user = { id, role: payload.role };
    return next();
  } catch {
    return next(new AppError(401, 'UNAUTHORIZED', 'Your session is invalid or has expired. Please log in again.'));
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) return next(forbidden('Your role cannot do this.'));
    return next();
  };
}

module.exports = { requireAuth, requireRole };
