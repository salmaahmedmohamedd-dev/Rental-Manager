const bcrypt = require('bcryptjs');
const users = require('../models/users');
const { signToken } = require('../lib/auth');
const { AppError, validationError } = require('../lib/errors');

async function login(req, res, next) {
  try {
    const { email, password } = req.body || {};
    const details = {};
    if (typeof email !== 'string' || !email.trim()) details.email = 'Email is required.';
    if (typeof password !== 'string' || !password) details.password = 'Password is required.';
    if (Object.keys(details).length) throw validationError(details);

    const user = await users.findByEmail(email.trim());
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect.');
    }
    if (user.status !== 'active') {
      throw new AppError(403, 'ACCOUNT_SUSPENDED', 'This account is suspended. Contact your landlord.');
    }
    const publicUser = { id: user.id, name: user.name, email: user.email, role: user.role };
    res.status(200).json({ token: signToken(publicUser), user: publicUser });
  } catch (error) {
    next(error);
  }
}

module.exports = { login };
