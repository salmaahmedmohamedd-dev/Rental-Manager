const redis = require('../lib/redis');
const settings = require('../lib/settings');
const { verifyToken } = require('../lib/auth');
const { AppError } = require('../lib/errors');

const WINDOW_SECONDS = 60;
const READ_METHODS = ['GET', 'HEAD', 'OPTIONS'];
const memory = new Map();

function currentWindow() {
  return Math.floor(Date.now() / (WINDOW_SECONDS * 1000));
}

function countInMemory(key, window) {
  if (memory.size > 10000) {
    for (const [stored, entry] of memory) if (entry.window !== window) memory.delete(stored);
  }
  const entry = memory.get(key);
  const count = entry && entry.window === window ? entry.count + 1 : 1;
  memory.set(key, { window, count });
  return count;
}

async function count(key) {
  const window = currentWindow();
  const redisKey = `rl:${key}:${window}`;
  const fromRedis = await redis.run(async (client) => {
    const value = await client.incr(redisKey);
    if (value === 1) await client.expire(redisKey, WINDOW_SECONDS);
    return value;
  });
  return fromRedis !== undefined ? fromRedis : countInMemory(key, window);
}

function secondsLeft() {
  return WINDOW_SECONDS - (Math.floor(Date.now() / 1000) % WINDOW_SECONDS);
}

function clientIp(req) {
  const event = req.apiGateway && req.apiGateway.event;
  const sourceIp = event && event.requestContext && event.requestContext.http && event.requestContext.http.sourceIp;
  return sourceIp || req.ip;
}

function writerId(req) {
  if (READ_METHODS.includes(req.method)) return null;
  const [scheme, token] = (req.get('Authorization') || '').split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  try {
    const payload = verifyToken(token);
    return payload.id || payload.sub || null;
  } catch {
    return null;
  }
}

function rateLimit(name, limitSetting, keyOf) {
  return async (req, res, next) => {
    try {
      const key = keyOf(req);
      if (!key) return next();
      if (await count(`${name}:${key}`) <= settings.get(limitSetting)) return next();
      res.set('Retry-After', String(secondsLeft()));
      return next(new AppError(429, 'RATE_LIMITED', 'Too many requests. Please wait a minute and try again.'));
    } catch (error) {
      return next(error);
    }
  };
}

const limitByIp = rateLimit('ip', 'rateLimitPerMinute', clientIp);
const limitWritesByUser = rateLimit('writes', 'writeLimitPerMinute', writerId);

function resetRateLimits() {
  memory.clear();
}

module.exports = { limitByIp, limitWritesByUser, clientIp, resetRateLimits };
