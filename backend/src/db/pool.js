// One shared connection pool per Lambda container (or per Node process locally).
// It is created lazily OUTSIDE the request handler, so warm invocations reuse open connections
// instead of paying the ~1 s TLS + login cost to Neon on every request.
const { Pool, types } = require('pg');
const { resolveDatabaseUrl } = require('../config/secrets');

// numeric(12,2) comes back from pg as a string by default; the API has always returned numbers.
types.setTypeParser(1700, (v) => parseFloat(v));

let pool = null;
let initPromise = null;

function init(options = {}) {
  if (pool) return Promise.resolve(pool);
  if (!initPromise) {
    initPromise = (async () => {
      const connectionString = options.connectionString || (await resolveDatabaseUrl());
      pool = new Pool({
        connectionString,
        max: Number(process.env.DB_POOL_MAX || 5),
        idleTimeoutMillis: 10000,
        connectionTimeoutMillis: 10000,
        allowExitOnIdle: true,
      });
      // never print err.message here: connection errors can contain the host name
      pool.on('error', (err) => console.error('[db] idle client error:', err.code || err.name));
      return pool;
    })().catch((err) => { initPromise = null; throw err; });
  }
  return initPromise;
}

async function query(text, params) {
  const p = await init();
  return p.query(text, params);
}

/** Run fn(client) inside one transaction. Rolls back if fn throws. */
async function tx(fn) {
  const p = await init();
  const client = await p.connect();
  try {
    await client.query('begin');
    const result = await fn(client);
    await client.query('commit');
    return result;
  } catch (err) {
    try { await client.query('rollback'); } catch { /* connection already broken */ }
    throw err;
  } finally {
    client.release();
  }
}

async function close() {
  const p = pool;
  pool = null;
  initPromise = null;
  if (p) await p.end();
}

module.exports = { init, query, tx, close };
