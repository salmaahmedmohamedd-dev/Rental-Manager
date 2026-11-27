const request = require('supertest');
const { freshApp } = require('./helpers/setup');
const { password, ids } = require('./helpers/fixtures');
const { verifyToken } = require('../lib/auth');
const { query } = require('../lib/db');
const { withTestLogin } = require('../scripts/test-login');

let api;
beforeAll(async () => { api = withTestLogin(await freshApp()); });

describe('test-only login of the throwaway test API (scripts/test-login.js)', () => {
  test('a seed user gets a token carrying their role', async () => {
    const res = await request(api).post('/api/auth/login').send({ email: 'landlord@example.com', password });
    expect(res.status).toBe(200);
    expect(res.body.user).toEqual({ id: ids.landlord, name: 'Karim Nabil', email: 'landlord@example.com', role: 'landlord' });
    expect(verifyToken(res.body.token)).toMatchObject({ id: ids.landlord, role: 'landlord' });
  });

  test('email is not case sensitive', async () => {
    const res = await request(api).post('/api/auth/login').send({ email: 'Ali@Example.com', password });
    expect(res.status).toBe(200);
  });

  test('wrong password and unknown email both answer 401 INVALID_CREDENTIALS', async () => {
    for (const body of [{ email: 'landlord@example.com', password: 'nope' }, { email: 'who@example.com', password }]) {
      const res = await request(api).post('/api/auth/login').send(body);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    }
  });

  test('missing fields answer 400 with a message per field', async () => {
    const res = await request(api).post('/api/auth/login').send({ password });
    expect(res.status).toBe(400);
    expect(res.body.error.details.email).toBeDefined();
  });

  test('a suspended account answers 403 ACCOUNT_SUSPENDED', async () => {
    await query("update access.users set status = 'suspended' where id = $1", [ids.bobUser]);
    const res = await request(api).post('/api/auth/login').send({ email: 'bob@example.com', password });
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('ACCOUNT_SUSPENDED');
    await query("update access.users set status = 'active' where id = $1", [ids.bobUser]);
  });
});
