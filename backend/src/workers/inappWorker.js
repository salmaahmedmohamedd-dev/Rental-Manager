// Reads reminder messages from the in-app SQS queue and writes in-app notifications.
const db = require('../db/pool');
const access = require('../shared/accessClient');
const notificationRepo = require('../tenancy-lease/repositories/notificationRepo');

const unique = (ids) => [...new Set(ids.filter(Boolean).map(String))];

exports.handler = async (event, context) => {
  context.callbackWaitsForEmptyEventLoop = false;
  await db.init();
  let failed = 0;
  for (const record of event.Records || []) {
    try {
      const m = JSON.parse(record.body);
      const ids = unique([...(await access.getPropertyRecipients(m.propertyId)), m.tenantUserId]);
      for (const userId of ids) {
        await notificationRepo.createIfNew({ userId, type: m.type, message: m.message, dedupeKey: m.dedupeKey });
      }
    } catch (err) {
      failed += 1;
      console.error('in-app worker failed:', err.code || err.name);
    }
  }
  if (failed) throw new Error(`${failed} message(s) failed`);
};
