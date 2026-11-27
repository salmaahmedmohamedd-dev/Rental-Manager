const fs = require('fs');
const path = require('path');
const { query, initLocalDb, storageName } = require('../lib/db');
const { ids } = require('./helpers/fixtures');
require('./helpers/setup');

beforeAll(async () => {
  await initLocalDb({ dataDir: null, seedFile: require('./helpers/setup').TEST_DATA });
});

test('local mode uses PGlite and loads the seed users', async () => {
  expect(storageName()).toBe('pglite');
  const [row] = await query('select count(*) as n from access.users');
  expect(row.n).toBe(5);
});

test('dates come back as YYYY-MM-DD strings and money as numbers', async () => {
  const [charge] = await query(
    'select due_date, amount_due from rent_maintenance.rent_charges where lease_id = $1 order by period desc limit 1', [ids.lease1]
  );
  expect(charge.due_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(charge.amount_due).toBe(5000);
});

test('a lease cannot get two charges for the same month', async () => {
  await expect(query(
    'insert into rent_maintenance.rent_charges (lease_id, period, due_date, amount_due) select lease_id, period, due_date, amount_due from rent_maintenance.rent_charges limit 1'
  )).rejects.toThrow();
});

test('payment method must be one of the allowed values', async () => {
  await expect(query(
    "insert into rent_maintenance.payments (rent_charge_id, amount, paid_on, method, recorded_by) select id, 10, current_date, 'Bitcoin', $1 from rent_maintenance.rent_charges limit 1",
    [ids.landlord]
  )).rejects.toThrow();
});

test('a unit can only have one active lease', async () => {
  await expect(query(
    "insert into tenancy.leases (unit_id, property_id, tenant_id, start_date, end_date, monthly_rent, due_day, deposit, status) values ($1, (select property_id from access.units where id = $1), $2, current_date, current_date + 30, 1, 1, 0, 'Active')",
    [ids.unit101, ids.omar]
  )).rejects.toThrow();
});

test('last month unpaid charge for lease3 is Overdue after seeding', async () => {
  const rows = await query(
    "select status from rent_maintenance.rent_charges where lease_id = $1 and period < date_trunc('month', current_date)", [ids.lease3]
  );
  expect(rows).toHaveLength(1);
  expect(rows[0].status).toBe('Overdue');
});

test('re-running the seed in a later month keeps every paid amount backed by payments (review fix)', async () => {
  await query("update rent_maintenance.rent_charges set period = (period - interval '2 months')::date, due_date = (due_date - interval '2 months')::date");
  const seed = fs.readFileSync(path.join(__dirname, 'fixtures', 'test-data.sql'), 'utf8');
  await require('../lib/db').execSql(seed);
  const mismatched = await query(
    `select c.id from rent_maintenance.rent_charges c left join rent_maintenance.payments p on p.rent_charge_id = c.id
      group by c.id, c.amount_paid having c.amount_paid <> coalesce(sum(p.amount), 0)`
  );
  expect(mismatched).toEqual([]);
});

test('running the seed twice adds no rows', async () => {
  const count = async () => (await query(
    'select (select count(*) from access.users) + (select count(*) from rent_maintenance.rent_charges) + (select count(*) from rent_maintenance.payments) + (select count(*) from rent_maintenance.maintenance_requests) + (select count(*) from rent_maintenance.maintenance_status_history) as n'
  ))[0].n;
  const before = await count();
  const seed = fs.readFileSync(path.join(__dirname, 'fixtures', 'test-data.sql'), 'utf8');
  const { execSql } = require('../lib/db');
  await execSql(seed);
  expect(await count()).toBe(before);
});

test('a local database saved before the schema move is upgraded in place, keeping its rows', async () => {
  const fsx = require('fs');
  const osx = require('os');
  const pathx = require('path');
  const { PGlite } = require('@electric-sql/pglite');
  const dir = fsx.mkdtempSync(pathx.join(osx.tmpdir(), 'rm-olddb-'));
  const old = new PGlite(dir);
  await old.exec(fsx.readFileSync(pathx.join(__dirname, 'fixtures', 'old-layout-schema.sql'), 'utf8'));
  await old.exec(fsx.readFileSync(pathx.join(__dirname, 'fixtures', 'old-layout-data.sql'), 'utf8'));
  const before = (await old.query('select count(*)::int as n from public.payments')).rows[0].n;
  await old.close();
  const db = require('../lib/db');
  await db.initLocalDb({ dataDir: dir });
  const [{ n }] = await db.query('select count(*)::int as n from rent_maintenance.payments');
  expect(n).toBe(before);
  await db.closeDb();
});

test('a database address on this PC uses plain Postgres, any other address uses Neon', () => {
  const saved = process.env.DATABASE_URL;
  const { storageName, isLocalPostgres } = require('../lib/db');
  try {
    process.env.DATABASE_URL = 'postgres://user:pass@localhost:5433/rental';
    expect([storageName(), isLocalPostgres()]).toEqual(['postgres', true]);
    process.env.DATABASE_URL = 'postgres://user:pass@127.0.0.1/rental';
    expect(storageName()).toBe('postgres');
    process.env.DATABASE_URL = 'postgres://user:pass@ep-example.eu-central-1.aws.neon.tech/rental';
    expect([storageName(), isLocalPostgres()]).toEqual(['neon', false]);
    process.env.DATABASE_URL = 'not a url';
    expect(storageName()).toBe('neon');
  } finally {
    if (saved === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = saved;
  }
});
