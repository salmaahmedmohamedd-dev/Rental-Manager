const { SNSClient, PublishCommand } = require('@aws-sdk/client-sns');
const log = require('./log');

let client = null;

function sns() {
  if (!client) client = new SNSClient({ region: process.env.AWS_REGION || 'us-east-1' });
  return client;
}

async function publish(subject, message) {
  const topicArn = process.env.ALERTS_TOPIC_ARN;
  if (!topicArn) {
    log.info(`[alert] ${subject}: ${message}`);
    return { sent: false };
  }
  await sns().send(new PublishCommand({ TopicArn: topicArn, Subject: subject, Message: message }));
  return { sent: true };
}

module.exports = { publish };
