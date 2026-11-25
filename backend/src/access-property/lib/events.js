// Publishes domain events to Amazon EventBridge (Floci locally). From there an EventBridge rule
// sends them to SQS (with a DLQ) and on to SNS / email - see infra/floci/access-setup.sh.
// If EVENT_BUS_NAME is not set (plain local run, tests) events are only logged.
let client = null;

function eventBridge() {
  if (!client) {
    const { EventBridgeClient } = require('@aws-sdk/client-eventbridge');
    client = new EventBridgeClient({
      region: process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1',
      ...(process.env.AWS_ENDPOINT_URL ? { endpoint: process.env.AWS_ENDPOINT_URL } : {}),
    });
  }
  return client;
}

/** publish('UnitVacant', [detail, ...]) -> { sent, skipped }. Throws if EventBridge rejects any entry. */
async function publish(detailType, details) {
  if (!details.length) return { sent: 0, skipped: false };
  const bus = process.env.EVENT_BUS_NAME;
  if (!bus) {
    console.log(`[events] EVENT_BUS_NAME not set - ${details.length} ${detailType} event(s) not sent`);
    return { sent: 0, skipped: true };
  }
  const { PutEventsCommand } = require('@aws-sdk/client-eventbridge');
  let sent = 0;
  for (let i = 0; i < details.length; i += 10) {   // PutEvents takes at most 10 entries per call
    const Entries = details.slice(i, i + 10).map((d) => ({
      EventBusName: bus, Source: 'rental.access', DetailType: detailType, Detail: JSON.stringify(d),
    }));
    const res = await eventBridge().send(new PutEventsCommand({ Entries }));
    if (res.FailedEntryCount) throw new Error(`EventBridge rejected ${res.FailedEntryCount} ${detailType} event(s)`);
    sent += Entries.length;
  }
  return { sent, skipped: false };
}

module.exports = { publish };
