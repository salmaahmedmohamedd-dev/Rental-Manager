const { query } = require('../lib/db');
const { scopeCondition } = require('../lib/access');
const dates = require('../lib/dates');

const SELECT_REQUEST = `
  select m.id, m.category, m.priority, m.status, m.description, m.photo_key,
         m.contractor_name, m.contractor_phone, m.cost,
         m.created_at, m.updated_at, m.resolved_at, m.closed_at,
         u.id as unit_id, u.unit_number, p.id as property_id, p.name as property_name,
         t.id as tenant_id, t.full_name as tenant_name, t.user_id as tenant_user_id,
         rb.id as requested_by_id, rb.name as requested_by_name
    from rent_maintenance.maintenance_requests m
    join access.units u on u.id = m.unit_id
    join access.properties p on p.id = u.property_id
    left join tenancy.tenants t on t.id = m.tenant_id
    join access.users rb on rb.id = m.requested_by`;

function toRequest(row) {
  return {
    id: row.id,
    unit: { id: row.unit_id, unitNumber: row.unit_number },
    property: { id: row.property_id, name: row.property_name },
    tenant: row.tenant_id ? { id: row.tenant_id, name: row.tenant_name } : null,
    requestedBy: { id: row.requested_by_id, name: row.requested_by_name },
    category: row.category,
    priority: row.priority,
    status: row.status,
    description: row.description,
    contractorName: row.contractor_name,
    contractorPhone: row.contractor_phone,
    cost: row.cost,
    hasPhoto: Boolean(row.photo_key),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
    closedAt: row.closed_at
  };
}

async function getUnitWithLease(unitId) {
  const [row] = await query(
    `select u.id, u.property_id, l.tenant_id
       from access.units u left join tenancy.leases l on l.unit_id = u.id and l.status = 'Active'
      where u.id = $1`,
    [unitId]
  );
  return row ? { id: row.id, propertyId: row.property_id, leaseTenantId: row.tenant_id } : null;
}

async function createRequest({ unitId, tenantId, requestedBy, category, description, priority, photoKey }) {
  const [row] = await query(
    `WITH m AS (
       INSERT INTO rent_maintenance.maintenance_requests (unit_id, tenant_id, requested_by, category, description, priority, photo_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING id, requested_by
     ), h AS (
       INSERT INTO rent_maintenance.maintenance_status_history (request_id, from_status, to_status, changed_by)
       SELECT id, NULL, 'Open', requested_by FROM m
     )
     SELECT id FROM m`,
    [unitId, tenantId, requestedBy, category, description, priority, photoKey || null]
  );
  return getRequest(row.id);
}

async function listRequests(scope, { propertyId, unitId, status, priority, from, to, includeClosed } = {}) {
  const params = [];
  const where = [scopeCondition(scope, params, 'p.id', 'm.tenant_id')];
  if (propertyId) { params.push(propertyId); where.push(`p.id = $${params.length}::uuid`); }
  if (unitId) { params.push(unitId); where.push(`u.id = $${params.length}::uuid`); }
  if (status) { params.push(status); where.push(`m.status = $${params.length}`); }
  if (!status && !includeClosed) where.push("m.status <> 'Closed'");
  if (priority) { params.push(priority); where.push(`m.priority = $${params.length}`); }
  if (from || to) {
    params.push(dates.timeZone());
    const localDay = `(m.created_at at time zone $${params.length})::date`;
    if (from) { params.push(from); where.push(`${localDay} >= $${params.length}::date`); }
    if (to) { params.push(to); where.push(`${localDay} <= $${params.length}::date`); }
  }
  const rows = await query(`${SELECT_REQUEST} where ${where.join(' and ')} order by m.created_at desc limit 500`, params);
  return rows.map(toRequest);
}

async function getRequest(id) {
  const [row] = await query(`${SELECT_REQUEST} where m.id = $1`, [id]);
  if (!row) return null;
  return {
    ...toRequest(row),
    photoKey: row.photo_key,
    propertyId: row.property_id,
    tenantId: row.tenant_id,
    tenantUserId: row.tenant_user_id
  };
}

const TRANSITIONS = {
  'Open': { 'In Progress': ['contractorName'], 'Closed': ['note'] },
  'In Progress': { 'Resolved': ['cost'] },
  'Resolved': { 'Closed': [], 'In Progress': ['note'] },
  'Closed': {}
};

async function changeStatus(id, fromStatus, { status, contractorName, contractorPhone, cost, note }, userId) {
  const rows = await query(
    `WITH m AS (
       UPDATE rent_maintenance.maintenance_requests
          SET status = $3::text,
              contractor_name = COALESCE($4::text, contractor_name),
              contractor_phone = COALESCE($5::text, contractor_phone),
              cost = COALESCE($6::numeric, cost),
              updated_at = now(),
              resolved_at = CASE WHEN $3::text = 'Resolved' THEN now()
                                 WHEN $3::text = 'In Progress' THEN NULL
                                 ELSE resolved_at END,
              closed_at = CASE WHEN $3::text = 'Closed' THEN now() ELSE closed_at END
        WHERE id = $1 AND status = $2::text
       RETURNING id
     ), h AS (
       INSERT INTO rent_maintenance.maintenance_status_history (request_id, from_status, to_status, note, changed_by)
       SELECT id, $2::text, $3::text, $7::text, $8 FROM m
     )
     SELECT id FROM m`,
    [id, fromStatus, status, contractorName ?? null, contractorPhone ?? null, cost ?? null, note ?? null, userId]
  );
  return rows.length ? getRequest(id) : null;
}

async function getHistory(requestId) {
  const rows = await query(
    `select h.from_status, h.to_status, h.note, h.changed_at, u.id as user_id, u.name as user_name
       from rent_maintenance.maintenance_status_history h join access.users u on u.id = h.changed_by
      where h.request_id = $1
      order by h.changed_at, h.id`,
    [requestId]
  );
  return rows.map((r) => ({
    fromStatus: r.from_status,
    toStatus: r.to_status,
    note: r.note,
    changedBy: { id: r.user_id, name: r.user_name },
    changedAt: r.changed_at
  }));
}

module.exports = {
  TRANSITIONS, toRequest, getUnitWithLease, createRequest, listRequests, getRequest, getHistory, changeStatus
};
