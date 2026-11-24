// Tenancy & Lease service (Salma): its own Express app, deployed as its own Lambda.
const express = require('express');
const cors = require('cors');
const tenancyLeaseRoutes = require('./tenancy-lease/routes');
const { runDailyReminders } = require('./tenancy-lease/services/notificationService');
const errorHandler = require('./shared/errorHandler');

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*' }));
app.use(express.json());

app.use('/api', tenancyLeaseRoutes);
app.get('/health', (_req, res) => res.json({ ok: true, service: 'tenancy' }));

const requireInternalSecret = (req, res, next) => {
  const expected = process.env.INTERNAL_JOBS_SECRET;
  if (!expected || req.headers['x-internal-secret'] !== expected) return res.status(401).json({ message: 'Unauthorized' });
  next();
};
app.post('/internal/jobs/daily-reminders', requireInternalSecret, (_req, res, next) =>
  runDailyReminders().then((created) => res.json({ ok: true, created })).catch(next));

app.use('/api', (_req, res) => res.status(404).json({ message: 'Route not found' }));
app.use(errorHandler);
module.exports = app;
