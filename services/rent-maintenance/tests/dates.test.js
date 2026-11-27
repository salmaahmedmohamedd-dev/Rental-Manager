const dates = require('../lib/dates');

test('today and currentMonth have the right shape', () => {
  expect(dates.today()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  expect(dates.currentMonth()).toBe(dates.today().slice(0, 7));
});

test('month and period convert both ways', () => {
  expect(dates.monthToPeriod('2026-02')).toBe('2026-02-01');
  expect(dates.periodToMonth('2026-12-01')).toBe('2026-12');
});

test('addDays crosses month ends', () => {
  expect(dates.addDays('2026-02-27', 2)).toBe('2026-03-01');
  expect(dates.addDays('2026-03-01', -1)).toBe('2026-02-28');
});
