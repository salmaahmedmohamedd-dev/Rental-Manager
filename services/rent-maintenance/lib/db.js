const fs = require('fs');
const path = require('path');
const { AppError } = require('./errors');
const tracing = require('./tracing');

const SQL_DIR = path.join(__dirname, '..', '..', '..', 'infra', 'db');
const DEFAULT_DATA_DIR = process.env.LOCAL_DB_DIR || path.join(__dirname, '..', '.pgdata');

const DATE = 1082;
const NUMERIC = 1700;
const INT8 = 20;

let neonSql = null;
let pgPool = null;
let pglite = null;
let pgliteReady = null;

function isLocalPostgres() {
  try {
    return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(process.env.DATABASE_URL).hostname);
  } catch {
    return false;
  }
}

function storageName() {
  if (!process.env.DATABASE_URL) return 'pglite';
  return isLocalPostgres() ? 'postgres' : 'neon';
}

function getPg() {
  if (!pgPool) {
    const { Pool, types } = require('pg');
    pgPool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
      types: {
        getTypeParser(id, format) {
          if (id === DATE) return (value) => value;
          if (id === NUMERIC || id === INT8) return (value) => Number(value);
          return types.getTypeParser(id, format);
        }
      }
    });
  }
  return pgPool;
}

let neonOptions = null;

function getNeon() {
  if (!neonSql) {
    const { neon, types } = require('@neondatabase/serverless');
    neonSql = neon(process.env.DATABASE_URL);
    neonOptions = {
      types: {
        getTypeParser(id, format) {
          if (id === DATE) return (value) => value;
          if (id === NUMERIC || id === INT8) return (value) => Number(value);
          return types.getTypeParser(id, format);
        }
      }
    };
  }
  return neonSql;
}

async function initLocalDb({ dataDir = DEFAULT_DATA_DIR, seedFile } = {}) {
  if (pglite) await closeDb();
  const { PGlite } = require('@electric-sql/pglite');
  const options = {
    parsers: { [DATE]: (value) => value, [NUMERIC]: (value) => Number(value), [INT8]: (value) => Number(value) }
  };
  pglite = dataDir ? new PGlite(dataDir, options) : new PGlite(options);
  const [{ found }] = (await pglite.query("select to_regclass('rent_maintenance.rent_charges') is not null as found")).rows;
  if (!found) {
    await pglite.exec(fs.readFileSync(path.join(SQL_DIR, 'team-tables.sql'), 'utf8'));
    await pglite.exec(fs.readFileSync(path.join(SQL_DIR, 'schema.sql'), 'utf8'));
  }
  if (seedFile) await pglite.exec(fs.readFileSync(seedFile, 'utf8'));
}

async function getLocal() {
  if (pglite) return pglite;
  if (!pgliteReady) pgliteReady = initLocalDb().finally(() => { pgliteReady = null; });
  await pgliteReady;
  return pglite;
}

function query(text, params = []) {
  return tracing.subsegment(storageName(), () => runQuery(text, params));
}

async function runQuery(text, params) {
  if (process.env.DATABASE_URL && isLocalPostgres()) {
    return (await getPg().query(text, params)).rows;
  }
  if (process.env.DATABASE_URL) {
    const sql = getNeon();
    return sql.query(text, params, neonOptions);
  }
  if (process.env.NODE_ENV === 'production') {
    throw new AppError(500, 'DATABASE_NOT_CONFIGURED', 'DATABASE_URL is not set on this deployment.');
  }
  const db = await getLocal();
  const result = await db.query(text, params);
  return result.rows;
}

async function execSql(text) {
  if (process.env.DATABASE_URL) throw new Error('execSql is for local mode; use npm run db:migrate for Neon');
  const db = await getLocal();
  await db.exec(text);
}

async function closeDb() {
  if (pgPool) {
    const pool = pgPool;
    pgPool = null;
    await pool.end();
  }
  if (pglite) {
    const db = pglite;
    pglite = null;
    await db.close();
  }
}

module.exports = { query, execSql, initLocalDb, storageName, isLocalPostgres, closeDb };
