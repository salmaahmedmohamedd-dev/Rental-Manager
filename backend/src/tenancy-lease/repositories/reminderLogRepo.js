const db = require('../../db/pool');

/** The first caller for (lease, kind, channel, day) gets true; everyone else gets false. */
async function claim({ leaseId, kind, channel, sentFor }) {
  const r = await db.query(
    `insert into tenancy.reminder_log (lease_id, kind, channel, sent_for)
     values ($1, $2, $3, $4)
     on conflict (lease_id, kind, channel, sent_for) do nothing`,
    [leaseId, kind, channel, sentFor]);
  return r.rowCount === 1;
}

/** Undoes a claim when the publish failed, so the next run can try again. */
async function release({ leaseId, kind, channel, sentFor }) {
  await db.query(
    'delete from tenancy.reminder_log where lease_id = $1 and kind = $2 and channel = $3 and sent_for = $4',
    [leaseId, kind, channel, sentFor]);
}

module.exports = { claim, release };
