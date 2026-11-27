const request = require('supertest');
const jwt = require('jsonwebtoken');
const { freshApp } = require('./helpers/setup');
const { password, ids } = require('./helpers/fixtures');
const { verifyToken } = require('../lib/auth');
const { requireRole } = require('../middleware/auth');
const { query } = require('../lib/db');

let app;
beforeAll(async () => { app = await freshApp(); });

describe('POST /api/auth/login (temporary stand-in)', () => {
  test('a seed user gets a token carrying their role', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'landlord@example.com', password });
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ id: ids.landlord, name: 'Karim Nabil', email: 'landlord@example.com', role: 'landlord' });
    expect(verifyToken(res.body.token)).toMatchObject({ id: ids.landlord, role: 'landlord' });
  });

  test('email is not case sensitive', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'Ali@Example.com', password });
    expect(res.status).toBe(200);
  });

  test('wrong password and unknown email both answer 401 INVALID_CREDENTIALS', async () => {
    for (const body of [{ email: 'landlord@example.com', password: 'nope' }, { email: 'who@example.com', password }]) {
      const res = await request(app).post('/api/auth/login').send(body);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    }
  });

  test('missing fields answer 400 with a message per field', async () => {
    const res = await request(app).post('/api/auth/login').send({ password });
    expect(res.status).toBe(400);
    expect(res.body.error.details.email).toBeDefined();
  });

  test('a suspended account answers 403 ACCOUNT_SUSPENDED', async () => {
    await query("update access.users set status = 'suspended' where id = $1", [ids.bobUser]);
    const res = await request(app).post('/api/auth/login').send({ email: 'bob@example.com', password });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    await query("update access.users set status = 'active' where id = $1", [ids.bobUser]);
  });
});

describe('protected routes', () => {
  test('no token, a junk token and an expired token all answer 401', async () => {
    const expired = jwt.sign({ sub: ids.landlord, role: 'landlord' }, process.env.JWT_SECRET, { expiresIn: -1 });
    for (const header of [undefined, 'Bearer junk', `Bearer ${expired}`]) {
      const req = request(app).get('/api/rm/scope');
      if (header) req.set('Authorization', header);
      const res = await req;
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHORIZED');
    }
  });

  test('requireRole passes a 403 to next() for other roles', () => {
    const next = jest.fn();
    requireRole('landlord', 'manager')({ user: { role: 'tenant' } }, {}, next);
    expect(next.mock.calls[0][0]).toMatchObject({ status: 403, code: 'FORBIDDEN' });
    const ok = jest.fn();
    requireRole('landlord')({ user: { role: 'landlord' } }, {}, ok);
    expect(ok).toHaveBeenCalledWith();
  });
});
