const { mockClient } = require('aws-sdk-client-mock');
const { SQSClient, SendMessageCommand } = require('@aws-sdk/client-sqs');
const { sendJob } = require('../lib/queue');
const { runJob } = require('../jobs/runner');
const { freshApp } = require('./helpers/setup');

const sqsMock = mockClient(SQSClient);

beforeAll(async () => { await freshApp(); });
afterEach(() => {
  sqsMock.reset();
  delete process.env.RENT_QUEUE_URL;
  delete process.env.REPORTS_QUEUE_URL;
});

test('with a queue URL the job is sent to SQS as JSON', async () => {
  process.env.RENT_QUEUE_URL = 'http://q';
  sqsMock.on(SendMessageCommand).resolves({ MessageId: '1' });
  expect(await sendJob('rent', { type: 'MarkOverdue' })).toEqual({ queued: true });
  expect(sqsMock.commandCalls(SendMessageCommand)[0].args[0].input)
    .toEqual({ QueueUrl: 'http://q', MessageBody: '{"type":"MarkOverdue"}' });
});

test('the SQS client uses the configured endpoint, not the queue URL host (localhost means the container itself on Floci)', async () => {
  process.env.RENT_QUEUE_URL = 'http://localhost:4566/000000000000/rent-queue';
  sqsMock.on(SendMessageCommand).resolves({ MessageId: '1' });
  await sendJob('rent', { type: 'MarkOverdue' });
  const client = sqsMock.call(0).thisValue;
  const setting = client.config.useQueueUrlAsEndpoint;
  expect(typeof setting === 'function' ? await setting() : setting).toBe(false);
});

test('the reports queue uses REPORTS_QUEUE_URL', async () => {
  process.env.REPORTS_QUEUE_URL = 'http://reports';
  sqsMock.on(SendMessageCommand).resolves({ MessageId: '2' });
  await sendJob('reports', { type: 'BuildReport', jobId: 'x' });
  expect(sqsMock.commandCalls(SendMessageCommand)[0].args[0].input.QueueUrl).toBe('http://reports');
});

test('without a queue URL the job runs right away and returns its result', async () => {
  const result = await sendJob('rent', { type: 'MarkOverdue' });
  expect(result.queued).toBe(false);
  expect(typeof result.result.updated).toBe('number');
  expect(sqsMock.commandCalls(SendMessageCommand)).toHaveLength(0);
});

test('an unknown job type is an error', async () => {
  await expect(runJob('rent', { type: 'Nope' })).rejects.toThrow('Unknown job type: Nope');
});
