// Applies the plain-SQL files in backend/migrations in name order. Each file runs in its own
// transaction and is recorded in public.schema_migrations, so running it twice is harmless.
//   npm run migrate                      (loads backend/.env with dotenv; never prints the URL)
//   SKIP_ACCESS_STUB=1 npm run migrate   (when Miriam's service owns the `access` schema)
const fs = require('fs');
const path = require('path');
const db = require('./pool');

const DIR = path.join(__dirname, '..', '..', 'migrations');

async function migrate({ skipAccessStub = process.env.SKIP_ACCESS_STUB === '1' } = {}) {
  await db.query('create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())');
  const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
  const applied = [];
  for (const file of files) {
    if (skipAccessStub && file.includes('access_stub')) continue;
    const done = await db.query('select 1 from public.schema_migrations where name = $1', [file]);
    if (done.rowCount) continue;
    const sql = fs.readFileSync(path.join(DIR, file), 'utf8');
    await db.tx(async (c) => {
      await c.query(sql);
      await c.query('insert into public.schema_migrations (name) values ($1)', [file]);
    });
    applied.push(file);
  }
  return applied;
}

module.exports = { migrate };

if (require.main === module) {
  require('dotenv').config({ path: path.join(__dirname, '..', '..', '.env') });
  migrate()
    .then((applied) => { console.log(applied.length ? `Applied: ${applied.join(', ')}` : 'Nothing to apply.'); return db.close(); })
    .catch((err) => { console.error('Migration failed:', err.code || err.name); process.exit(1); });
}
