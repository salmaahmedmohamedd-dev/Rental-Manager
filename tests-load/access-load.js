// k6 load test - Access & Property service (Miriam).
//
// What it does:
//   setup():  registers a fresh landlord, creates a property with 6 units (so rent suggestions have data)
//   default:  each virtual user plays a landlord browsing the app: list properties, open one,
//             list its units, ask for a rent suggestion, open the vacancies page.
//   login:    a smaller scenario that logs in (password hashing is the slowest, most-attacked route)
//
// Pass/fail (thresholds): fewer than 1% failed requests, 95% of browsing requests under 800 ms,
// 95% of logins under 1500 ms. k6 exits with an error if any threshold fails.
//
// Run (backend running locally):   k6 run tests-load/access-load.js
// Against another URL:              k6 run -e BASE_URL=http://<api-gateway-url> tests-load/access-load.js
// Install k6 on Windows:            winget install k6 --source winget
import http from 'k6/http';
import { check, group, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:5000';
const json = { headers: { 'Content-Type': 'application/json' } };

export const options = {
  scenarios: {
    browse: { executor: 'ramping-vus', exec: 'browse', startVUs: 0,
      stages: [{ duration: '20s', target: 20 }, { duration: '40s', target: 20 }, { duration: '10s', target: 0 }] },
    login: { executor: 'constant-arrival-rate', exec: 'login', rate: 2, timeUnit: '1s', duration: '60s', preAllocatedVUs: 5 },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    'http_req_duration{scenario:browse}': ['p(95)<800'],
    'http_req_duration{scenario:login}': ['p(95)<1500'],
    checks: ['rate>0.99'],
  },
};

export function setup() {
  const email = `k6-${Date.now()}@test.com`;
  const reg = http.post(`${BASE}/api/auth/register`, JSON.stringify({ name: 'k6 Landlord', email, password: 'password123' }), json);
  if (reg.status !== 201) throw new Error(`register failed: ${reg.status} ${reg.body}`);
  const token = reg.json('token');
  const auth = { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } };
  const prop = http.post(`${BASE}/api/properties`, JSON.stringify({ name: 'k6 Towers', address: 'Road 9, Maadi, Cairo', area: 'Maadi' }), auth);
  const propertyId = prop.json('id');
  const unitIds = [];
  [[6000, 100], [6500, 105], [7000, 110], [7200, 95], [8000, 120], [6800, 100]].forEach(([rent, size], i) => {
    const u = http.post(`${BASE}/api/properties/${propertyId}/units`, JSON.stringify({ unitNumber: `K${i + 1}`, rooms: 2, sizeSqm: size, monthlyRent: rent }), auth);
    unitIds.push(u.json('id'));
  });
  return { token, email, propertyId, unitIds };
}

export function browse(data) {
  const auth = { headers: { Authorization: `Bearer ${data.token}` } };
  group('landlord browses', () => {
    check(http.get(`${BASE}/api/properties`, auth), { 'properties 200': (r) => r.status === 200 });
    check(http.get(`${BASE}/api/properties/${data.propertyId}`, auth), { 'property 200': (r) => r.status === 200 });
    check(http.get(`${BASE}/api/properties/${data.propertyId}/units`, auth), { 'units 200': (r) => r.status === 200 });
    const unit = data.unitIds[Math.floor(Math.random() * data.unitIds.length)];
    check(http.get(`${BASE}/api/units/${unit}/rent-suggestion`, auth), {
      'rent suggestion 200': (r) => r.status === 200,
      'has a range': (r) => r.json('suggestion.min') <= r.json('suggestion.max'),
    });
    check(http.get(`${BASE}/api/vacancies`, auth), { 'vacancies 200': (r) => r.status === 200 });
  });
  sleep(1);
}

export function login(data) {
  const r = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: data.email, password: 'password123' }), json);
  check(r, { 'login 200': (x) => x.status === 200, 'got a token': (x) => !!x.json('token') });
}

export function teardown(data) {
  http.del(`${BASE}/api/properties/${data.propertyId}`, null, { headers: { Authorization: `Bearer ${data.token}` } });
}
