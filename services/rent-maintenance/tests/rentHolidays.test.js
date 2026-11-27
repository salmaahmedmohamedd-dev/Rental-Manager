const request = require('supertest');
const { query } = require('../lib/db');
const { generateRent } = require('../jobs/generateRent');
const { markOverdue } = require('../jobs/markOverdue');
const holidays = require('../lib/holidays');
const { freshApp, tokenFor } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');

const MOCK_2030 = [
  { date: '2030-01-10', name: 'Test Holiday' },
  { date: '2030-01-25', name: 'Revolution Day 2011 / National Police Day' }
];

let app;
let fetchSpy;
const chargeOf = async (leaseId, period) =>
  (await query(
    'select due_date, original_due_date, due_moved_reason, status from rent_maintenance.rent_charges where lease_id = $1 and period = $2',
    [leaseId, period]
  ))[0];

beforeAll(async () => {
  app = await freshApp();
  await query("update tenancy.leases set end_date = '2030-12-31'");
});
beforeEach(() => {
  holidays.reset();
  process.env.HOLIDAYS_API = 'on';
  fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(() =>
    Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(MOCK_2030) }));
});
afterEach(() => {
  fetchSpy.mockRestore();
  process.env.HOLIDAYS_API = 'off';
});

test('rent due on a public holiday moves past it and the Friday after, keeping the original date and the reason', async () => {
  await generateRent({ month: '2030-01', leaseId: ids.lease3 }, '2029-12-20');
  expect(await chargeOf(ids.lease3, '2030-01-01')).toEqual({
    due_date: '2030-01-12', original_due_date: '2030-01-10', due_moved_reason: 'Test Holiday, Friday', status: 'Pending'
  });
});

test('rent due on a normal working day does not move', async () => {
  await generateRent({ month: '2030-01', leaseId: ids.lease2 }, '2029-12-20');
  expect(await chargeOf(ids.lease2, '2030-01-01')).toMatchObject({ due_date: '2030-01-01', original_due_date: null, due_moved_reason: null });
});

test('a charge is not overdue before its moved due date, only after it', async () => {
  await markOverdue('2030-01-11');
  expect((await chargeOf(ids.lease3, '2030-01-01')).status).toBe('Pending');
  await markOverdue('2030-01-13');
  expect((await chargeOf(ids.lease3, '2030-01-01')).status).toBe('Overdue');
});

test('the API shows the moved due date, the original date and why', async () => {
  const res = await request(app).get('/api/rent-charges?month=2030-01').set('Authorization', tokenFor('landlord'));
  const bob = res.body.find((c) => c.leaseId === ids.lease3);
  expect(bob).toMatchObject({ dueDate: '2030-01-12', originalDueDate: '2030-01-10', dueMovedReason: 'Test Holiday, Friday' });
  const ali = res.body.find((c) => c.leaseId === ids.lease2);
  expect(ali).toMatchObject({ originalDueDate: null, dueMovedReason: null });
});

test('when the holidays API is down, rent is still generated on the normal due date', async () => {
  fetchSpy.mockImplementation(() => Promise.reject(new Error('offline')));
  await generateRent({ month: '2030-01', leaseId: ids.lease1 }, '2029-12-20');
  expect(await chargeOf(ids.lease1, '2030-01-01')).toMatchObject({ due_date: '2030-01-05', original_due_date: null });
});

describe('GET /api/rm/holidays', () => {
  const get = (q, who = 'landlord') => request(app).get(`/api/rm/holidays${q}`).set('Authorization', tokenFor(who));

  test('lists the year\'s public holidays from the external API', async () => {
    const res = await get('?year=2030');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ country: 'EG', year: 2030, source: 'nager.date', holidays: MOCK_2030 });
  });

  test('a tenant may see the holidays too, but only with a login', async () => {
    expect((await get('?year=2030', 'ali')).status).toBe(200);
    expect((await request(app).get('/api/rm/holidays?year=2030')).status).toBe(401);
  });

  test('a bad year answers 400', async () => {
    for (const q of ['?year=abc', '?year=1999', '?year=2101']) {
      const res = await get(q);
      expect(res.status).toBe(400);
      expect(res.body.error.details.year).toBeDefined();
    }
  });

  test('with no year it uses the current year', async () => {
    const res = await get('');
    expect(res.status).toBe(200);
    expect(res.body.year).toBe(Number(require('../lib/dates').today().slice(0, 4)));
  });
});
