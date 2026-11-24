const db = require('../../db/pool');

/** Insert unless the same (user, dedupeKey) already exists. Returns the new row, or null for a duplicate. */
exports.createIfNew = async ({ userId, type, message, dedupeKey, meta }) => {
  const r = await db.query(
    `insert into tenancy.notifications (user_id, type, message, dedupe_key, meta)
     values ($1, $2, $3, $4, $5)
     on conflict (user_id, dedupe_key) where dedupe_key is not null do nothing
     returning *`,
    [userId, type, message, dedupeKey || null, meta ? JSON.stringify(meta) : null]);
  return r.rows[0] || null;
};

exports.listForUser = async (userId, unreadOnly) => {
  const [items, count] = await Promise.all([
    db.query(
      `select * from tenancy.notifications where user_id = $1 ${unreadOnly ? 'and not read' : ''}
       order by created_at desc limit 100`, [userId]),
    db.query('select count(*)::int as n from tenancy.notifications where user_id = $1 and not read', [userId]),
  ]);
  return { items: items.rows, unreadCount: count.rows[0].n };
};

exports.markRead = async (id, userId) =>
  (await db.query(
    'update tenancy.notifications set read = true, updated_at = now() where id = $1 and user_id = $2 returning *',
    [id, userId])).rows[0] || null;

exports.markAllRead = async (userId) =>
  (await db.query('update tenancy.notifications set read = true, updated_at = now() where user_id = $1 and not read', [userId])).rowCount;
