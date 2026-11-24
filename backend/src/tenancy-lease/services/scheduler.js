const cron = require('node-cron');
const { runDailyReminders } = require('./notificationService');

function startScheduler() {
  // every day at 08:00
  cron.schedule('0 8 * * *', () => runDailyReminders().catch((e) => console.error('[reminders]', e.message)));
}
module.exports = { startScheduler };
