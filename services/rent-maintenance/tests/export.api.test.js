const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');
const { query } = require('../lib/db');
const dates = require('../lib/dates');

let app;
const lastMonth = dates.addDays(dates.monthToPeriod(dates.currentMonth()), -1).slice(0, 7);
const exportReport = (who, body) => request(app).post('/api/reports/export').set('Authorization', tokenFor(who)).send(body);
const getJob = (id, who) => request(app).get(`/api/reports/jobs/${id}`).set('Authorization', tokenFor(who));
const binary = (res, callback) => {
  const chunks = [];
  res.on('data', (chunk) => chunks.push(chunk));
  res.on('end', () => callback(null, Buffer.concat(chunks)));
};

beforeAll(async () => { app = await freshApp(); });

test('maintenance export: the job finishes and the PDF can be downloaded', async () => {
  const res = await exportReport('landlord', { type: 'maintenance' });
  expect(res.status).toBe(202);
  expect(res.body.jobId).toMatch(/^[0-9a-f-]{36}$/);

  const job = await getJob(res.body.jobId, 'landlord');
  expect(job.status).toBe(200);
  expect(job.body).toMatchObject({ id: res.body.jobId, type: 'maintenance', status: 'Done', error: null });
  expect(typeof job.body.downloadUrl).toBe('string');

  const pdf = await request(app).get(job.body.downloadUrl.replace('http://localhost:3000', '')).buffer(true).parse(binary);
  expect(pdf.status).toBe(200);
  expect(pdf.headers['content-type']).toMatch(/^application\/pdf/);
  expect(pdf.body.subarray(0, 4).toString()).toBe('%PDF');
});

test('rent export for last month also finishes', async () => {
  const res = await exportReport('manager', { type: 'rent', month: lastMonth, propertyId: ids.nile });
  expect(res.status).toBe(202);
  expect((await getJob(res.body.jobId, 'manager')).body.status).toBe('Done');
});

test('bad export requests answer 400; tenants 403; other people\'s properties 403', async () => {
  expect((await exportReport('landlord', { type: 'rent', month: '2026-13' })).status).toBe(400);
  expect((await exportReport('landlord', { type: 'csv' })).status).toBe(400);
  expect((await exportReport('landlord', { type: 'maintenance', from: '2026-12-01', to: '2026-11-01' })).status).toBe(400);
  expect((await exportReport('ali', { type: 'rent' })).status).toBe(403);
  expect((await exportReport('manager', { type: 'rent', propertyId: ids.palm })).status).toBe(403);
});

test('only the person who asked can see a job; unknown jobs answer 404', async () => {
  const res = await exportReport('landlord', { type: 'maintenance' });
  const [other] = await query(
    "insert into access.users (name, email, password_hash, role) values ('Other Landlord', 'other@example.com', 'x', 'landlord') returning id"
  );
  const stranger = { id: other.id, role: 'landlord', name: 'Other Landlord', email: 'other@example.com' };
  expect((await getJob(res.body.jobId, stranger)).status).toBe(403);
  const missing = await getJob('00000000-0000-4000-8000-000000000000', 'landlord');
  expect(missing.status).toBe(404);
  expect(missing.body.error.code).toBe('REPORT_JOB_NOT_FOUND');
});
