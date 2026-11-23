// Turns database rows (snake_case) into the JSON the frontend has always received
// (camelCase, `_id`, nested `emergencyContact`, "populated" tenant/unit/property).
// Keeping this shape identical is what lets the React app stay unchanged.
const tenantRepo = require('./repositories/tenantRepo');
const leaseRepo = require('./repositories/leaseRepo');
const access = require('../shared/accessClient');

const orUndef = (v) => (v === null || v === undefined ? undefined : v);
const unique = (ids) => [...new Set(ids.map(String))];

function presentTenant(r) {
  return {
    _id: r.id, id: r.id,
    fullName: r.full_name, phone: r.phone, email: r.email,
    emergencyContact: { name: r.emergency_name, phone: r.emergency_phone, relationship: orUndef(r.emergency_relationship) },
    userId: orUndef(r.user_id),
    createdBy: r.created_by, createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

function presentHistory(h) {
  return {
    _id: String(h.id), action: h.action, reason: orUndef(h.reason),
    previousEndDate: orUndef(h.previous_end_date), newEndDate: orUndef(h.new_end_date),
    by: orUndef(h.by_user), at: h.at,
  };
}

function presentLease(r, history, refs) {
  return {
    _id: r.id, id: r.id,
    tenant: refs.tenant, unit: refs.unit, property: refs.property,
    startDate: r.start_date, endDate: r.end_date,
    monthlyRent: r.monthly_rent, dueDay: r.due_day, deposit: r.deposit, status: r.status,
    history: history.map(presentHistory),
    ...(r.document_url ? { document: { url: r.document_url, key: orUndef(r.document_key), uploadedAt: orUndef(r.document_uploaded_at) } } : {}),
    createdBy: orUndef(r.created_by), createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

const TENANT_SHAPES = {
  summary: (t) => ({ _id: t.id, fullName: t.full_name, email: t.email }),
  contact: (t) => ({ _id: t.id, fullName: t.full_name, phone: t.phone, email: t.email }),
  full: presentTenant,
};

/**
 * Lease rows -> API objects. Looks up tenants (own schema) and units/properties (via accessClient)
 * in a few batch queries. tenantShape: 'none' keeps just the tenant id, or 'summary' | 'contact' | 'full'.
 */
async function enrichLeases(rows, tenantShape = 'none') {
  if (!rows.length) return [];
  const [history, tenantRows, units, props] = await Promise.all([
    leaseRepo.historyFor(rows.map((r) => r.id)),
    tenantShape === 'none' ? [] : tenantRepo.findByIds(unique(rows.map((r) => r.tenant_id))),
    access.getUnitsByIds(rows.map((r) => r.unit_id)),
    access.getPropertiesByIds(rows.map((r) => r.property_id)),
  ]);
  const tenants = new Map(tenantRows.map((t) => [t.id, t]));
  return rows.map((r) => {
    const u = units.get(r.unit_id);
    const p = props.get(r.property_id);
    const t = tenants.get(r.tenant_id);
    return presentLease(r, history.filter((h) => h.lease_id === r.id), {
      tenant: tenantShape === 'none' ? r.tenant_id : (t ? TENANT_SHAPES[tenantShape](t) : null),
      unit: u ? { _id: u.id, unitNumber: u.unitNumber } : null,
      property: p ? { _id: p.id, name: p.name } : null,
    });
  });
}

function presentNotification(n) {
  return {
    _id: n.id, id: n.id, user: n.user_id, type: n.type, message: n.message, read: n.read,
    dedupeKey: orUndef(n.dedupe_key), meta: orUndef(n.meta), createdAt: n.created_at, updatedAt: n.updated_at,
  };
}

module.exports = { presentTenant, presentLease, presentNotification, enrichLeases };
