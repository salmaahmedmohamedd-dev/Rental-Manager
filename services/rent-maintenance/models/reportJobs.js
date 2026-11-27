const { query } = require('../lib/db');

function toJob(row) {
  return {
    id: row.id,
    type: row.type,
    params: row.params,
    status: row.status,
    fileKey: row.file_key,
    error: row.error,
    requestedBy: row.requested_by,
    createdAt: row.created_at,
    finishedAt: row.finished_at
  };
}

async function createJob({ type, params, requestedBy }) {
  const [row] = await query(
    'insert into rent_maintenance.report_jobs (type, params, requested_by) values ($1, $2::jsonb, $3) returning *',
    [type, JSON.stringify(params), requestedBy]
  );
  return toJob(row);
}

async function getJob(id) {
  const [row] = await query('select * from rent_maintenance.report_jobs where id = $1', [id]);
  return row ? toJob(row) : null;
}

async function markRunning(id) {
  await query("update rent_maintenance.report_jobs set status = 'Running' where id = $1", [id]);
}

async function markDone(id, fileKey) {
  await query("update rent_maintenance.report_jobs set status = 'Done', file_key = $2, error = null, finished_at = now() where id = $1", [id, fileKey]);
}

async function markFailed(id, message) {
  await query("update rent_maintenance.report_jobs set status = 'Failed', error = $2, finished_at = now() where id = $1", [id, String(message).slice(0, 500)]);
}

module.exports = { createJob, getJob, markRunning, markDone, markFailed };
