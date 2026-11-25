const express = require('express');
const cors = require('cors');
const tenancyLeaseRoutes = require('./tenancy-lease/routes');
const { runDailyReminders } = require('./tenancy-lease/services/notificationService');

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || '*' }));
app.use(express.json());

// Salma - Tenancy & Lease service. (Miriam / Mazen mount their routers here too.)
// Miriam - Access & Property: login/register. Must come BEFORE the tenancy router,
// because that router asks for a token on every /api request.
app.use('/api/auth', require('./access-property/auth/routes'));
app.use('/api', require('./access-property/publicRoutes')); // properties, units, managers, vacancies, rent suggestions
app.use('/api', tenancyLeaseRoutes);

app.get('/health', (_req, res) => res.json({ ok: true }));

// Internal job endpoints: triggered by a scheduler (Step Functions loop, cron, etc.),
// not by end users. Safe to call repeatedly - runDailyReminders() already dedupes per day.
const requireInternalSecret = (req, res, next) => {
  const expected = process.env.INTERNAL_JOBS_SECRET;
  if (!expected || req.headers['x-internal-secret'] !== expected) return res.status(401).json({ message: 'Unauthorized' });
  next();
};
app.post('/internal/jobs/daily-reminders', requireInternalSecret, (_req, res, next) =>
  runDailyReminders().then((created) => res.json({ ok: true, created })).catch(next));

// Miriam - Access & Property internal API (called by the other services with x-internal-secret).
app.use('/internal', require('./access-property/internal/routes'));

app.use('/api', (_req, res) => res.status(404).json({ message: 'Route not found' }));
// eslint-disable-next-line no-unused-vars
app.use((err, _req, res, _next) => {
  if (err.name === 'MulterError' || /Only PDF/.test(err.message)) return res.status(400).json({ message: err.message });
  // 22P02 = Postgres "invalid text representation" (e.g. a malformed id), 23514 = a CHECK constraint failed
  if (err.code === '22P02' || err.code === '23514') return res.status(400).json({ message: 'Invalid input' });
  console.error(err.code || err.name, err.message);
  res.status(500).json({ message: 'Internal server error' });
});
module.exports = app;
