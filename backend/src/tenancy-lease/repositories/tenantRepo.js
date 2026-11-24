const db = require('../../db/pool');

const escapeLike = (s) => String(s).replace(/[\\%_]/g, '\\$&');
const clean = (v) => (typeof v === 'string' ? v.trim() : v);

exports.create = async (t) => {
  const ec = t.emergencyContact || {};
  const r = await db.query(
    `insert into tenancy.tenants
       (full_name, phone, email, emergency_name, emergency_phone, emergency_relationship, user_id, created_by)
     values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`,
    [clean(t.fullName), clean(t.phone), clean(t.email).toLowerCase(), clean(ec.name), clean(ec.phone),
      ec.relationship ? clean(ec.relationship) : null, t.userId || null, t.createdBy]);
  return r.rows[0];
};

exports.findById = async (id) => (await db.query('select * from tenancy.tenants where id = $1', [id])).rows[0] || null;

exports.findByIds = async (ids) => {
  if (!ids.length) return [];
  return (await db.query('select * from tenancy.tenants where id = any($1::uuid[])', [ids])).rows;
};

exports.update = async (id, patch) => {
  const sets = [];
  const vals = [id];
  const add = (col, v) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  if (patch.fullName !== undefined) add('full_name', clean(patch.fullName));
  if (patch.phone !== undefined) add('phone', clean(patch.phone));
  if (patch.email !== undefined) add('email', clean(patch.email).toLowerCase());
  if (patch.emergencyContact !== undefined) {
    const ec = patch.emergencyContact;
    add('emergency_name', clean(ec.name));
    add('emergency_phone', clean(ec.phone));
    add('emergency_relationship', ec.relationship ? clean(ec.relationship) : null);
  }
  sets.push('updated_at = now()');
  const r = await db.query(`update tenancy.tenants set ${sets.join(', ')} where id = $1 returning *`, vals);
  return r.rows[0] || null;
};

// A user may see a tenant they created, or one who has a lease in a property they can access.
const VISIBLE = `(t.created_by = $1 or exists (
  select 1 from tenancy.leases vl where vl.tenant_id = t.id and vl.property_id = any($2::uuid[])))`;

exports.isVisible = async (tenantId, userId, propertyIds) => {
  const r = await db.query(`select 1 from tenancy.tenants t where t.id = $3 and ${VISIBLE}`, [userId, propertyIds, tenantId]);
  return r.rowCount > 0;
};

/** Search by name, and/or by properties of their leases: property id, unit ids, lease status. */
exports.search = async ({ userId, propertyIds, search, property, unitIds, leaseStatus }) => {
  const vals = [userId, propertyIds];
  const where = [VISIBLE];
  if (search) {
    vals.push(`%${escapeLike(search)}%`);
    where.push(`t.full_name ilike $${vals.length} escape '\\'`);
  }
  const onLease = [];
  if (property) { vals.push(property); onLease.push(`l.property_id = $${vals.length}`); }
  if (leaseStatus) { vals.push(leaseStatus); onLease.push(`l.status = $${vals.length}`); }
  if (unitIds) { vals.push(unitIds); onLease.push(`l.unit_id = any($${vals.length}::uuid[])`); }
  if (onLease.length) where.push(`exists (select 1 from tenancy.leases l where l.tenant_id = t.id and ${onLease.join(' and ')})`);
  const r = await db.query(`select t.* from tenancy.tenants t where ${where.join(' and ')} order by t.full_name`, vals);
  return r.rows;
};

exports.remove = async (id) => (await db.query('delete from tenancy.tenants where id = $1', [id])).rowCount > 0;
