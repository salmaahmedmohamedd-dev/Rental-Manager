// FEATURE 3 - Automatic manager assignment (workload balancing).
//
// Workload of a manager = number of units in the (not archived) properties they manage.
// Each manager has a limit (access.manager_settings.max_workload, default 50).
// To assign a property we take the landlord's active managers, drop those who would go over
// their limit with this property's units, and pick the one with the lowest
// utilisation (workload / limit). Ties: fewer properties, then name.
// If nobody has room, the property stays unassigned and the caller is told why.
//
// Everything runs inside one transaction with a lock per landlord, so two properties created
// at the same time cannot both be given to the same "least busy" manager and overload them.
const DEFAULT_MAX = 50;

const CANDIDATES = `
  select m.id, m.name, m.email,
         coalesce(s.max_workload, ${DEFAULT_MAX}) as max_workload,
         coalesce(w.units, 0)::int      as workload,
         coalesce(w.properties, 0)::int as properties
    from access.users m
    left join access.manager_settings s on s.manager_id = m.id
    left join (
      select pm.user_id, count(u.id) as units, count(distinct p.id) as properties
        from access.property_managers pm
        join access.properties p on p.id = pm.property_id and not p.archived and p.id <> $2
        left join access.units u on u.property_id = p.id
       group by pm.user_id
    ) w on w.user_id = m.id
   where m.role = 'manager' and m.status = 'active' and m.landlord_id = $1`;

async function lockLandlord(client, landlordId) {
  await client.query('select pg_advisory_xact_lock(hashtext($1))', [String(landlordId)]);
}

/** Managers of a landlord with their workload (excluding `exceptPropertyId`), least busy first. */
async function candidates(client, landlordId, exceptPropertyId = null) {
  const r = await client.query(CANDIDATES, [landlordId, exceptPropertyId || '00000000-0000-0000-0000-000000000000']);
  return r.rows
    .map((m) => ({ ...m, utilisation: m.workload / m.max_workload }))
    .sort((a, b) => a.utilisation - b.utilisation || a.properties - b.properties || a.name.localeCompare(b.name));
}

/**
 * Assigns one manager to a property (replacing any current one).
 *   managerId given -> that manager, if they belong to the landlord, are active and have room
 *   no managerId    -> the least busy manager with room
 * Returns { manager, reason }. manager is null when nobody fits (reason explains why).
 * Must be called inside db.tx (client = transaction client).
 */
async function assignProperty(client, propertyId, { managerId = null } = {}) {
  const pr = await client.query(
    `select p.id, p.landlord_id, (select count(*)::int from access.units u where u.property_id = p.id) as units
       from access.properties p where p.id = $1 and not p.archived`, [propertyId]);
  if (!pr.rowCount) return { manager: null, reason: 'Property not found' };
  const { landlord_id: landlordId, units } = pr.rows[0];

  await lockLandlord(client, landlordId);
  const list = await candidates(client, landlordId, propertyId);
  if (!list.length) return { manager: null, reason: 'You have no active managers yet' };

  const fits = (m) => m.workload + units <= m.max_workload;
  let chosen;
  if (managerId) {
    chosen = list.find((m) => m.id === managerId);
    if (!chosen) return { manager: null, reason: 'Manager not found' };
    if (!fits(chosen)) return { manager: null, reason: `${chosen.name} would go over their limit (${chosen.workload + units}/${chosen.max_workload} units)` };
  } else {
    chosen = list.find(fits);
    if (!chosen) return { manager: null, reason: `No manager has room for ${units} more unit(s)` };
  }

  await client.query('delete from access.property_managers where property_id = $1', [propertyId]);
  await client.query('insert into access.property_managers (property_id, user_id) values ($1, $2)', [propertyId, chosen.id]);
  const after = chosen.workload + units;
  return {
    manager: { id: chosen.id, name: chosen.name, workload: after, maxWorkload: chosen.max_workload },
    reason: managerId ? 'Chosen by the landlord' : `Least busy manager (${after}/${chosen.max_workload} units)`,
  };
}

/** Tries to assign every unassigned property of a landlord (after a manager is added or freed). */
async function assignUnassigned(client, landlordId) {
  const r = await client.query(
    `select p.id from access.properties p
      where p.landlord_id = $1 and not p.archived
        and not exists (select 1 from access.property_managers pm where pm.property_id = p.id)
      order by p.created_at`, [landlordId]);
  let assigned = 0;
  for (const { id } of r.rows) if ((await assignProperty(client, id)).manager) assigned += 1;
  return { assigned, unassigned: r.rowCount - assigned };
}

/** A manager leaves (suspended): their properties go back to the pool and are re-assigned. */
async function releaseManager(client, managerId, landlordId) {
  await lockLandlord(client, landlordId);
  await client.query('delete from access.property_managers where user_id = $1', [managerId]);
  return assignUnassigned(client, landlordId);
}

module.exports = { assignProperty, assignUnassigned, releaseManager, candidates, DEFAULT_MAX };
