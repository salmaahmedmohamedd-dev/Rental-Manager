process.env.JWT_SECRET = 'test-secret';
process.env.HOLIDAYS_API = 'off';
process.env.NODE_ENV = 'test';
process.env.PUBLIC_API_URL = 'http://localhost:3000';
process.env.UPLOADS_DIR = require('path').join(require('os').tmpdir(), `rm-test-uploads-${process.pid}-${Date.now()}`);
for (const name of [
  'DATABASE_URL', 'RENT_QUEUE_URL', 'REPORTS_QUEUE_URL', 'EVENT_BUS_NAME',
  'PHOTOS_BUCKET', 'REPORTS_BUCKET', 'S3_PUBLIC_ENDPOINT', 'AWS_LAMBDA_FUNCTION_NAME', 'CORS_ORIGINS',
  'SSM_PREFIX', 'APP_SECRET_ID', 'REDIS_URL', 'XRAY_ENABLED', 'ALERTS_TOPIC_ARN', 'INTERNAL_JOBS_SECRET',
  'ACCESS_SERVICE_URL', 'INTERNAL_SECRET'
]) {
  delete process.env[name];
}
