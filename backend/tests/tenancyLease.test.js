const request = require('supertest');
const app = require('../src/app');
const db = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { signToken } = require('../src/shared/auth');
const { runDailyReminders, notify } = require('../src/tenancy-lease/services/notificationService');
const { createTestDatabase, dropTestDatabase } = require('./helpers/testDb');

let testDb, landlord, manager, otherManager, tenantUser, prop, otherProp, unit, unit2, unit3, otherUnit;
let L, M, OM, T;
const NO_SUCH_ID = '00000000-0000-4000-8000-000000000000';
const auth = (t) => ({ Authorization: `Bearer ${t}` });
const tenantBody = (o = {}) => ({ fullName: 'Ali Hassan', phone: '0100000000', email: 'ali@example.com',
  emergencyContact: { name: 'Sara', phone: '0111111111', relationship: 'Sister' }, ...o });
const day = (n) => new Date(Date.now() + n * 86400000).toISOString();

const one = async (sql, params) => (await db.query(sql, params)).rows[0];
const mkUser = (name, email, role) => one('insert into access.users (name, email, role) values ($1, $2, $3) returning *', [name, email, role]);
const mkProperty = async (name, landlordId, managerIds) => {
  const p = await one('insert into access.properties (name, landlord_id) values ($1, $2) returning *', [name, landlordId]);
  for (const m of managerIds) await db.query('insert into access.property_managers (property_id, user_id) values ($1, $2)', [p.id, m]);
  return p;
};
const mkUnit = (propertyId, number) => one("insert into access.units (property_id, unit_number, monthly_rent) values ($1, $2, 5000) returning *", [propertyId, number]);
const unitStatus = async (id) => (await one('select status from access.units where id = $1', [id])).status;
const activeLeaseId = async (unitId) => (await one("select id from tenancy.leases where unit_id = $1 and status = 'Active'", [unitId])).id;

beforeAll(async () => {
  testDb = await createTestDatabase();
  process.env.DATABASE_URL = testDb.url;
  await migrate();
  landlord = await mkUser('Land', 'l@x.com', 'landlord');
  manager = await mkUser('Man', 'm@x.com', 'manager');
  otherManager = await mkUser('Other', 'o@x.com', 'manager');
  tenantUser = await mkUser('Ten', 't@x.com', 'tenant');
  prop = await mkProperty('Palm Tower', landlord.id, [manager.id]);
  otherProp = await mkProperty('Other Bldg', landlord.id, [otherManager.id]);
  unit = await mkUnit(prop.id, '101');
  unit2 = await mkUnit(prop.id, '102');
  unit3 = await mkUnit(prop.id, '103');
  otherUnit = await mkUnit(otherProp.id, '201');
  [L, M, OM, T] = [landlord, manager, otherManager, tenantUser].map(signToken);
});
afterAll(async () => {
  await db.close();
  if (testDb) await dropTestDatabase(testDb);
});

describe('Database', () => {
  test('migrations are idempotent', async () => {
    expect(await migrate()).toEqual([]);
  });
  test('the database itself refuses a second active lease for one unit', async () => {
    const t = await one(
      `insert into tenancy.tenants (full_name, phone, email, emergency_name, emergency_phone, created_by)
       values ('Db Test', '1', 'db@test.com', 'E', '2', $1) returning id`, [landlord.id]);
    const insert = () => db.query(
      `insert into tenancy.leases (tenant_id, unit_id, property_id, start_date, end_date, monthly_rent, due_day)
       values ($1, $2, $3, now(), now() + interval '30 days', 100, 1)`, [t.id, otherUnit.id, otherProp.id]);
    await insert();
    await expect(insert()).rejects.toMatchObject({ code: '23505' });
    await db.query('delete from tenancy.leases where unit_id = $1', [otherUnit.id]);
    await db.query('delete from tenancy.tenants where id = $1', [t.id]);
  });
});

describe('Tenants', () => {
  let tenantId;
  test('201 registers a tenant', async () => {
    const r = await request(app).post('/api/tenants').set(auth(L)).send(tenantBody());
    expect(r.status).toBe(201);
    tenantId = r.body._id;
    expect(r.body.emergencyContact).toEqual({ name: 'Sara', phone: '0111111111', relationship: 'Sister' });
  });
  test('400 on missing fields / bad email', async () => {
    const r = await request(app).post('/api/tenants').set(auth(L)).send({ fullName: 'X', email: 'nope' });
    expect(r.status).toBe(400);
    expect(r.body.errors.length).toBeGreaterThan(1);
  });
  test('409 on duplicate email (case-insensitive)', async () => {
    expect((await request(app).post('/api/tenants').set(auth(L)).send(tenantBody())).status).toBe(409);
    expect((await request(app).post('/api/tenants').set(auth(L)).send(tenantBody({ email: 'ALI@Example.com' }))).status).toBe(409);
  });
  test('401 without token, 403 for tenant role', async () => {
    expect((await request(app).get('/api/tenants')).status).toBe(401);
    expect((await request(app).get('/api/tenants').set(auth(T))).status).toBe(403);
  });
  test('update + 404 for unknown or malformed id', async () => {
    const r = await request(app).put(`/api/tenants/${tenantId}`).set(auth(L)).send({ phone: '0122222222' });
    expect(r.status).toBe(200);
    expect(r.body.phone).toBe('0122222222');
    expect((await request(app).put(`/api/tenants/${NO_SUCH_ID}`).set(auth(L)).send({ phone: '1' })).status).toBe(404);
    expect((await request(app).put('/api/tenants/not-an-id').set(auth(L)).send({ phone: '1' })).status).toBe(404);
  });
  test('search by name, property, unit, lease status', async () => {
    await request(app).post('/api/leases').set(auth(L)).send({ tenantId, unitId: unit.id, startDate: day(-10), endDate: day(20), monthlyRent: 5000, dueDay: 5 });
    const byName = await request(app).get('/api/tenants?search=ali').set(auth(L));
    expect(byName.body).toHaveLength(1);
    expect(byName.body[0].activeLease.unit.unitNumber).toBe('101');
    expect((await request(app).get(`/api/tenants?property=${prop.id}`).set(auth(L))).body).toHaveLength(1);
    expect((await request(app).get('/api/tenants?unit=101').set(auth(L))).body).toHaveLength(1);
    expect((await request(app).get('/api/tenants?leaseStatus=Terminated').set(auth(L))).body).toHaveLength(0);
    expect((await request(app).get('/api/tenants?search=zzz').set(auth(L))).body).toHaveLength(0);
    expect((await request(app).get('/api/tenants?property=nope').set(auth(L))).status).toBe(400);
  });
  test('search text is treated as text, never as SQL or wildcards', async () => {
    expect((await request(app).get('/api/tenants?search=%25').set(auth(L))).body).toHaveLength(0);
    const evil = await request(app).get(`/api/tenants?search=${encodeURIComponent("x'; drop table tenancy.tenants; --")}`).set(auth(L));
    expect(evil.status).toBe(200);
    expect((await one('select count(*)::int as n from tenancy.tenants')).n).toBeGreaterThan(0);
  });
  test('403: manager of another property cannot view this tenant; assigned manager can', async () => {
    expect((await request(app).get(`/api/tenants/${tenantId}`).set(auth(OM))).status).toBe(403);
    const r = await request(app).get(`/api/tenants/${tenantId}`).set(auth(M));
    expect(r.status).toBe(200);
    expect(r.body.activeLeases).toHaveLength(1);
  });
});

describe('Leases', () => {
  let tenant2;
  beforeAll(async () => {
    tenant2 = (await request(app).post('/api/tenants').set(auth(L)).send(tenantBody({ email: 'b@example.com', fullName: 'Bob' }))).body;
  });
  test('201 creates lease for vacant unit and marks Occupied', async () => {
    const r = await request(app).post('/api/leases').set(auth(M)).send({ tenantId: tenant2._id, unitId: unit2.id, startDate: day(0), endDate: day(90), monthlyRent: 6000, dueDay: 1, deposit: 6000 });
    expect(r.status).toBe(201);
    expect(typeof r.body.monthlyRent).toBe('number');
    expect(r.body.history[0].action).toBe('created');
    expect(await unitStatus(unit2.id)).toBe('Occupied');
  });
  test('409 duplicate lease on occupied unit', async () => {
    const r = await request(app).post('/api/leases').set(auth(L)).send({ tenantId: tenant2._id, unitId: unit2.id, startDate: day(0), endDate: day(90), monthlyRent: 6000, dueDay: 1 });
    expect(r.status).toBe(409);
  });
  test('two people leasing the same vacant unit at once: exactly one wins', async () => {
    const t3 = (await request(app).post('/api/tenants').set(auth(L)).send(tenantBody({ email: 'c@example.com', fullName: 'Cara' }))).body;
    const body = (tenantId) => ({ tenantId, unitId: unit3.id, startDate: day(0), endDate: day(60), monthlyRent: 4000, dueDay: 2 });
    const results = await Promise.all([
      request(app).post('/api/leases').set(auth(L)).send(body(tenant2._id)),
      request(app).post('/api/leases').set(auth(M)).send(body(t3._id)),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect((await one("select count(*)::int as n from tenancy.leases where unit_id = $1 and status = 'Active'", [unit3.id])).n).toBe(1);
  });
  test('400 invalid inputs', async () => {
    const base = { tenantId: tenant2._id, unitId: otherUnit.id, startDate: day(0), endDate: day(30), monthlyRent: 100, dueDay: 1 };
    for (const bad of [{ monthlyRent: -5 }, { dueDay: 31 }, { endDate: day(-5) }, { deposit: -1 }, { tenantId: undefined }, { unitId: 'not-an-id' }]) {
      const r = await request(app).post('/api/leases').set(auth(L)).send({ ...base, ...bad });
      expect(r.status).toBe(400);
    }
  });
  test('404 unknown unit or tenant', async () => {
    const base = { tenantId: tenant2._id, unitId: otherUnit.id, startDate: day(0), endDate: day(30), monthlyRent: 100, dueDay: 1 };
    expect((await request(app).post('/api/leases').set(auth(L)).send({ ...base, unitId: NO_SUCH_ID })).status).toBe(404);
    expect((await request(app).post('/api/leases').set(auth(L)).send({ ...base, tenantId: NO_SUCH_ID })).status).toBe(404);
  });
  test('403 manager cannot lease a unit of an unassigned property', async () => {
    const r = await request(app).post('/api/leases').set(auth(M)).send({ tenantId: tenant2._id, unitId: otherUnit.id, startDate: day(0), endDate: day(30), monthlyRent: 100, dueDay: 1 });
    expect(r.status).toBe(403);
    expect(await unitStatus(otherUnit.id)).toBe('Vacant');
  });
  test('401 without token', async () => {
    expect((await request(app).post('/api/leases').send({})).status).toBe(401);
  });
  test('expiring list honours 30/60 days and property scope', async () => {
    const r30 = await request(app).get('/api/leases/expiring?days=30').set(auth(L));
    expect(r30.status).toBe(200);
    expect(r30.body).toHaveLength(1); // 20-day lease only; 60/90-day leases excluded
    expect(r30.body[0].tenant.fullName).toBe('Ali Hassan');
    const r60 = await request(app).get('/api/leases/expiring?days=60').set(auth(L));
    expect(r60.body).toHaveLength(2); // the 20-day and the 60-day lease
    expect((await request(app).get('/api/leases/expiring?days=45').set(auth(L))).status).toBe(400);
    expect((await request(app).get('/api/leases/expiring?days=30').set(auth(OM))).body).toHaveLength(0);
  });
  test('list and get return the shape the frontend reads', async () => {
    const list = await request(app).get('/api/leases?status=Active').set(auth(L));
    expect(list.status).toBe(200);
    expect(list.body[0].unit.unitNumber).toBeTruthy();
    expect(list.body[0].property.name).toBe('Palm Tower');
    const one1 = await request(app).get(`/api/leases/${list.body[0]._id}`).set(auth(L));
    expect(one1.body.tenant.emergencyContact.name).toBe('Sara');
    expect((await request(app).get(`/api/leases/${list.body[0]._id}`).set(auth(OM))).status).toBe(403);
    expect((await request(app).get('/api/leases/not-an-id').set(auth(L))).status).toBe(404);
  });
  test('renew requires reason & later date; extends end date', async () => {
    const id = await activeLeaseId(unit2.id);
    expect((await request(app).patch(`/api/leases/${id}`).set(auth(L)).send({ action: 'renew', newEndDate: day(200) })).status).toBe(400);
    expect((await request(app).patch(`/api/leases/${id}`).set(auth(L)).send({ action: 'renew', reason: 'x', newEndDate: day(10) })).status).toBe(400);
    const r = await request(app).patch(`/api/leases/${id}`).set(auth(L)).send({ action: 'renew', reason: 'Tenant asked', newEndDate: day(200), monthlyRent: 6500 });
    expect(r.status).toBe(200);
    expect(r.body.monthlyRent).toBe(6500);
    expect(r.body.history.at(-1).action).toBe('renewed');
    expect(r.body.history.at(-1).previousEndDate).toBeTruthy();
  });
  test('terminate frees the unit; cannot terminate twice; 403 for foreign manager', async () => {
    const id = await activeLeaseId(unit2.id);
    expect((await request(app).patch(`/api/leases/${id}`).set(auth(OM)).send({ action: 'terminate', reason: 'x' })).status).toBe(403);
    const r = await request(app).patch(`/api/leases/${id}`).set(auth(L)).send({ action: 'terminate', reason: 'Moved out' });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('Terminated');
    expect(await unitStatus(unit2.id)).toBe('Vacant');
    expect((await request(app).patch(`/api/leases/${id}`).set(auth(L)).send({ action: 'terminate', reason: 'again' })).status).toBe(409);
    // unit can be leased again, and the old lease shows in history
    const again = await request(app).post('/api/leases').set(auth(L)).send({ tenantId: tenant2._id, unitId: unit2.id, startDate: day(0), endDate: day(365), monthlyRent: 7000, dueDay: 3 });
    expect(again.status).toBe(201);
    const t = await request(app).get(`/api/tenants/${tenant2._id}`).set(auth(L));
    expect(t.body.leaseHistory).toHaveLength(1);
  });
  test('two people terminating the same lease at once: one succeeds, one gets 409', async () => {
    const id = await activeLeaseId(unit3.id);
    const results = await Promise.all([
      request(app).patch(`/api/leases/${id}`).set(auth(L)).send({ action: 'terminate', reason: 'a' }),
      request(app).patch(`/api/leases/${id}`).set(auth(M)).send({ action: 'terminate', reason: 'b' }),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await one("select count(*)::int as n from tenancy.lease_history where lease_id = $1 and action = 'terminated'", [id])).n).toBe(1);
  });
  test('400 on invalid PATCH action; 404 unknown lease', async () => {
    expect((await request(app).patch(`/api/leases/${NO_SUCH_ID}`).set(auth(L)).send({ action: 'nope', reason: 'r' })).status).toBe(400);
    expect((await request(app).patch(`/api/leases/${NO_SUCH_ID}`).set(auth(L)).send({ action: 'terminate', reason: 'r' })).status).toBe(404);
  });
  test('document upload: 400 without file, 503 when the document store is unavailable (system keeps working)', async () => {
    const id = await activeLeaseId(unit.id);
    expect((await request(app).post(`/api/leases/${id}/document`).set(auth(L))).status).toBe(400);
    const r = await request(app).post(`/api/leases/${id}/document`).set(auth(L)).attach('document', Buffer.from('%PDF-1.4'), { filename: 'l.pdf', contentType: 'application/pdf' });
    expect(r.status).toBe(503);
    const bad = await request(app).post(`/api/leases/${id}/document`).set(auth(L)).attach('document', Buffer.from('x'), { filename: 'l.txt', contentType: 'text/plain' });
    expect(bad.status).toBe(400);
  });
});

describe('Notifications', () => {
  test('event notification + list + unread count + mark read', async () => {
    const n = await notify({ userId: landlord.id, type: 'maintenance', message: 'Request 1 is now In Progress', email: false, meta: { requestId: 1 } });
    expect(n).toBeTruthy();
    const list = await request(app).get('/api/notifications').set(auth(L));
    expect(list.status).toBe(200);
    expect(list.body.unreadCount).toBeGreaterThan(0);
    expect(list.body.items[0].meta).toEqual({ requestId: 1 });
    const id = list.body.items[0]._id;
    expect((await request(app).patch(`/api/notifications/${id}/read`).set(auth(L))).body.read).toBe(true);
    expect((await request(app).patch(`/api/notifications/${id}/read`).set(auth(M))).status).toBe(404); // not yours
    await request(app).patch('/api/notifications/read-all').set(auth(L));
    expect((await request(app).get('/api/notifications').set(auth(L))).body.unreadCount).toBe(0);
    expect((await request(app).get('/api/notifications')).status).toBe(401);
  });
  test('a repeated event with the same dedupeKey is ignored', async () => {
    const args = { userId: landlord.id, type: 'general', message: 'x', dedupeKey: 'once', email: false };
    expect(await notify(args)).toBeTruthy();
    expect(await notify(args)).toBeNull();
  });
  test('daily reminders create expiry notifications once per day (idempotent)', async () => {
    await db.query('delete from tenancy.notifications');
    const first = await runDailyReminders();
    expect(first).toBeGreaterThan(0);
    expect(await runDailyReminders()).toBe(0);
    const mine = await request(app).get('/api/notifications').set(auth(M));
    expect(mine.body.items.some((i) => i.type === 'lease_expiry')).toBe(true);
    // other property's manager gets nothing
    expect((await request(app).get('/api/notifications').set(auth(OM))).body.items).toHaveLength(0);
  });
  test('with a topic configured, each reminder is published once per day and a failed publish is retried', async () => {
    const publisher = require('../src/tenancy-lease/services/reminderPublisher');
    const enabledSpy = jest.spyOn(publisher, 'enabled').mockReturnValue(true);
    const publishSpy = jest.spyOn(publisher, 'publishReminder').mockResolvedValue();
    try {
      await db.query('delete from tenancy.reminder_log');
      const first = await runDailyReminders();
      expect(first).toBeGreaterThan(0);
      expect(publishSpy).toHaveBeenCalledTimes(first);
      expect(publishSpy.mock.calls[0][0]).toEqual(expect.objectContaining({
        type: expect.any(String),
        dedupeKey: expect.stringMatching(/:\d{4}-\d{2}-\d{2}$/),
      }));
      // same day, second run: nothing new is published
      expect(await runDailyReminders()).toBe(0);
      expect(publishSpy).toHaveBeenCalledTimes(first);

      // a failed publish gives its slot back, so the next run tries again
      await db.query('delete from tenancy.reminder_log');
      publishSpy.mockClear();
      publishSpy.mockRejectedValueOnce(new Error('sns down'));
      await runDailyReminders().catch(() => {});
      expect(await runDailyReminders()).toBeGreaterThan(0);
    } finally {
      enabledSpy.mockRestore();
      publishSpy.mockRestore();
    }
  });
  test('overdue rent reported by the rent service becomes a notification; a down rent service changes nothing', async () => {
    const leaseId = await activeLeaseId(unit.id);
    process.env.RENT_SERVICE_URL = 'http://rent.test';
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true, json: async () => [{ id: NO_SUCH_ID, month: '2026-10', leaseId }] });
    expect(await runDailyReminders()).toBeGreaterThan(0);
    const mine = await request(app).get('/api/notifications').set(auth(M));
    expect(mine.body.items.some((i) => i.type === 'rent_overdue')).toBe(true);
    fetchSpy.mockRejectedValue(new Error('rent service down'));
    expect(await runDailyReminders()).toBe(0);
    fetchSpy.mockRestore();
    delete process.env.RENT_SERVICE_URL;
  });
});
