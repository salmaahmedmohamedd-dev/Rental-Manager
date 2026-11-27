const redis = require('./redis');
const log = require('./log');
const { withTimeout } = require('./timeout');
const { addDays } = require('./dates');

const DEFAULT_API = 'https://date.nager.at/api/v3';
const TIMEOUT_MS = 2500;
const MEMORY_MS = 24 * 3600 * 1000;
const REDIS_SECONDS = 7 * 24 * 3600;
const FRIDAY = 5;

const memory = new Map();

function country() {
  return (process.env.HOLIDAY_COUNTRY || 'EG').toUpperCase();
}

function enabled() {
  return process.env.HOLIDAYS_API !== 'off';
}

function apiUrl(year) {
  const base = (process.env.HOLIDAYS_API_URL || DEFAULT_API).replace(/\/+$/, '');
  return `${base}/PublicHolidays/${year}/${country()}`;
}

function toMap(list) {
  return new Map(list.map((h) => [h.date, h.name]));
}

async function fetchList(year) {
  const res = await withTimeout(fetch(apiUrl(year), { headers: { Accept: 'application/json' } }), TIMEOUT_MS, 'Holidays API');
  if (!res.ok) throw new Error(`Holidays API answered ${res.status}`);
  const body = await res.json();
  if (!Array.isArray(body)) throw new Error('Holidays API did not send a list');
  return body
    .filter((h) => h && /^\d{4}-\d{2}-\d{2}$/.test(h.date) && typeof h.name === 'string')
    .map((h) => ({ date: h.date, name: h.name }));
}

async function getHolidays(year) {
  if (!enabled()) return { source: 'off', holidays: new Map() };
  const key = `rm:holidays:${country()}:${year}`;
  const saved = memory.get(key);
  if (saved && Date.now() - saved.at < MEMORY_MS) return { source: 'cache', holidays: toMap(saved.list) };

  const shared = await redis.run((client) => client.get(key));
  if (shared) {
    const list = JSON.parse(shared);
    memory.set(key, { at: Date.now(), list });
    return { source: 'cache', holidays: toMap(list) };
  }

  try {
    const list = await fetchList(year);
    memory.set(key, { at: Date.now(), list });
    await redis.run((client) => client.set(key, JSON.stringify(list), { expiration: { type: 'EX', value: REDIS_SECONDS } }));
    return { source: 'nager.date', holidays: toMap(list) };
  } catch (error) {
    log.warn(`[holidays] ${error.message}; due dates stay as they are`);
    return { source: 'unavailable', holidays: new Map() };
  }
}

function weekday(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function nextWorkingDay(date, holidays) {
  const skipped = [];
  let day = date;
  while (skipped.length < 31) {
    const holiday = holidays.get(day);
    if (holiday) skipped.push(holiday);
    else if (weekday(day) === FRIDAY) skipped.push('Friday');
    else break;
    day = addDays(day, 1);
  }
  if (!skipped.length) return { dueDate: date, movedFrom: null, reason: null };
  return { dueDate: day, movedFrom: date, reason: skipped.join(', ') };
}

const unchanged = (date) => ({ dueDate: date, movedFrom: null, reason: null });

async function dueDateRule(period) {
  if (!enabled()) return unchanged;
  const year = Number(period.slice(0, 4));
  const years = period.slice(5, 7) === '12' ? [year, year + 1] : [year];
  const results = await Promise.all(years.map(getHolidays));
  if (results.some((r) => r.source === 'unavailable')) return unchanged;
  const all = new Map(results.flatMap((r) => [...r.holidays]));
  return (date) => nextWorkingDay(date, all);
}

function reset() {
  memory.clear();
}

module.exports = { getHolidays, nextWorkingDay, dueDateRule, country, reset };
