const { query } = require('../lib/db');
const { generateRent } = require('../jobs/generateRent');
const { markOverdue } = require('../jobs/markOverdue');
const { freshApp } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');

const LATE = '0e000000-0000-4000-8000-000000000099';
const chargesFor = (leaseId, period) =>
  query('select due_date, status from rent_maintenance.rent_charges where lease_id = $1 and period = $2', [leaseId, period]);

beforeAll(async () => {
  await freshApp();
  await query("update tenancy.leases set end_date = '2030-12-31'");
});

test('creates one charge per active lease for the month, and running it again creates none', async () => {
  expect(await generateRent({ month: '2030-01' }, '2029-12-20')).toEqual({ created: 3, period: '2030-01-01' });
  expect((await generateRent({ month: '2030-01' }, '2029-12-20')).created).toBe(0);
  expect(await chargesFor(ids.lease1, '2030-01-01')).toEqual([{ due_date: '2030-01-05', status: 'Pending' }]);
});

test('a lease starting after its payment day is due on its start date; leaseId limits the run', async () => {
  await query(
    `insert into tenancy.leases (id, unit_id, property_id, tenant_id, start_date, end_date, monthly_rent, due_day, deposit, status)
     values ($1, $2, (select property_id from access.units where id = $2), $3, '2030-02-20', '2030-12-31', 4000, 5, 0, 'Active')`,
    [LATE, ids.unit103, ids.omar]
  );
  expect((await generateRent({ month: '2030-02', leaseId: LATE }, '2030-02-01')).created).toBe(1);
  expect(await chargesFor(LATE, '2030-02-01')).toEqual([{ due_date: '2030-02-20', status: 'Pending' }]);
  expect(await chargesFor(ids.lease1, '2030-02-01')).toEqual([]);
});

test('a terminated lease gets no charge', async () => {
  await query("update tenancy.leases set status = 'Terminated' where id = $1", [ids.lease2]);
  await generateRent({ month: '2030-03' }, '2030-02-25');
  expect(await chargesFor(ids.lease2, '2030-03-01')).toEqual([]);
  expect(await chargesFor(ids.lease1, '2030-03-01')).toHaveLength(1);
});

test('a lease ending mid-month is charged that month but not the next', async () => {
  await query("update tenancy.leases set end_date = '2030-05-15' where id = $1", [ids.lease3]);
  await generateRent({ month: '2030-05' }, '2030-04-25');
  await generateRent({ month: '2030-06' }, '2030-05-25');
  expect(await chargesFor(ids.lease3, '2030-05-01')).toHaveLength(1);
  expect(await chargesFor(ids.lease3, '2030-06-01')).toEqual([]);
});

test('a month generated after its due date starts as Overdue', async () => {
  await generateRent({ month: '2030-07' }, '2030-07-20');
  expect(await chargesFor(ids.lease1, '2030-07-01')).toEqual([{ due_date: '2030-07-05', status: 'Overdue' }]);
});

test('propertyIds limits a run to those properties; an empty list creates nothing (review fix)', async () => {
  expect((await generateRent({ month: '2030-08', propertyIds: [] }, '2030-07-20')).created).toBe(0);
  expect((await generateRent({ month: '2030-08', propertyIds: [ids.nile] }, '2030-07-20')).created).toBe(0);
  expect((await generateRent({ month: '2030-08', propertyIds: [ids.palm] }, '2030-07-20')).created).toBe(2);
});

test('markOverdue marks unpaid and partly paid charges past due, leaves Paid alone, and is idempotent', async () => {
  const [paid] = await query("select count(*) as n from rent_maintenance.rent_charges where status = 'Paid'");
  const result = await markOverdue('2099-01-01');
  expect(result.updated).toBeGreaterThan(0);
  const statuses = await query('select distinct status from rent_maintenance.rent_charges order by status');
  expect(statuses.map((r) => r.status)).toEqual(['Overdue', 'Paid']);
  const [paidAfter] = await query("select count(*) as n from rent_maintenance.rent_charges where status = 'Paid'");
  expect(paidAfter.n).toBe(paid.n);
  expect(await markOverdue('2099-01-01')).toEqual({ updated: 0 });
});
