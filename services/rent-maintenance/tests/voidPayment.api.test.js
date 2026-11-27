const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');
const { query } = require('../lib/db');
const dates = require('../lib/dates');

const PAY_ALI_LAST_MONTH = '90000000-0000-4000-8000-000000000001';
const PAY_NOUR_LAST_MONTH = '90000000-0000-4000-8000-000000000002';
const PAY_BOB_THIS_MONTH = '90000000-0000-4000-8000-000000000003';

let app;
const thisMonth = dates.monthToPeriod(dates.currentMonth());
const undo = (id, who) => request(app).delete(`/api/payments/${id}`).set('Authorization', tokenFor(who));
const pay = (body) => request(app).post('/api/payments').set('Authorization', tokenFor('landlord')).send(body);

beforeAll(async () => { app = await freshApp(); });
afterEach(() => { jest.restoreAllMocks(); });

test('undoing the only payment of a past month puts the full rent back as Overdue', async () => {
  const res = await undo(PAY_ALI_LAST_MONTH, 'landlord');
  expect(res.status).toBe(200);
  expect(res.body.charge).toMatchObject({ leaseId: ids.lease1, amountPaid: 0, outstanding: 5000, status: 'Overdue' });
  const history = await request(app).get('/api/payments').set('Authorization', tokenFor('landlord'));
  expect(history.body.map((p) => p.id)).not.toContain(PAY_ALI_LAST_MONTH);
});

test('undoing one of two payments leaves the charge Partially Paid', async () => {
  const [charge] = await query('select id, due_date from rent_maintenance.rent_charges where lease_id = $1 and period = $2', [ids.lease1, thisMonth]);
  const dayBeforeDue = dates.addDays(charge.due_date, -1);
  jest.spyOn(dates, 'today').mockReturnValue(dayBeforeDue);
  await pay({ rentChargeId: charge.id, amount: 1000, paidOn: dayBeforeDue, method: 'Cash' });
  const second = await pay({ rentChargeId: charge.id, amount: 1500, paidOn: dayBeforeDue, method: 'Cash' });
  const res = await undo(second.body.payment.id, 'landlord');
  expect(res.status).toBe(200);
  expect(res.body.charge).toMatchObject({ amountPaid: 1000, outstanding: 4000, status: 'Partially Paid' });
});

test('a payment can only be undone once', async () => {
  expect((await undo(PAY_NOUR_LAST_MONTH, 'landlord')).status).toBe(200);
  const again = await undo(PAY_NOUR_LAST_MONTH, 'landlord');
  expect(again.status).toBe(404);
  expect(again.body.error.code).toBe('PAYMENT_NOT_FOUND');
});

test('only the landlord who owns the property can undo; others get 403', async () => {
  expect((await undo(PAY_BOB_THIS_MONTH, 'manager')).status).toBe(403);
  expect((await undo(PAY_BOB_THIS_MONTH, 'bob')).status).toBe(403);
  const [other] = await query(
    "insert into access.users (name, email, password_hash, role) values ('Other Landlord', 'other@example.com', 'x', 'landlord') returning id"
  );
  const stranger = { id: other.id, role: 'landlord', name: 'Other Landlord', email: 'other@example.com' };
  expect((await undo(PAY_BOB_THIS_MONTH, stranger)).status).toBe(403);
  expect((await request(app).delete(`/api/payments/${PAY_BOB_THIS_MONTH}`)).status).toBe(401);
});

test('a malformed id answers 400', async () => {
  const res = await undo('abc', 'landlord');
  expect(res.status).toBe(400);
  expect(res.body.error.details.id).toBeDefined();
});

test('after undoing, every charge still equals the sum of its payments', async () => {
  const mismatched = await query(
    `select c.id from rent_maintenance.rent_charges c left join rent_maintenance.payments p on p.rent_charge_id = c.id
      group by c.id, c.amount_paid having c.amount_paid <> coalesce(sum(p.amount), 0)`
  );
  expect(mismatched).toEqual([]);
});
