const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const { fakeRedis, brokenRedis } = require('./helpers/fakeRedis');
const settings = require('../lib/settings');
const redis = require('../lib/redis');
const { clientIp, resetRateLimits } = require('../middleware/rateLimit');

let app;
const NOW = new Date('2026-11-24T10:00:10Z').getTime();
beforeAll(async () => { app = await freshApp(); });
beforeEach(() => { resetRateLimits(); jest.spyOn(Date, 'now').mockReturnValue(NOW); });
afterEach(() => { settings.reset(); redis.useClient(undefined); jest.restoreAllMocks(); });

const charges = () => request(app).get('/api/rent-charges').set('Authorization', tokenFor('landlord'));

test('one request over the per-minute limit gets 429 RATE_LIMITED with Retry-After', async () => {
  settings.override({ rateLimitPerMinute: 3 });
  for (let i = 0; i < 3; i += 1) expect((await charges()).status).toBe(200);
  const res = await charges();
  expect(res.status).toBe(429);
  expect(res.body.error).toEqual({ code: 'RATE_LIMITED', message: 'Too many requests. Please wait a minute and try again.' });
  expect(res.headers['retry-after']).toBe('50');
});

test('the counter starts again in the next minute', async () => {
  settings.override({ rateLimitPerMinute: 1 });
  expect((await charges()).status).toBe(200);
  expect((await charges()).status).toBe(429);
  Date.now.mockReturnValue(NOW + 60 * 1000);
  expect((await charges()).status).toBe(200);
});

test('writes are limited per user, reads are not counted as writes', async () => {
  settings.override({ writeLimitPerMinute: 2 });
  const write = () => request(app).post('/api/maintenance/photo-url').set('Authorization', tokenFor('ali'))
    .send({ contentType: 'image/png', size: 100 });
  expect((await charges()).status).toBe(200);
  expect((await write()).status).toBe(200);
  expect((await write()).status).toBe(200);
  expect((await write()).status).toBe(429);
  expect((await charges()).status).toBe(200);
});

test('with Redis the counters live there and expire after a minute', async () => {
  const store = fakeRedis();
  redis.useClient(store);
  await charges();
  const incr = store.calls.find((c) => c[0] === 'incr' && c[1].startsWith('rl:ip:'));
  expect(incr).toBeDefined();
  expect(store.calls).toContainEqual(['expire', incr[1], 60]);
});

test('when Redis fails the memory counter is used instead', async () => {
  redis.useClient(brokenRedis());
  settings.override({ rateLimitPerMinute: 1 });
  expect((await charges()).status).toBe(200);
  expect((await charges()).status).toBe(429);
});

test('behind API Gateway the client IP comes from the event, so two clients are counted apart', () => {
  const viaGateway = (ip) => ({ ip: '10.0.0.1', apiGateway: { event: { requestContext: { http: { sourceIp: ip } } } } });
  expect(clientIp(viaGateway('41.1.1.1'))).toBe('41.1.1.1');
  expect(clientIp(viaGateway('41.2.2.2'))).toBe('41.2.2.2');
  expect(clientIp({ ip: '127.0.0.1' })).toBe('127.0.0.1');
});

test('through the Lambda handler each client IP has its own counter', async () => {
  settings.override({ rateLimitPerMinute: 1 });
  const { handler } = require('../lambda');
  const call = (ip) => handler({
    version: '2.0', routeKey: '$default', rawPath: '/api/rent-charges', rawQueryString: '',
    headers: { host: 'x', authorization: tokenFor('landlord') },
    requestContext: { http: { method: 'GET', path: '/api/rent-charges', sourceIp: ip }, stage: '$default' },
    isBase64Encoded: false
  }, {});
  expect((await call('41.1.1.1')).statusCode).toBe(200);
  expect((await call('41.1.1.1')).statusCode).toBe(429);
  expect((await call('41.2.2.2')).statusCode).toBe(200);
});
