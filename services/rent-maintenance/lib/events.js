const { EventBridgeClient, PutEventsCommand } = require('@aws-sdk/client-eventbridge');
const log = require('./log');

const SOURCE = 'rental.rent-maintenance';
let client = null;

function eventBridge() {
  if (!client) client = new EventBridgeClient({ region: process.env.AWS_REGION || 'us-east-1' });
  return client;
}

async function publish(detailType, detail) {
  const busName = process.env.EVENT_BUS_NAME;
  if (!busName) {
    log.info('[event]', detailType, JSON.stringify(detail));
    return;
  }
  try {
    const result = await eventBridge().send(new PutEventsCommand({
      Entries: [{ Source: SOURCE, DetailType: detailType, Detail: JSON.stringify(detail), EventBusName: busName }]
    }));
    if (result.FailedEntryCount) log.warn(`[event] ${detailType} was not accepted by ${busName}`);
  } catch (error) {
    log.warn(`[event] could not publish ${detailType}: ${error.message}`);
  }
}

module.exports = { publish, SOURCE };
