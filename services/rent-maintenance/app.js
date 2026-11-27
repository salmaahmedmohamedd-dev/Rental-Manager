const express = require('express');
const cors = require('cors');
const logger = require('./middleware/logger');
const tracing = require('./lib/tracing');
const errorHandler = require('./middleware/errorHandler');
const { storageName } = require('./lib/db');
const config = require('./lib/ready');
const redis = require('./lib/redis');
const { limitByIp, limitWritesByUser } = require('./middleware/rateLimit');

const app = express();

const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173')
  .split(',').map((origin) => origin.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins }));
app.use(express.json({ limit: '100kb' }));
app.use(logger);
app.use(tracing.middleware);

app.use((req, res, next) => config.ready().then(() => next(), next));
app.use(limitByIp, limitWritesByUser);

app.get(['/api/health', '/api/rm/health'], async (req, res, next) => {
  try {
    res.status(200).json({
      status: 'ok',
      service: 'rent-maintenance',
      runtime: process.env.AWS_LAMBDA_FUNCTION_NAME ? 'lambda' : process.env.VERCEL ? 'vercel' : 'pc',
      storage: storageName(),
      cache: await redis.status()
    });
  } catch (error) {
    next(error);
  }
});

if (process.env.ENABLE_AUTH_STUB === 'true') {
  app.use('/api/auth', require('./routes/authStub'));
}
app.use('/internal', require('./routes/internal'));
app.use('/api/rm', require('./routes/scope'));
app.use('/api/rent-charges', require('./routes/rentCharges'));
app.use('/api/payments', require('./routes/payments'));
app.use('/api/maintenance', require('./routes/maintenance'));
app.use('/api', require('./routes/reports'));
if (require('./lib/storage').isLocal()) {
  app.use('/api/files', require('./routes/localFiles'));
}

app.use((req, res) => {
  res.status(404).json({ error: { code: 'ROUTE_NOT_FOUND', message: `No route for ${req.method} ${req.path}` } });
});
app.use(errorHandler);

module.exports = app;
