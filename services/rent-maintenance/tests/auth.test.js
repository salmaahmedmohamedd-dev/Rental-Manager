const request = require('supertest');
const jwt = require('jsonwebtoken');
const { freshApp } = require('./helpers/setup');
const { password, ids } = require('./helpers/fixtures');
const { requireRole } = require('../middleware/auth');

let app;
beforeAll(async () => { app = await freshApp(); });

describe('login', () => {
  test('the service has no login of its own: POST /api/auth/login is Miriam\'s, so here it answers 404', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'landlord@example.com', password });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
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
