const crypto = require('crypto');
const storage = require('../lib/storage');
const events = require('../lib/events');
const { oneOf, isUuid, isDate, textLength, parseMoney } = require('../lib/validate');
const { AppError, validationError, notFound, forbidden } = require('../lib/errors');
const { getScope, assertCanSee, assertPropertyAccess } = require('../lib/access');
const maintenance = require('../models/maintenance');
const settings = require('../lib/settings');
const cache = require('../lib/cache');

const PHOTO_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const CATEGORIES = ['Plumbing', 'Electrical', 'Appliance', 'Structural', 'Pest', 'Other'];
const PRIORITIES = ['Low', 'Medium', 'High', 'Urgent'];
const STATUSES = ['Open', 'In Progress', 'Resolved', 'Closed'];
const PHOTO_KEY = /^maintenance\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

function publicRequest(request) {
  const { photoKey, propertyId, tenantId, tenantUserId, ...rest } = request;
  return rest;
}

function maintenanceEvent(request, fromStatus) {
  return {
    requestId: request.id,
    unitId: request.unit.id,
    propertyId: request.propertyId,
    tenantUserId: request.tenantUserId,
    fromStatus,
    toStatus: request.status,
    priority: request.priority,
    category: request.category
  };
}

async function photoUrl(req, res, next) {
  try {
    const { contentType, size } = req.body || {};
    const details = {};
    if (!oneOf(contentType, Object.keys(PHOTO_TYPES))) details.contentType = 'Photos must be JPEG, PNG or WebP.';
    if (!Number.isInteger(size) || size <= 0) details.size = 'The file size is missing.';
    else if (size > settings.get('maxPhotoMb') * 1024 * 1024) details.size = `Photos can be at most ${settings.get('maxPhotoMb')} MB.`;
    if (Object.keys(details).length) throw validationError(details);

    const key = `maintenance/${crypto.randomUUID()}.${PHOTO_TYPES[contentType]}`;
    const uploadUrl = await storage.createUploadUrl({ kind: 'photos', key, contentType, size });
    res.status(200).json({ uploadUrl, key });
  } catch (error) {
    next(error);
  }
}

async function create(req, res, next) {
  try {
    const { unitId, category, description, priority, photoKey } = req.body || {};
    const details = {};
    if (!isUuid(unitId)) details.unitId = 'Choose a unit.';
    if (!oneOf(category, CATEGORIES)) details.category = `Use one of: ${CATEGORIES.join(', ')}.`;
    if (!oneOf(priority, PRIORITIES)) details.priority = `Use one of: ${PRIORITIES.join(', ')}.`;
    if (!textLength(description, 10, 1000)) details.description = 'Describe the problem in 10 to 1000 characters.';
    if (photoKey !== undefined && photoKey !== null && (typeof photoKey !== 'string' || !PHOTO_KEY.test(photoKey))) {
      details.photoKey = 'This photo was not uploaded through the app.';
    }
    if (Object.keys(details).length) throw validationError(details);

    const unit = await maintenance.getUnitWithLease(unitId);
    if (!unit) throw notFound('UNIT_NOT_FOUND', 'This unit does not exist.');
    const scope = await getScope(req.user);
    if (scope.role === 'tenant') {
      if (!scope.tenantId || unit.leaseTenantId !== scope.tenantId) throw forbidden('You can only report problems in the unit you rent.');
    } else {
      assertPropertyAccess(scope, unit.propertyId);
    }
    if (photoKey && !(await storage.objectExists({ kind: 'photos', key: photoKey }))) {
      throw validationError({ photoKey: 'The photo upload did not finish. Please upload it again.' });
    }

    const request = await maintenance.createRequest({
      unitId,
      tenantId: unit.leaseTenantId,
      requestedBy: req.user.id,
      category,
      description: description.trim(),
      priority,
      photoKey
    });
    await cache.clear();
    await events.publish('MaintenanceUpdated', maintenanceEvent(request, null));
    res.status(201).json(publicRequest(request));
  } catch (error) {
    next(error);
  }
}

async function list(req, res, next) {
  try {
    const { propertyId, unitId, status, priority, from, to, includeClosed } = req.query;
    const details = {};
    if (propertyId !== undefined && !isUuid(propertyId)) details.propertyId = 'Not a valid id.';
    if (unitId !== undefined && !isUuid(unitId)) details.unitId = 'Not a valid id.';
    if (status !== undefined && !oneOf(status, STATUSES)) details.status = `Use one of: ${STATUSES.join(', ')}.`;
    if (priority !== undefined && !oneOf(priority, PRIORITIES)) details.priority = `Use one of: ${PRIORITIES.join(', ')}.`;
    if (from !== undefined && !isDate(from)) details.from = 'Use the format YYYY-MM-DD.';
    if (to !== undefined && !isDate(to)) details.to = 'Use the format YYYY-MM-DD.';
    if (includeClosed !== undefined && !oneOf(includeClosed, ['true', 'false'])) details.includeClosed = 'Use true or false.';
    if (Object.keys(details).length) throw validationError(details);

    const scope = await getScope(req.user);
    const requests = await maintenance.listRequests(scope, {
      propertyId, unitId, status, priority, from, to, includeClosed: includeClosed === 'true'
    });
    res.status(200).json(requests);
  } catch (error) {
    next(error);
  }
}

async function detail(request) {
  const photoLink = request.photoKey
    ? await storage.createDownloadUrl({ kind: 'photos', key: request.photoKey })
    : null;
  return { ...publicRequest(request), photoUrl: photoLink, history: await maintenance.getHistory(request.id) };
}

async function loadVisibleRequest(req) {
  if (!isUuid(req.params.id)) throw validationError({ id: 'Not a valid id.' });
  const request = await maintenance.getRequest(req.params.id);
  if (!request) throw notFound('MAINTENANCE_NOT_FOUND', 'This maintenance request does not exist.');
  assertCanSee(await getScope(req.user), request);
  return request;
}

async function getOne(req, res, next) {
  try {
    res.status(200).json(await detail(await loadVisibleRequest(req)));
  } catch (error) {
    next(error);
  }
}

function checkStatusFields(body, required) {
  const { contractorName, contractorPhone, cost, note } = body;
  const details = {};
  const given = (value) => value !== undefined && value !== null && value !== '';
  if (required.includes('contractorName') || given(contractorName)) {
    if (!textLength(contractorName, 2, 100)) details.contractorName = 'Enter the contractor name (2 to 100 characters).';
  }
  if (given(contractorPhone) && !textLength(contractorPhone, 1, 30)) details.contractorPhone = 'The phone can be at most 30 characters.';
  if (required.includes('cost') || given(cost)) {
    if (!(cost === 0 || cost === '0' || parseMoney(cost) !== null)) details.cost = 'Enter the cost, 0 or more, with at most 2 decimals.';
  }
  if (required.includes('note') || given(note)) {
    if (!textLength(note, 3, 500)) details.note = 'Give a short reason (3 to 500 characters).';
  }
  if (Object.keys(details).length) throw validationError(details);
}

async function changeStatus(req, res, next) {
  try {
    const body = req.body || {};
    if (!oneOf(body.status, STATUSES)) throw validationError({ status: `Use one of: ${STATUSES.join(', ')}.` });
    const request = await loadVisibleRequest(req);

    const from = request.status;
    const allowedNext = maintenance.TRANSITIONS[from];
    if (!(body.status in allowedNext)) {
      throw new AppError(409, 'INVALID_STATUS_TRANSITION', `A request that is ${from} cannot move to ${body.status}.`,
        { from, to: body.status, allowed: Object.keys(allowedNext) });
    }
    checkStatusFields(body, allowedNext[body.status]);

    const updated = await maintenance.changeStatus(request.id, from, {
      status: body.status,
      contractorName: body.contractorName ? body.contractorName.trim() : null,
      contractorPhone: body.contractorPhone ? String(body.contractorPhone).trim() : null,
      cost: body.cost === undefined || body.cost === null || body.cost === '' ? null : String(body.cost),
      note: body.note ? body.note.trim() : null
    }, req.user.id);
    if (!updated) {
      throw new AppError(409, 'INVALID_STATUS_TRANSITION', 'Someone else changed this request just now. Reload and try again.',
        { from, to: body.status, allowed: [] });
    }
    await cache.clear();
    await events.publish('MaintenanceUpdated', maintenanceEvent(updated, from));
    res.status(200).json(await detail(updated));
  } catch (error) {
    next(error);
  }
}

module.exports = { photoUrl, create, list, getOne, changeStatus };
