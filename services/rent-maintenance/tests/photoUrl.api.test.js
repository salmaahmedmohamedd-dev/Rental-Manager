const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const storage = require('../lib/storage');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

let app;
beforeAll(async () => { app = await freshApp(); });

const askForUrl = (body, who = 'ali') =>
  request(app).post('/api/maintenance/photo-url').set('Authorization', tokenFor(who)).send(body);
const pathOf = (url) => url.replace('http://localhost:3000', '');

test('gives a photo key and an upload link (local mode)', async () => {
  const res = await askForUrl({ contentType: 'image/png', size: PNG.length });
  expect(res.status).toBe(200);
  expect(res.body.key).toMatch(/^maintenance\/[0-9a-f-]{36}\.png$/);
  expect(res.body.uploadUrl).toMatch(/^http:\/\/localhost:3000\/api\/files\/upload\?token=/);
});

test('the browser can upload to the link, and the file can be downloaded again', async () => {
  const { body } = await askForUrl({ contentType: 'image/png', size: PNG.length });
  const put = await request(app).put(pathOf(body.uploadUrl)).set('Content-Type', 'image/png').send(PNG);
  expect(put.status).toBe(200);
  expect(await storage.objectExists({ kind: 'photos', key: body.key })).toBe(true);

  const downloadUrl = await storage.createDownloadUrl({ kind: 'photos', key: body.key });
  const get = await request(app).get(pathOf(downloadUrl));
  expect(get.status).toBe(200);
  expect(get.headers['content-type']).toMatch(/^image\/png/);
  expect(Buffer.compare(get.body, PNG)).toBe(0);
});

test('Review Focus 4: wrong file types and sizes answer 400', async () => {
  for (const contentType of ['image/gif', 'application/pdf', undefined]) {
    const res = await askForUrl({ contentType, size: 1000 });
    expect(res.status).toBe(400);
    expect(res.body.error.details.contentType).toBeDefined();
  }
  for (const size of [6 * 1024 * 1024, 0, 'big', undefined]) {
    const res = await askForUrl({ contentType: 'image/jpeg', size });
    expect(res.status).toBe(400);
    expect(res.body.error.details.size).toBeDefined();
  }
});

test('a tampered link or the wrong file type is refused', async () => {
  const { body } = await askForUrl({ contentType: 'image/png', size: PNG.length });
  const tampered = await request(app).put(`${pathOf(body.uploadUrl)}x`).set('Content-Type', 'image/png').send(PNG);
  expect(tampered.status).toBe(403);
  const wrongType = await request(app).put(pathOf(body.uploadUrl)).set('Content-Type', 'image/jpeg').send(PNG);
  expect(wrongType.status).toBe(400);
});

test('asking for a link needs a login', async () => {
  const res = await request(app).post('/api/maintenance/photo-url').send({ contentType: 'image/png', size: 10 });
  expect(res.status).toBe(401);
});
