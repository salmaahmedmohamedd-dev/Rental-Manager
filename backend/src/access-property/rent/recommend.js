// FEATURE 1 - Smart rent recommendation.
//
// For a unit we look for comparable units (other units with a known rent, in properties that are
// not archived) and suggest a fair monthly rent range:
//   1. Location: same area (from the geocoder or typed by the landlord), or within RADIUS_KM
//      when both properties have coordinates (haversine distance).
//   2. Similar size: rooms within +-1 and size within +-30% when the unit has them.
//   3. We widen step by step until we have at least MIN_COMPARABLES:
//        "similar"  = location + rooms + size
//        "nearby"   = location only
//        "market"   = all units (low confidence)
//   4. Price is compared per m2 when sizes are known (fairer between a 70 and a 120 m2 flat),
//      otherwise on the monthly rent itself.
//   5. Vacancy history decides how much each comparable counts:
//        Occupied                         x2    someone actually pays that rent
//        Vacant, recently                 x1    an asking price
//        Vacant longer than the threshold x0.5  nobody takes it at that price: probably too high
//   6. Range = 25th..75th percentile (ignores outliers), suggested = median, rounded to 50.
//      If THIS unit has been vacant longer than the threshold, the suggestion moves down to the
//      35th percentile (still inside the range) to help it rent, and the answer says why.
//   7. The result says whether the current rent is below, within or above the range.
// The answer is cached in Redis for an hour (key includes the unit's updated_at, so editing the
// unit invalidates it) and every new suggestion is saved in access.rent_suggestions.
const db = require('../../db/pool');
const cache = require('../lib/cache');
const { thresholdDays: getThreshold } = require('../vacancy/engine');

const MIN_COMPARABLES = 3;
const DAY_MS = 86400000;
const daysVacant = (u, now) => (u.status === 'Vacant' && u.vacant_since ? Math.floor((now - new Date(u.vacant_since)) / DAY_MS) : 0);
function weight(c, thresholdDays, now) {
  if (c.status === 'Occupied') return 2;
  if (c.status === 'Vacant' && daysVacant(c, now) > thresholdDays) return 0.5;
  return 1;
}
const RADIUS_KM = 3;
const CACHE_SECONDS = 3600;

function km(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Weighted percentile (values: [{v, w}] sorted by v). */
function percentile(values, q) {
  const total = values.reduce((s, x) => s + x.w, 0);
  let acc = 0;
  for (const x of values) { acc += x.w; if (acc >= q * total) return x.v; }
  return values[values.length - 1].v;
}
const round50 = (n) => Math.max(50, Math.round(n / 50) * 50);

function sameLocation(target, c) {
  if (target.area && c.area && target.area.trim().toLowerCase() === c.area.trim().toLowerCase()) return true;
  if (target.latitude != null && c.latitude != null) {
    return km({ lat: target.latitude, lon: target.longitude }, { lat: c.latitude, lon: c.longitude }) <= RADIUS_KM;
  }
  return false;
}
function similarSize(target, c) {
  if (target.rooms != null && c.rooms != null && Math.abs(target.rooms - c.rooms) > 1) return false;
  if (target.size_sqm && c.size_sqm && Math.abs(c.size_sqm - target.size_sqm) / target.size_sqm > 0.3) return false;
  return true;
}

/** Pure calculation, exported for tests. */
function suggest(target, all, { thresholdDays = 30, now = Date.now() } = {}) {
  const others = all.filter((c) => c.id !== target.id && c.monthly_rent > 0);
  const tiers = [
    ['similar', 'high', others.filter((c) => sameLocation(target, c) && similarSize(target, c))],
    ['nearby', 'medium', others.filter((c) => sameLocation(target, c))],
    ['market', 'low', others],
  ];
  const [basis, confidence, comps] = tiers.find(([, , list]) => list.length >= MIN_COMPARABLES) || [];
  if (!comps) return null;

  const perSqm = Boolean(target.size_sqm) && comps.filter((c) => c.size_sqm).length >= MIN_COMPARABLES;
  const values = comps
    .filter((c) => !perSqm || c.size_sqm)
    .map((c) => ({ v: perSqm ? c.monthly_rent / c.size_sqm : c.monthly_rent, w: weight(c, thresholdDays, now) }))
    .sort((a, b) => a.v - b.v);
  const scale = perSqm ? target.size_sqm : 1;
  const min = round50(percentile(values, 0.25) * scale);
  const max = Math.max(min, round50(percentile(values, 0.75) * scale));
  const ownDays = daysVacant(target, now);
  const longVacant = ownDays > thresholdDays;
  const suggested = Math.min(max, Math.max(min, round50(percentile(values, longVacant ? 0.35 : 0.5) * scale)));
  const longVacantComparables = comps.filter((c) => weight(c, thresholdDays, now) === 0.5).length;

  const current = target.monthly_rent;
  let position = null;
  if (current > 0) position = current < min ? 'below' : current > max ? 'above' : 'within';
  return {
    min, max, suggested, currentRent: current ?? null, position,
    differencePercent: current > 0 ? Math.round(((suggested - current) / current) * 100) : null,
    basis, confidence, comparedBy: perSqm ? 'price per m²' : 'monthly rent',
    vacancy: {
      thresholdDays, unitDaysVacant: ownDays, longVacantComparables,
      note: longVacant
        ? `This unit has been vacant for ${ownDays} days, so the suggestion is set lower in the range to help it rent.`
        : longVacantComparables ? `${longVacantComparables} comparable unit(s) have been vacant a long time, so their asking rent counts less.` : null,
    },
    comparables: comps.length, comparableIds: comps.map((c) => c.id),
  };
}

async function recommendForUnit(unitId) {
  const t = await db.query(
    `select u.id, u.rooms, u.size_sqm, u.monthly_rent, u.status, u.vacant_since, u.updated_at, p.area, p.latitude, p.longitude
       from access.units u join access.properties p on p.id = u.property_id where u.id = $1`, [unitId]);
  const target = t.rows[0];
  if (!target) return null;

  const thresholdDays = await getThreshold();
  // Days vacant are part of the key, so the cached answer changes once the unit becomes long-vacant.
  const key = `rent:${unitId}:${new Date(target.updated_at).getTime()}:${daysVacant(target, Date.now()) > thresholdDays ? 'long' : 'ok'}`;
  const cached = await cache.getJson(key);
  if (cached) return { ...cached, cached: true };

  const all = await db.query(
    `select u.id, u.rooms, u.size_sqm, u.monthly_rent, u.status, u.vacant_since, p.area, p.latitude, p.longitude
       from access.units u join access.properties p on p.id = u.property_id and not p.archived
      where u.monthly_rent is not null and u.id <> $1
      limit 5000`, [unitId]);
  const result = suggest(target, all.rows, { thresholdDays });
  if (!result) return { unitId, suggestion: null, reason: `Not enough units with a known rent yet (need ${MIN_COMPARABLES})` };

  await db.query(
    'insert into access.rent_suggestions (unit_id, suggested_min, suggested_max, comparable_ids) values ($1, $2, $3, $4)',
    [unitId, result.min, result.max, result.comparableIds]);
  const { comparableIds, ...shown } = result;   // other landlords' unit ids are not shown to the user
  const out = { unitId, suggestion: shown, createdAt: new Date().toISOString() };
  await cache.setJson(key, out, CACHE_SECONDS);
  return { ...out, cached: false };
}

module.exports = { recommendForUnit, suggest, km };
