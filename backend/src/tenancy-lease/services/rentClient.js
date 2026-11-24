// BOUNDARY to Mazen's rent service: "which rent charges are overdue?"
// PROPOSED CONTRACT (agree it with Mazen, then update here):
//   GET {RENT_SERVICE_URL}/internal/rent-charges?status=Overdue
//   header  x-internal-secret: <INTERNAL_JOBS_SECRET>
//   200 ->  [{ "id": "<uuid>", "month": "2026-11", "leaseId": "<uuid>" }, ...]
// If RENT_SERVICE_URL is not set, or the call fails, we return [] and the daily job simply sends
// no overdue reminders: a down rent service must never break lease and tenant features.
async function getOverdueCharges() {
  const base = process.env.RENT_SERVICE_URL;
  if (!base) return [];
  try {
    const res = await fetch(`${base.replace(/\/$/, '')}/internal/rent-charges?status=Overdue`, {
      headers: { 'x-internal-secret': process.env.INTERNAL_JOBS_SECRET || '' },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) { console.error('[rent] overdue lookup failed, status', res.status); return []; }
    const data = await res.json();
    return Array.isArray(data) ? data : [];
  } catch (err) {
    console.error('[rent] overdue lookup failed:', err.name);
    return [];
  }
}

module.exports = { getOverdueCharges };
