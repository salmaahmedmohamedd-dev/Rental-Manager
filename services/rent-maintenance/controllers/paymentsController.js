const dates = require('../lib/dates');
const cache = require('../lib/cache');
const events = require('../lib/events');
const { isUuid, isDate, parseMoney, oneOf } = require('../lib/validate');
const { AppError, validationError, notFound } = require('../lib/errors');
const { getScope, assertCanSee } = require('../lib/access');
const rentCharges = require('../models/rentCharges');
const payments = require('../models/payments');

const METHODS = ['Cash', 'Transfer', 'Cheque'];
const EARLIEST_PAYMENT = '2000-01-01';

function checkPaymentInput(body) {
  const { rentChargeId, amount, paidOn, method, reference } = body;
  const details = {};
  if (!isUuid(rentChargeId)) details.rentChargeId = 'Choose a rent charge.';
  if (parseMoney(amount) === null) details.amount = 'Enter an amount above 0 with at most 2 decimals, e.g. 2500 or 2500.50.';
  if (!isDate(paidOn)) details.paidOn = 'Enter the payment date as YYYY-MM-DD.';
  else if (paidOn > dates.today()) details.paidOn = 'The payment date cannot be in the future.';
  else if (paidOn < EARLIEST_PAYMENT) details.paidOn = 'The payment date is too far in the past.';
  if (!oneOf(method, METHODS)) details.method = `Use one of: ${METHODS.join(', ')}.`;
  if (reference !== undefined && reference !== null && (typeof reference !== 'string' || reference.length > 100)) {
    details.reference = 'The reference can be at most 100 characters.';
  }
  if (Object.keys(details).length) throw validationError(details);
}

async function create(req, res, next) {
  try {
    const body = req.body || {};
    checkPaymentInput(body);
    const charge = await rentCharges.getCharge(body.rentChargeId);
    if (!charge) throw notFound('RENT_CHARGE_NOT_FOUND', 'This rent charge does not exist.');
    assertCanSee(await getScope(req.user), charge);

    const amount = parseMoney(body.amount);
    const reference = body.reference ? body.reference.trim() || null : null;
    const paymentId = await payments.recordPayment({
      rentChargeId: charge.id,
      amount: amount.toFixed(2),
      paidOn: body.paidOn,
      method: body.method,
      reference,
      recordedBy: req.user.id
    }, dates.today());

    if (!paymentId) {
      const latest = await rentCharges.getCharge(charge.id);
      if (latest.outstanding === 0) throw new AppError(409, 'CHARGE_ALREADY_PAID', 'This rent is already fully paid.');
      throw new AppError(409, 'AMOUNT_EXCEEDS_OUTSTANDING',
        `The amount is more than the ${latest.outstanding} still outstanding.`, { outstanding: latest.outstanding });
    }

    const payment = await payments.getPayment(paymentId);
    const updated = await rentCharges.getCharge(charge.id);
    await cache.clear();
    await events.publish('PaymentRecorded', {
      paymentId,
      rentChargeId: charge.id,
      leaseId: updated.leaseId,
      tenantId: updated.tenantId,
      tenantUserId: updated.tenantUserId,
      unitId: updated.unit.id,
      propertyId: updated.propertyId,
      amount,
      method: payment.method,
      paidOn: payment.paidOn,
      chargeStatus: updated.status,
      outstanding: updated.outstanding
    });

    const { propertyId, tenantId, tenantUserId, ...publicCharge } = updated;
    res.status(201).json({ payment, charge: publicCharge });
  } catch (error) {
    next(error);
  }
}

async function list(req, res, next) {
  try {
    const { leaseId, tenantId, from, to } = req.query;
    const details = {};
    if (leaseId !== undefined && !isUuid(leaseId)) details.leaseId = 'Not a valid id.';
    if (tenantId !== undefined && !isUuid(tenantId)) details.tenantId = 'Not a valid id.';
    if (from !== undefined && !isDate(from)) details.from = 'Use the format YYYY-MM-DD.';
    if (to !== undefined && !isDate(to)) details.to = 'Use the format YYYY-MM-DD.';
    if (Object.keys(details).length) throw validationError(details);

    const scope = await getScope(req.user);
    res.status(200).json(await payments.listPayments(scope, { leaseId, tenantId, from, to }));
  } catch (error) {
    next(error);
  }
}

async function remove(req, res, next) {
  try {
    if (!isUuid(req.params.id)) throw validationError({ id: 'Not a valid id.' });
    const payment = await payments.getPayment(req.params.id);
    if (!payment) throw notFound('PAYMENT_NOT_FOUND', 'This payment does not exist (maybe it was already undone).');
    const charge = await rentCharges.getCharge(payment.rentChargeId);
    assertCanSee(await getScope(req.user), charge);

    const chargeId = await payments.voidPayment(payment.id, dates.today());
    await cache.clear();
    if (!chargeId) throw notFound('PAYMENT_NOT_FOUND', 'This payment was already undone.');
    const { propertyId, tenantId, tenantUserId, ...updated } = await rentCharges.getCharge(chargeId);
    res.status(200).json({ charge: updated });
  } catch (error) {
    next(error);
  }
}

module.exports = { create, list, remove };
