const { generateRent } = require('../jobs/generateRent');
const { markOverdue } = require('../jobs/markOverdue');
const alerts = require('../lib/alerts');
const { ready } = require('../lib/ready');

const BATCH_SIZE = 50;

async function generateBatch({ month, total = 0 }) {
  const { created, remaining, period } = await generateRent({ month, limit: BATCH_SIZE });
  return { created, total: total + created, remaining, period };
}

async function publishSummary({ batch = {}, overdue = {} }) {
  const message = [
    `${batch.total || 0} rent charges created for ${batch.period || 'this month'}.`,
    `${overdue.updated || 0} charges marked Overdue.`
  ].join('\n');
  return alerts.publish('Monthly rent run finished', message);
}

async function reportFailure({ error = {} }) {
  await alerts.publish('Monthly rent run failed', `${error.Error || 'Error'}: ${error.Cause || 'no details'}`);
  return { reported: true };
}

const ACTIONS = {
  GenerateRentBatch: generateBatch,
  MarkOverdue: (input) => markOverdue(input.today),
  PublishSummary: publishSummary,
  ReportFailure: reportFailure
};

async function handler(input = {}) {
  await ready();
  const action = ACTIONS[input.action];
  if (!action) throw new Error(`Unknown step action: ${input.action}`);
  return action(input);
}

module.exports = { handler };
