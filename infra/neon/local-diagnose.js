// Local-only diagnostic (not part of the Lambda). Loads DATABASE_URL via dotenv, runs
// non-revealing format checks, then tests several connection-string variants with psql,
// driven entirely by PG* environment variables (never a DSN on the command line).
// Never prints, logs, or returns the value - including in error paths.
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', 'backend', '.env') });
const { execFileSync } = require('child_process');
const { URL } = require('url');

const raw = (process.env.DATABASE_URL || '').replace(/\n$/, ''); // dotenv already strips \n; \r (if any) is checked, not stripped
const yn = (b) => (b ? 'yes' : 'no');

function hostOf(urlStr) {
  return new URL(urlStr.replace(/^postgres(ql)?:\/\//, 'http://')).hostname;
}
function withHost(urlStr, newHost) {
  return urlStr.replace(hostOf(urlStr), newHost);
}
function withoutParam(urlStr, paramName) {
  const qIdx = urlStr.indexOf('?');
  if (qIdx === -1) return urlStr;
  const base = urlStr.slice(0, qIdx);
  const query = urlStr.slice(qIdx + 1);
  const kept = query.split('&').filter((kv) => !kv.toLowerCase().startsWith(paramName.toLowerCase() + '='));
  return kept.length ? `${base}?${kept.join('&')}` : base;
}
function toPgEnv(urlStr) {
  const u = new URL(urlStr.replace(/^postgres(ql)?:\/\//, 'http://'));
  return {
    PGHOST: u.hostname,
    PGPORT: u.port || '5432',
    PGDATABASE: decodeURIComponent(u.pathname.replace(/^\//, '')),
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGSSLMODE: u.searchParams.get('sslmode') || 'require',
  };
}
function sanitize(text, pgEnv) {
  let out = String(text || '');
  if (pgEnv.PGHOST) out = out.split(pgEnv.PGHOST).join('[host-redacted]');
  if (pgEnv.PGPASSWORD) out = out.split(pgEnv.PGPASSWORD).join('[redacted]');
  return out.replace(/\s+/g, ' ').trim().slice(0, 250);
}

console.log('=== Format checks (yes/no only) ===');
console.log('starts_with_postgresql_scheme: ' + yn(/^postgres(ql)?:\/\//.test(raw)));
console.log('has_no_spaces_or_tabs: ' + yn(!/[ \t]/.test(raw)));
console.log('has_no_quotes: ' + yn(!/['"]/.test(raw)));
console.log('has_no_trailing_carriage_return: ' + yn(!raw.endsWith('\r')));
console.log('contains_channel_binding: ' + yn(/channel_binding/i.test(raw)));
console.log('host_contains_pooler: ' + yn(/-pooler\./i.test(raw)));

if (!raw) { console.error('DATABASE_URL is empty - stopping.'); process.exit(1); }

const variants = [{ label: 'as-configured', connStr: raw }];
if (/channel_binding/i.test(raw)) {
  variants.push({ label: 'without-channel_binding', connStr: withoutParam(raw, 'channel_binding') });
}
const currentHost = hostOf(raw);
const pooledHost = currentHost.includes('-pooler') ? currentHost : currentHost.replace(/^([^.]+)/, '$1-pooler');
const directHost = currentHost.replace('-pooler', '');
variants.push({ label: 'pooled-form', connStr: withHost(raw, pooledHost) });
variants.push({ label: 'direct-form', connStr: withHost(raw, directHost) });

console.log('\n=== psql SELECT 1 per variant (PG* env vars only, no DSN on the command line) ===');
const results = [];
for (const { label, connStr } of variants) {
  const pgEnv = toPgEnv(connStr);
  const start = Date.now();
  try {
    execFileSync('psql', ['-v', 'ON_ERROR_STOP=1', '-c', 'SELECT 1;'], {
      env: { ...process.env, ...pgEnv, PGCONNECT_TIMEOUT: '10' },
      timeout: 12000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const ms = Date.now() - start;
    results.push({ label, ok: true, ms });
    console.log(`${label}: OK (${ms}ms)`);
  } catch (err) {
    const ms = Date.now() - start;
    const errText = sanitize((err.stderr && err.stderr.toString()) || err.message, pgEnv);
    results.push({ label, ok: false, ms, error: errText });
    console.log(`${label}: FAIL (${ms}ms) - ${errText}`);
  }
}

console.log('\n=== Summary (JSON, sanitized) ===');
console.log(JSON.stringify(results, null, 2));
