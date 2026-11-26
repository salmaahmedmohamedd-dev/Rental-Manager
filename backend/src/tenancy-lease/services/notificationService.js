const notificationRepo = require('../repositories/notificationRepo');
const leaseRepo = require('../repositories/leaseRepo');
const tenantRepo = require('../repositories/tenantRepo');
const access = require('../../shared/accessClient');
const rentClient = require('./rentClient');
const { presentNotification } = require('../presenters');
const { sendEmail } = require('./emailService');
const reminderPublisher = require('./reminderPublisher');
const reminderLogRepo = require('../repositories/reminderLogRepo');

const unique = (ids) => [...new Set(ids.filter(Boolean).map(String))];

/**
 * Create an in-app notification (+ best-effort email).
 * EXPORTED so other services (e.g. Mazen's maintenance) can fire event notifications:
 *   notify({ userId, type: 'maintenance', message: 'Request #12 is now In Progress' })
 * Returns null if it was a duplicate (same dedupeKey for the same user).
 */
async function notify({ userId, type, message, dedupeKey, meta, email = true }) {
  const row = await notificationRepo.createIfNew({ userId, type, message, dedupeKey, meta });
  if (!row) return null; // already sent
  if (email) {
    const to = await access.getUserEmail(userId);
    // awaited on purpose: in Lambda, work left running after the response is frozen and may never finish
    if (to) await sendEmail({ to, subject: `Property Rental Manager: ${type.replace('_', ' ')}`, text: message });
  }
  return presentNotification(row);
}

/** Landlord + assigned managers of a property (+ tenant's user account if linked). */
async function recipientsForProperty(propertyId, tenantUserId) {
  const ids = await access.getPropertyRecipients(propertyId);
  return unique([...ids, tenantUserId]);
}

/** Event notification for a maintenance status change, callable by the maintenance service. */
async function notifyMaintenanceStatus({ propertyId, tenantUserId, requestId, status }) {
  const ids = await recipientsForProperty(propertyId, tenantUserId);
  return Promise.all(ids.map((userId) =>
    notify({ userId, type: 'maintenance', message: `Maintenance request ${requestId} is now "${status}".`, meta: { requestId, status } })));
}

const dayKey = (d = new Date()) => d.toISOString().slice(0, 10);

/**
 * Daily reminders: rent due in 3 days, overdue rent, lease expiring within 30 days.
 * Safe to run more than once a day: every reminder carries a per-day dedupe key.
 * Overdue rent comes from Mazen's rent service through rentClient.
 */
async function runDailyReminders(now = new Date()) {
  const today = dayKey(now);
  let created = 0;

  const leases = await leaseRepo.listActive();
  const [tenantRows, units] = await Promise.all([
    tenantRepo.findByIds(unique(leases.map((l) => l.tenant_id))),
    access.getUnitsByIds(leases.map((l) => l.unit_id)),
  ]);
  const tenants = new Map(tenantRows.map((t) => [t.id, t]));

  const send = async (lease, type, text, key) => {
    if (reminderPublisher.enabled()) {
      // One publish per reminder per day: the first run claims the slot, later runs skip it.
      const slot = { leaseId: lease.id, kind: key, channel: 'sns', sentFor: today };
      if (!(await reminderLogRepo.claim(slot))) return;
      try {
        // SNS -> SQS -> workers create the notifications and send the emails
        await reminderPublisher.publishReminder({
          leaseId: lease.id,
          propertyId: lease.property_id,
          tenantUserId: (tenants.get(lease.tenant_id) || {}).user_id,
          type,
          message: text,
          dedupeKey: `${key}:${today}`,
        });
      } catch (err) {
        await reminderLogRepo.release(slot);
        throw err;
      }
      created += 1;
      return;
    }
    const ids = await recipientsForProperty(lease.property_id, (tenants.get(lease.tenant_id) || {}).user_id);
    for (const userId of ids) {
      const n = await notify({ userId, type, message: text, dedupeKey: `${key}:${today}` });
      if (n) created += 1;
    }
  };
  const labelOf = (lease) => `${(tenants.get(lease.tenant_id) || {}).full_name || 'Tenant'} / unit ${(units.get(lease.unit_id) || {}).unitNumber || ''}`;

  for (const lease of leases) {
    const label = labelOf(lease);

    // 1) lease expiry within 30 days
    const daysLeft = Math.ceil((lease.end_date - now) / 86400000);
    if (daysLeft >= 0 && daysLeft <= 30) {
      await send(lease, 'lease_expiry', `Lease for ${label} expires in ${daysLeft} day(s).`, `expiry:${lease.id}`);
    }
    // 2) rent due in exactly 3 days (based on lease due day)
    const target = new Date(now); target.setDate(target.getDate() + 3);
    if (target.getDate() === lease.due_day && target >= lease.start_date && target <= lease.end_date) {
      await send(lease, 'rent_due', `Rent of ${lease.monthly_rent} for ${label} is due in 3 days.`, `due:${lease.id}`);
    }
  }

  // 3) overdue rent, reported by the rent service
  for (const charge of await rentClient.getOverdueCharges()) {
    const lease = await leaseRepo.findById(charge.leaseId);
    if (!lease) continue;
    if (!tenants.has(lease.tenant_id)) {
      const t = await tenantRepo.findById(lease.tenant_id);
      if (t) tenants.set(t.id, t);
    }
    if (!units.has(lease.unit_id)) {
      const u = await access.getUnit(lease.unit_id);
      if (u) units.set(u.id, u);
    }
    await send(lease, 'rent_overdue', `Rent for ${charge.month} is overdue (${(tenants.get(lease.tenant_id) || {}).full_name || 'tenant'}).`, `overdue:${charge.id}`);
  }
  return created;
}

module.exports = { notify, notifyMaintenanceStatus, runDailyReminders };
