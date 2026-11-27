const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');
const { query } = require('../lib/db');
const dates = require('../lib/dates');
const events = require('../lib/events');
const { generateRent } = require('../jobs/generateRent');

let app;
const thisMonth = dates.currentMonth();
const chargeFor = async (leaseId, period) =>
  (await query('select id, due_date from rent_maintenance.rent_charges where lease_id = $1 and period = $2', [leaseId, period]))[0];
const pay = (who, body) => request(app).post('/api/payments').set('Authorization', tokenFor(who)).send(body);

beforeAll(async () => { app = await freshApp(); });
afterEach(() => { jest.restoreAllMocks(); });

describe('recording payments on Ali\'s charge for this month (5000 due)', () => {
  let charge;
  let dayBeforeDue;
  beforeAll(async () => {
    charge = await chargeFor(ids.lease1, dates.monthToPeriod(thisMonth));
    dayBeforeDue = dates.addDays(charge.due_date, -1);
  });
  beforeEach(() => { jest.spyOn(dates, 'today').mockReturnValue(dayBeforeDue); });

  test('a part payment leaves the rest outstanding and sends PaymentRecorded', async () => {
    const publishSpy = jest.spyOn(events, 'publish').mockResolvedValue();
    const res = await pay('landlord', { rentChargeId: charge.id, amount: 2000, paidOn: dayBeforeDue, method: 'Cash' });
    expect(res.status).toBe(201);
    expect(res.body.charge).toMatchObject({ status: 'Partially Paid', amountPaid: 2000, outstanding: 3000 });
    expect(res.body.payment).toMatchObject({
      rentChargeId: charge.id, amount: 2000, paidOn: dayBeforeDue, method: 'Cash', reference: null,
      recordedBy: { id: ids.landlord, name: 'Karim Nabil' }, tenantName: 'Ali Hassan', unitNumber: '101', propertyName: 'Palm Tower'
    });
    expect(publishSpy).toHaveBeenCalledTimes(1);
    expect(publishSpy).toHaveBeenCalledWith('PaymentRecorded', expect.objectContaining({
      paymentId: res.body.payment.id, rentChargeId: charge.id, leaseId: ids.lease1, tenantId: ids.ali,
      tenantUserId: ids.aliUser, unitId: ids.unit101, propertyId: ids.palm, amount: 2000, method: 'Cash',
      paidOn: dayBeforeDue, chargeStatus: 'Partially Paid', outstanding: 3000
    }));
  });

  test('paying the rest makes it Paid, and one more pound is refused', async () => {
    const res = await pay('landlord', { rentChargeId: charge.id, amount: '3000', paidOn: dayBeforeDue, method: 'Transfer', reference: 'TRX-2' });
    expect(res.status).toBe(201);
    expect(res.body.charge).toMatchObject({ status: 'Paid', outstanding: 0 });
    const extra = await pay('landlord', { rentChargeId: charge.id, amount: 1, paidOn: dayBeforeDue, method: 'Cash' });
    expect(extra.status).toBe(409);
    expect(extra.body.error.code).toBe('CHARGE_ALREADY_PAID');
  });

  test('the charge detail lists both payments with who recorded them', async () => {
    const res = await request(app).get(`/api/rent-charges/${charge.id}`).set('Authorization', tokenFor('landlord'));
    expect(res.body.payments.map((p) => p.amount)).toEqual([2000, 3000]);
    expect(res.body.payments[0].recordedBy.name).toBe('Karim Nabil');
  });
});

describe('Nour\'s charge for this month (4500 due)', () => {
  let charge;
  beforeAll(async () => { charge = await chargeFor(ids.lease2, dates.monthToPeriod(thisMonth)); });

  test('paying more than is outstanding answers 409 with the outstanding amount', async () => {
    const res = await pay('landlord', { rentChargeId: charge.id, amount: 4600, paidOn: dates.today(), method: 'Cash' });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('AMOUNT_EXCEEDS_OUTSTANDING');
    expect(res.body.error.details.outstanding).toBe(4500);
  });

  test('Review Focus 1: two full payments sent at once - only one is accepted', async () => {
    const body = { rentChargeId: charge.id, amount: 4500, paidOn: dates.today(), method: 'Cash' };
    const results = await Promise.all([pay('landlord', body), pay('landlord', body)]);
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const [row] = await query('select amount_paid, amount_due from rent_maintenance.rent_charges where id = $1', [charge.id]);
    expect(row.amount_paid).toBe(row.amount_due);
  });
});

test('a part payment after the due date leaves the charge Overdue', async () => {
  await query("update tenancy.leases set end_date = '2030-12-31'");
  await generateRent({ month: '2030-01' }, '2029-12-20');
  const charge = await chargeFor(ids.lease1, '2030-01-01');
  jest.spyOn(dates, 'today').mockReturnValue('2030-01-06');
  const res = await pay('landlord', { rentChargeId: charge.id, amount: 1000, paidOn: '2030-01-06', method: 'Cheque' });
  expect(res.status).toBe(201);
  expect(res.body.charge).toMatchObject({ status: 'Overdue', outstanding: 4000 });
});

describe('validation and access', () => {
  let charge;
  beforeAll(async () => { charge = await chargeFor(ids.lease3, dates.addDays(dates.monthToPeriod(thisMonth), -1).slice(0, 8) + '01'); });
  const good = () => ({ rentChargeId: charge.id, amount: 100, paidOn: dates.today(), method: 'Cash' });

  test('Review Focus 2: amounts typed the wrong way answer 400 on amount', async () => {
    for (const amount of ['5,000', '12.345', 0, -5, '', 'abc']) {
      const res = await pay('landlord', { ...good(), amount });
      expect(res.status).toBe(400);
      expect(res.body.error.details.amount).toBeDefined();
    }
  });

  test('bad date, method, reference or charge id answer 400 on that field', async () => {
    const cases = [
      [{ paidOn: dates.addDays(dates.today(), 1) }, 'paidOn'],
      [{ paidOn: '1999-12-31' }, 'paidOn'],
      [{ paidOn: '2026-02-30' }, 'paidOn'],
      [{ method: 'Card' }, 'method'],
      [{ reference: 'x'.repeat(101) }, 'reference'],
      [{ rentChargeId: 'x' }, 'rentChargeId']
    ];
    for (const [change, field] of cases) {
      const res = await pay('landlord', { ...good(), ...change });
      expect(res.status).toBe(400);
      expect(res.body.error.details[field]).toBeDefined();
    }
  });

  test('tenants cannot record payments; managers only for their properties', async () => {
    expect((await pay('bob', good())).status).toBe(403);
    const palmCharge = await chargeFor(ids.lease2, dates.addDays(dates.monthToPeriod(thisMonth), -1).slice(0, 8) + '01');
    expect((await pay('manager', { ...good(), rentChargeId: palmCharge.id })).status).toBe(403);
  });

  test('an unknown charge answers 404', async () => {
    const res = await pay('landlord', { ...good(), rentChargeId: '00000000-0000-4000-8000-000000000000' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('RENT_CHARGE_NOT_FOUND');
  });
});

describe('GET /api/payments (R3: payment history)', () => {
  const list = (who, qs = '') => request(app).get(`/api/payments${qs}`).set('Authorization', tokenFor(who));

  test('a tenant sees only their own payments, newest first', async () => {
    const res = await list('ali');
    expect(res.status).toBe(200);
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body.every((p) => p.tenantName === 'Ali Hassan')).toBe(true);
    const days = res.body.map((p) => p.paidOn);
    expect([...days].sort().reverse()).toEqual(days);
  });

  test('a manager sees only Nile View payments', async () => {
    const res = await list('manager');
    expect(res.body.length).toBeGreaterThan(0);
    expect(res.body.every((p) => p.propertyName === 'Nile View')).toBe(true);
  });

  test('filters are checked', async () => {
    expect((await list('landlord', '?leaseId=bad')).status).toBe(400);
    expect((await list('landlord', '?from=2026-13-01')).status).toBe(400);
    const byLease = await list('landlord', `?leaseId=${ids.lease3}`);
    expect(byLease.body.every((p) => p.tenantName === 'Bob Samir')).toBe(true);
  });
});
