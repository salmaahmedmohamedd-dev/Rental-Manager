const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const settings = require('../lib/settings');

let app;
beforeAll(async () => { app = await freshApp(); });
afterEach(() => settings.reset());

test('the photo size limit follows the maxPhotoMb setting', async () => {
  settings.override({ maxPhotoMb: 1 });
  const res = await request(app).post('/api/maintenance/photo-url').set('Authorization', tokenFor('ali'))
    .send({ contentType: 'image/png', size: 2 * 1024 * 1024 });
  expect(res.status).toBe(400);
  expect(res.body.error.details.size).toBe('Photos can be at most 1 MB.');
});

test('PDF export answers 409 PDF_EXPORT_DISABLED when the pdf-export flag is off', async () => {
  settings.override({ pdfExport: false });
  const res = await request(app).post('/api/reports/export').set('Authorization', tokenFor('landlord')).send({ type: 'rent' });
  expect(res.status).toBe(409);
  expect(res.body.error.code).toBe('PDF_EXPORT_DISABLED');
});

test('a config failure answers 500 CONFIG_UNAVAILABLE in the usual error shape', async () => {
  const readyModule = require('../lib/ready');
  const spy = jest.spyOn(readyModule, 'ready').mockRejectedValueOnce(
    new (require('../lib/errors').AppError)(500, 'CONFIG_UNAVAILABLE', 'The service settings could not be loaded.')
  );
  const res = await request(app).get('/api/dashboard').set('Authorization', tokenFor('landlord'));
  expect(res.status).toBe(500);
  expect(res.body.error.code).toBe('CONFIG_UNAVAILABLE');
  spy.mockRestore();
});
