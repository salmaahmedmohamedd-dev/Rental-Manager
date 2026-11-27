const jwt = require('jsonwebtoken');

function secret() {
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not set');
  return process.env.JWT_SECRET;
}

function signToken(user) {
  return jwt.sign({ id: String(user.id), role: user.role }, secret(), { algorithm: 'HS256', expiresIn: '8h' });
}

function verifyToken(token) {
  return jwt.verify(token, secret(), { algorithms: ['HS256'] });
}

module.exports = { signToken, verifyToken };
