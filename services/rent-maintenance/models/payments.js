const { query } = require('../lib/db');
const { scopeCondition } = require('../lib/access');
const { periodToMonth } = require('../lib/dates');

const SELECT_PAYMENT = `
  select pay.id, pay.rent_charge_id, pay.amount, pay.paid_on, pay.method, pay.reference, pay.created_at,
         rb.id as recorded_by_id, rb.name as recorded_by_name,
         c.period, t.full_name as tenant_name, u.unit_number, p.name as property_name
    from rent_maintenance.payments pay
    join rent_maintenance.rent_charges c on c.id = pay.rent_charge_id
    join tenancy.leases l on l.id = c.lease_id
    join tenancy.tenants t on t.id = l.tenant_id
    join access.units u on u.id = l.unit_id
    join access.properties p on p.id = u.property_id
    join access.users rb on rb.id = pay.recorded_by`;

function toPayment(row) {
  return {
    id: row.id,
    rentChargeId: row.rent_charge_id,
    amount: row.amount,
    paidOn: row.paid_on,
    method: row.method,
    reference: row.reference,
    recordedBy: { id: row.recorded_by_id, name: row.recorded_by_name },
    createdAt: row.created_at,
    period: periodToMonth(row.period),
    tenantName: row.tenant_name,
    unitNumber: row.unit_number,
    propertyName: row.property_name
  };
}

async function recordPayment({ rentChargeId, amount, paidOn, method, reference, recordedBy }, today) {
  const rows = await query(
    `WITH charge AS (
       UPDATE rent_maintenance.rent_charges
          SET amount_paid = amount_paid + $2::numeric,
              status = CASE WHEN amount_paid + $2::numeric >= amount_due THEN 'Paid'
                            WHEN due_date < $6::date THEN 'Overdue'
                            ELSE 'Partially Paid' END
        WHERE id = $1 AND $2::numeric <= amount_due - amount_paid
       RETURNING id
     ), pay AS (
       INSERT INTO rent_maintenance.payments (rent_charge_id, amount, paid_on, method, reference, recorded_by)
       SELECT id, $2::numeric, $3::date, $4, $5, $7 FROM charge
       RETURNING id
     )
     SELECT id FROM pay`,
    [rentChargeId, amount, paidOn, method, reference, today, recordedBy]
  );
  return rows.length ? rows[0].id : null;
}

async function voidPayment(id, today) {
  const rows = await query(
    `WITH pay AS (
       DELETE FROM rent_maintenance.payments WHERE id = $1
       RETURNING rent_charge_id, amount
     ), charge AS (
       UPDATE rent_maintenance.rent_charges c
          SET amount_paid = c.amount_paid - pay.amount,
              status = CASE WHEN c.amount_paid - pay.amount >= c.amount_due THEN 'Paid'
                            WHEN c.due_date < $2::date THEN 'Overdue'
                            WHEN c.amount_paid - pay.amount > 0 THEN 'Partially Paid'
                            ELSE 'Pending' END
         FROM pay
        WHERE c.id = pay.rent_charge_id
       RETURNING c.id
     )
     SELECT id FROM charge`,
    [id, today]
  );
  return rows.length ? rows[0].id : null;
}

async function getPayment(id) {
  const [row] = await query(`${SELECT_PAYMENT} where pay.id = $1`, [id]);
  return row ? toPayment(row) : null;
}

async function listPaymentsForCharge(chargeId) {
  const rows = await query(`${SELECT_PAYMENT} where pay.rent_charge_id = $1 order by pay.paid_on, pay.created_at`, [chargeId]);
  return rows.map(toPayment);
}

async function listPayments(scope, { leaseId, tenantId, from, to } = {}) {
  const params = [];
  const where = [scopeCondition(scope, params, 'p.id', 't.id')];
  if (leaseId) { params.push(leaseId); where.push(`l.id = $${params.length}::uuid`); }
  if (tenantId) { params.push(tenantId); where.push(`t.id = $${params.length}::uuid`); }
  if (from) { params.push(from); where.push(`pay.paid_on >= $${params.length}::date`); }
  if (to) { params.push(to); where.push(`pay.paid_on <= $${params.length}::date`); }
  const rows = await query(
    `${SELECT_PAYMENT} where ${where.join(' and ')} order by pay.paid_on desc, pay.created_at desc limit 500`, params
  );
  return rows.map(toPayment);
}

module.exports = { recordPayment, voidPayment, getPayment, listPaymentsForCharge, listPayments };
