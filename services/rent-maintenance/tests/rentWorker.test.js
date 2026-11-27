const fs = require('fs');
const path = require('path');
const { handler } = require('../workers/rentWorker');
const { query } = require('../lib/db');
const dates = require('../lib/dates');
const { freshApp } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');

const loadEvent = (name) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'events', `${name}.json`), 'utf8'));
const sqsEvent = (body) => ({ Records: [{ messageId: 'm1', body: JSON.stringify(body) }] });

beforeAll(async () => { await freshApp(); });

test.each(['sqs-generate-rent', 'sqs-mark-overdue', 'sqs-lease-created'])('saved event %s runs without error', async (name) => {
  await expect(handler(loadEvent(name))).resolves.toBeUndefined();
});

test('a LeaseCreated message creates this month\'s charge for that lease only', async () => {
  const newLease = '0e000000-0000-4000-8000-000000000042';
  await query(
    `insert into tenancy.leases (id, unit_id, property_id, tenant_id, start_date, end_date, monthly_rent, due_day, deposit, status)
     values ($1, $2, (select property_id from access.units where id = $2), $3, $4, $5, 4000, 1, 0, 'Active')`,
    [newLease, ids.unit103, ids.omar, dates.monthToPeriod(dates.currentMonth()), dates.addDays(dates.today(), 365)]
  );
  const [before] = await query('select count(*) as n from rent_maintenance.rent_charges');
  await handler(sqsEvent({ type: 'GenerateRent', leaseId: newLease }));
  const [after] = await query('select count(*) as n from rent_maintenance.rent_charges');
  expect(after.n).toBe(before.n + 1);
  const rows = await query('select period from rent_maintenance.rent_charges where lease_id = $1', [newLease]);
  expect(rows).toEqual([{ period: dates.monthToPeriod(dates.currentMonth()) }]);
});

test('a message that is not valid JSON makes the handler fail, so SQS retries it', async () => {
  await expect(handler({ Records: [{ messageId: 'm2', body: 'not json' }] })).rejects.toThrow();
});
