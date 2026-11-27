const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');
const events = require('../lib/events');

let app;
beforeAll(async () => { app = await freshApp(); });
afterEach(() => { jest.restoreAllMocks(); });

const patch = (id, who, body) =>
  request(app).patch(`/api/maintenance/${id}/status`).set('Authorization', tokenFor(who)).send(body);

describe('req1 through the whole flow (M2)', () => {
  test('moving to In Progress needs a contractor', async () => {
    const res = await patch(ids.req1, 'landlord', { status: 'In Progress' });
    expect(res.status).toBe(400);
    expect(res.body.error.details.contractorName).toBeDefined();
  });

  test('Open -> In Progress with a contractor; MaintenanceUpdated is sent', async () => {
    const publishSpy = jest.spyOn(events, 'publish').mockResolvedValue();
    const res = await patch(ids.req1, 'landlord', { status: 'In Progress', contractorName: 'AquaFix', contractorPhone: '0100555000' });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'In Progress', contractorName: 'AquaFix', contractorPhone: '0100555000' });
    expect(res.body.history).toHaveLength(2);
    expect(publishSpy).toHaveBeenCalledWith('MaintenanceUpdated', expect.objectContaining({
      requestId: ids.req1, fromStatus: 'Open', toStatus: 'In Progress', propertyId: ids.palm, tenantUserId: ids.aliUser
    }));
  });

  test('In Progress -> Resolved records the cost (0 is allowed)', async () => {
    const res = await patch(ids.req1, 'landlord', { status: 'Resolved', cost: 0 });
    expect(res.status).toBe(200);
    expect(res.body.cost).toBe(0);
    expect(res.body.resolvedAt).not.toBeNull();
  });

  test('Resolved -> Closed, and nothing comes after Closed', async () => {
    const closed = await patch(ids.req1, 'landlord', { status: 'Closed' });
    expect(closed.status).toBe(200);
    expect(closed.body.closedAt).not.toBeNull();
    const reopen = await patch(ids.req1, 'landlord', { status: 'Open' });
    expect(reopen.status).toBe(409);
    expect(reopen.body.error).toMatchObject({ code: 'INVALID_STATUS_TRANSITION', details: { from: 'Closed', to: 'Open', allowed: [] } });
  });
});

test('jumping a step answers 409 and lists the allowed next steps', async () => {
  const res = await patch(ids.req2, 'landlord', { status: 'Closed' });
  expect(res.status).toBe(409);
  expect(res.body.error.details.allowed).toEqual(['Resolved']);
});

test('reopening a resolved request needs a reason, and clears resolvedAt', async () => {
  const noNote = await patch(ids.req3, 'landlord', { status: 'In Progress' });
  expect(noNote.status).toBe(400);
  expect(noNote.body.error.details.note).toBeDefined();
  const res = await patch(ids.req3, 'landlord', { status: 'In Progress', note: 'Noise came back' });
  expect(res.status).toBe(200);
  expect(res.body.resolvedAt).toBeNull();
  expect(res.body.history.at(-1)).toMatchObject({ fromStatus: 'Resolved', toStatus: 'In Progress', note: 'Noise came back' });
});

test('closing an Open request (e.g. a duplicate) needs a reason', async () => {
  const created = await request(app).post('/api/maintenance').set('Authorization', tokenFor('ali'))
    .send({ unitId: ids.unit101, category: 'Other', priority: 'Low', description: 'Same leak reported twice' });
  expect((await patch(created.body.id, 'landlord', { status: 'Closed' })).status).toBe(400);
  const res = await patch(created.body.id, 'landlord', { status: 'Closed', note: 'Duplicate of the sink leak' });
  expect(res.status).toBe(200);
});

test('tenants cannot change status; managers only on their properties', async () => {
  expect((await patch(ids.req2, 'bob', { status: 'Resolved', cost: 100 })).status).toBe(403);
  expect((await patch(ids.req4, 'manager', { status: 'Closed' })).status).toBe(403);
  const ok = await patch(ids.req2, 'manager', { status: 'Resolved', cost: '450.50' });
  expect(ok.status).toBe(200);
  expect(ok.body.cost).toBe(450.5);
});

test('bad values answer 400 on the field', async () => {
  const cases = [
    [{ status: 'Done' }, 'status'],
    [{ status: 'In Progress', contractorName: 'A' }, 'contractorName'],
    [{ status: 'In Progress', contractorName: 'AquaFix', contractorPhone: '1'.repeat(31) }, 'contractorPhone']
  ];
  const created = await request(app).post('/api/maintenance').set('Authorization', tokenFor('ali'))
    .send({ unitId: ids.unit101, category: 'Electrical', priority: 'Medium', description: 'Hall light keeps flickering' });
  for (const [body, field] of cases) {
    const res = await patch(created.body.id, 'landlord', body);
    expect(res.status).toBe(400);
    expect(res.body.error.details[field]).toBeDefined();
  }
  await patch(created.body.id, 'landlord', { status: 'In Progress', contractorName: 'Sparks Co.' });
  for (const cost of [-5, '12.345', 'abc', undefined]) {
    const res = await patch(created.body.id, 'landlord', { status: 'Resolved', cost });
    expect(res.status).toBe(400);
    expect(res.body.error.details.cost).toBeDefined();
  }
});

test('an unknown request answers 404', async () => {
  const res = await patch('00000000-0000-4000-8000-000000000000', 'landlord', { status: 'Closed' });
  expect(res.status).toBe(404);
  expect(res.body.error.code).toBe('MAINTENANCE_NOT_FOUND');
});
