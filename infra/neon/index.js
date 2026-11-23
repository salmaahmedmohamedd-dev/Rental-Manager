// Stage 3 infra experiment: fetches DATABASE_URL from Secrets Manager (never returned or logged)
// and runs SELECT 1 against Neon, timing the call. Separate from the app - MongoDB is unaffected.
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const { Client } = require('pg');
const { neon } = require('@neondatabase/serverless');
const https = require('https');
const net = require('net');
const tls = require('tls');
const dns = require('dns').promises;
const { URL } = require('url');

const SECRET_NAME = process.env.SECRET_NAME || 'neon/database-url';

// Never return err.message verbatim: some drivers embed the host (and occasionally the full
// connection string) in their error text. Only a safe, pre-defined category leaves this function.
function categorizeError(err) {
  const code = err && err.code;
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'dns_resolution_failed';
  if (code === 'ECONNREFUSED') return 'connection_refused';
  if (code === 'ETIMEDOUT' || code === 'ECONNRESET') return 'connection_timeout_or_reset';
  if (code === '28P01' || code === '28000') return 'auth_failed';
  if (code === '3D000') return 'database_does_not_exist';
  const msg = String((err && err.message) || '');
  if (/self.signed|self signed|certificate|SSL/i.test(msg)) return 'ssl_error';
  if (/timeout/i.test(msg)) return 'connection_timeout_or_reset';
  return code ? `unknown_error_code_${code}` : 'unknown_error';
}

// Resolves the DB host's DNS only - never logs or returns the hostname itself.
async function checkDns(connStr) {
  const start = Date.now();
  try {
    const host = new URL(connStr.replace(/^postgres(ql)?:\/\//, 'http://')).hostname;
    const addrs = await dns.lookup(host, { all: true });
    const v4 = addrs.filter((a) => a.family === 4).length;
    const v6 = addrs.filter((a) => a.family === 6).length;
    return { ok: true, ms: Date.now() - start, addressCount: addrs.length, v4, v6 };
  } catch (err) {
    return { ok: false, ms: Date.now() - start, error: categorizeError(err) };
  }
}

const lookupIPv4Only = (hostname, options, cb) => dns.lookup(hostname, { family: 4 }, cb);

// Disambiguates "Neon specifically unreachable" from "this sandbox only allows port 443 egress":
// raw TCP connect to a well-known public host on a non-443 port (Google DNS, TCP/53).
function checkArbitraryPortEgress() {
  return new Promise((resolve) => {
    const start = Date.now();
    const sock = net.createConnection({ host: '8.8.8.8', port: 53, timeout: 6000 });
    sock.on('connect', () => { sock.end(); resolve({ ok: true, ms: Date.now() - start }); });
    sock.on('timeout', () => { sock.destroy(); resolve({ ok: false, ms: Date.now() - start, error: 'timeout' }); });
    sock.on('error', (e) => resolve({ ok: false, ms: Date.now() - start, error: categorizeError(e) }));
  });
}

// Plain TCP connect to the DB host:port - no TLS, no Postgres protocol - to tell whether the
// block is at the raw TCP layer (firewall dropping the port) or inside the TLS/app handshake.
// Never logs the host itself, only the outcome.
function checkRawTcpToDbHost(connStr) {
  return new Promise((resolve) => {
    const u = new URL(connStr.replace(/^postgres(ql)?:\/\//, 'http://'));
    const port = Number(u.port) || 5432;
    const start = Date.now();
    const sock = net.createConnection({ host: u.hostname, port, timeout: 8000 });
    sock.on('connect', () => { sock.end(); resolve({ ok: true, ms: Date.now() - start, port }); });
    sock.on('timeout', () => { sock.destroy(); resolve({ ok: false, ms: Date.now() - start, port, error: 'timeout' }); });
    sock.on('error', (e) => resolve({ ok: false, ms: Date.now() - start, port, error: categorizeError(e) }));
  });
}

// Manually performs the Postgres SSLRequest handshake, then a raw TLS upgrade - bypassing `pg`
// entirely - to tell whether a hang is inside the pg library or in the TLS layer itself.
// Never logs the host; only the negotiation outcome.
function checkManualSslNegotiation(connStr) {
  return new Promise((resolve) => {
    const u = new URL(connStr.replace(/^postgres(ql)?:\/\//, 'http://'));
    const port = Number(u.port) || 5432;
    const host = u.hostname;
    const start = Date.now();
    let settled = false;
    const done = (payload) => { if (!settled) { settled = true; resolve({ ms: Date.now() - start, ...payload }); } };

    const sock = net.createConnection({ host, port, timeout: 8000 });
    sock.on('timeout', () => { sock.destroy(); done({ ok: false, stage: 'tcp_connect', error: 'timeout' }); });
    sock.on('error', (e) => done({ ok: false, stage: 'tcp_connect', error: categorizeError(e) }));
    sock.on('connect', () => {
      const sslRequest = Buffer.alloc(8);
      sslRequest.writeInt32BE(8, 0);
      sslRequest.writeInt32BE(80877103, 4); // the Postgres SSLRequest magic code
      sock.write(sslRequest);
      sock.once('data', (chunk) => {
        const reply = chunk.toString('latin1')[0]; // 'S' = server will do SSL, 'N' = plaintext only
        if (reply !== 'S') { sock.end(); return done({ ok: false, stage: 'ssl_request', error: `server_replied_${reply}` }); }
        const tlsStart = Date.now();
        const tlsSock = tls.connect({ socket: sock, servername: host, rejectUnauthorized: true, timeout: 8000 }, () => {
          tlsSock.end();
          done({ ok: true, stage: 'tls_handshake', tlsHandshakeMs: Date.now() - tlsStart });
        });
        tlsSock.on('timeout', () => { tlsSock.destroy(); done({ ok: false, stage: 'tls_handshake', error: 'timeout', tlsHandshakeMs: Date.now() - tlsStart }); });
        tlsSock.on('error', (e) => done({ ok: false, stage: 'tls_handshake', error: categorizeError(e), tlsHandshakeMs: Date.now() - tlsStart }));
      });
    });
  });
}

function checkInternet() {
  return new Promise((resolve) => {
    const req = https.get('https://api.ipify.org', { timeout: 4000 }, (res) => {
      res.resume();
      resolve({ ok: true, statusCode: res.statusCode });
    });
    req.on('error', (e) => resolve({ ok: false, error: categorizeError(e) }));
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, error: 'timeout' }); });
  });
}

// Neon's own serverless driver: a single HTTPS call per query, no persistent TCP connection -
// the standard recommended approach for Postgres from Lambda/edge environments.
async function runSelect1Http(connStr) {
  const start = Date.now();
  try {
    const sql = neon(connStr);
    await sql`SELECT 1`;
    return { ok: true, ms: Date.now() - start };
  } catch (err) {
    const msg = String((err && err.message) || '');
    // Debug-only: log the message UNLESS it looks like it embeds a connection string/credentials.
    if (!/:\/\/|@.*\.(neon|aws|tech)|password|secret/i.test(msg)) console.log('[debug] http driver raw error: ' + msg.slice(0, 300));
    else console.log('[debug] http driver raw error withheld (looked like it might embed connection details)');
    return { ok: false, ms: Date.now() - start, error: categorizeError(err) };
  }
}

async function runSelect1(connStr, { forceIPv4 } = {}) {
  const config = { connectionString: connStr, connectionTimeoutMillis: 10000 };
  if (forceIPv4) config.lookup = lookupIPv4Only;
  const client = new Client(config);
  const start = Date.now();
  try {
    await client.connect();
    await client.query('SELECT 1');
    const ms = Date.now() - start;
    await client.end().catch(() => {});
    return { ok: true, ms };
  } catch (err) {
    const ms = Date.now() - start;
    await client.end().catch(() => {});
    return { ok: false, ms, error: categorizeError(err) };
  }
}

exports.handler = async () => {
  console.log('[step] fetching secret');
  const sm = new SecretsManagerClient({ endpoint: process.env.AWS_ENDPOINT_URL, region: process.env.AWS_REGION || 'us-east-1' });
  const secretRes = await sm.send(new GetSecretValueCommand({ SecretId: SECRET_NAME }));
  const connStr = secretRes.SecretString;
  console.log('[step] secret fetched, length=' + connStr.length);

  // Safe, non-revealing diagnostics only - never the host or credentials themselves.
  const isPooled = /-pooler\./.test(connStr);
  const hasSslModeParam = /sslmode=/i.test(connStr);
  console.log('[step] parsed diagnostics, isPooled=' + isPooled + ' hasSslModeParam=' + hasSslModeParam);

  console.log('[step] checking internet egress');
  const internet = await checkInternet();
  console.log('[step] internet check done: ' + JSON.stringify(internet));

  console.log('[step] resolving DB host DNS (hostname itself never logged)');
  const dnsCheck = await checkDns(connStr);
  console.log('[step] DNS check done: ' + JSON.stringify(dnsCheck));

  console.log('[step] checking arbitrary non-443 TCP egress (8.8.8.8:53)');
  const arbitraryPortEgress = await checkArbitraryPortEgress();
  console.log('[step] arbitrary-port egress check done: ' + JSON.stringify(arbitraryPortEgress));

  console.log('[step] raw TCP connect to DB host:port (no TLS, no pg)');
  const rawTcp = await checkRawTcpToDbHost(connStr);
  console.log('[step] raw TCP check done: ' + JSON.stringify(rawTcp));

  console.log('[step] manual Postgres SSLRequest + raw TLS handshake (bypassing pg)');
  const manualSsl = await checkManualSslNegotiation(connStr);
  console.log('[step] manual SSL negotiation done: ' + JSON.stringify(manualSsl));

  console.log('[step] attempting SELECT 1 (default ssl handling, 10s connect timeout)');
  let result = await runSelect1(connStr);
  let attempt = 'default';
  console.log('[step] default attempt result: ' + JSON.stringify(result));

  if (!result.ok && result.error === 'connection_timeout_or_reset') {
    console.log('[step] default attempt timed out - retrying with IPv4-only DNS lookup (suspected IPv6 routing issue)');
    result = await runSelect1(connStr, { forceIPv4: true });
    attempt = 'ipv4_forced_retry';
    console.log('[step] ipv4-forced attempt result: ' + JSON.stringify(result));
  }
  if (!result.ok && result.error === 'dns_resolution_failed') {
    // retry once in case of a transient DNS blip inside the container
    result = await runSelect1(connStr);
    attempt = 'dns_retry';
  }
  if (!result.ok && result.error === 'connection_timeout_or_reset') {
    console.log('[step] pg-based attempts exhausted - trying @neondatabase/serverless (HTTP driver)');
    result = await runSelect1Http(connStr);
    attempt = 'neon_http_driver';
    console.log('[step] HTTP driver attempt result: ' + JSON.stringify(result));
  }

  return { ...result, attempt, isPooled, hasSslModeParam, internet, dnsCheck, arbitraryPortEgress, rawTcp, manualSsl };
};
