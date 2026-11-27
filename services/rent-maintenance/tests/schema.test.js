const fs = require('fs');
const path = require('path');
const { PGlite } = require('@electric-sql/pglite');

const SQL_DIR = path.join(__dirname, '..', '..', '..', 'infra', 'db');
const FIXTURES = path.join(__dirname, 'fixtures');
const SERVICE_TABLES = ['maintenance_requests', 'maintenance_status_history', 'payments', 'rent_charges', 'report_jobs', 'stored_files'];
const read = (dir, file) => fs.readFileSync(path.join(dir, file), 'utf8');

async function tablesIn(db, schema) {
  const { rows } = await db.query(
    'select table_name from information_schema.tables where table_schema = $1 order by table_name', [schema]
  );
  return rows.map((r) => r.table_name);
}

async function counts(db, schema) {
  const result = {};
  for (const table of SERVICE_TABLES) {
    result[table] = Number((await db.query(`select count(*)::int as n from ${schema}.${table}`)).rows[0].n);
  }
  return result;
}

test('the service tables live in schema rent_maintenance and link to the team tables in access and tenancy', async () => {
  const db = new PGlite();
  await db.exec(read(SQL_DIR, 'team-tables.sql'));
  await db.exec(read(SQL_DIR, 'schema.sql'));
  await db.exec(read(FIXTURES, 'test-data.sql'));
  expect(await tablesIn(db, 'rent_maintenance')).toEqual(SERVICE_TABLES);
  expect(await tablesIn(db, 'access')).toEqual(expect.arrayContaining(['users', 'properties', 'property_managers', 'units']));
  expect(await tablesIn(db, 'tenancy')).toEqual(expect.arrayContaining(['tenants', 'leases']));
  expect(await tablesIn(db, 'public')).toEqual([]);
  const { rows } = await db.query(
    `select distinct ccu.table_schema || '.' || ccu.table_name as target
       from information_schema.table_constraints tc
       join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
      where tc.table_schema = 'rent_maintenance' and tc.constraint_type = 'FOREIGN KEY'
      order by target`
  );
  expect(rows.map((r) => r.target)).toEqual(expect.arrayContaining(['access.units', 'access.users', 'tenancy.leases', 'tenancy.tenants']));
  await db.close();
});

test('migrating a database that has the tables in public keeps every row, even when run twice', async () => {
  const db = new PGlite();
  await db.exec(read(FIXTURES, 'old-layout-schema.sql'));
  await db.exec(read(FIXTURES, 'old-layout-data.sql'));
  const before = await counts(db, 'public');
  expect(before.rent_charges).toBeGreaterThan(0);
  await db.exec(read(SQL_DIR, 'schema.sql'));
  await db.exec(read(SQL_DIR, 'schema.sql'));
  expect(await counts(db, 'rent_maintenance')).toEqual(before);
  expect(await tablesIn(db, 'rent_maintenance')).toEqual(SERVICE_TABLES);
  await db.close();
});
