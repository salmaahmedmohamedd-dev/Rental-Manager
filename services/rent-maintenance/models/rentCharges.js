const { query } = require('../lib/db');
const { scopeCondition } = require('../lib/access');
const { periodToMonth, monthToPeriod, timeZone } = require('../lib/dates');

const SELECT_CHARGE = `
  select c.id, c.lease_id, c.period, c.due_date, c.original_due_date, c.due_moved_reason, c.amount_due, c.amount_paid,
         c.amount_due - c.amount_paid as outstanding, c.status,
         t.id as tenant_id, t.full_name as tenant_name, t.user_id as tenant_user_id,
         u.id as unit_id, u.unit_number, p.id as property_id, p.name as property_name
    from rent_maintenance.rent_charges c
    join tenancy.leases l on l.id = c.lease_id
    join tenancy.tenants t on t.id = l.tenant_id
    join access.units u on u.id = l.unit_id
    join access.properties p on p.id = u.property_id`;

function toCharge(row) {
  return {
    id: row.id,
    leaseId: row.lease_id,
    period: periodToMonth(row.period),
    dueDate: row.due_date,
    originalDueDate: row.original_due_date || null,
    dueMovedReason: row.due_moved_reason || null,
    amountDue: row.amount_due,
    amountPaid: row.amount_paid,
    outstanding: row.outstanding,
    status: row.status,
    tenant: { id: row.tenant_id, name: row.tenant_name },
    unit: { id: row.unit_id, unitNumber: row.unit_number },
    property: { id: row.property_id, name: row.property_name }
  };
}

async function listCharges(scope, { month, propertyId, status, leaseId } = {}) {
  const params = [];
  const where = [scopeCondition(scope, params, 'p.id', 't.id')];
  if (month) { params.push(monthToPeriod(month)); where.push(`c.period = $${params.length}::date`); }
  if (propertyId) { params.push(propertyId); where.push(`p.id = $${params.length}::uuid`); }
  if (status) { params.push(status); where.push(`c.status = $${params.length}`); }
  if (leaseId) { params.push(leaseId); where.push(`c.lease_id = $${params.length}::uuid`); }
  const rows = await query(
    `${SELECT_CHARGE} where ${where.join(' and ')} order by c.due_date desc, p.name, u.unit_number limit 500`, params
  );
  return rows.map(toCharge);
}

async function getCharge(id) {
  const [row] = await query(`${SELECT_CHARGE} where c.id = $1`, [id]);
  if (!row) return null;
  return { ...toCharge(row), propertyId: row.property_id, tenantId: row.tenant_id, tenantUserId: row.tenant_user_id };
}

function STATUS_SQL(todayParam) {
  return `CASE WHEN amount_paid >= amount_due THEN 'Paid'
               WHEN due_date < ${todayParam}::date THEN 'Overdue'
               WHEN amount_paid > 0 THEN 'Partially Paid'
               ELSE 'Pending' END`;
}

function leaseDay(column) {
  const zone = timeZone();
  if (!/^[A-Za-z0-9_+\-\/]+$/.test(zone)) throw new Error('APP_TIMEZONE is not a valid time zone name');
  return `(${column} AT TIME ZONE '${zone}')::date`;
}

const LEASES_DUE_SQL = `
  SELECT l.id, l.monthly_rent,
         GREATEST(${leaseDay('l.start_date')},
                  LEAST($1::date + (l.due_day - 1),
                        ($1::date + interval '1 month' - interval '1 day')::date)) AS due
    FROM tenancy.leases l
   WHERE l.status = 'Active'
     AND ${leaseDay('l.start_date')} <= ($1::date + interval '1 month' - interval '1 day')::date
     AND ${leaseDay('l.end_date')} >= $1::date
     AND ($2::uuid IS NULL OR l.id = $2::uuid)
     AND ($3::uuid[] IS NULL OR l.unit_id IN (SELECT id FROM access.units WHERE property_id = ANY($3::uuid[])))
     AND NOT EXISTS (SELECT 1 FROM rent_maintenance.rent_charges c WHERE c.lease_id = l.id AND c.period = $1::date)`;

const KEEP_DUE_DATE = (date) => ({ dueDate: date, movedFrom: null, reason: null });

async function createChargesForPeriod(period, leaseId, today, propertyIds, limit, dueDateRule = KEEP_DUE_DATE) {
  const leases = await query(`${LEASES_DUE_SQL} ORDER BY l.id LIMIT $4`, [period, leaseId || null, propertyIds || null, limit || null]);
  if (!leases.length) return 0;
  const dues = leases.map((lease) => dueDateRule(lease.due));
  const rows = await query(
    `INSERT INTO rent_maintenance.rent_charges (lease_id, period, due_date, original_due_date, due_moved_reason, amount_due, status)
     SELECT x.lease_id, $1::date, x.due, x.original, x.reason, x.amount,
            CASE WHEN x.due < $2::date THEN 'Overdue' ELSE 'Pending' END
       FROM unnest($3::uuid[], $4::date[], $5::date[], $6::text[], $7::numeric[]) AS x (lease_id, due, original, reason, amount)
     ON CONFLICT (lease_id, period) DO NOTHING
     RETURNING id`,
    [period, today, leases.map((l) => l.id), dues.map((d) => d.dueDate), dues.map((d) => d.movedFrom),
      dues.map((d) => d.reason), leases.map((l) => l.monthly_rent)]
  );
  return rows.length;
}

async function countLeasesWithoutCharge(period, leaseId, propertyIds) {
  const [row] = await query(`SELECT count(*)::int AS n FROM (${LEASES_DUE_SQL}) x`, [period, leaseId || null, propertyIds || null]);
  return row.n;
}

async function markOverdueCharges(today) {
  const rows = await query(
    `UPDATE rent_maintenance.rent_charges SET status = 'Overdue'
      WHERE due_date < $1::date AND amount_paid < amount_due AND status <> 'Overdue'
      RETURNING id`,
    [today]
  );
  return rows.length;
}

async function listOverdue(today) {
  const rows = await query(
    `SELECT id, period, lease_id FROM rent_maintenance.rent_charges
      WHERE ${STATUS_SQL('$1')} = 'Overdue'
      ORDER BY period, id`,
    [today]
  );
  return rows.map((r) => ({ id: r.id, month: periodToMonth(r.period), leaseId: r.lease_id }));
}

module.exports = {
  listOverdue, STATUS_SQL, toCharge, listCharges, getCharge, createChargesForPeriod, countLeasesWithoutCharge, markOverdueCharges
};
