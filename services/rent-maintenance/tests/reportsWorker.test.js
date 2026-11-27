const fs = require('fs');
const path = require('path');
const { handler } = require('../workers/reportsWorker');
const reportJobs = require('../models/reportJobs');
const storage = require('../lib/storage');
const { freshApp } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');

const sqsEvent = (body) => ({ Records: [{ messageId: 'm1', body: JSON.stringify(body) }] });

beforeAll(async () => { await freshApp(); });
afterEach(() => { jest.restoreAllMocks(); });

test('the saved event is a BuildReport message', () => {
  const event = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'events', 'sqs-build-report.json'), 'utf8'));
  expect(JSON.parse(event.Records[0].body).type).toBe('BuildReport');
});

test('a job for a property with no data still produces a PDF', async () => {
  const job = await reportJobs.createJob({
    type: 'maintenance', params: { propertyIds: ['00000000-0000-4000-8000-0000000000aa'] }, requestedBy: ids.landlord
  });
  await handler(sqsEvent({ type: 'BuildReport', jobId: job.id }));
  const done = await reportJobs.getJob(job.id);
  expect(done.status).toBe('Done');
  expect(done.fileKey).toBe(`reports/${job.id}.pdf`);
  expect(await storage.objectExists({ kind: 'reports', key: done.fileKey })).toBe(true);
});

test('a job id that does not exist makes the worker fail (so SQS retries)', async () => {
  await expect(handler(sqsEvent({ type: 'BuildReport', jobId: '00000000-0000-4000-8000-000000000000' }))).rejects.toThrow();
});

test('when saving the PDF fails, the job is marked Failed with the reason', async () => {
  jest.spyOn(storage, 'putObject').mockRejectedValue(new Error('disk full'));
  const job = await reportJobs.createJob({ type: 'rent', params: { month: '2030-01', propertyIds: [ids.palm] }, requestedBy: ids.landlord });
  await expect(handler(sqsEvent({ type: 'BuildReport', jobId: job.id }))).rejects.toThrow('disk full');
  expect(await reportJobs.getJob(job.id)).toMatchObject({ status: 'Failed', error: 'disk full' });
});
