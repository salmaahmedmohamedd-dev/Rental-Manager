const db = require('../../db/pool');

/** Create a lease and its first history row in ONE transaction. A second active lease for the
 *  same unit is rejected by the unique index (error code 23505). */
exports.create = (d) => db.tx(async (c) => {
  const r = await c.query(
    `insert into tenancy.leases
       (tenant_id, unit_id, property_id, start_date, end_date, monthly_rent, due_day, deposit, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
    [d.tenantId, d.unitId, d.propertyId, d.startDate, d.endDate, d.monthlyRent, d.dueDay, d.deposit, d.createdBy]);
  await c.query(
    `insert into tenancy.lease_history (lease_id, action, new_end_date, by_user) values ($1, 'created', $2, $3)`,
    [r.rows[0].id, d.endDate, d.createdBy]);
  return r.rows[0];
});

exports.findById = async (id) => (await db.query('select * from tenancy.leases where id = $1', [id])).rows[0] || null;

exports.historyFor = async (leaseIds) => {
  if (!leaseIds.length) return [];
  return (await db.query('select * from tenancy.lease_history where lease_id = any($1::uuid[]) order by at, id', [leaseIds])).rows;
};

exports.list = async ({ propertyIds, status }) => {
  const vals = [propertyIds];
  let sql = 'select * from tenancy.leases where property_id = any($1::uuid[])';
  if (status) { vals.push(status); sql += ' and status = $2'; }
  return (await db.query(`${sql} order by end_date`, vals)).rows;
};

exports.expiring = async ({ propertyIds, from, to }) =>
  (await db.query(
    `select * from tenancy.leases
     where status = 'Active' and property_id = any($1::uuid[]) and end_date >= $2 and end_date <= $3
     order by end_date`, [propertyIds, from, to])).rows;

exports.byTenant = async (tenantId) =>
  (await db.query('select * from tenancy.leases where tenant_id = $1 order by start_date desc', [tenantId])).rows;

exports.activeByTenantIds = async (tenantIds) => {
  if (!tenantIds.length) return [];
  return (await db.query(`select * from tenancy.leases where status = 'Active' and tenant_id = any($1::uuid[])`, [tenantIds])).rows;
};

exports.listActive = async () => (await db.query(`select * from tenancy.leases where status = 'Active'`)).rows;

/** Renew: lock the row, re-check it is still Active, extend it, write the history row. */
exports.renew = (id, { newEndDate, monthlyRent, reason, by }) => db.tx(async (c) => {
  const cur = (await c.query('select * from tenancy.leases where id = $1 for update', [id])).rows[0];
  if (!cur) return { error: 'not_found' };
  if (cur.status !== 'Active') return { error: 'not_active', status: cur.status };
  if (newEndDate <= cur.end_date) return { error: 'bad_end_date' };
  const r = await c.query(
    `update tenancy.leases set end_date = $2, monthly_rent = coalesce($3, monthly_rent), updated_at = now()
     where id = $1 returning *`, [id, newEndDate, monthlyRent ?? null]);
  await c.query(
    `insert into tenancy.lease_history (lease_id, action, reason, previous_end_date, new_end_date, by_user)
     values ($1, 'renewed', $2, $3, $4, $5)`, [id, reason, cur.end_date, newEndDate, by]);
  return { lease: r.rows[0] };
});

/** Terminate: same locking pattern, so two people cannot terminate (or renew) at the same time. */
exports.terminate = (id, { reason, by }) => db.tx(async (c) => {
  const cur = (await c.query('select * from tenancy.leases where id = $1 for update', [id])).rows[0];
  if (!cur) return { error: 'not_found' };
  if (cur.status !== 'Active') return { error: 'not_active', status: cur.status };
  const r = await c.query(`update tenancy.leases set status = 'Terminated', updated_at = now() where id = $1 returning *`, [id]);
  await c.query(
    `insert into tenancy.lease_history (lease_id, action, reason, previous_end_date, by_user)
     values ($1, 'terminated', $2, $3, $4)`, [id, reason, cur.end_date, by]);
  return { lease: r.rows[0] };
});

exports.setDocument = async (id, { url, key }) =>
  (await db.query(
    `update tenancy.leases set document_url = $2, document_key = $3, document_uploaded_at = now(), updated_at = now()
     where id = $1 returning *`, [id, url, key])).rows[0];

/** Delete a lease that is not Active, together with its history rows, in one transaction. */
exports.remove = (id) => db.tx(async (c) => {
  const cur = (await c.query('select * from tenancy.leases where id = $1 for update', [id])).rows[0];
  if (!cur) return { error: 'not_found' };
  if (cur.status === 'Active') return { error: 'active' };
  await c.query('delete from tenancy.lease_history where lease_id = $1', [id]);
  await c.query('delete from tenancy.leases where id = $1', [id]);
  return { lease: cur };
});

exports.clearDocument = async (id) =>
  (await db.query(
    `update tenancy.leases set document_url = null, document_key = null, document_uploaded_at = null, updated_at = now()
     where id = $1 returning *`, [id])).rows[0];
