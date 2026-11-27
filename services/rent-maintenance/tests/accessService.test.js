const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const { ids, users } = require('./helpers/fixtures');
const { getScope } = require('../lib/access');

const BASE = 'http://access.test';
let app;
let fetchSpy;
const answer = (body, status = 200) => Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });

beforeAll(async () => { app = await freshApp(); });
beforeEach(() => {
  process.env.ACCESS_SERVICE_URL = `${BASE}/`;
  process.env.INTERNAL_SECRET = 'miriam-secret';
  fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() => answer([ids.palm]));
});
afterEach(() => {
  fetchSpy.mockRestore();
  delete process.env.ACCESS_SERVICE_URL;
  delete process.env.INTERNAL_SECRET;
  delete process.env.INTERNAL_JOBS_SECRET;
});

test('a landlord\'s properties come from Miriam\'s /internal/users/:id/properties with the team secret', async () => {
  const scope = await getScope(users.landlord);
  expect(scope).toEqual({ role: 'landlord', propertyIds: [ids.palm], tenantId: null });
  const [url, options] = fetchSpy.mock.calls[0];
  expect(String(url)).toBe(`${BASE}/internal/users/${ids.landlord}/properties`);
  expect(options.headers['x-internal-secret']).toBe('miriam-secret');
});

test('a manager\'s properties come from Miriam\'s service too', async () => {
  fetchSpy.mockImplementation(() => answer([ids.nile]));
  expect(await getScope(users.manager)).toEqual({ role: 'manager', propertyIds: [ids.nile], tenantId: null });
});

test('INTERNAL_JOBS_SECRET is used when INTERNAL_SECRET is not set, like Salma\'s client', async () => {
  delete process.env.INTERNAL_SECRET;
  process.env.INTERNAL_JOBS_SECRET = 'team-jobs-secret';
  await getScope(users.landlord);
  expect(fetchSpy.mock.calls[0][1].headers['x-internal-secret']).toBe('team-jobs-secret');
});

test('an unknown user (404) gets no properties', async () => {
  fetchSpy.mockImplementation(() => answer({ message: 'Not found' }, 404));
  expect((await getScope(users.landlord)).propertyIds).toEqual([]);
});

test('if Miriam\'s service fails or sends something odd, access is refused with 503, never guessed', async () => {
  for (const failure of [() => answer({ message: 'Unauthorized' }, 401), () => Promise.reject(new Error('down')), () => answer({ not: 'a list' })]) {
    fetchSpy.mockImplementation(failure);
    await expect(getScope(users.landlord)).rejects.toMatchObject({ status: 503, code: 'ACCESS_SERVICE_UNAVAILABLE' });
  }
});

test('a tenant\'s access still comes from their lease, without calling Miriam\'s service', async () => {
  const scope = await getScope(users.ali);
  expect(scope.role).toBe('tenant');
  expect(scope.propertyIds).toEqual([ids.palm]);
  expect(fetchSpy).not.toHaveBeenCalled();
});

test('through the API, a landlord only sees the charges of the properties Miriam\'s service allows', async () => {
  const res = await request(app).get('/api/rent-charges').set('Authorization', tokenFor('landlord'));
  expect(res.status).toBe(200);
  expect(res.body.length).toBeGreaterThan(0);
  expect(new Set(res.body.map((c) => c.property.id))).toEqual(new Set([ids.palm]));
});

test('through the API, an unavailable access service answers 503', async () => {
  fetchSpy.mockImplementation(() => Promise.reject(new Error('down')));
  const res = await request(app).get('/api/rent-charges').set('Authorization', tokenFor('landlord'));
  expect(res.status).toBe(503);
  expect(res.body.error.code).toBe('ACCESS_SERVICE_UNAVAILABLE');
});

test('without ACCESS_SERVICE_URL the same question is answered from the database', async () => {
  delete process.env.ACCESS_SERVICE_URL;
  expect((await getScope(users.landlord)).propertyIds.sort()).toEqual([ids.palm, ids.nile].sort());
  expect(fetchSpy).not.toHaveBeenCalled();
});
