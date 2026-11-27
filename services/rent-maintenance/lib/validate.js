const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONEY = /^\d+(\.\d{1,2})?$/;
const MAX_MONEY = 99999999.99;

function isUuid(value) {
  return typeof value === 'string' && UUID.test(value);
}

function isMonth(value) {
  return typeof value === 'string' && MONTH.test(value);
}

function isDate(value) {
  if (typeof value !== 'string' || !DATE.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

function parseMoney(value) {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  const text = String(value).trim();
  if (!MONEY.test(text)) return null;
  const amount = Number(text);
  if (amount <= 0 || amount > MAX_MONEY) return null;
  return amount;
}

function oneOf(value, list) {
  return list.includes(value);
}

function textLength(value, min, max) {
  if (typeof value !== 'string') return false;
  const length = value.trim().length;
  return length >= min && length <= max;
}

module.exports = { isUuid, isMonth, isDate, parseMoney, oneOf, textLength };
