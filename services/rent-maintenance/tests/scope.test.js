const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');
const { getScope } = require('../lib/access');
const { query } = require('../lib/db');

let app;
beforeAll(async () => { app = await freshApp(); });

const scopeFor = (who) => request(app).get('/api/rm/scope').set('Authorization', tokenFor(who));

test('landlord sees both properties and all five units', async () => {
  const res = await scopeFor('landlord');
  expect(res.status).toBe(200);
  expect(res.body.properties.map((p) => p.name)).toEqual(['Nile View', 'Palm Tower']);
  expect(res.body.properties.flatMap((p) => p.units)).toHaveLength(5);
  const vacant = res.body.properties[1].units.find((u) => u.unitNumber === '103');
  expect(vacant.lease).toBeNull();
});

test('manager sees only the property assigned to them', async () => {
  const res = await scopeFor('manager');
  expect(res.body.properties.map((p) => p.id)).toEqual([ids.nile]);
  expect(res.body.properties[0].units).toHaveLength(2);
});

test('tenant sees only the unit they rent, with their lease', async () => {
  const res = await scopeFor('ali');
  expect(res.body.properties).toHaveLength(1);
  expect(res.body.properties[0].units).toEqual([
    expect.objectContaining({ id: ids.unit101, unitNumber: '101', lease: { id: ids.lease1, tenantId: ids.ali, tenantName: 'Ali Hassan' } })
  ]);
});

test('getScope for a tenant account with no tenant record gives empty access', async () => {
  const [user] = await query(
    "insert into access.users (name, email, password_hash, role) values ('New Tenant', 'new@example.com', 'x', 'tenant') returning id"
  );
  expect(await getScope({ id: user.id, role: 'tenant' })).toEqual({ role: 'tenant', propertyIds: [], tenantId: null });
});

test('getScope for the landlord lists both property ids', async () => {
  const scope = await getScope({ id: ids.landlord, role: 'landlord' });
  expect(scope.propertyIds.sort()).toEqual([ids.palm, ids.nile].sort());
  expect(scope.tenantId).toBeNull();
});
