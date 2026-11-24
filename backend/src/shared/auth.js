// SHARED CONTRACT (owner: Miriam): JWT auth + role checks + property scoping.
// Property scoping now goes through accessClient instead of reading Mongoose models.
const jwt = require('jsonwebtoken');
const access = require('./accessClient');

const secret = () => process.env.JWT_SECRET || 'dev-secret';

function authenticate(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: 'Authentication required' });
  try {
    const p = jwt.verify(token, secret());
    req.user = { id: p.id, role: p.role };
    next();
  } catch {
    res.status(401).json({ message: 'Invalid or expired token' });
  }
}

const authorize = (...roles) => (req, res, next) =>
  roles.includes(req.user.role) ? next() : res.status(403).json({ message: 'Forbidden' });

const accessiblePropertyIds = (user) => access.accessiblePropertyIds(user);
const canAccessProperty = (user, propertyId) => access.canAccessProperty(user, propertyId);

const signToken = (user) => jwt.sign({ id: String(user.id), role: user.role }, secret(), { expiresIn: '8h' });

module.exports = { authenticate, authorize, accessiblePropertyIds, canAccessProperty, signToken };
