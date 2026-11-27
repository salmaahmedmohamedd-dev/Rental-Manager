const dates = require('../lib/dates');
const rentCharges = require('../models/rentCharges');
const log = require('../lib/log');
const cache = require('../lib/cache');
const holidays = require('../lib/holidays');

async function generateRent({ month, leaseId, propertyIds, limit } = {}, today = dates.today()) {
  const period = dates.monthToPeriod(month || today.slice(0, 7));
  const dueDateRule = await holidays.dueDateRule(period);
  const created = await rentCharges.createChargesForPeriod(period, leaseId, today, propertyIds, limit, dueDateRule);
  const remaining = limit ? await rentCharges.countLeasesWithoutCharge(period, leaseId, propertyIds) : 0;
  await cache.clear();
  log.info(`[generateRent] period ${period}${leaseId ? ` lease ${leaseId}` : ''}: ${created} created`);
  return limit ? { created, period, remaining } : { created, period };
}

module.exports = { generateRent };
