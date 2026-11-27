const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');
const { query } = require('../lib/db');
const events = require('../lib/events');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const good = { unitId: ids.unit101, category: 'Plumbing', priority: 'High', description: 'Water dripping under the sink' };

let app;
beforeAll(async () => { app = await freshApp(); });
afterEach(() => { jest.restoreAllMocks(); });

const get = (path, who) => request(app).get(path).set('Authorization', tokenFor(who));
const create = (who, body) => request(app).post('/api/maintenance').set('Authorization', tokenFor(typeof who === 'string' ? who : who)).send(body);

describe('history and search (M3) - runs before anything is created', () => {
  test('closed requests are hidden unless asked for', async () => {
    expect((await get('/api/maintenance', 'landlord')).body).toHaveLength(3);
    expect((await get('/api/maintenance?includeClosed=true', 'landlord')).body).toHaveLength(4);
    const closed = await get('/api/maintenance?status=Closed', 'landlord');
    expect(closed.body.map((r) => r.id)).toEqual([ids.req4]);
  });

  test('filters by priority, property and unit; newest first', async () => {
    const high = await get('/api/maintenance?priority=High', 'landlord');
    expect(high.body.map((r) => r.id)).toEqual([ids.req1]);
    const palm = await get(`/api/maintenance?propertyId=${ids.palm}&includeClosed=true`, 'landlord');
    expect(palm.body.map((r) => r.id)).toEqual([ids.req1, ids.req3, ids.req4]);
    const unit = await get(`/api/maintenance?unitId=${ids.unit204}`, 'landlord');
    expect(unit.body.map((r) => r.id)).toEqual([ids.req2]);
  });

  test('a manager and a tenant only see their own', async () => {
    expect((await get('/api/maintenance', 'manager')).body.map((r) => r.id)).toEqual([ids.req2]);
    expect((await get('/api/maintenance?includeClosed=true', 'ali')).body.map((r) => r.id)).toEqual([ids.req1, ids.req4]);
  });

  test('bad filters answer 400', async () => {
    for (const qs of ['status=Done', 'priority=Huge', 'propertyId=x', 'from=2026-02-30', 'includeClosed=maybe']) {
      expect((await get(`/api/maintenance?${qs}`, 'landlord')).status).toBe(400);
    }
  });

  test('detail shows the timeline; no photo means photoUrl null', async () => {
    const res = await get(`/api/maintenance/${ids.req2}`, 'landlord');
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: ids.req2, status: 'In Progress', contractorName: 'Sparks Co.', hasPhoto: false, photoUrl: null,
      unit: { id: ids.unit204, unitNumber: '204' }, property: { id: ids.nile, name: 'Nile View' },
      tenant: { id: ids.bob, name: 'Bob Samir' }, requestedBy: { id: ids.bobUser, name: 'Bob Samir' }
    });
    expect(res.body.history.map((h) => [h.fromStatus, h.toStatus])).toEqual([[null, 'Open'], ['Open', 'In Progress']]);
    expect(res.body.history[1].changedBy.name).toBe('Karim Nabil');
  });

  test('detail access: unknown 404, others\' request 403', async () => {
    const missing = await get('/api/maintenance/00000000-0000-4000-8000-000000000000', 'landlord');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('MAINTENANCE_NOT_FOUND');
    expect((await get(`/api/maintenance/${ids.req2}`, 'ali')).status).toBe(403);
    expect((await get(`/api/maintenance/${ids.req1}`, 'manager')).status).toBe(403);
  });
});

describe('sending a request (M1)', () => {
  test('a tenant reports a problem in their unit; MaintenanceUpdated is sent', async () => {
    const publishSpy = jest.spyOn(events, 'publish').mockResolvedValue();
    const res = await create('ali', good);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      status: 'Open', category: 'Plumbing', priority: 'High', description: good.description,
      tenant: { id: ids.ali, name: 'Ali Hassan' }, requestedBy: { id: ids.aliUser, name: 'Ali Hassan' }, hasPhoto: false
    });
    expect(publishSpy).toHaveBeenCalledWith('MaintenanceUpdated', expect.objectContaining({
      requestId: res.body.id, unitId: ids.unit101, propertyId: ids.palm, tenantUserId: ids.aliUser,
      fromStatus: null, toStatus: 'Open', priority: 'High', category: 'Plumbing'
    }));
    const detail = await get(`/api/maintenance/${res.body.id}`, 'ali');
    expect(detail.body.history).toHaveLength(1);
  });

  test('tenants only for their own unit; staff only for their properties', async () => {
    expect((await create('ali', { ...good, unitId: ids.unit204 })).status).toBe(403);
    expect((await create('manager', good)).status).toBe(403);
    const vacant = await create('landlord', { ...good, unitId: ids.unit103 });
    expect(vacant.status).toBe(201);
    expect(vacant.body.tenant).toBeNull();
    const onBehalf = await create('manager', { ...good, unitId: ids.unit204 });
    expect(onBehalf.body.tenant).toEqual({ id: ids.bob, name: 'Bob Samir' });
  });

  test('an unknown unit answers 404', async () => {
    const res = await create('landlord', { ...good, unitId: '00000000-0000-4000-8000-000000000000' });
    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('UNIT_NOT_FOUND');
  });

  test('Review Focus 5: a tenant with no active lease cannot report and sees nothing', async () => {
    const [user] = await query(
      "insert into access.users (name, email, password_hash, role) values ('Former Tenant', 'former@example.com', 'x', 'tenant') returning id"
    );
    await query(
      "insert into tenancy.tenants (user_id, full_name, phone, email, emergency_name, emergency_phone, created_by) values ($1, 'Former Tenant', '0100555', 'former@example.com', 'Someone', '0100556', $2)",
      [user.id, ids.landlord]
    );
    const former = { id: user.id, role: 'tenant', name: 'Former Tenant', email: 'former@example.com' };
    expect((await create(former, good)).status).toBe(403);
    const list = await request(app).get('/api/maintenance').set('Authorization', tokenFor(former));
    expect(list.body).toEqual([]);
  });

  test('missing or wrong fields answer 400 on that field', async () => {
    const cases = [
      [{ description: 'short' }, 'description'],
      [{ description: 'x'.repeat(1001) }, 'description'],
      [{ category: 'Garden' }, 'category'],
      [{ priority: 'Critical' }, 'priority'],
      [{ unitId: 'x' }, 'unitId']
    ];
    for (const [change, field] of cases) {
      const res = await create('ali', { ...good, ...change });
      expect(res.status).toBe(400);
      expect(res.body.error.details[field]).toBeDefined();
    }
  });

  test('Review Focus 4: photo keys the API did not hand out are refused', async () => {
    for (const photoKey of ['../x.jpg', 'maintenance/abc.exe', 'reports/x.pdf', 'maintenance/00000000-0000-4000-8000-000000000000.png']) {
      const res = await create('ali', { ...good, photoKey });
      expect(res.status).toBe(400);
      expect(res.body.error.details.photoKey).toBeDefined();
    }
  });

  test('with an uploaded photo the detail has a photo link', async () => {
    const { body } = await request(app).post('/api/maintenance/photo-url')
      .set('Authorization', tokenFor('ali')).send({ contentType: 'image/png', size: PNG.length });
    await request(app).put(body.uploadUrl.replace('http://localhost:3000', '')).set('Content-Type', 'image/png').send(PNG);
    const res = await create('ali', { ...good, photoKey: body.key });
    expect(res.status).toBe(201);
    expect(res.body.hasPhoto).toBe(true);
    const detail = await get(`/api/maintenance/${res.body.id}`, 'ali');
    expect(typeof detail.body.photoUrl).toBe('string');
  });
});
