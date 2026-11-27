const { query } = require('./db');
const { forbidden } = require('./errors');

async function getScope(user) {
  if (user.role === 'landlord') {
    const rows = await query('select id from access.properties where landlord_id = $1 and not archived', [user.id]);
    return { role: 'landlord', propertyIds: rows.map((r) => r.id), tenantId: null };
  }
  if (user.role === 'manager') {
    const rows = await query('select property_id from access.property_managers where user_id = $1', [user.id]);
    return { role: 'manager', propertyIds: rows.map((r) => r.property_id), tenantId: null };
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
