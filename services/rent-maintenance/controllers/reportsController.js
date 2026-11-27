const dates = require('../lib/dates');
const storage = require('../lib/storage');
const log = require('../lib/log');
const { sendJob } = require('../lib/queue');
const { isMonth, isUuid, isDate, oneOf } = require('../lib/validate');
const { AppError, validationError, notFound, forbidden } = require('../lib/errors');
const { getScope, assertPropertyAccess } = require('../lib/access');
const reports = require('../models/reports');
const reportJobs = require('../models/reportJobs');
const settings = require('../lib/settings');
const cache = require('../lib/cache');

function readFilters(q, { needsRange = false } = {}) {
  const details = {};
  if (q.month !== undefined && !isMonth(q.month)) details.month = 'Use the format YYYY-MM.';
  if (q.propertyId !== undefined && !isUuid(q.propertyId)) details.propertyId = 'Not a valid id.';
  if (needsRange) {
    if (q.from !== undefined && !isDate(q.from)) details.from = 'Use the format YYYY-MM-DD.';
    if (q.to !== undefined && !isDate(q.to)) details.to = 'Use the format YYYY-MM-DD.';
    if (!details.from && !details.to && q.from && q.to && q.from > q.to) details.from = 'The start date must be before the end date.';
  }
  if (Object.keys(details).length) throw validationError(details);
  return { month: q.month || dates.currentMonth(), propertyId: q.propertyId, from: q.from, to: q.to };
}

async function scopeFor(req, propertyId) {
  const scope = await getScope(req.user);
  if (propertyId) assertPropertyAccess(scope, propertyId);
  return scope;
}

async function getDashboard(req, res, next) {
  try {
    const { month } = readFilters(req.query);
    res.status(200).json(await cache.remember('dashboard', req, async () => reports.dashboard(await scopeFor(req), month)));
  } catch (error) {
    next(error);
  }
}

async function getRentReport(req, res, next) {
  try {
    const { month, propertyId } = readFilters(req.query);
    res.status(200).json(await cache.remember('rent-report', req, async () => reports.rentReport(await scopeFor(req, propertyId), { month, propertyId })));
  } catch (error) {
    next(error);
  }
}

async function getMaintenanceReport(req, res, next) {
  try {
    const { from, to, propertyId } = readFilters(req.query, { needsRange: true });
    res.status(200).json(await cache.remember('maintenance-report', req, async () => reports.maintenanceReport(await scopeFor(req, propertyId), { from, to, propertyId })));
  } catch (error) {
    next(error);
  }
}

async function exportReport(req, res, next) {
  try {
    if (!settings.get('pdfExport')) throw new AppError(409, 'PDF_EXPORT_DISABLED', 'PDF export is turned off right now.');
    const body = req.body || {};
    if (!oneOf(body.type, ['rent', 'maintenance'])) throw validationError({ type: 'Use rent or maintenance.' });
    const filters = readFilters(body, { needsRange: body.type === 'maintenance' });
    const scope = await scopeFor(req, filters.propertyId);

    const propertyIds = filters.propertyId ? [filters.propertyId] : scope.propertyIds;
    const params = body.type === 'rent'
      ? { month: filters.month, propertyId: filters.propertyId || null, propertyIds }
      : { from: filters.from || null, to: filters.to || null, propertyId: filters.propertyId || null, propertyIds };
    const job = await reportJobs.createJob({ type: body.type, params, requestedBy: req.user.id });

    try {
      await sendJob('reports', { type: 'BuildReport', jobId: job.id });
    } catch (error) {
      await reportJobs.markFailed(job.id, error.message);
      log.warn(`[export] job ${job.id} failed: ${error.message}`);
    }
    const latest = await reportJobs.getJob(job.id);
    res.status(202).json({ jobId: job.id, status: latest.status });
  } catch (error) {
    next(error);
  }
}

async function getExportJob(req, res, next) {
  try {
    if (!isUuid(req.params.id)) throw validationError({ id: 'Not a valid id.' });
    const job = await reportJobs.getJob(req.params.id);
    if (!job) throw notFound('REPORT_JOB_NOT_FOUND', 'This export does not exist.');
    if (job.requestedBy !== req.user.id) throw forbidden('Only the person who asked for this export can open it.');
    const downloadUrl = job.status === 'Done'
      ? await storage.createDownloadUrl({ kind: 'reports', key: job.fileKey })
      : null;
    res.status(200).json({
      id: job.id, type: job.type, status: job.status, error: job.error,
      downloadUrl, createdAt: job.createdAt, finishedAt: job.finishedAt
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { getDashboard, getRentReport, getMaintenanceReport, exportReport, getExportJob };
