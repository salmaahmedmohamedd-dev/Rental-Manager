// Creates a throwaway database for one test file, applies the real migrations, drops it afterwards.
//
//   TEST_DATABASE_URL must point at a Postgres server you may create databases on, for example:
//     docker run -d --name pg-test -p 5433:5432 -e POSTGRES_PASSWORD=test postgres:16
//     export TEST_DATABASE_URL=postgresql://postgres:PASSWORD@localhost:5433/postgres
//   Do NOT point it at your Neon project: the tests create and drop whole databases.
const { Client } = require('pg');

function withDatabase(urlString, name) {
  const u = new URL(urlString);
  u.pathname = `/${name}`;
  return u.toString();
}

async function createTestDatabase() {
  const admin = process.env.TEST_DATABASE_URL;
  if (!admin) throw new Error('Set TEST_DATABASE_URL to a local Postgres server (see tests/helpers/testDb.js)');
  if (/neon\.tech/i.test(admin)) throw new Error('Refusing to run tests against Neon: use a local Postgres');
  const name = `test_${Date.now()}_${process.pid}`;
  const c = new Client({ connectionString: admin });
  await c.connect();
  await c.query(`create database ${name}`);
  await c.end();
  return { name, url: withDatabase(admin, name), admin };
}

async function dropTestDatabase({ name, admin }) {
  const c = new Client({ connectionString: admin });
  await c.connect();
  await c.query(`drop database if exists ${name} with (force)`);
  await c.end();
}

module.exports = { createTestDatabase, dropTestDatabase };
