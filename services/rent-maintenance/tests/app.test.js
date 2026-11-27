const request = require('supertest');
const app = require('../app');

test('GET /api/health says the service is up and running on the PC', async () => {
  const res = await request(app).get('/api/health');
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ status: 'ok', service: 'rent-maintenance', runtime: 'pc', storage: 'pglite' });
});

test('GET /api/rm/health is the same check under this service\'s own path (shared API Gateway)', async () => {
  const res = await request(app).get('/api/rm/health');
  expect(res.status).toBe(200);
  expect(res.body.service).toBe('rent-maintenance');
});

test('health says runtime "vercel" when running on Vercel', async () => {
  process.env.VERCEL = '1';
  try {
    const res = await request(app).get('/api/rm/health');
    expect(res.body.runtime).toBe('vercel');
  } finally {
    delete process.env.VERCEL;
  }
});

test('the Vercel entry file exports the same Express app', () => {
  expect(require('../api/index.js')).toBe(app);
});

test('unknown routes answer a JSON 404', async () => {
  const res = await request(app).get('/api/nope');
  expect(res.status).toBe(404);
  expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
});

test('a broken JSON body answers 400 VALIDATION_ERROR', async () => {
  const res = await request(app).post('/api/health').set('Content-Type', 'application/json').send('{"a":');
  expect(res.status).toBe(400);
  expect(res.body.error.code).toBe('VALIDATION_ERROR');
});
