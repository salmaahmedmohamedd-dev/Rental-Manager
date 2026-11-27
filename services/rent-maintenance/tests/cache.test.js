const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const { fakeRedis, brokenRedis } = require('./helpers/fakeRedis');
const redis = require('../lib/redis');
const reports = require('../models/reports');
const { query } = require('../lib/db');

let app;
let store;
beforeAll(async () => { app = await freshApp(); });
beforeEach(() => { store = fakeRedis(); redis.useClient(store); });
afterEach(() => { redis.useClient(undefined); jest.restoreAllMocks(); });

const dashboard = (who) => request(app).get('/api/dashboard').set('Authorization', tokenFor(who));

test('the second dashboard request is served from the cache with the configured TTL', async () => {
  const spy = jest.spyOn(reports, 'dashboard');
  const first = await dashboard('landlord');
  const second = await dashboard('landlord');
  expect(first.status).toBe(200);
  expect(second.body).toEqual(first.body);
  expect(spy).toHaveBeenCalledTimes(1);
  const set = store.calls.find((c) => c[0] === 'set');
  expect(set[2]).toEqual({ expiration: { type: 'EX', value: 60 } });
});

test('each user gets their own cached answer', async () => {
  const spy = jest.spyOn(reports, 'dashboard');
  const landlord = await dashboard('landlord');
  const manager = await dashboard('manager');
  expect(spy).toHaveBeenCalledTimes(2);
  expect(manager.body).not.toEqual(landlord.body);
  const keys = store.calls.filter((c) => c[0] === 'set').map((c) => c[1]);
  expect(keys[0]).toContain(':landlord:');
  expect(keys[1]).toContain(':manager:');
});

test('different query strings are cached apart', async () => {
  const spy = jest.spyOn(reports, 'rentReport');
  await request(app).get('/api/reports/rent?month=2026-01').set('Authorization', tokenFor('landlord'));
  await request(app).get('/api/reports/rent?month=2026-02').set('Authorization', tokenFor('landlord'));
  expect(spy).toHaveBeenCalledTimes(2);
});

test('recording a payment clears the cache', async () => {
  const spy = jest.spyOn(reports, 'dashboard');
  await dashboard('landlord');
  const [charge] = await query("select id, amount_due - amount_paid as open from rent_maintenance.rent_charges where status <> 'Paid' limit 1");
  const pay = await request(app).post('/api/payments').set('Authorization', tokenFor('landlord'))
    .send({ rentChargeId: charge.id, amount: 1, paidOn: new Date().toISOString().slice(0, 10), method: 'Cash' });
  expect(pay.status).toBe(201);
  await dashboard('landlord');
  expect(spy).toHaveBeenCalledTimes(2);
});

test('a maintenance status change clears the cache', async () => {
  const spy = jest.spyOn(reports, 'maintenanceReport');
  const report = () => request(app).get('/api/reports/maintenance').set('Authorization', tokenFor('landlord'));
  await report();
  const [open] = await query("select id from rent_maintenance.maintenance_requests where status = 'Open' limit 1");
  const res = await request(app).patch(`/api/maintenance/${open.id}/status`).set('Authorization', tokenFor('landlord'))
    .send({ status: 'In Progress', contractorName: 'Fix Co' });
  expect(res.status).toBe(200);
  await report();
  expect(spy).toHaveBeenCalledTimes(2);
});

test('when Redis fails the answer still comes back', async () => {
  redis.useClient(brokenRedis());
  const res = await dashboard('landlord');
  expect(res.status).toBe(200);
});

test('without REDIS_URL there is no client and nothing is cached', async () => {
  redis.useClient(undefined);
  expect(await redis.run((c) => c.get('x'))).toBeUndefined();
});

test('a Redis that never answers is given up on quickly and the answer still comes back', async () => {
  const never = () => new Promise(() => {});
  redis.useClient({ get: never, set: never, incr: never, expire: never });
  const started = Date.now();
  const res = await dashboard('landlord');
  expect(res.status).toBe(200);
  expect(Date.now() - started).toBeLessThan(2000);
});

test('health says whether the Redis cache is in use', async () => {
  const health = async () => (await request(app).get('/api/rm/health')).body.cache;
  expect(await health()).toBe('redis');
  redis.useClient(brokenRedis());
  expect(await health()).toBe('down');
  redis.useClient(null);
  expect(await health()).toBe('off');
});
