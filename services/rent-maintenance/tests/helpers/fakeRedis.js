function fakeRedis() {
  const data = new Map();
  const calls = [];
  return {
    data,
    calls,
    async get(key) { calls.push(['get', key]); return data.has(key) ? data.get(key) : null; },
    async set(key, value, options) { calls.push(['set', key, options]); data.set(key, String(value)); return 'OK'; },
    async incr(key) { calls.push(['incr', key]); const next = Number(data.get(key) || 0) + 1; data.set(key, String(next)); return next; },
    async expire(key, seconds) { calls.push(['expire', key, seconds]); return 1; },
    async ping() { return 'PONG'; }
  };
}

function brokenRedis() {
  const fail = async () => { throw new Error('connection lost'); };
  return { get: fail, set: fail, incr: fail, expire: fail, ping: fail };
}

module.exports = { fakeRedis, brokenRedis };
