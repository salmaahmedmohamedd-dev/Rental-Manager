const dates = require('../lib/dates');
const { validationError } = require('../lib/errors');
const rentCharges = require('../models/rentCharges');

async function overdueCharges(req, res, next) {
  try {
    if (req.query.status !== 'Overdue') throw validationError({ status: 'Only status=Overdue is supported.' });
    res.status(200).json(await rentCharges.listOverdue(dates.today()));
  } catch (error) {
    next(error);
  }
}

module.exports = { overdueCharges };
