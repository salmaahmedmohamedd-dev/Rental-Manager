const request = require('supertest');
const { freshApp, tokenFor } = require('./helpers/setup');
const { ids } = require('./helpers/fixtures');
const dates = require('../lib/dates');

let app;
const thisMonth = dates.currentMonth();
const lastMonth = dates.addDays(dates.monthToPeriod(thisMonth), -1).slice(0, 7);
const get = (path, who) => request(app).get(path).set('Authorization', tokenFor(who));

beforeAll(async () => { app = await freshApp(); });

describe('GET /api/dashboard (D1)', () => {
  test('landlord: occupancy, this month\'s rent and maintenance counts', async () => {
    const res = await get(`/api/dashboard?month=${thisMonth}`, 'landlord');
    expect(res.status).toBe(200);
    expect(res.body.month).toBe(thisMonth);
    expect(res.body.occupancy).toEqual({ occupied: 3, total: 5, rate: 60 });
    expect(res.body.rent).toMatchObject({ due: 14500, collected: 5000, outstanding: 9500 });
    expect(res.body.maintenance).toMatchObject({ open: 1, inProgress: 1, resolved: 1 });
    expect(res.body.overdueTenants.map((t) => t.tenantName)).toEqual(expect.arrayContaining(['Nour Adel', 'Bob Samir']));
    expect(res.body.latestRequests[0].id).toBe(ids.req1);
    expect(res.body.latestRequests.length).toBeLessThanOrEqual(5);
  });

  test('manager: only Nile View counts', async () => {
    const res = await get('/api/dashboard', 'manager');
    expect(res.body.occupancy).toEqual({ occupied: 1, total: 2, rate: 50 });
    expect(res.body.rent.due).toBe(5000);
  });
});

describe('GET /api/reports/rent (D2)', () => {
  test('last month: expected, collected, outstanding and overdue per property and in total', async () => {
    const res = await get(`/api/reports/rent?month=${lastMonth}`, 'landlord');
    expect(res.status).toBe(200);
    expect(res.body.totals).toEqual({ expected: 14500, collected: 7000, outstanding: 7500, overdue: 7500 });
    const nile = res.body.properties.find((p) => p.propertyId === ids.nile);
    expect(nile).toMatchObject({ propertyName: 'Nile View', expected: 5000, collected: 0, outstanding: 5000, overdue: 5000 });
    for (const key of ['expected', 'collected', 'outstanding', 'overdue']) {
      expect(res.body.properties.reduce((sum, p) => sum + p[key], 0)).toBe(res.body.totals[key]);
    }
  });

  test('overdue tenants: Nour and Bob, not Ali; most days late first', async () => {
    const res = await get(`/api/reports/rent?month=${lastMonth}`, 'landlord');
    const byName = Object.fromEntries(res.body.overdueTenants.map((t) => [t.tenantName, t]));
    expect(byName['Nour Adel'].outstanding).toBe(2500);
    expect(byName['Bob Samir'].outstanding).toBe(5000);
    expect(byName['Ali Hassan']).toBeUndefined();
    const days = res.body.overdueTenants.map((t) => t.daysLate);
    expect([...days].sort((a, b) => b - a)).toEqual(days);
    expect(days.every((d) => d > 0)).toBe(true);
  });

  test('property filter', async () => {
    const res = await get(`/api/reports/rent?month=${lastMonth}&propertyId=${ids.nile}`, 'landlord');
    expect(res.body.properties.map((p) => p.propertyName)).toEqual(['Nile View']);
    expect(res.body.totals.expected).toBe(5000);
  });
});

describe('GET /api/reports/maintenance (D3)', () => {
  test('default range (last 90 days): counts by status and total cost per property', async () => {
    const res = await get('/api/reports/maintenance', 'landlord');
    expect(res.status).toBe(200);
    expect(res.body.to).toBe(dates.today());
    expect(res.body.from).toBe(dates.addDays(dates.today(), -90));
    expect(res.body.totals).toEqual({ open: 1, inProgress: 1, resolved: 1, closed: 1, total: 4, totalCost: 1050 });
    const palm = res.body.properties.find((p) => p.propertyId === ids.palm);
    expect(palm).toMatchObject({ open: 1, resolved: 1, closed: 1, total: 3, totalCost: 1050 });
    expect(res.body.requests).toHaveLength(4);
  });

  test('a short range leaves out older requests', async () => {
    const res = await get(`/api/reports/maintenance?from=${dates.addDays(dates.today(), -5)}&to=${dates.today()}`, 'landlord');
    expect(res.body.totals.total).toBe(1);
  });
});

describe('access and validation', () => {
  test('tenants cannot open reports or the dashboard', async () => {
    for (const path of ['/api/dashboard', '/api/reports/rent', '/api/reports/maintenance']) {
      expect((await get(path, 'ali')).status).toBe(403);
    }
  });

  test('a manager cannot ask for a property that is not theirs', async () => {
    expect((await get(`/api/reports/rent?propertyId=${ids.palm}`, 'manager')).status).toBe(403);
    expect((await get(`/api/reports/maintenance?propertyId=${ids.palm}`, 'manager')).status).toBe(403);
  });

  test('bad months and ranges answer 400', async () => {
    expect((await get('/api/dashboard?month=2026-13', 'landlord')).status).toBe(400);
    expect((await get('/api/reports/rent?month=26-1', 'landlord')).status).toBe(400);
    const backwards = await get('/api/reports/maintenance?from=2026-12-01&to=2026-11-01', 'landlord');
    expect(backwards.status).toBe(400);
    expect(backwards.body.error.details.from).toBeDefined();
  });

  test('unknown /api routes still answer 404, not 401', async () => {
    expect((await request(app).get('/api/nothing-here')).status).toBe(404);
  });
});
