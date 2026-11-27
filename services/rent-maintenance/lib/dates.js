function timeZone() {
  return process.env.APP_TIMEZONE || 'Africa/Cairo';
}

function today() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: timeZone(), year: 'numeric', month: '2-digit', day: '2-digit'
  }).format(new Date());
}

function currentMonth() {
  return module.exports.today().slice(0, 7);
}

function monthToPeriod(month) {
  return `${month}-01`;
}

function periodToMonth(period) {
  return period.slice(0, 7);
}

function addDays(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  const result = new Date(Date.UTC(y, m - 1, d + days));
  return result.toISOString().slice(0, 10);
}

module.exports = { today, currentMonth, monthToPeriod, periodToMonth, addDays, timeZone };
