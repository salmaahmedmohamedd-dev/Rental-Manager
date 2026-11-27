const fs = require('fs');
const path = require('path');
const request = require('supertest');

process.env.FILE_STORAGE = 'database';
const { freshApp, tokenFor } = require('./helpers/setup');
const storage = require('../lib/storage');
const { query } = require('../lib/db');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const pathOf = (url) => url.replace('http://localhost:3000', '');
let app;
beforeAll(async () => { app = await freshApp(); });
afterAll(() => { delete process.env.FILE_STORAGE; });

test('a photo uploaded through its link is stored in the database and downloads byte for byte', async () => {
  const { body } = await request(app).post('/api/maintenance/photo-url')
    .set('Authorization', tokenFor('ali')).send({ contentType: 'image/png', size: PNG.length });
  const put = await request(app).put(pathOf(body.uploadUrl)).set('Content-Type', 'image/png').send(PNG);
  expect(put.status).toBe(200);

  const rows = await query('select kind, key, content_type from rent_maintenance.stored_files where key = $1', [body.key]);
  expect(rows).toEqual([{ kind: 'photos', key: body.key, content_type: 'image/png' }]);
  expect(fs.existsSync(path.join(process.env.UPLOADS_DIR, 'photos', body.key))).toBe(false);
  expect(await storage.objectExists({ kind: 'photos', key: body.key })).toBe(true);
  expect(await storage.objectExists({ kind: 'photos', key: 'maintenance/missing.png' })).toBe(false);

  const get = await request(app).get(pathOf(await storage.createDownloadUrl({ kind: 'photos', key: body.key })));
  expect(get.status).toBe(200);
  expect(get.headers['content-type']).toMatch(/^image\/png/);
  expect(Buffer.compare(get.body, PNG)).toBe(0);
});

test('report PDFs saved by the worker are stored in the database too', async () => {
  const pdf = Buffer.from('%PDF-1.4 test');
  await storage.putObject({ kind: 'reports', key: 'reports/test.pdf', body: pdf, contentType: 'application/pdf' });
  expect(await query("select content_type from rent_maintenance.stored_files where kind = 'reports' and key = 'reports/test.pdf'"))
    .toEqual([{ content_type: 'application/pdf' }]);
  const binary = (res, cb) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => cb(null, Buffer.concat(c))); };
  const get = await request(app).get(pathOf(await storage.createDownloadUrl({ kind: 'reports', key: 'reports/test.pdf' })))
    .buffer(true).parse(binary);
  expect(get.status).toBe(200);
  expect(get.headers['content-type']).toMatch(/^application\/pdf/);
  expect(get.body.toString()).toBe('%PDF-1.4 test');
});
