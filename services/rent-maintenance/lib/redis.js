const { createClient } = require('redis');
const log = require('./log');
const { withTimeout } = require('./timeout');

const CONNECT_TIMEOUT_MS = 500;
const COMMAND_TIMEOUT_MS = 300;
const RETRY_AFTER_MS = 30 * 1000;

let client = null;
let connecting = null;
let downUntil = 0;
let testClient;

async function connect(url) {
  const next = createClient({ url, socket: { connectTimeout: CONNECT_TIMEOUT_MS, reconnectStrategy: false } });
  next.on('error', (error) => log.warn(`[redis] ${error.message}`));
  next.on('end', () => { if (client === next) client = null; });
  await next.connect();
  client = next;
  return next;
}

async function getClient() {
  if (testClient !== undefined) return testClient;
  const url = process.env.REDIS_URL;
  if (!url || Date.now() < downUntil) return null;
  if (client && client.isReady) return client;
  if (!connecting) {
    connecting = connect(url)
      .catch((error) => {
        log.warn(`[redis] not reachable, carrying on without it: ${error.message}`);
        downUntil = Date.now() + RETRY_AFTER_MS;
        return null;
      })
      .finally(() => { connecting = null; });
  }
  return connecting;
}

async function run(fn) {
  const redis = await getClient();
  if (!redis) return undefined;
  try {
    return await withTimeout(fn(redis), COMMAND_TIMEOUT_MS, 'Redis');
  } catch (error) {
    log.warn(`[redis] command failed, carrying on without it: ${error.message}`);
    return undefined;
  }
}

async function status() {
  const redis = await getClient();
  if (!redis) return testClient === undefined && process.env.REDIS_URL ? 'down' : 'off';
  try {
    return (await withTimeout(redis.ping(), COMMAND_TIMEOUT_MS, 'Redis')) === 'PONG' ? 'redis' : 'down';
  } catch {
    return 'down';
  }
}

function useClient(fake) {
  testClient = fake;
}

module.exports = { run, status, useClient };
