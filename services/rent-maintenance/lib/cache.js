const redis = require('./redis');
const settings = require('./settings');

const VERSION_KEY = 'rm:version';

function queryPart(query) {
  return Object.keys(query || {}).sort().map((name) => `${name}=${query[name]}`).join('&');
}

async function remember(route, req, compute) {
  const found = await redis.run(async (client) => {
    const version = (await client.get(VERSION_KEY)) || '0';
    const key = `rm:${version}:${route}:${req.user.id}:${req.user.role}:${queryPart(req.query)}`;
    return { key, hit: await client.get(key) };
  });
  if (found && found.hit) return JSON.parse(found.hit);
  const value = await compute();
  if (found) {
    const seconds = settings.get('cacheTtlSeconds');
    await redis.run((client) => client.set(found.key, JSON.stringify(value), { expiration: { type: 'EX', value: seconds } }));
  }
  return value;
}

async function clear() {
  await redis.run((client) => client.incr(VERSION_KEY));
}

module.exports = { remember, clear };
