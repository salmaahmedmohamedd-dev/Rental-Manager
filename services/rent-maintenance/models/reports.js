const { query } = require('../lib/db');
const dates = require('../lib/dates');
const maintenance = require('./maintenance');

const round2 = (n) => Math.round(n * 100) / 100;

function sumRows(rows, keys) {
  const totals = {};
  for (const key of keys) totals[key] = round2(rows.reduce((sum, row) => sum + row[key], 0));
  return totals;
}

function propertyFilter(scope, propertyId) {
  return propertyId ? [propertyId] : scope.propertyIds;
}

async function rentByProperty(propertyIds, period) {
  const rows = await query(
    `select p.id, p.name,
            coalesce(sum(c.amount_due), 0) as expected,
            coalesce(sum(c.amount_paid), 0) as collected,
            coalesce(sum(c.amount_due - c.amount_paid), 0) as outstanding,
            coalesce(sum(c.amount_due - c.amount_paid) filter (where c.status = 'Overdue'), 0) as overdue
       from access.properties p
       left join access.units u on u.property_id = p.id
       left join tenancy.leases l on l.unit_id = u.id
       left join rent_maintenance.rent_charges c on c.lease_id = l.id and c.period = $2::date
      where p.id = any($1::uuid[])
      group by p.id, p.name
      order by p.name`,
    [propertyIds, period]
  );
  return rows.map((r) => ({
    propertyId: r.id, propertyName: r.name,
    expected: r.expected, collected: r.collected, outstanding: r.outstanding, overdue: r.overdue
  }));
}

async function overdueTenants(propertyIds, period, today) {
  const rows = await query(
    `select t.id as tenant_id, t.full_name, p.name as property_name, u.unit_number,
            c.period, c.due_date, c.amount_due - c.amount_paid as outstanding,
            ($3::date - c.due_date) as days_late
       from rent_maintenance.rent_charges c
       join tenancy.leases l on l.id = c.lease_id
       join tenancy.tenants t on t.id = l.tenant_id
       join access.units u on u.id = l.unit_id
       join access.properties p on p.id = u.property_id
      where c.status = 'Overdue' and c.period <= $2::date and p.id = any($1::uuid[])
      order by days_late desc, t.full_name
      limit 500`,
    [propertyIds, period, today]
  );
  return rows.map((r) => ({
    tenantId: r.tenant_id, tenantName: r.full_name, propertyName: r.property_name, unitNumber: r.unit_number,
    period: dates.periodToMonth(r.period), dueDate: r.due_date, outstanding: r.outstanding, daysLate: r.days_late
  }));
}

async function rentReport(scope, { month, propertyId }, today = dates.today()) {
  const ids = propertyFilter(scope, propertyId);
  const period = dates.monthToPeriod(month);
  const properties = await rentByProperty(ids, period);
  return {
    month,
    properties,
    totals: sumRows(properties, ['expected', 'collected', 'outstanding', 'overdue']),
    overdueTenants: await overdueTenants(ids, period, today)
  };
}

async function maintenanceReport(scope, { from, to, propertyId }, today = dates.today()) {
  const toDate = to || today;
  const fromDate = from || dates.addDays(toDate, -90);
  const ids = propertyFilter(scope, propertyId);
  const rows = await query(
    `select p.id, p.name,
            count(m.id) filter (where m.status = 'Open') as open,
            count(m.id) filter (where m.status = 'In Progress') as in_progress,
            count(m.id) filter (where m.status = 'Resolved') as resolved,
            count(m.id) filter (where m.status = 'Closed') as closed,
            count(m.id) as total,
            coalesce(sum(m.cost), 0) as total_cost
       from access.properties p
       left join access.units u on u.property_id = p.id
       left join rent_maintenance.maintenance_requests m on m.unit_id = u.id
             and (m.created_at at time zone $4)::date between $2::date and $3::date
      where p.id = any($1::uuid[])
      group by p.id, p.name
      order by p.name`,
    [ids, fromDate, toDate, dates.timeZone()]
  );
  const properties = rows.map((r) => ({
    propertyId: r.id, propertyName: r.name, open: r.open, inProgress: r.in_progress,
    resolved: r.resolved, closed: r.closed, total: r.total, totalCost: r.total_cost
  }));
  const requests = await maintenance.listRequests(
    { role: 'landlord', propertyIds: ids, tenantId: null },
    { from: fromDate, to: toDate, includeClosed: true }
  );
  return {
    from: fromDate,
    to: toDate,
    properties,
    totals: sumRows(properties, ['open', 'inProgress', 'resolved', 'closed', 'total', 'totalCost']),
    requests
  };
}

async function dashboard(scope, month, today = dates.today()) {
  const ids = scope.propertyIds;
  const period = dates.monthToPeriod(month);

  const [units] = await query(
    `select count(*) as total,
            count(*) filter (where exists (
              select 1 from tenancy.leases l where l.unit_id = u.id and l.status = 'Active')) as occupied
       from access.units u where u.property_id = any($1::uuid[])`,
    [ids]
  );
  const [rent] = await query(
    `select coalesce(sum(c.amount_due), 0) as due,
            coalesce(sum(c.amount_paid), 0) as collected,
            coalesce(sum(c.amount_due - c.amount_paid), 0) as outstanding,
            coalesce(sum(c.amount_due - c.amount_paid) filter (where c.status = 'Overdue'), 0) as overdue_amount,
            count(*) filter (where c.status = 'Overdue') as overdue_count
       from rent_maintenance.rent_charges c
       join tenancy.leases l on l.id = c.lease_id
       join access.units u on u.id = l.unit_id
      where c.period = $2::date and u.property_id = any($1::uuid[])`,
    [ids, period]
  );
  const [work] = await query(
    `select count(*) filter (where m.status = 'Open') as open,
            count(*) filter (where m.status = 'In Progress') as in_progress,
            count(*) filter (where m.status = 'Resolved') as resolved,
            count(*) filter (where m.status = 'Closed'
                             and date_trunc('month', m.closed_at at time zone $3)::date = $2::date) as closed_this_month
       from rent_maintenance.maintenance_requests m
       join access.units u on u.id = m.unit_id
      where u.property_id = any($1::uuid[])`,
    [ids, period, dates.timeZone()]
  );

  const latest = await maintenance.listRequests(scope, { includeClosed: true });
  return {
    month,
    occupancy: {
      occupied: units.occupied,
      total: units.total,
      rate: units.total ? Math.round((units.occupied / units.total) * 1000) / 10 : 0
    },
    rent: {
      due: rent.due, collected: rent.collected, outstanding: rent.outstanding,
      overdueAmount: rent.overdue_amount, overdueCount: rent.overdue_count
    },
    maintenance: {
      open: work.open, inProgress: work.in_progress, resolved: work.resolved, closedThisMonth: work.closed_this_month
    },
    overdueTenants: (await overdueTenants(ids, period, today)).slice(0, 5),
    latestRequests: latest.slice(0, 5)
  };
}

module.exports = { dashboard, rentReport, maintenanceReport };
