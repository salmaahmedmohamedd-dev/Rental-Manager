const dates = require('../lib/dates');
const rentCharges = require('../models/rentCharges');
const log = require('../lib/log');
const cache = require('../lib/cache');

async function markOverdue(today = dates.today()) {
  const updated = await rentCharges.markOverdueCharges(today);
  await cache.clear();
  log.info(`[markOverdue] ${today}: ${updated} charges marked Overdue`);
  return { updated };
}

module.exports = { markOverdue };
