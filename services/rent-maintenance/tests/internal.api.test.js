const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');

let app;
const SECRET = 'team-secret-for-tests';
const overdue = (secret) => {
  const call = request(app).get('/internal/rent-charges?status=Overdue');
  return secret === undefined ? call : call.set('x-internal-secret', secret);
};

beforeAll(async () => { app = await freshApp(); });
beforeEach(() => { process.env.INTERNAL_JOBS_SECRET = SECRET; });
afterAll(() => { delete process.env.INTERNAL_JOBS_SECRET; });

test('Salma\'s daily job gets every overdue charge as { id, month, leaseId }', async () => {
  const res = await overdue(SECRET);
  expect(res.status).toBe(200);
  const fromApi = await request(app).get('/api/rent-charges?status=Overdue').set('Authorization', tokenFor('landlord'));
  expect(res.body.map((c) => c.id).sort()).toEqual(fromApi.body.map((c) => c.id).sort());
  expect(res.body.length).toBeGreaterThan(0);
  for (const charge of res.body) {
    expect(Object.keys(charge).sort()).toEqual(['id', 'leaseId', 'month']);
    expect(charge.month).toMatch(/^\d{4}-\d{2}$/);
  }
});

test('a missing or wrong team secret answers 401', async () => {
  expect((await overdue()).status).toBe(401);
  expect((await overdue('wrong')).status).toBe(401);
  expect((await overdue(`${SECRET}x`)).status).toBe(401);
});

test('the route is closed when no team secret is set', async () => {
  delete process.env.INTERNAL_JOBS_SECRET;
  expect((await overdue('')).status).toBe(401);
  expect((await overdue(SECRET)).status).toBe(401);
});

test('a user login does not open the internal route', async () => {
  const res = await request(app).get('/internal/rent-charges?status=Overdue').set('Authorization', tokenFor('landlord'));
  expect(res.status).toBe(401);
});

test('only status=Overdue is supported', async () => {
  const res = await request(app).get('/internal/rent-charges?status=Paid').set('x-internal-secret', SECRET);
  expect(res.status).toBe(400);
  expect(res.body.error.code).toBe('VALIDATION_ERROR');
});

test('Miriam\'s token format { id, role } is accepted and a token without an id is refused', async () => {
  const jwt = require('jsonwebtoken');
  const miriam = jwt.sign({ id: 'a0000000-0000-4000-8000-000000000001', role: 'landlord' }, process.env.JWT_SECRET, { expiresIn: '8h' });
  expect((await request(app).get('/api/rent-charges').set('Authorization', `Bearer ${miriam}`)).status).toBe(200);
  const noId = jwt.sign({ role: 'landlord' }, process.env.JWT_SECRET, { expiresIn: '8h' });
  expect((await request(app).get('/api/rent-charges').set('Authorization', `Bearer ${noId}`)).status).toBe(401);
  const badRole = jwt.sign({ id: 'a0000000-0000-4000-8000-000000000001', role: 'admin' }, process.env.JWT_SECRET, { expiresIn: '8h' });
  expect((await request(app).get('/api/rent-charges').set('Authorization', `Bearer ${badRole}`)).status).toBe(401);
});
