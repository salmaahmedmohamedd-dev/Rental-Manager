// Runs the daily reminders directly inside Lambda (called by Step Functions).
// No HTTP and no shared secret: the job is not exposed on any route.
const db = require('../db/pool');
const { runDailyReminders } = require('../tenancy-lease/services/notificationService');

exports.handler = async (event, context) => {
  context.callbackWaitsForEmptyEventLoop = false;
  await db.init();
  const published = await runDailyReminders();
  return { ok: true, published };
};
