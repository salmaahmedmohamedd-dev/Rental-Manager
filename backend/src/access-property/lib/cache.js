// Optional Redis cache (ElastiCache in the architecture). If REDIS_URL is not set or Redis is down,
// every call simply misses, so the app keeps working without it.
let client = null;
let connecting = null;
let downUntil = 0;

async function redis() {
  if (!process.env.REDIS_URL || Date.now() < downUntil) return null;
  if (client?.isReady) return client;
  if (!connecting) {
    connecting = (async () => {
      const { createClient } = require('redis');
      const c = createClient({ url: process.env.REDIS_URL, socket: { connectTimeout: 1500, reconnectStrategy: false } });
      c.on('error', () => {});
      await c.connect();
      client = c;
      return c;
    })().catch((err) => {
      console.warn('[cache] Redis unavailable, continuing without cache:', err.code || err.name);
      downUntil = Date.now() + 60 * 1000;   // don't retry on every request
      return null;
    }).finally(() => { connecting = null; });
  }
  return connecting;
}

async function getJson(key) {
  try { const c = await redis(); const v = c && (await c.get(key)); return v ? JSON.parse(v) : null; } catch { return null; }
}
async function setJson(key, value, ttlSeconds) {
  try { const c = await redis(); if (c) await c.set(key, JSON.stringify(value), { EX: ttlSeconds }); } catch { /* cache is optional */ }
}

module.exports = { getJson, setJson };
