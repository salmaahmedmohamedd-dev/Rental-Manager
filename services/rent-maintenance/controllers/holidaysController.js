const dates = require('../lib/dates');
const holidays = require('../lib/holidays');
const { validationError } = require('../lib/errors');

async function list(req, res, next) {
  try {
    const raw = req.query.year === undefined ? dates.today().slice(0, 4) : req.query.year;
    const year = Number(raw);
    if (!/^\d{4}$/.test(String(raw)) || year < 2000 || year > 2100) throw validationError({ year: 'Use a year from 2000 to 2100.' });
    const result = await holidays.getHolidays(year);
    res.status(200).json({
      country: holidays.country(),
      year,
      source: result.source,
      holidays: [...result.holidays].map(([date, name]) => ({ date, name }))
    });
  } catch (error) {
    next(error);
  }
}

module.exports = { list };
