const { SQSClient, SendMessageCommand } = require('@aws-sdk/client-sqs');

let client = null;
function sqs() {
  if (!client) client = new SQSClient({ region: process.env.AWS_REGION || 'us-east-1', useQueueUrlAsEndpoint: false });
  return client;
}

const QUEUE_URL_VARS = { rent: 'RENT_QUEUE_URL', reports: 'REPORTS_QUEUE_URL' };

async function sendJob(queue, message) {
  const queueUrl = process.env[QUEUE_URL_VARS[queue]];
  if (queueUrl) {
    await sqs().send(new SendMessageCommand({ QueueUrl: queueUrl, MessageBody: JSON.stringify(message) }));
    return { queued: true };
  }
  const { runJob } = require('../jobs/runner');
  return { queued: false, result: await runJob(queue, message) };
}

module.exports = { sendJob };
