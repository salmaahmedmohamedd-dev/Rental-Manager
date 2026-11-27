const { sendJob } = require('../lib/queue');
const dates = require('../lib/dates');
const { isMonth, isUuid, oneOf } = require('../lib/validate');
const { validationError, notFound } = require('../lib/errors');
const { getScope, assertCanSee } = require('../lib/access');
const rentCharges = require('../models/rentCharges');
const paymentsModel = require('../models/payments');

const CHARGE_STATUSES = ['Pending', 'Partially Paid', 'Paid', 'Overdue'];

async function list(req, res, next) {
  try {
    const { month, propertyId, status, leaseId } = req.query;
    const details = {};
    if (month !== undefined && !isMonth(month)) details.month = 'Use the format YYYY-MM.';
    if (propertyId !== undefined && !isUuid(propertyId)) details.propertyId = 'Not a valid id.';
    if (status !== undefined && !oneOf(status, CHARGE_STATUSES)) details.status = `Use one of: ${CHARGE_STATUSES.join(', ')}.`;
    if (leaseId !== undefined && !isUuid(leaseId)) details.leaseId = 'Not a valid id.';
    if (Object.keys(details).length) throw validationError(details);

    const scope = await getScope(req.user);
    res.status(200).json(await rentCharges.listCharges(scope, { month, propertyId, status, leaseId }));
  } catch (error) {
    next(error);
  }
}

async function getOne(req, res, next) {
  try {
    if (!isUuid(req.params.id)) throw validationError({ id: 'Not a valid id.' });
    const charge = await rentCharges.getCharge(req.params.id);
    if (!charge) throw notFound('RENT_CHARGE_NOT_FOUND', 'This rent charge does not exist.');
    assertCanSee(await getScope(req.user), charge);

    const payments = await paymentsModel.listPaymentsForCharge(charge.id);
    const { propertyId, tenantId, tenantUserId, ...publicCharge } = charge;
    res.status(200).json({ ...publicCharge, payments });
  } catch (error) {
    next(error);
  }
}

function sendJobResult(res, outcome) {
  if (outcome.queued) return res.status(202).json({ queued: true });
  return res.status(200).json({ queued: false, ...outcome.result });
}

async function generate(req, res, next) {
  try {
    const { month } = req.body || {};
    const thisMonth = dates.currentMonth();
    const nextMonth = dates.addDays(dates.monthToPeriod(thisMonth), 32).slice(0, 7);
    if (month !== undefined && !isMonth(month)) throw validationError({ month: 'Use the format YYYY-MM.' });
    if (month !== undefined && month !== thisMonth && month !== nextMonth) {
      throw validationError({ month: 'Rent can only be generated for this month or next month.' });
    }
    const scope = await getScope(req.user);
    const message = { type: 'GenerateRent', month: month || thisMonth, propertyIds: scope.propertyIds };
    sendJobResult(res, await sendJob('rent', message));
  } catch (error) {
    next(error);
  }
}

async function markOverdue(req, res, next) {
  try {
    sendJobResult(res, await sendJob('rent', { type: 'MarkOverdue' }));
  } catch (error) {
    next(error);
  }
}

module.exports = { list, getOne, generate, markOverdue };
