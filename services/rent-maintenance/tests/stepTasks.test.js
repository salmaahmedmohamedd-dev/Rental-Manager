const fs = require('fs');
const path = require('path');
const { mockClient } = require('aws-sdk-client-mock');
const { SNSClient, PublishCommand } = require('@aws-sdk/client-sns');
const { freshApp } = require('./helpers/setup');
const { generateRent } = require('../jobs/generateRent');
const { query } = require('../lib/db');
const alerts = require('../lib/alerts');

const sns = mockClient(SNSClient);
const ASL = path.join(__dirname, '..', '..', '..', 'infra', 'rent-maintenance', 'stepfunctions', 'rm-monthly-rent.asl.json');
let handler;

beforeAll(async () => {
  await freshApp();
  await query("update tenancy.leases set end_date = '2031-12-31'");
  ({ handler } = require('../workers/stepTasks'));
});
beforeEach(() => { sns.reset(); sns.on(PublishCommand).resolves({ MessageId: 'm-1' }); delete process.env.ALERTS_TOPIC_ARN; });
afterAll(() => sns.restore());

test('generateRent with a limit creates one batch and says how many leases are left', async () => {
  const first = await generateRent({ month: '2031-01', limit: 2 }, '2030-12-20');
  expect(first).toEqual({ created: 2, period: '2031-01-01', remaining: 1 });
  const second = await generateRent({ month: '2031-01', limit: 2 }, '2030-12-20');
  expect(second).toEqual({ created: 1, period: '2031-01-01', remaining: 0 });
});

test('GenerateRentBatch makes at most 50 charges per call, adds them to the running total and returns what is left', async () => {
  const out = await handler({ action: 'GenerateRentBatch', month: '2031-02', total: 5 });
  expect(out).toEqual({ created: 3, total: 8, remaining: 0, period: '2031-02-01' });
});

test('MarkOverdue marks unpaid charges past their due date', async () => {
  await query("update rent_maintenance.rent_charges set status = 'Pending' where period = '2031-01-01'");
  const out = await handler({ action: 'MarkOverdue', today: '2031-03-01' });
  expect(out.updated).toBeGreaterThanOrEqual(3);
});

test('PublishSummary sends one SNS message to the alerts topic', async () => {
  process.env.ALERTS_TOPIC_ARN = 'arn:aws:sns:us-east-1:000000000000:rm-alerts';
  const out = await handler({ action: 'PublishSummary', batch: { total: 3, period: '2031-01-01' }, overdue: { updated: 4 } });
  expect(out).toEqual({ sent: true });
  const input = sns.commandCalls(PublishCommand)[0].args[0].input;
  expect(input.TopicArn).toBe(process.env.ALERTS_TOPIC_ARN);
  expect(input.Subject).toBe('Monthly rent run finished');
  expect(input.Message).toContain('3 rent charges created for 2031-01-01');
  expect(input.Message).toContain('4 charges marked Overdue');
});

test('ReportFailure sends an alert with the error', async () => {
  process.env.ALERTS_TOPIC_ARN = 'arn:aws:sns:us-east-1:000000000000:rm-alerts';
  await handler({ action: 'ReportFailure', error: { Error: 'States.TaskFailed', Cause: 'database down' } });
  const input = sns.commandCalls(PublishCommand)[0].args[0].input;
  expect(input.Subject).toBe('Monthly rent run failed');
  expect(input.Message).toContain('database down');
});

test('an unknown action is refused', async () => {
  await expect(handler({ action: 'Nope' })).rejects.toThrow('Unknown step action: Nope');
});

test('without ALERTS_TOPIC_ARN alerts are only logged', async () => {
  expect(await alerts.publish('Subject', 'Body')).toEqual({ sent: false });
  expect(sns.calls()).toHaveLength(0);
});

test('the state machine loops GenerateBatch while leases remain, then marks overdue and publishes; failures alert', () => {
  const asl = JSON.parse(fs.readFileSync(ASL, 'utf8'));
  expect(asl.StartAt).toBe('Start');
  const s = asl.States;
  expect(s.GenerateBatch.Type).toBe('Task');
  expect(s.Start).toMatchObject({ Type: 'Pass', Result: { total: 0, remaining: 1 }, ResultPath: '$.batch', Next: 'GenerateBatch' });
  expect(s.GenerateBatch.Parameters).toEqual({ action: 'GenerateRentBatch', 'total.$': '$.batch.total' });
  expect(s.GenerateBatch.ResultPath).toBe('$.batch');
  expect(s.GenerateBatch.Next).toBe('MoreLeft');
  expect(s.MoreLeft.Type).toBe('Choice');
  expect(s.MoreLeft.Choices[0]).toMatchObject({ Variable: '$.batch.remaining', NumericGreaterThan: 0, Next: 'GenerateBatch' });
  expect(s.MoreLeft.Default).toBe('MarkOverdue');
  expect(s.MarkOverdue.Next).toBe('PublishSummary');
  expect(s.PublishSummary.End).toBe(true);
  for (const name of ['GenerateBatch', 'MarkOverdue', 'PublishSummary']) {
    expect(s[name].Catch[0]).toMatchObject({ ErrorEquals: ['States.ALL'], Next: 'ReportFailure' });
    expect(s[name].Retry[0].MaxAttempts).toBe(2);
  }
  expect(s.MarkOverdue.ResultPath).toBe('$.overdue');
  expect(s.ReportFailure.Next).toBe('Failed');
  expect(JSON.stringify(asl)).toContain('${StepTasksFunctionArn}');
  expect(s.Failed.Type).toBe('Fail');
});
