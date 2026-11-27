// Access & Property service - internal API used by the other services (owner: Miriam).
// One test per function in backend/src/shared/accessClient.js, with the exact response shapes.
const request = require('supertest');
const accessApp = require('../src/accessApp');
const db = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { createTestDatabase, dropTestDatabase } = require('./helpers/testDb');

const SECRET = 'internal-secret-for-tests';
let testDb;
const id = {};
const get = (path) => request(accessApp).get(`/internal${path}`).set('x-internal-secret', SECRET);
const post = (path) => request(accessApp).post(`/internal${path}`).set('x-internal-secret', SECRET);
const MISSING = '00000000-0000-0000-0000-000000000000';

beforeAll(async () => {
  testDb = await createTestDatabase();
  process.env.DATABASE_URL = testDb.url;
  process.env.INTERNAL_SECRET = SECRET;
  await migrate();
  const user = async (k, role, landlord = null, status = 'active') =>
    (id[k] = (await db.query('insert into access.users (name, email, role, landlord_id, status) values ($1, $2, $3, $4, $5) returning id',
      [k, `${k}@int.com`, role, landlord, status])).rows[0].id);
  await user('landlord', 'landlord');
  await user('manager', 'manager', id.landlord);
  await user('tenant', 'tenant', id.landlord);
  await user('suspended', 'manager', id.landlord, 'suspended');
  id.prop = (await db.query("insert into access.properties (name, landlord_id) values ('Nile Towers', $1) returning id", [id.landlord])).rows[0].id;
  id.archived = (await db.query("insert into access.properties (name, landlord_id, archived) values ('Old', $1, true) returning id", [id.landlord])).rows[0].id;
  await db.query('insert into access.property_managers (property_id, user_id) values ($1, $2)', [id.prop, id.manager]);
  const unit = async (n) => (await db.query("insert into access.units (property_id, unit_number, monthly_rent) values ($1, $2, 5000) returning id", [id.prop, n])).rows[0].id;
  id.u101 = await unit('101'); id.u102 = await unit('102'); id.weird = await unit('1%_');
});
afterAll(async () => { await db.close(); if (testDb) await dropTestDatabase(testDb); });

test('accepts either team secret (services: INTERNAL_SECRET, scheduled jobs: INTERNAL_JOBS_SECRET)', async () => {
  process.env.INTERNAL_JOBS_SECRET = 'a-different-jobs-secret';
  const viaJobs = await request(accessApp).get(`/internal/units/${id.u101}`).set('x-internal-secret', 'a-different-jobs-secret');
  const viaService = await request(accessApp).get(`/internal/units/${id.u101}`).set('x-internal-secret', SECRET);
  expect([viaJobs.status, viaService.status]).toEqual([200, 200]);
  delete process.env.INTERNAL_JOBS_SECRET;
});

test('every route needs the shared secret', async () => {
  expect((await request(accessApp).get(`/internal/units/${id.u101}`)).status).toBe(401);
  expect((await request(accessApp).get(`/internal/units/${id.u101}`).set('x-internal-secret', 'wrong')).status).toBe(401);
});

test('getUnit -> unit or 404', async () => {
  expect((await get(`/units/${id.u101}`)).body).toEqual({ id: id.u101, propertyId: id.prop, unitNumber: '101', status: 'Vacant' });
  expect((await get(`/units/${MISSING}`)).status).toBe(404);
});

test('getUnitsByIds and unitIdsByNumber (with % and _ treated as plain text)', async () => {
  const many = await get(`/units?ids=${id.u101},${id.u102},${MISSING}`);
  expect(many.body.map((u) => u.unitNumber).sort()).toEqual(['101', '102']);
  expect((await get('/units?number=10')).body.sort()).toEqual([id.u101, id.u102].sort());
  expect((await get('/units?number=%25_')).body).toEqual([id.weird]);
});

test('claimUnit is atomic: 10 parallel claims, exactly one wins; releaseUnit frees it', async () => {
  const results = await Promise.all(Array.from({ length: 10 }, () => post(`/units/${id.u102}/claim`)));
  expect(results.filter((r) => r.body.claimed === true)).toHaveLength(1);
  expect((await get(`/units/${id.u102}`)).body.status).toBe('Occupied');
  expect((await post(`/units/${id.u102}/release`)).body).toEqual({ released: true });
  expect((await post(`/units/${id.u102}/release`)).body).toEqual({ released: false });
  const row = (await db.query('select status, vacant_since from access.units where id = $1', [id.u102])).rows[0];
  expect(row.status).toBe('Vacant');
  expect(row.vacant_since).toBeTruthy();
});

test('getPropertiesByIds and getPropertyRecipients', async () => {
  expect((await get(`/properties?ids=${id.prop}`)).body).toEqual([{ id: id.prop, name: 'Nile Towers' }]);
  expect((await get(`/properties/${id.prop}/recipients`)).body.sort()).toEqual([id.landlord, id.manager].sort());
});

test('accessiblePropertyIds / canAccessProperty per role', async () => {
  expect((await get(`/users/${id.landlord}/properties`)).body).toEqual([id.prop]);   // archived one excluded
  expect((await get(`/users/${id.manager}/properties`)).body).toEqual([id.prop]);
  expect((await get(`/users/${id.tenant}/properties`)).body).toEqual([]);
  expect((await get(`/users/${id.suspended}/properties`)).body).toEqual([]);
  expect((await get(`/users/${MISSING}/properties`)).status).toBe(404);
  expect((await get(`/users/${id.manager}/properties/${id.prop}`)).body).toEqual({ allowed: true });
  expect((await get(`/users/${id.tenant}/properties/${id.prop}`)).body).toEqual({ allowed: false });
});

test('getUserEmail -> email or 404', async () => {
  expect((await get(`/users/${id.manager}/email`)).body).toEqual({ email: 'manager@int.com' });
  expect((await get(`/users/${MISSING}/email`)).status).toBe(404);
});
