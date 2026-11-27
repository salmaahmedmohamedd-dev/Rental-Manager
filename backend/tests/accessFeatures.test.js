// Access & Property service - the 3 logic features (owner: Miriam):
//   1. smart rent recommendation   2. unit status engine + vacancy alerts   3. automatic manager assignment
process.env.GEOCODER = 'off';
const request = require('supertest');
const accessApp = require('../src/accessApp');
const app = require('../src/app');
const db = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { signToken } = require('../src/shared/auth');
const events = require('../src/access-property/lib/events');
const settings = require('../src/access-property/lib/settings');
const { suggest } = require('../src/access-property/rent/recommend');
const { createTestDatabase, dropTestDatabase } = require('./helpers/testDb');

let testDb;
const users = {};
const auth = (u) => ({ Authorization: `Bearer ${signToken(u)}` });
const SECRET = 'jobs-secret-for-tests';

async function makeLandlord(key) {
  const r = await db.query("insert into access.users (name, email, role) values ($1, $2, 'landlord') returning id, role", [key, `${key}@t.com`]);
  users[key] = r.rows[0];
}
async function addProperty(owner, body) {
  const res = await request(accessApp).post('/api/properties').set(auth(users[owner])).send({ address: 'somewhere', ...body });
  expect(res.status).toBe(201);
  return res.body;
}
async function addUnits(owner, propertyId, list) {
  const out = [];
  for (const u of list) {
    const res = await request(accessApp).post(`/api/properties/${propertyId}/units`).set(auth(users[owner])).send(u);
    expect(res.status).toBe(201);
    out.push(res.body);
  }
  return out;
}

beforeAll(async () => {
  testDb = await createTestDatabase();
  process.env.DATABASE_URL = testDb.url;
  process.env.INTERNAL_JOBS_SECRET = SECRET;
  await migrate();
  await makeLandlord('mona');
  await makeLandlord('omar');
});
afterAll(async () => {
  await db.close();
  if (testDb) await dropTestDatabase(testDb);
});
afterEach(() => jest.restoreAllMocks());

// ====================================================================== feature 3
describe('automatic manager assignment', () => {
  const mgr = {};
  let p1, p2;

  test('properties created before any manager exists stay unassigned (and say why)', async () => {
    p1 = await addProperty('mona', { name: 'Alpha' });
    expect(p1.assignment).toEqual({ manager: null, reason: 'You have no active managers yet' });
    await addUnits('mona', p1.id, [{ unitNumber: '1', monthlyRent: 5000 }, { unitNumber: '2', monthlyRent: 5000 }, { unitNumber: '3', monthlyRent: 5000 }]);
  });

  test('adding a manager creates a login and picks up the unassigned properties', async () => {
    const res = await request(accessApp).post('/api/managers').set(auth(users.mona))
      .send({ name: 'Sara', email: 'sara@t.com', password: 'manager123', maxWorkload: 5 });
    expect(res.status).toBe(201);
    expect(res.body.propertiesAssigned).toBe(1);
    expect(res.body.manager).toMatchObject({ name: 'Sara', workload: 3, maxWorkload: 5, properties: 1, utilisation: 60 });
    mgr.sara = res.body.manager;
    const login = await request(accessApp).post('/api/auth/login').send({ email: 'sara@t.com', password: 'manager123' });
    expect(login.body.user).toMatchObject({ role: 'manager', landlordId: users.mona.id });
  });

  test('new properties go to the least busy manager', async () => {
    const res = await request(accessApp).post('/api/managers').set(auth(users.mona))
      .send({ name: 'Karim', email: 'karim@t.com', password: 'manager123', maxWorkload: 10 });
    mgr.karim = res.body.manager;
    p2 = await addProperty('mona', { name: 'Beta' });
    expect(p2.assignment.manager).toMatchObject({ id: mgr.karim.id, workload: 0 });   // Sara 60% busy, Karim 0%
    await addUnits('mona', p2.id, [{ unitNumber: '1', monthlyRent: 6000 }, { unitNumber: '2', monthlyRent: 6000 }]);
    // Sara 3/5 = 60%, Karim 2/10 = 20% -> Karim again (utilisation, not raw count)
    expect((await addProperty('mona', { name: 'Gamma' })).assignment.manager.id).toBe(mgr.karim.id);
  });

  test('nobody is pushed over their limit', async () => {
    const big = await addProperty('mona', { name: 'Delta' });
    await addUnits('mona', big.id, Array.from({ length: 9 }, (_, i) => ({ unitNumber: String(i + 1), monthlyRent: 4000 })));
    // 9 units: Sara has room for 2, Karim (2/10) for 8 -> nobody fits
    const auto = await request(accessApp).post(`/api/properties/${big.id}/manager`).set(auth(users.mona)).send({});
    expect(auto.status).toBe(409);
    expect(auto.body.message).toBe('No manager has room for 9 more unit(s)');
    const forced = await request(accessApp).post(`/api/properties/${big.id}/manager`).set(auth(users.mona)).send({ managerId: mgr.sara.id });
    expect(forced.status).toBe(409);
    expect(forced.body.message).toMatch(/would go over their limit/);
    // raise Karim's limit -> now he fits
    await request(accessApp).patch(`/api/managers/${mgr.karim.id}`).set(auth(users.mona)).send({ maxWorkload: 20 });
    const ok = await request(accessApp).post(`/api/properties/${big.id}/manager`).set(auth(users.mona)).send({});
    expect(ok.status).toBe(200);
    expect(ok.body.manager).toMatchObject({ id: mgr.karim.id, workload: 11, maxWorkload: 20 });
  });

  test('two properties created at the same time never overload one manager', async () => {
    await makeLandlord('lina');
    await request(accessApp).post('/api/managers').set(auth(users.lina)).send({ name: 'Solo', email: 'solo@t.com', password: 'manager123', maxWorkload: 1 });
    // Solo has room for 1 unit. Two empty properties fit (0 units each); then give each one unit
    // via forced assignment races: only one of two parallel assignments of 1-unit properties can win.
    const a = await addProperty('lina', { name: 'A' });
    await db.query('delete from access.property_managers where property_id = $1', [a.id]);
    const b = await addProperty('lina', { name: 'B' });
    await db.query('delete from access.property_managers where property_id = $1', [b.id]);
    await addUnits('lina', a.id, [{ unitNumber: '1', monthlyRent: 1000 }]);
    await addUnits('lina', b.id, [{ unitNumber: '1', monthlyRent: 1000 }]);
    const results = await Promise.all([a, b].map((p) => request(accessApp).post(`/api/properties/${p.id}/manager`).set(auth(users.lina)).send({})));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  test('suspending a manager hands their properties to the others; they can no longer log in', async () => {
    const res = await request(accessApp).patch(`/api/managers/${mgr.sara.id}`).set(auth(users.mona)).send({ status: 'suspended' });
    expect(res.status).toBe(200);
    expect(res.body.propertiesReassigned).toBe(1);   // Alpha (3 units) -> Karim (11/20 -> 14/20)
    const list = (await request(accessApp).get('/api/managers').set(auth(users.mona))).body;
    expect(list.find((m) => m.name === 'Karim')).toMatchObject({ workload: 14, properties: 4 });
    expect(list.find((m) => m.name === 'Sara')).toMatchObject({ status: 'suspended' });
    expect((await request(accessApp).post('/api/auth/login').send({ email: 'sara@t.com', password: 'manager123' })).status).toBe(403);
  });

  test('only landlords manage managers, and only their own', async () => {
    const karim = { id: mgr.karim.id, role: 'manager' };
    expect((await request(accessApp).get('/api/managers').set(auth(karim))).status).toBe(403);
    expect((await request(accessApp).get('/api/managers').set(auth(users.omar))).body).toEqual([]);
    expect((await request(accessApp).patch(`/api/managers/${mgr.karim.id}`).set(auth(users.omar)).send({ maxWorkload: 1 })).status).toBe(404);
    expect((await request(accessApp).post(`/api/properties/${p1.id}/manager`).set(auth(users.omar)).send({})).status).toBe(404);
  });
});

// ====================================================================== feature 2
describe('unit status engine + vacancy alerts', () => {
  let prop, units;
  const job = () => request(app).post('/internal/jobs/vacancy-check').set('x-internal-secret', SECRET);
  const ageUnit = (id, days) => db.query(`update access.units set vacant_since = now() - make_interval(days => $2) where id = $1`, [id, days]);

  beforeAll(async () => {
    prop = await addProperty('omar', { name: 'Omar Plaza' });
    units = await addUnits('omar', prop.id, [{ unitNumber: 'A', monthlyRent: 3000 }, { unitNumber: 'B', monthlyRent: 3000 }, { unitNumber: 'C', monthlyRent: 3000 }]);
  });

  test('the job needs the internal secret', async () => {
    expect((await request(app).post('/internal/jobs/vacancy-check')).status).toBe(401);
  });

  test('alerts once per vacancy period for units vacant longer than the threshold', async () => {
    process.env.VACANCY_THRESHOLD_DAYS = '30';
    settings.clearCache();
    await ageUnit(units[0].id, 45);   // long vacant -> alert
    await ageUnit(units[1].id, 10);   // recent      -> no alert
    const spy = jest.spyOn(events, 'publish').mockResolvedValue({ sent: 1, skipped: false });

    const first = await job();
    expect(first.body).toMatchObject({ ok: true, thresholdDays: 30, newAlerts: 1, published: 1 });
    const [type, details] = spy.mock.calls[0];
    expect(type).toBe('UnitVacant');
    expect(details).toHaveLength(1);
    expect(details[0]).toMatchObject({ unitId: units[0].id, unitNumber: 'A', propertyName: 'Omar Plaza', daysVacant: 45 });
    expect(details[0].recipients).toEqual([{ userId: users.omar.id, email: 'omar@t.com' }]);

    const second = await job();   // same day again: nothing new
    expect(second.body.newAlerts).toBe(0);
  });

  test('each new alert also notifies the landlord and managers through the team SNS topic', async () => {
    await db.query("update access.units set status = 'Occupied', vacant_since = null where id = $1", [units[0].id]);
    await db.query("update access.units set status = 'Vacant' where id = $1", [units[0].id]);
    await ageUnit(units[0].id, 60);
    jest.spyOn(events, 'publish').mockResolvedValue({ sent: 1, skipped: false });
    const notify = jest.spyOn(events, 'notifyUsers').mockResolvedValue({ sent: true });
    const res = await job();
    expect(res.body).toMatchObject({ newAlerts: 1, notified: 1 });
    expect(notify).toHaveBeenCalledWith({
      type: 'general', propertyId: prop.id, dedupeKey: expect.stringMatching(new RegExp(`^vacant:${units[0].id}:`)),
      message: 'Unit A at Omar Plaza has been vacant for 60 days. Consider checking its rent suggestion.',
    });
  });

  test('if the event cannot be published, nothing is recorded and the next run retries', async () => {
    await ageUnit(units[2].id, 40);
    jest.spyOn(events, 'publish').mockRejectedValueOnce(new Error('EventBridge down'));
    expect((await job()).status).toBe(500);
    jest.spyOn(events, 'publish').mockResolvedValue({ sent: 1, skipped: false });
    expect((await job()).body.newAlerts).toBe(1);
  });

  test('a new vacancy period (Occupied -> Vacant again) is alerted again', async () => {
    await db.query("update access.units set status = 'Occupied', vacant_since = null where id = $1", [units[0].id]);
    await request(app).post(`/internal/units/${units[0].id}/release`).set('x-internal-secret', SECRET);
    await ageUnit(units[0].id, 31);
    jest.spyOn(events, 'publish').mockResolvedValue({ sent: 1, skipped: false });
    expect((await job()).body.newAlerts).toBe(1);
  });

  test('the threshold is a setting; under maintenance and archived units are ignored', async () => {
    process.env.VACANCY_THRESHOLD_DAYS = '5';
    settings.clearCache();
    await request(accessApp).patch(`/api/units/${units[1].id}/status`).set(auth(users.omar)).send({ status: 'Under Maintenance' });
    const page = await request(accessApp).get('/api/vacancies').set(auth(users.omar));
    expect(page.body.thresholdDays).toBe(5);
    expect(page.body.units.map((u) => u.unitNumber).sort()).toEqual(['A', 'C']);
    expect(page.body.units.every((u) => u.alertedAt)).toBe(true);
    expect((await request(accessApp).get('/api/vacancies').set(auth(users.mona))).body.units).toEqual([]);
    process.env.VACANCY_THRESHOLD_DAYS = '30';
    settings.clearCache();
  });
});

// ====================================================================== feature 1
describe('smart rent recommendation', () => {
  test('pure calculation: uses similar units in the same area, per m2, ignores outliers', () => {
    const target = { id: 't', rooms: 2, size_sqm: 100, monthly_rent: 6000, area: 'Maadi' };
    const comps = [
      { id: 'a', rooms: 2, size_sqm: 90, monthly_rent: 7200, status: 'Occupied', area: 'maadi' },   // 80/m2
      { id: 'b', rooms: 2, size_sqm: 110, monthly_rent: 8800, status: 'Occupied', area: 'Maadi' },  // 80/m2
      { id: 'c', rooms: 3, size_sqm: 100, monthly_rent: 9000, status: 'Vacant', area: 'Maadi' },    // 90/m2
      { id: 'd', rooms: 2, size_sqm: 100, monthly_rent: 70000, status: 'Vacant', area: 'Zamalek' }, // other area
      { id: 'e', rooms: 6, size_sqm: 300, monthly_rent: 1000, status: 'Vacant', area: 'Maadi' },    // not similar
    ];
    const s = suggest(target, comps);
    expect(s).toMatchObject({ basis: 'similar', confidence: 'high', comparables: 3, comparedBy: 'price per m²', min: 8000, max: 8000, suggested: 8000, position: 'below', differencePercent: 33 });
  });

  test('vacancy history: long-vacant comparables count less, a long-vacant unit gets a lower suggestion', () => {
    const now = Date.parse('2026-11-27T12:00:00Z');
    const ago = (d) => new Date(now - d * 86400000).toISOString();
    const target = { id: 't', rooms: 2, size_sqm: null, monthly_rent: 6000, area: 'Maadi', status: 'Occupied' };
    const c = (id, rent, status, days) => ({ id, rooms: 2, monthly_rent: rent, status, vacant_since: days == null ? null : ago(days), area: 'Maadi' });
    const comps = [c('a', 5000, 'Occupied'), c('b', 6000, 'Occupied'), c('x', 9000, 'Vacant', 90), c('y', 9500, 'Vacant', 120)];
    const s = suggest(target, comps, { thresholdDays: 30, now });
    // weights 2,2,0.5,0.5: the two expensive flats nobody rents barely move the range
    expect(s).toMatchObject({ min: 5000, max: 6000, suggested: 6000 });
    expect(s.vacancy).toMatchObject({ longVacantComparables: 2, unitDaysVacant: 0 });
    expect(s.vacancy.note).toMatch(/2 comparable unit\(s\) have been vacant/);

    const fresh = comps.map((x) => ({ ...x, vacant_since: x.vacant_since && ago(5) }));   // same rents, recently listed
    expect(suggest(target, fresh, { thresholdDays: 30, now }).max).toBeGreaterThan(6000);

    const stuck = { ...target, status: 'Vacant', vacant_since: ago(75) };
    const even = [5000, 6000, 7000, 8000, 9000].map((rent, i) => c(`e${i}`, rent, 'Occupied'));
    const normal = suggest({ ...target }, even, { thresholdDays: 30, now });
    const lowered = suggest(stuck, even, { thresholdDays: 30, now });
    expect(lowered.suggested).toBeLessThan(normal.suggested);
    expect(lowered.suggested).toBeGreaterThanOrEqual(lowered.min);
    expect(lowered.vacancy).toMatchObject({ unitDaysVacant: 75 });
    expect(lowered.vacancy.note).toMatch(/vacant for 75 days/);
  });

  test('widens to nearby (by distance) and then to the whole market when needed', () => {
    const target = { id: 't', rooms: 1, size_sqm: null, monthly_rent: null, area: null, latitude: 30.0, longitude: 31.2 };
    const near = (id, rent) => ({ id, rooms: 4, monthly_rent: rent, status: 'Vacant', latitude: 30.01, longitude: 31.21 });   // ~1.5 km
    const far = (id, rent) => ({ id, rooms: 1, monthly_rent: rent, status: 'Vacant', latitude: 31.2, longitude: 29.9 });       // Alexandria
    expect(suggest(target, [near('a', 4000), near('b', 5000), near('c', 6000)])).toMatchObject({ basis: 'nearby', confidence: 'medium', suggested: 5000, position: null });
    expect(suggest(target, [near('a', 4000), far('b', 5000), far('c', 6000)])).toMatchObject({ basis: 'market', confidence: 'low' });
    expect(suggest(target, [near('a', 4000)])).toBeNull();
  });

  test('API: returns a range, saves it, and hides other landlords\' unit ids', async () => {
    const zam = await addProperty('omar', { name: 'Zamalek Court', area: 'Zamalek' });
    const [u1] = await addUnits('omar', zam.id, [
      { unitNumber: '1', rooms: 2, sizeSqm: 100, monthlyRent: 10000 },
      { unitNumber: '2', rooms: 2, sizeSqm: 100, monthlyRent: 11000 },
      { unitNumber: '3', rooms: 2, sizeSqm: 100, monthlyRent: 12000 },
      { unitNumber: '4', rooms: 2, sizeSqm: 100, monthlyRent: 13000 },
    ]);
    const res = await request(accessApp).get(`/api/units/${u1.id}/rent-suggestion`).set(auth(users.omar));
    expect(res.status).toBe(200);
    expect(res.body.suggestion).toMatchObject({ basis: 'similar', comparables: 3, currentRent: 10000, position: 'below' });
    expect(res.body.suggestion.comparableIds).toBeUndefined();
    const saved = await db.query('select suggested_min, suggested_max, array_length(comparable_ids, 1) as n from access.rent_suggestions where unit_id = $1', [u1.id]);
    expect(saved.rows[0]).toMatchObject({ suggested_min: res.body.suggestion.min, suggested_max: res.body.suggestion.max, n: 3 });
    expect((await request(accessApp).get(`/api/units/${u1.id}/rent-suggestion`).set(auth(users.mona))).status).toBe(404);
  });

  test('says so when there is not enough data', async () => {
    await makeLandlord('new');
    await db.query("update access.units set monthly_rent = null");   // wipe the market
    const p = await addProperty('new', { name: 'Lonely' });
    const [u] = await addUnits('new', p.id, [{ unitNumber: '1', monthlyRent: 5000 }]);
    const res = await request(accessApp).get(`/api/units/${u.id}/rent-suggestion`).set(auth(users.new));
    expect(res.body).toMatchObject({ suggestion: null });
    expect(res.body.reason).toMatch(/Not enough units/);
  });
});
