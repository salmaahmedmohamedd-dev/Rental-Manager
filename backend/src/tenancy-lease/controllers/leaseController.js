const leaseRepo = require('../repositories/leaseRepo');
const tenantRepo = require('../repositories/tenantRepo');
const access = require('../../shared/accessClient');
const { accessiblePropertyIds, canAccessProperty } = require('../../shared/auth');
const { isUuid } = require('../../shared/ids');
const { enrichLeases } = require('../presenters');
const { uploadLeaseDocument, getDownloadUrl, deleteLeaseDocument } = require('../services/documentStorage');
const { notify } = require('../services/notificationService');

const UNIQUE_VIOLATION = '23505';

// POST /api/leases
exports.createLease = async (req, res) => {
  const { tenantId, unitId, startDate, endDate, monthlyRent, dueDay, deposit = 0 } = req.body;
  const errors = [];
  if (!isUuid(tenantId)) errors.push('tenantId is required');
  if (!isUuid(unitId)) errors.push('unitId is required');
  const start = new Date(startDate), end = new Date(endDate);
  if (!startDate || isNaN(start)) errors.push('startDate is required');
  if (!endDate || isNaN(end)) errors.push('endDate is required');
  if (!errors.length && end <= start) errors.push('endDate must be after startDate');
  if (!(Number(monthlyRent) > 0)) errors.push('monthlyRent must be a positive number');
  if (!(Number.isInteger(Number(dueDay)) && dueDay >= 1 && dueDay <= 28)) errors.push('dueDay must be an integer between 1 and 28');
  if (Number(deposit) < 0 || isNaN(Number(deposit))) errors.push('deposit cannot be negative');
  if (errors.length) return res.status(400).json({ message: 'Validation failed', errors });

  const unit = await access.getUnit(unitId);
  if (!unit) return res.status(404).json({ message: 'Unit not found' });
  if (!(await canAccessProperty(req.user, unit.propertyId))) return res.status(403).json({ message: 'You do not have access to this property' });
  const tenant = await tenantRepo.findById(tenantId);
  if (!tenant) return res.status(404).json({ message: 'Tenant not found' });

  if (unit.status !== 'Vacant') return res.status(409).json({ message: `Unit is not vacant (status: ${unit.status})` });

  // Claim the unit first with one atomic "Vacant -> Occupied" update, so two people clicking at the
  // same moment cannot both pass the check above and both create a lease.
  if (!(await access.claimUnit(unit.id))) return res.status(409).json({ message: 'Unit is not vacant' });

  let lease;
  try {
    lease = await leaseRepo.create({
      tenantId: tenant.id, unitId: unit.id, propertyId: unit.propertyId,
      startDate: start, endDate: end, monthlyRent: Number(monthlyRent), dueDay: Number(dueDay), deposit: Number(deposit),
      createdBy: req.user.id,
    });
  } catch (err) {
    // The unique index says this unit already has an active lease: the unit really is occupied, keep it so.
    if (err.code === UNIQUE_VIOLATION) return res.status(409).json({ message: 'An active lease already exists for this unit' });
    await access.releaseUnit(unit.id); // anything else: give the unit back, then report the error
    throw err;
  }
  if (tenant.user_id) notify({ userId: tenant.user_id, type: 'general', message: `Your lease for unit ${unit.unitNumber} has been created.` }).catch(() => {});
  res.status(201).json((await enrichLeases([lease]))[0]);
};

// GET /api/leases  (optional ?status=)
exports.listLeases = async (req, res) => {
  const propertyIds = await accessiblePropertyIds(req.user);
  const rows = await leaseRepo.list({ propertyIds, status: req.query.status });
  res.json(await enrichLeases(rows, 'summary'));
};

// GET /api/leases/expiring?days=30|60
exports.expiringLeases = async (req, res) => {
  const days = Number(req.query.days || 30);
  if (![30, 60].includes(days)) return res.status(400).json({ message: 'days must be 30 or 60' });
  const propertyIds = await accessiblePropertyIds(req.user);
  const now = new Date();
  const rows = await leaseRepo.expiring({ propertyIds, from: now, to: new Date(now.getTime() + days * 86400000) });
  res.json(await enrichLeases(rows, 'contact'));
};

async function loadLease(req, res) {
  if (!isUuid(req.params.id)) { res.status(404).json({ message: 'Lease not found' }); return null; }
  const lease = await leaseRepo.findById(req.params.id);
  if (!lease) { res.status(404).json({ message: 'Lease not found' }); return null; }
  if (!(await canAccessProperty(req.user, lease.property_id))) { res.status(403).json({ message: 'You do not have access to this lease' }); return null; }
  return lease;
}

// GET /api/leases/:id
exports.getLease = async (req, res) => {
  const lease = await loadLease(req, res);
  if (!lease) return;
  res.json((await enrichLeases([lease], 'full'))[0]);
};

// PATCH /api/leases/:id   body: { action: 'renew'|'terminate', reason, newEndDate?, monthlyRent? }
exports.updateLease = async (req, res) => {
  const { action, reason, newEndDate, monthlyRent } = req.body;
  if (!['renew', 'terminate'].includes(action)) return res.status(400).json({ message: "action must be 'renew' or 'terminate'" });
  if (!reason || !String(reason).trim()) return res.status(400).json({ message: 'reason is required' });

  const lease = await loadLease(req, res);
  if (!lease) return;
  if (lease.status !== 'Active') return res.status(409).json({ message: `Lease is already ${lease.status}` });

  let result;
  if (action === 'renew') {
    const end = new Date(newEndDate);
    if (!newEndDate || isNaN(end) || end <= lease.end_date) return res.status(400).json({ message: 'newEndDate must be after the current end date' });
    if (monthlyRent !== undefined && !(Number(monthlyRent) > 0)) return res.status(400).json({ message: 'monthlyRent must be a positive number' });
    result = await leaseRepo.renew(lease.id, {
      newEndDate: end, monthlyRent: monthlyRent !== undefined ? Number(monthlyRent) : undefined, reason: String(reason).trim(), by: req.user.id });
  } else {
    result = await leaseRepo.terminate(lease.id, { reason: String(reason).trim(), by: req.user.id });
    if (result.lease) await access.releaseUnit(lease.unit_id);
  }
  // someone else changed the lease between our check and the locked update
  if (result.error === 'not_active') return res.status(409).json({ message: `Lease is already ${result.status}` });
  if (result.error === 'bad_end_date') return res.status(400).json({ message: 'newEndDate must be after the current end date' });
  if (result.error) return res.status(404).json({ message: 'Lease not found' });
  res.json((await enrichLeases([result.lease]))[0]);
};

// POST /api/leases/:id/document  (multipart "document") -> Cloudinary (moves to S3 in a later step)
exports.uploadDocument = async (req, res) => {
  const lease = await loadLease(req, res);
  if (!lease) return;
  if (!req.file) return res.status(400).json({ message: 'A document file is required' });
  if (req.file.mimetype !== 'application/pdf') return res.status(400).json({ message: 'Only PDF files are allowed' });
  try {
    const result = await uploadLeaseDocument(req.file.buffer, lease.id, req.file.mimetype);
    const updated = await leaseRepo.setDocument(lease.id, { url: result.url, key: result.key });
    res.json((await enrichLeases([updated]))[0]);
  } catch (err) {
    // The rest of the system keeps working if the document store is down (per proposal section 5)
    res.status(503).json({ message: 'Document storage is unavailable right now. The lease is unchanged; try again later.' });
  }
};

// GET /api/leases/:id/document: a temporary link to download the lease PDF
exports.getDocument = async (req, res) => {
  const lease = await loadLease(req, res);
  if (!lease) return;
  if (!lease.document_key) return res.status(404).json({ message: 'This lease has no document' });
  try {
    res.json({ url: await getDownloadUrl(lease.document_key), expiresInSeconds: 300 });
  } catch (err) {
    res.status(503).json({ message: 'Document storage is unavailable right now.' });
  }
};

// DELETE /api/leases/:id/document: remove the PDF from S3 and clear it on the lease
exports.deleteDocument = async (req, res) => {
  const lease = await loadLease(req, res);
  if (!lease) return;
  if (!lease.document_key) return res.status(404).json({ message: 'This lease has no document' });
  try {
    await deleteLeaseDocument(lease.document_key);
  } catch (err) {
    return res.status(503).json({ message: 'Document storage is unavailable right now. The lease is unchanged; try again later.' });
  }
  await leaseRepo.clearDocument(lease.id);
  res.status(204).end();
};

// DELETE /api/leases/:id  (only a lease that is not Active)
exports.deleteLease = async (req, res) => {
  const lease = await loadLease(req, res);
  if (!lease) return;
  if (lease.status === 'Active') return res.status(409).json({ message: 'Lease is Active; terminate it before deleting' });
  let result;
  try {
    result = await leaseRepo.remove(lease.id);
  } catch (err) {
    if (err.code === '23503') return res.status(409).json({ message: 'Lease is still referenced and cannot be deleted' });
    throw err;
  }
  if (result.error === 'not_found') return res.status(404).json({ message: 'Lease not found' });
  if (result.error === 'active') return res.status(409).json({ message: 'Lease is Active; terminate it before deleting' });
  if (lease.document_key) {
    try { await deleteLeaseDocument(lease.document_key); } catch (err) { /* the lease is gone; a leftover file is harmless */ }
  }
  res.status(204).end();
};
