const request = require('supertest');
const { mockClient } = require('aws-sdk-client-mock');
const { XRayClient, PutTraceSegmentsCommand } = require('@aws-sdk/client-xray');
const { freshApp, tokenFor } = require('./helpers/setup');

const xray = mockClient(XRayClient);
let app;
beforeAll(async () => { app = await freshApp(); });
beforeEach(() => { xray.reset(); xray.on(PutTraceSegmentsCommand).resolves({ UnprocessedTraceSegments: [] }); });
afterEach(() => { delete process.env.XRAY_ENABLED; });
afterAll(() => xray.restore());

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const sentSegments = () => xray.commandCalls(PutTraceSegmentsCommand)
  .flatMap((call) => call.args[0].input.TraceSegmentDocuments.map((doc) => JSON.parse(doc)));

test('nothing is sent to X-Ray unless XRAY_ENABLED is true', async () => {
  await request(app).get('/api/dashboard').set('Authorization', tokenFor('landlord'));
  await settle();
  expect(xray.calls()).toHaveLength(0);
});

test('each request becomes one segment with the HTTP details and a database subsegment', async () => {
  process.env.XRAY_ENABLED = 'true';
  const res = await request(app).get('/api/rent-charges?status=Paid').set('Authorization', tokenFor('landlord'));
  expect(res.status).toBe(200);
  await settle();
  const [segment] = sentSegments();
  expect(segment).toMatchObject({
    name: 'rm-api',
    http: { request: { method: 'GET', url: '/api/rent-charges?status=Paid' }, response: { status: 200 } }
  });
  expect(segment.id).toMatch(/^[0-9a-f]{16}$/);
  expect(segment.trace_id).toMatch(/^1-[0-9a-f]{8}-[0-9a-f]{24}$/);
  expect(segment.end_time).toBeGreaterThanOrEqual(segment.start_time);
  expect(segment.subsegments.some((s) => s.name === 'pglite' && s.end_time >= s.start_time)).toBe(true);
});

test('an incoming X-Amzn-Trace-Id keeps its trace id; a 404 is marked as an error', async () => {
  process.env.XRAY_ENABLED = 'true';
  const traceId = '1-6744a1b2-0123456789abcdef01234567';
  await request(app).get('/api/nothing-here').set('X-Amzn-Trace-Id', `Root=${traceId};Sampled=1`);
  await settle();
  const [segment] = sentSegments();
  expect(segment.trace_id).toBe(traceId);
  expect(segment.error).toBe(true);
});

test('when X-Ray cannot be reached the answer is not affected', async () => {
  process.env.XRAY_ENABLED = 'true';
  xray.on(PutTraceSegmentsCommand).rejects(new Error('no X-Ray'));
  const res = await request(app).get('/api/dashboard').set('Authorization', tokenFor('landlord'));
  expect(res.status).toBe(200);
});
