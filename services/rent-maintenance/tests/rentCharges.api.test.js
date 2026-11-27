const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');
const { query } = require('../lib/db');
const dates = require('../lib/dates');

let app;
const thisMonth = dates.currentMonth();
const lastMonth = dates.addDays(dates.monthToPeriod(thisMonth), -1).slice(0, 7);
const get = (path, who) => request(app).get(path).set('Authorization', tokenFor(who));
const chargeId = async (leaseId, month) =>
  (await query('select id from rent_maintenance.rent_charges where lease_id = $1 and period = $2', [leaseId, dates.monthToPeriod(month)]))[0].id;

beforeAll(async () => { app = await freshApp(); });

test('landlord sees this month\'s three charges with tenant, unit and property', async () => {
  const res = await get(`/api/rent-charges?month=${thisMonth}`, 'landlord');
  expect(res.status).toBe(200);
  expect(res.body).toHaveLength(3);
  const bob = res.body.find((c) => c.leaseId === ids.lease3);
  expect(bob).toMatchObject({
    period: thisMonth, amountDue: 5000, amountPaid: 5000, outstanding: 0, status: 'Paid',
    tenant: { id: ids.bob, name: 'Bob Samir' }, unit: { id: ids.unit204, unitNumber: '204' },
    property: { id: ids.nile, name: 'Nile View' }
  });
  expect(bob.dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
});

test('manager only sees Nile View and cannot open a Palm Tower charge', async () => {
  const res = await get(`/api/rent-charges?month=${thisMonth}`, 'manager');
  expect(res.body.map((c) => c.property.name)).toEqual(['Nile View']);
  const denied = await get(`/api/rent-charges/${await chargeId(ids.lease1, thisMonth)}`, 'manager');
  expect(denied.status).toBe(403);
});

test('a tenant only sees their own charges', async () => {
  const res = await get('/api/rent-charges', 'ali');
  expect(res.body).toHaveLength(2);
  expect(res.body.every((c) => c.leaseId === ids.lease1)).toBe(true);
  const denied = await get(`/api/rent-charges/${await chargeId(ids.lease3, thisMonth)}`, 'ali');
  expect(denied.status).toBe(403);
});

test('status filter returns only that status', async () => {
  const res = await get('/api/rent-charges?status=Overdue', 'landlord');
  expect(res.body.length).toBeGreaterThan(0);
  expect(res.body.every((c) => c.status === 'Overdue')).toBe(true);
});

test('bad filters answer 400 with the field name', async () => {
  for (const [qs, field] of [['month=2026-13', 'month'], ['propertyId=x', 'propertyId'], ['status=Late', 'status'], ['leaseId=1', 'leaseId']]) {
    const res = await get(`/api/rent-charges?${qs}`, 'landlord');
    expect(res.status).toBe(400);
    expect(res.body.error.details[field]).toBeDefined();
  }
});

test('detail shows the charge with its payments', async () => {
  const res = await get(`/api/rent-charges/${await chargeId(ids.lease1, lastMonth)}`, 'landlord');
  expect(res.status).toBe(200);
  expect(res.body.status).toBe('Paid');
  expect(res.body.payments).toEqual([expect.objectContaining({ amount: 5000, method: 'Transfer', reference: 'TRX-1001' })]);
});

test('unknown and malformed ids answer 404 and 400', async () => {
  const missing = await get('/api/rent-charges/00000000-0000-4000-8000-000000000000', 'landlord');
  expect(missing.status).toBe(404);
  expect(missing.body.error.code).toBe('RENT_CHARGE_NOT_FOUND');
  expect((await get('/api/rent-charges/abc', 'landlord')).status).toBe(400);
});

test('Review Focus 5: a tenant account with no tenant record gets an empty list', async () => {
  const [user] = await query(
    "insert into access.users (name, email, password_hash, role) values ('No Lease', 'nolease@example.com', 'x', 'tenant') returning id"
  );
  const res = await request(app).get('/api/rent-charges')
    .set('Authorization', tokenFor({ id: user.id, role: 'tenant', name: 'No Lease', email: 'nolease@example.com' }));
  expect(res.status).toBe(200);
  expect(res.body).toEqual([]);
});
