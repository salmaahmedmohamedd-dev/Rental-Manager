const request = require('supertest');
const { mockClient } = require('aws-sdk-client-mock');
const { SQSClient, SendMessageCommand } = require('@aws-sdk/client-sqs');
const { freshApp, tokenFor } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');
const { query } = require('../lib/db');
const dates = require('../lib/dates');

const sqsMock = mockClient(SQSClient);
const thisMonth = dates.currentMonth();
const nextMonth = dates.addDays(dates.monthToPeriod(thisMonth), 32).slice(0, 7);
const lastMonth = dates.addDays(dates.monthToPeriod(thisMonth), -1).slice(0, 7);
let app;
beforeAll(async () => {
  app = await freshApp();
  await query("update tenancy.leases set end_date = '2030-12-31'");
});
afterEach(() => { sqsMock.reset(); delete process.env.RENT_QUEUE_URL; });

const post = (path, who, body = {}) => {
  const req = request(app).post(path).send(body);
  return who ? req.set('Authorization', tokenFor(who)) : req;
};

test('a landlord only generates rent for their own properties (review fix)', async () => {
  const [other] = await query(
    "insert into access.users (name, email, password_hash, role) values ('Other Landlord', 'other@example.com', 'x', 'landlord') returning id"
  );
  const stranger = { id: other.id, role: 'landlord', name: 'Other Landlord', email: 'other@example.com' };
  const res = await post('/api/rent-charges/generate', stranger, { month: nextMonth });
  expect(res.status).toBe(200);
  expect(res.body.created).toBe(0);
});

test('landlord generates next month locally and gets the count back', async () => {
  const res = await post('/api/rent-charges/generate', 'landlord', { month: nextMonth });
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ queued: false, created: 3, period: dates.monthToPeriod(nextMonth) });
});

test('only this month or next month can be generated, so no back-dated debt is created (review fix)', async () => {
  for (const month of [lastMonth, '2030-01']) {
    const res = await post('/api/rent-charges/generate', 'landlord', { month });
    expect(res.status).toBe(400);
    expect(res.body.error.details.month).toBeDefined();
  }
});

test('only the landlord may run the jobs', async () => {
  expect((await post('/api/rent-charges/generate', 'manager')).status).toBe(403);
  expect((await post('/api/rent-charges/generate', 'ali')).status).toBe(403);
  expect((await post('/api/rent-charges/mark-overdue', 'manager')).status).toBe(403);
  expect((await post('/api/rent-charges/generate')).status).toBe(401);
});

test('a badly written month answers 400', async () => {
  const res = await post('/api/rent-charges/generate', 'landlord', { month: '2030-1' });
  expect(res.status).toBe(400);
  expect(res.body.error.details.month).toBeDefined();
});

test('mark-overdue answers how many charges changed', async () => {
  const res = await post('/api/rent-charges/mark-overdue', 'landlord');
  expect(res.status).toBe(200);
  expect(res.body.queued).toBe(false);
  expect(typeof res.body.updated).toBe('number');
});

test('in the cloud the job is queued with the landlord\'s properties and the API answers 202', async () => {
  process.env.RENT_QUEUE_URL = 'http://q';
  sqsMock.on(SendMessageCommand).resolves({ MessageId: '1' });
  const res = await post('/api/rent-charges/generate', 'landlord', { month: nextMonth });
  expect(res.status).toBe(202);
  expect(res.body).toEqual({ queued: true });
  const message = JSON.parse(sqsMock.commandCalls(SendMessageCommand)[0].args[0].input.MessageBody);
  expect(message).toEqual({ type: 'GenerateRent', month: nextMonth, propertyIds: expect.any(Array) });
  expect(message.propertyIds.sort()).toEqual([ids.palm, ids.nile].sort());
});
