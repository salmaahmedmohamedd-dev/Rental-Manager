// Publishes a reminder to the SNS topic. SNS fans it out to the email and in-app queues.
const { SNSClient, PublishCommand } = require('@aws-sdk/client-sns');

const enabled = () => Boolean(process.env.REMINDER_TOPIC_ARN);

async function publishReminder(msg) {
  const ep = process.env.AWS_ENDPOINT_URL;
  const client = new SNSClient({
    region: process.env.AWS_REGION || 'us-east-1',
    ...(ep ? { endpoint: ep } : {}),
  });
  await client.send(new PublishCommand({
    TopicArn: process.env.REMINDER_TOPIC_ARN,
    Message: JSON.stringify(msg),
  }));
}

module.exports = { enabled, publishReminder };
