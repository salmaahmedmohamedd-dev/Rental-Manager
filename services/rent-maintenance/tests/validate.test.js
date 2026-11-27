const { isUuid, isMonth, isDate, parseMoney, oneOf, textLength } = require('../lib/validate');

describe('parseMoney', () => {
  test('accepts whole and two-decimal amounts as numbers or strings', () => {
    expect(parseMoney('5000')).toBe(5000);
    expect(parseMoney(5000.5)).toBe(5000.5);
    expect(parseMoney('12.34')).toBe(12.34);
  });

  test('rejects the ways people mistype money', () => {
    for (const bad of ['5,000', '12.345', 0, -5, 'abc', '', null, undefined, '1e3', '0.00', 100000000]) {
      expect(parseMoney(bad)).toBeNull();
    }
  });
});

describe('dates and months', () => {
  test('isDate only accepts real calendar dates in YYYY-MM-DD', () => {
    expect(isDate('2026-02-28')).toBe(true);
    expect(isDate('2028-02-29')).toBe(true);
    expect(isDate('2026-02-30')).toBe(false);
    expect(isDate('26-1-1')).toBe(false);
    expect(isDate(20260101)).toBe(false);
  });

  test('isMonth accepts YYYY-MM with a real month', () => {
    expect(isMonth('2026-12')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);
    expect(isMonth('2026-1')).toBe(false);
  });
});

describe('other checks', () => {
  test('isUuid', () => {
    expect(isUuid('a0000000-0000-4000-8000-000000000001')).toBe(true);
    expect(isUuid('x')).toBe(false);
    expect(isUuid(undefined)).toBe(false);
  });

  test('oneOf and textLength', () => {
    expect(oneOf('Cash', ['Cash', 'Cheque'])).toBe(true);
    expect(oneOf('Card', ['Cash', 'Cheque'])).toBe(false);
    expect(textLength('  hello  ', 3, 5)).toBe(true);
    expect(textLength('hi', 3, 5)).toBe(false);
    expect(textLength(42, 1, 5)).toBe(false);
  });
});
