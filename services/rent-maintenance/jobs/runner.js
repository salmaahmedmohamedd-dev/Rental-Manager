const { generateRent } = require('./generateRent');
const { markOverdue } = require('./markOverdue');
const { buildReportPdf } = require('./buildReportPdf');

async function runJob(queue, message) {
  const type = message && message.type;
  if (queue === 'rent' && type === 'GenerateRent') {
    return generateRent({ month: message.month, leaseId: message.leaseId, propertyIds: message.propertyIds });
  }
  if (queue === 'rent' && type === 'MarkOverdue') {
    return markOverdue();
  }
  if (queue === 'reports' && type === 'BuildReport') {
    return buildReportPdf({ jobId: message.jobId });
  }
  throw new Error(`Unknown job type: ${type}`);
}

module.exports = { runJob };
