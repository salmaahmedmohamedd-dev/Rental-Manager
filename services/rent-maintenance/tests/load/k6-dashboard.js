import http from 'k6/http';
import { check, fail, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:3000';

export const options = {
  vus: 20,
  duration: '30s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<800']
  }
};

export function setup() {
  if (!__ENV.K6_EMAIL || !__ENV.K6_PASSWORD) fail('Set K6_EMAIL and K6_PASSWORD to a landlord or manager login.');
  const res = http.post(`${BASE}/api/auth/login`, JSON.stringify({ email: __ENV.K6_EMAIL, password: __ENV.K6_PASSWORD }), {
    headers: { 'Content-Type': 'application/json' }
  });
  if (!check(res, { 'logged in': (r) => r.status === 200 })) fail(`Login failed with status ${res.status}.`);
  return { token: res.json('token') };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };
  const dashboard = http.get(`${BASE}/api/dashboard`, { headers });
  check(dashboard, { 'dashboard 200': (r) => r.status === 200 });
  const charges = http.get(`${BASE}/api/rent-charges`, { headers });
  check(charges, { 'rent charges 200': (r) => r.status === 200 });
  sleep(1);
}
