const reportJobs = require('../models/reportJobs');
const reports = require('../models/reports');
const storage = require('../lib/storage');
const { rentPdf, maintenancePdf } = require('./reportPdf');
const log = require('../lib/log');

async function buildReportPdf({ jobId }) {
  const job = await reportJobs.getJob(jobId);
  if (!job) throw new Error(`Report job ${jobId} not found`);
  await reportJobs.markRunning(jobId);
  try {
    const scope = { role: 'landlord', propertyIds: job.params.propertyIds || [], tenantId: null };
    const pdf = job.type === 'rent'
      ? await rentPdf(await reports.rentReport(scope, { month: job.params.month, propertyId: job.params.propertyId }))
      : await maintenancePdf(await reports.maintenanceReport(scope, {
        from: job.params.from, to: job.params.to, propertyId: job.params.propertyId
      }));
    const fileKey = `reports/${jobId}.pdf`;
    await storage.putObject({ kind: 'reports', key: fileKey, body: pdf, contentType: 'application/pdf' });
    await reportJobs.markDone(jobId, fileKey);
    log.info(`[buildReportPdf] ${job.type} report ${jobId} saved`);
    return { fileKey };
  } catch (error) {
    await reportJobs.markFailed(jobId, error.message);
    throw error;
  }
}

module.exports = { buildReportPdf };
