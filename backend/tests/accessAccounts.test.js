// Access & Property service - tenant login accounts (owner: Miriam).
process.env.GEOCODER = 'off';
const request = require('supertest');
const accessApp = require('../src/accessApp');
const app = require('../src/app');
const db = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { signToken } = require('../src/shared/auth');
const { createTestDatabase, dropTestDatabase } = require('./helpers/testDb');

let testDb;
const u = {};
const auth = (x) => ({ Authorization: `Bearer ${signToken(x)}` });
async function make(key, role, landlordId = null, status = 'active') {
  const r = await db.query('insert into access.users (name, email, role, landlord_id, status) values ($1, $2, $3, $4, $5) returning id, role',
    [key, `${key}@acc.com`, role, landlordId, status]);
  u[key] = r.rows[0];
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  process.env.DATABASE_URL = testDb.url;
  await migrate();
  await make('mona', 'landlord');
  await make('omar', 'landlord');
  await make('sara', 'manager', u.mona.id);
  await make('gone', 'manager', u.mona.id, 'suspended');
});
afterAll(async () => { await db.close(); if (testDb) await dropTestDatabase(testDb); });

let tenantId;
test('a landlord creates a tenant login linked to them; the tenant can log in', async () => {
  const res = await request(accessApp).post('/api/accounts/tenants').set(auth(u.mona))
    .send({ name: 'Tamer Tenant', email: ' Tamer@Acc.com ', password: 'tenant123' });
  expect(res.status).toBe(201);
  expect(res.body).toMatchObject({ name: 'Tamer Tenant', email: 'tamer@acc.com', status: 'active' });
  expect(res.body.userId).toBe(res.body.id);
  tenantId = res.body.id;
  const login = await request(accessApp).post('/api/auth/login').send({ email: 'tamer@acc.com', password: 'tenant123' });
  expect(login.body.user).toMatchObject({ role: 'tenant', landlordId: u.mona.id });
});

test("a manager creates tenants for their landlord and sees the landlord's tenants", async () => {
  const res = await request(accessApp).post('/api/accounts/tenants').set(auth(u.sara)).send({ name: 'Nour', email: 'nour@acc.com', password: 'tenant123' });
  expect(res.status).toBe(201);
  const list = await request(accessApp).get('/api/accounts/tenants').set(auth(u.sara));
  expect(list.body.map((t) => t.name)).toEqual(['Nour', 'Tamer Tenant']);
  expect((await request(accessApp).get('/api/accounts/tenants').set(auth(u.mona))).body).toHaveLength(2);
});

test('other landlords, suspended managers and tenants cannot see or change them', async () => {
  expect((await request(accessApp).get('/api/accounts/tenants').set(auth(u.omar))).body).toEqual([]);
  expect((await request(accessApp).patch(`/api/accounts/tenants/${tenantId}`).set(auth(u.omar)).send({ status: 'suspended' })).status).toBe(404);
  expect((await request(accessApp).post('/api/accounts/tenants').set(auth(u.gone)).send({ name: 'X', email: 'x@acc.com', password: 'tenant123' })).status).toBe(403);
  expect((await request(accessApp).get('/api/accounts/tenants').set(auth({ id: tenantId, role: 'tenant' }))).status).toBe(403);
  expect((await request(accessApp).get('/api/accounts/tenants')).status).toBe(401);
});

test('validation, duplicate email, suspend blocks login, re-activate restores it', async () => {
  const bad = await request(accessApp).post('/api/accounts/tenants').set(auth(u.mona)).send({ name: '', email: 'no', password: '1' });
  expect(bad.status).toBe(400);
  expect(bad.body.errors).toHaveLength(3);
  expect((await request(accessApp).post('/api/accounts/tenants').set(auth(u.mona)).send({ name: 'Dup', email: 'tamer@acc.com', password: 'tenant123' })).status).toBe(409);
  expect((await request(accessApp).patch(`/api/accounts/tenants/${tenantId}`).set(auth(u.mona)).send({ status: 'nope' })).status).toBe(400);
  expect((await request(accessApp).patch(`/api/accounts/tenants/${tenantId}`).set(auth(u.mona)).send({ status: 'suspended' })).body.status).toBe('suspended');
  expect((await request(accessApp).post('/api/auth/login').send({ email: 'tamer@acc.com', password: 'tenant123' })).status).toBe(403);
  await request(accessApp).patch(`/api/accounts/tenants/${tenantId}`).set(auth(u.mona)).send({ status: 'active' });
  expect((await request(accessApp).post('/api/auth/login').send({ email: 'tamer@acc.com', password: 'tenant123' })).status).toBe(200);
});

test("the tenant's token works on Salma's notifications in the combined app", async () => {
  const login = await request(app).post('/api/auth/login').send({ email: 'tamer@acc.com', password: 'tenant123' });
  expect((await request(app).get('/api/notifications').set({ Authorization: `Bearer ${login.body.token}` })).status).toBe(200);
});
