// Reads reminder messages from the email SQS queue and sends one email per recipient.
const access = require('../shared/accessClient');
const { sendEmail, isConfigured } = require('../tenancy-lease/services/emailService');

const unique = (ids) => [...new Set(ids.filter(Boolean).map(String))];

exports.handler = async (event, context) => {
  context.callbackWaitsForEmptyEventLoop = false;
  // No key yet: finish cleanly so messages are not pushed to the DLQ for a setup gap.
  if (!(await isConfigured())) {
    console.log('email worker: Brevo is not configured, skipping');
    return;
  }
  let failed = 0;
  for (const record of event.Records || []) {
    try {
      const m = JSON.parse(record.body);
      const ids = unique([...(await access.getPropertyRecipients(m.propertyId)), m.tenantUserId]);
      for (const userId of ids) {
        const to = await access.getUserEmail(userId);
        if (!to) continue;
        const ok = await sendEmail({ to, subject: `Property Rental Manager: ${String(m.type).replace('_', ' ')}`, text: m.message });
        if (!ok) failed += 1;
      }
    } catch (err) {
      failed += 1;
      console.error('email worker failed:', err.code || err.name);
    }
  }
  if (failed) throw new Error(`${failed} email(s) failed`);
};
