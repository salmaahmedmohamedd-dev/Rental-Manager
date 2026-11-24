const tenantRepo = require('../repositories/tenantRepo');
const leaseRepo = require('../repositories/leaseRepo');
const access = require('../../shared/accessClient');
const { accessiblePropertyIds } = require('../../shared/auth');
const { isUuid } = require('../../shared/ids');
const { presentTenant, enrichLeases } = require('../presenters');

const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s || '');
const filled = (v) => typeof v === 'string' && v.trim() !== '';

function validateTenant(b, partial = false) {
  const errors = [];
  const need = (cond, msg) => { if (!cond) errors.push(msg); };
  if (!partial || b.fullName !== undefined) need(filled(b.fullName), 'fullName is required');
  if (!partial || b.phone !== undefined) need(filled(b.phone), 'phone is required');
  if (!partial || b.email !== undefined) need(isEmail(b.email), 'a valid email is required');
  if (!partial || b.emergencyContact !== undefined) {
    need(b.emergencyContact && filled(b.emergencyContact.name) && filled(b.emergencyContact.phone), 'emergencyContact name and phone are required');
  }
  if (b.userId !== undefined && b.userId !== null) need(isUuid(b.userId), 'userId must be a valid id');
  return errors;
}

const UNIQUE_VIOLATION = '23505';

// POST /api/tenants
exports.createTenant = async (req, res) => {
  const errors = validateTenant(req.body);
  if (errors.length) return res.status(400).json({ message: 'Validation failed', errors });
  const { fullName, phone, email, emergencyContact, userId } = req.body;
  try {
    const tenant = await tenantRepo.create({ fullName, phone, email, emergencyContact, userId, createdBy: req.user.id });
    res.status(201).json(presentTenant(tenant));
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION) return res.status(409).json({ message: 'A tenant with this email already exists' });
    throw err;
  }
};

// GET /api/tenants?search=&property=&unit=&leaseStatus=
exports.searchTenants = async (req, res) => {
  const { search, property, unit, leaseStatus } = req.query;
  if (property && !isUuid(property)) return res.status(400).json({ message: 'property must be a valid id' });
  const propertyIds = await accessiblePropertyIds(req.user);
  const unitIds = unit ? await access.unitIdsByNumber(unit) : undefined;
  const tenants = unit && !unitIds.length
    ? []
    : await tenantRepo.search({ userId: req.user.id, propertyIds, search, property, unitIds, leaseStatus });

  // attach the current active lease summary for the list view
  const active = await enrichLeases(await leaseRepo.activeByTenantIds(tenants.map((t) => t.id)));
  const byTenant = Object.fromEntries(active.map((l) => [String(l.tenant), l]));
  res.json(tenants.map((t) => ({ ...presentTenant(t), activeLease: byTenant[t.id] || null })));
};

async function loadVisibleTenant(req, res) {
  if (!isUuid(req.params.id)) { res.status(404).json({ message: 'Tenant not found' }); return null; }
  const tenant = await tenantRepo.findById(req.params.id);
  if (!tenant) { res.status(404).json({ message: 'Tenant not found' }); return null; }
  const propertyIds = await accessiblePropertyIds(req.user);
  if (!(await tenantRepo.isVisible(tenant.id, req.user.id, propertyIds))) {
    res.status(403).json({ message: 'You do not have access to this tenant' });
    return null;
  }
  return tenant;
}

// GET /api/tenants/:id  (with active + historical leases)
exports.getTenant = async (req, res) => {
  const tenant = await loadVisibleTenant(req, res);
  if (!tenant) return;
  const propertyIds = new Set((await accessiblePropertyIds(req.user)).map(String));
  const rows = (await leaseRepo.byTenant(tenant.id)).filter((l) => propertyIds.has(l.property_id));
  const leases = await enrichLeases(rows);
  res.json({
    ...presentTenant(tenant),
    activeLeases: leases.filter((l) => l.status === 'Active'),
    leaseHistory: leases.filter((l) => l.status !== 'Active'),
  });
};

// PUT /api/tenants/:id
exports.updateTenant = async (req, res) => {
  const errors = validateTenant(req.body, true);
  if (errors.length) return res.status(400).json({ message: 'Validation failed', errors });
  const tenant = await loadVisibleTenant(req, res);
  if (!tenant) return;
  const patch = {};
  ['fullName', 'phone', 'email', 'emergencyContact'].forEach((k) => { if (req.body[k] !== undefined) patch[k] = req.body[k]; });
  try {
    res.json(presentTenant(await tenantRepo.update(tenant.id, patch)));
  } catch (err) {
    if (err.code === UNIQUE_VIOLATION) return res.status(409).json({ message: 'A tenant with this email already exists' });
    throw err;
  }
};

// DELETE /api/tenants/:id  (only a tenant with no leases can be deleted)
exports.deleteTenant = async (req, res) => {
  const tenant = await loadVisibleTenant(req, res);
  if (!tenant) return;
  const leases = await leaseRepo.byTenant(tenant.id);
  if (leases.length) return res.status(409).json({ message: 'Tenant has leases and cannot be deleted' });
  try {
    await tenantRepo.remove(tenant.id);
  } catch (err) {
    if (err.code === '23503') return res.status(409).json({ message: 'Tenant is still referenced and cannot be deleted' });
    throw err;
  }
  res.status(204).end();
};
