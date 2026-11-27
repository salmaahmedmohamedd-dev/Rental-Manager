const { runJob } = require('../jobs/runner');
const { ready } = require('../lib/ready');

async function handler(event) {
  await ready();
  for (const record of event.Records) {
    await runJob('reports', JSON.parse(record.body));
  }
}

module.exports = { handler };
