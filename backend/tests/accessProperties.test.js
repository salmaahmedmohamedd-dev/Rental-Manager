// Access & Property service - properties & units API (owner: Miriam).
process.env.GEOCODER = 'off';   // no calls to Nominatim from tests
const request = require('supertest');
const accessApp = require('../src/accessApp');
const app = require('../src/app');
const db = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { signToken } = require('../src/shared/auth');
const { createTestDatabase, dropTestDatabase } = require('./helpers/testDb');

let testDb;
const users = {};
const auth = (who) => ({ Authorization: `Bearer ${signToken(users[who])}` });

async function makeUser(key, role, landlordId = null) {
  const r = await db.query(
    'insert into access.users (name, email, role, landlord_id) values ($1, $2, $3, $4) returning id, role',
    [key, `${key}@test.com`, role, landlordId]);
  users[key] = r.rows[0];
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  process.env.DATABASE_URL = testDb.url;
  await migrate();
  await makeUser('mona', 'landlord');
  await makeUser('omar', 'landlord');
  await makeUser('mgr', 'manager', users.mona.id);
  await makeUser('ten', 'tenant', users.mona.id);
});
afterAll(async () => {
  await db.close();
  if (testDb) await dropTestDatabase(testDb);
});

let propId, unitId;

describe('properties', () => {
  test('a landlord creates a property and sees it with unit counts', async () => {
    const res = await request(accessApp).post('/api/properties').set(auth('mona'))
      .send({ name: ' Nile Towers ', address: '12 Corniche St, Maadi', type: 'Apartment building' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ name: 'Nile Towers', landlordId: users.mona.id, archived: false, units: { total: 0 } });
    expect(res.body._id).toBe(res.body.id);
    propId = res.body.id;
    const list = await request(accessApp).get('/api/properties').set(auth('mona'));
    expect(list.body.map((p) => p.id)).toEqual([propId]);
  });
  test('validates input', async () => {
    const res = await request(accessApp).post('/api/properties').set(auth('mona')).send({ name: '' });
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual(['name is required', 'address is required']);
  });
  test('another landlord cannot see or edit it (404, not 403, so ids are not confirmed)', async () => {
    expect((await request(accessApp).get('/api/properties').set(auth('omar'))).body).toEqual([]);
    expect((await request(accessApp).get(`/api/properties/${propId}`).set(auth('omar'))).status).toBe(404);
    expect((await request(accessApp).put(`/api/properties/${propId}`).set(auth('omar')).send({ name: 'Mine' })).status).toBe(404);
  });
  test('a manager sees only assigned properties and cannot create or edit them', async () => {
    // mgr is Mona's only manager, so the new property was auto-assigned to them (feature 3)
    const list = await request(accessApp).get('/api/properties').set(auth('mgr'));
    expect(list.body).toHaveLength(1);
    expect(list.body[0].managers).toEqual([{ id: users.mgr.id, name: 'mgr' }]);
    await db.query('delete from access.property_managers where property_id = $1', [propId]);
    expect((await request(accessApp).get('/api/properties').set(auth('mgr'))).body).toEqual([]);
    await db.query('insert into access.property_managers (property_id, user_id) values ($1, $2)', [propId, users.mgr.id]);
    expect((await request(accessApp).post('/api/properties').set(auth('mgr')).send({ name: 'X', address: 'Y' })).status).toBe(403);
    expect((await request(accessApp).put(`/api/properties/${propId}`).set(auth('mgr')).send({ name: 'X' })).status).toBe(403);
  });
  test('tenants and anonymous users are refused', async () => {
    expect((await request(accessApp).get('/api/properties').set(auth('ten'))).status).toBe(403);
    expect((await request(accessApp).get('/api/properties')).status).toBe(401);
  });
  test('the landlord can rename it; bad ids give 404', async () => {
    const res = await request(accessApp).put(`/api/properties/${propId}`).set(auth('mona')).send({ name: 'Nile Towers A' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Nile Towers A');
    expect((await request(accessApp).get('/api/properties/not-a-uuid').set(auth('mona'))).status).toBe(404);
  });
});

describe('units', () => {
  test('the landlord adds units; they start Vacant with vacantSince set', async () => {
    const res = await request(accessApp).post(`/api/properties/${propId}/units`).set(auth('mona'))
      .send({ unitNumber: '101', floor: 1, rooms: 2, sizeSqm: 85.5, monthlyRent: 7500 });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ unitNumber: '101', status: 'Vacant', monthlyRent: 7500, sizeSqm: 85.5, propertyId: propId });
    expect(res.body.vacantSince).toBeTruthy();
    unitId = res.body.id;
    await request(accessApp).post(`/api/properties/${propId}/units`).set(auth('mona')).send({ unitNumber: '102', monthlyRent: 8000 });
  });
  test('duplicate unit numbers in the same property give 409; bad numbers give 400', async () => {
    expect((await request(accessApp).post(`/api/properties/${propId}/units`).set(auth('mona')).send({ unitNumber: '101', monthlyRent: 1 })).status).toBe(409);
    const res = await request(accessApp).post(`/api/properties/${propId}/units`).set(auth('mona')).send({ unitNumber: '103', rooms: 1.5, monthlyRent: -3 });
    expect(res.status).toBe(400);
    expect(res.body.errors).toHaveLength(2);
  });
  test('lists units (with ?status filter) and counts them on the property', async () => {
    const all = await request(accessApp).get(`/api/properties/${propId}/units`).set(auth('mgr'));
    expect(all.body.map((u) => u.unitNumber)).toEqual(['101', '102']);
    const vacant = await request(accessApp).get(`/api/properties/${propId}/units?status=Vacant`).set(auth('mona'));
    expect(vacant.body).toHaveLength(2);
    expect((await request(accessApp).get(`/api/properties/${propId}/units?status=Nope`).set(auth('mona'))).status).toBe(400);
    expect((await request(accessApp).get(`/api/properties/${propId}`).set(auth('mona'))).body.units).toEqual({ total: 2, vacant: 2, occupied: 0, maintenance: 0 });
  });
  test('a manager can edit a unit but not its status through PUT', async () => {
    const res = await request(accessApp).put(`/api/units/${unitId}`).set(auth('mgr')).send({ monthlyRent: 7800 });
    expect(res.status).toBe(200);
    expect(res.body.monthlyRent).toBe(7800);
    expect((await request(accessApp).put(`/api/units/${unitId}`).set(auth('mgr')).send({ status: 'Occupied' })).status).toBe(400);
    expect((await request(accessApp).get(`/api/units/${unitId}`).set(auth('omar'))).status).toBe(404);
  });
});

describe('unit status rules', () => {
  test('Vacant -> Under Maintenance clears vacantSince; back to Vacant sets it again', async () => {
    const a = await request(accessApp).patch(`/api/units/${unitId}/status`).set(auth('mgr')).send({ status: 'Under Maintenance' });
    expect(a.status).toBe(200);
    expect(a.body).toMatchObject({ status: 'Under Maintenance', vacantSince: null });
    const b = await request(accessApp).patch(`/api/units/${unitId}/status`).set(auth('mona')).send({ status: 'Vacant' });
    expect(b.body.status).toBe('Vacant');
    expect(b.body.vacantSince).toBeTruthy();
  });
  test('nobody can set Occupied by hand, and an Occupied unit cannot be changed', async () => {
    expect((await request(accessApp).patch(`/api/units/${unitId}/status`).set(auth('mona')).send({ status: 'Occupied' })).status).toBe(400);
    await db.query("update access.units set status = 'Occupied', vacant_since = null where id = $1", [unitId]);
    expect((await request(accessApp).patch(`/api/units/${unitId}/status`).set(auth('mona')).send({ status: 'Vacant' })).status).toBe(409);
  });
  test('a property with an Occupied unit cannot be archived; it can once the unit is free', async () => {
    expect((await request(accessApp).delete(`/api/properties/${propId}`).set(auth('mona'))).status).toBe(409);
    await db.query("update access.units set status = 'Vacant', vacant_since = now() where id = $1", [unitId]);
    expect((await request(accessApp).delete(`/api/properties/${propId}`).set(auth('mona'))).body).toEqual({ archived: true });
    expect((await request(accessApp).get('/api/properties').set(auth('mona'))).body).toEqual([]);
  });
});

describe('combined app', () => {
  test("properties routes work next to Salma's tenancy routes", async () => {
    const p = await request(app).post('/api/properties').set(auth('omar')).send({ name: 'Zamalek House', address: '5 Abu El Feda' });
    expect(p.status).toBe(201);
    expect((await request(app).get(`/api/properties/${p.body.id}/units`).set(auth('omar'))).status).toBe(200);
    expect((await request(app).get('/api/notifications').set(auth('omar'))).status).toBe(200);
  });
});
