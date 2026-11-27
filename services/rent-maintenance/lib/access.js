const { query } = require('./db');
const { AppError, forbidden } = require('./errors');
const { withTimeout } = require('./timeout');

const ACCESS_TIMEOUT_MS = 2500;

function unavailable() {
  return new AppError(503, 'ACCESS_SERVICE_UNAVAILABLE', 'The access service did not answer. Please try again in a moment.');
}

async function propertyIdsFromAccessService(userId) {
  const base = process.env.ACCESS_SERVICE_URL.replace(/\/+$/, '');
  const secret = process.env.INTERNAL_SECRET || process.env.INTERNAL_JOBS_SECRET || '';
  let res;
  try {
    res = await withTimeout(
      fetch(`${base}/internal/users/${encodeURIComponent(userId)}/properties`, { headers: { 'x-internal-secret': secret } }),
      ACCESS_TIMEOUT_MS,
      'Access service'
    );
  } catch {
    throw unavailable();
  }
  if (res.status === 404) return [];
  if (!res.ok) throw unavailable();
  const ids = await res.json().catch(() => null);
  if (!Array.isArray(ids)) throw unavailable();
  return ids.map(String);
}

async function propertyIdsFromDatabase(user) {
  if (user.role === 'landlord') {
    const rows = await query('select id from access.properties where landlord_id = $1 and not archived', [user.id]);
    return rows.map((r) => r.id);
  }
  const rows = await query('select property_id from access.property_managers where user_id = $1', [user.id]);
  return rows.map((r) => r.property_id);
}

async function getScope(user) {
  if (user.role === 'landlord' || user.role === 'manager') {
    const propertyIds = process.env.ACCESS_SERVICE_URL
      ? await propertyIdsFromAccessService(user.id)
      : await propertyIdsFromDatabase(user);
    return { role: user.role, propertyIds, tenantId: null };
  }
  const [tenant] = await query('select id from tenancy.tenants where user_id = $1 limit 1', [user.id]);
  if (!tenant) return { role: 'tenant', propertyIds: [], tenantId: null };
  const rows = await query(
    `select distinct u.property_id
       from tenancy.leases l join access.units u on u.id = l.unit_id
      where l.tenant_id = $1 and l.status = 'Active'`,
    [tenant.id]
  );
  return { role: 'tenant', propertyIds: rows.map((r) => r.property_id), tenantId: tenant.id };
}

function assertPropertyAccess(scope, propertyId) {
  if (!scope.propertyIds.includes(propertyId)) throw forbidden('You do not have access to this property.');
}

function assertCanSee(scope, { propertyId, tenantId }) {
  const allowed = scope.role === 'tenant'
    ? Boolean(scope.tenantId) && tenantId === scope.tenantId
    : scope.propertyIds.includes(propertyId);
  if (!allowed) throw forbidden();
}

function scopeCondition(scope, params, propertyColumn, tenantColumn) {
  if (scope.role === 'tenant') {
    params.push(scope.tenantId);
    return `${tenantColumn} = $${params.length}::uuid`;
  }
  params.push(scope.propertyIds);
  return `${propertyColumn} = any($${params.length}::uuid[])`;
}

module.exports = { getScope, assertPropertyAccess, assertCanSee, scopeCondition };
