const { query } = require('../lib/db');

async function listScope(scope) {
  if (scope.propertyIds.length === 0) return [];
  const rows = await query(
    `select p.id as property_id, p.name as property_name,
            u.id as unit_id, u.unit_number, u.status as unit_status,
            l.id as lease_id, t.id as tenant_id, t.full_name as tenant_name
       from access.properties p
       join access.units u on u.property_id = p.id
       left join tenancy.leases l on l.unit_id = u.id and l.status = 'Active'
       left join tenancy.tenants t on t.id = l.tenant_id
      where p.id = any($1::uuid[])
        and ($2::uuid is null or t.id = $2::uuid)
      order by p.name, u.unit_number`,
    [scope.propertyIds, scope.role === 'tenant' ? scope.tenantId : null]
  );

  const properties = [];
  for (const row of rows) {
    let property = properties.find((p) => p.id === row.property_id);
    if (!property) {
      property = { id: row.property_id, name: row.property_name, units: [] };
      properties.push(property);
    }
    property.units.push({
      id: row.unit_id,
      unitNumber: row.unit_number,
      status: row.unit_status,
      lease: row.lease_id ? { id: row.lease_id, tenantId: row.tenant_id, tenantName: row.tenant_name } : null
    });
  }
  return properties;
}

module.exports = { listScope };
