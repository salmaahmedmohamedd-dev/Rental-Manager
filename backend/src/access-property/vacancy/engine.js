// FEATURE 2 - Unit status engine + vacancy alerts.
//
// Status rules (enforced in properties/routes.js and internal/routes.js):
//   Vacant <-> Under Maintenance   by staff
//   Vacant  -> Occupied            only when a lease is created (Tenancy calls /internal/units/:id/claim)
//   Occupied -> Vacant             only when the lease ends     (Tenancy calls /internal/units/:id/release)
//   Every move into Vacant starts a new vacancy period (vacant_since = now).
//
// Daily check (runVacancyCheck, triggered by EventBridge Scheduler / Step Functions):
//   1. read the threshold N from SSM (/<prefix>/vacancy-threshold-days, default 30)
//   2. find Vacant units whose vacancy period is older than N days (archived properties ignored)
//   3. record an alert per unit per vacancy period (insert ... on conflict do nothing), so a unit is
//      alerted once per period even if the job runs twice or two runs overlap
//   4. publish one "UnitVacant" event per new alert to EventBridge -> SQS (+ SNS)
//   5. send a readable notification to the landlord + managers (SNS topic -> in-app + email workers)
//   If publishing fails the transaction rolls back, so tomorrow's run tries the same units again.
const db = require('../../db/pool');
const settings = require('../lib/settings');
const events = require('../lib/events');

const thresholdDays = () => settings.getNumber('vacancy-threshold-days', 'VACANCY_THRESHOLD_DAYS', 30);

const LONG_VACANT = `
  select u.id, u.unit_number, u.monthly_rent, u.vacant_since, u.property_id, p.name as property_name, p.landlord_id,
         floor(extract(epoch from (now() - u.vacant_since)) / 86400)::int as days_vacant,
         a.alerted_at
    from access.units u
    join access.properties p on p.id = u.property_id and not p.archived
    left join access.vacancy_alerts a on a.unit_id = u.id and a.vacant_since = u.vacant_since
   where u.status = 'Vacant' and u.vacant_since <= now() - make_interval(days => $1::int)`;

async function runVacancyCheck() {
  const days = await thresholdDays();
  return db.tx(async (c) => {
    const found = await c.query(`${LONG_VACANT} order by u.vacant_since`, [days]);
    // Copy vacant_since inside SQL (not through JavaScript, which would cut microseconds off).
    const ins = await c.query(
      `insert into access.vacancy_alerts (unit_id, vacant_since, days_vacant)
       select x.id, x.vacant_since, x.days_vacant from (${LONG_VACANT}) x where x.alerted_at is null
       on conflict do nothing returning unit_id`, [days]);
    const newIds = new Set(ins.rows.map((r) => r.unit_id));
    const fresh = found.rows.filter((u) => newIds.has(u.id));
    const details = [];
    for (const u of fresh) {
      const rec = await c.query(
        `select m.id, m.email from access.users m
          where m.status = 'active' and (m.id = $1 or m.id in (select user_id from access.property_managers where property_id = $2))`,
        [u.landlord_id, u.property_id]);
      details.push({
        unitId: u.id, unitNumber: u.unit_number, propertyId: u.property_id, propertyName: u.property_name,
        daysVacant: u.days_vacant, vacantSince: u.vacant_since, monthlyRent: u.monthly_rent, thresholdDays: days,
        recipients: rec.rows.map((x) => ({ userId: x.id, email: x.email })),
        message: `Unit ${u.unit_number} at ${u.property_name} has been vacant for ${u.days_vacant} days. Consider checking its rent suggestion.`,
      });
    }
    const pub = await events.publish('UnitVacant', details);
    // Tell the people: in-app notification + email via the team's SNS topic -> Tenancy workers.
    // The dedupe key makes a retried run harmless: the same vacancy period is never notified twice.
    let notified = 0;
    for (const d of details) {
      const r = await events.notifyUsers({
        type: 'general', propertyId: d.propertyId, message: d.message,
        dedupeKey: `vacant:${d.unitId}:${new Date(d.vacantSince).toISOString()}`,
      });
      if (r.sent) notified += 1;
    }
    return { thresholdDays: days, longVacant: found.rowCount, newAlerts: fresh.length, published: pub.sent, notified, eventBusConfigured: !pub.skipped };
  });
}

/** Long-vacant units in the given properties (for the Vacancies page). */
async function longVacantFor(propertyIds) {
  const days = await thresholdDays();
  if (!propertyIds.length) return { thresholdDays: days, units: [] };
  const r = await db.query(`${LONG_VACANT} and u.property_id = any($2::uuid[]) order by u.vacant_since`, [days, propertyIds]);
  return {
    thresholdDays: days,
    units: r.rows.map((u) => ({
      id: u.id, _id: u.id, unitNumber: u.unit_number, propertyId: u.property_id, propertyName: u.property_name,
      monthlyRent: u.monthly_rent, vacantSince: u.vacant_since, daysVacant: u.days_vacant, alertedAt: u.alerted_at,
    })),
  };
}

module.exports = { runVacancyCheck, longVacantFor, thresholdDays };
