const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const port = Number(process.env.TEST_SERVER_PORT) || 3199;
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'rm-test-api-'));
for (const name of ['DATABASE_URL', 'APP_SECRET_ID', 'SSM_PREFIX', 'REDIS_URL', 'XRAY_ENABLED', 'ALERTS_TOPIC_ARN',
  'RENT_QUEUE_URL', 'REPORTS_QUEUE_URL', 'EVENT_BUS_NAME', 'PHOTOS_BUCKET', 'REPORTS_BUCKET', 'FILE_STORAGE']) {
  delete process.env[name];
}
Object.assign(process.env, {
  NODE_ENV: 'development',
  JWT_SECRET: crypto.randomBytes(32).toString('hex'),
  INTERNAL_JOBS_SECRET: 'test-internal-secret',
  LOCAL_DB_DIR: path.join(scratch, 'db'),
  UPLOADS_DIR: path.join(scratch, 'uploads'),
  PUBLIC_API_URL: `http://localhost:${port}`
});

const { initLocalDb } = require('../lib/db');
const { withTestLogin } = require('./test-login');

initLocalDb({ dataDir: process.env.LOCAL_DB_DIR, seedFile: path.join(__dirname, '..', 'tests', 'fixtures', 'test-data.sql') })
  .then(() => {
    withTestLogin(require('../app')).listen(port, () => {
      console.log(`Test API with throwaway test data on http://localhost:${port} (Ctrl+C to stop; nothing is kept)`);
    });
  })
  .catch((error) => {
    console.error(`Test API could not start: ${error.message}`);
    process.exit(1);
  });
