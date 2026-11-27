const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..', '..');
const collection = JSON.parse(fs.readFileSync(path.join(__dirname, 'postman', 'rent-maintenance.postman_collection.json'), 'utf8'));
const environment = JSON.parse(fs.readFileSync(path.join(__dirname, 'postman', 'test-api.postman_environment.json'), 'utf8'));
const k6 = fs.readFileSync(path.join(__dirname, 'load', 'k6-dashboard.js'), 'utf8');
const setup = fs.readFileSync(path.join(ROOT, 'infra', 'rent-maintenance', 'setup.sh'), 'utf8');
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));

const requests = collection.item.flatMap((folder) => folder.item || [folder]);
const routeKey = (r) => `${r.request.method} ${r.request.url.raw.replace('{{baseUrl}}', '').split('?')[0]
  .replace(/\{\{(chargeId|paymentId|requestId|jobId|missingId)\}\}/g, '{id}')}`;
const testsOf = (r) => (r.event || []).filter((e) => e.listen === 'test').flatMap((e) => e.script.exec).join('\n');

test('the collection first refuses to go on unless it talks to a local test API, then logs in', () => {
  const [guard, loginRequest] = requests;
  expect(routeKey(guard)).toBe('GET /api/rm/health');
  expect(testsOf(guard)).toContain("storage === 'pglite'");
  expect(testsOf(guard)).toContain('pm.execution.setNextRequest(null)');
  expect(routeKey(loginRequest)).toBe('POST /api/auth/login');
  expect(testsOf(loginRequest)).toContain("pm.collectionVariables.set('token'");
  expect(collection.auth).toMatchObject({ type: 'bearer' });
});

test('every API Gateway route in setup.sh has a request in the collection', () => {
  const routes = [...setup.matchAll(/"((?:GET|POST|PATCH|DELETE) \/(?:api|internal)\/[^"]+)"/g)].map((m) => m[1]);
  expect(routes.length).toBeGreaterThanOrEqual(20);
  const covered = new Set(requests.map(routeKey));
  for (const route of routes) expect(covered).toContain(route);
});

test('every request checks its answer with at least one pm.test', () => {
  for (const r of requests) expect(testsOf(r)).toContain('pm.test(');
});

test('invalid cases are covered: no token, a missing record and a bad body', () => {
  const all = requests.map(testsOf).join('\n');
  expect(all).toContain('pm.response.to.have.status(401)');
  expect(all).toContain('pm.response.to.have.status(404)');
  expect(all).toContain('pm.response.to.have.status(400)');
});

test('the environment points at the local test API and npm scripts start it and run newman and k6', () => {
  expect(environment.values.find((v) => v.key === 'baseUrl').value).toBe('http://localhost:3199');
  expect(pkg.scripts['test:server']).toBe('node scripts/test-server.js');
  expect(pkg.scripts['test:postman']).toContain('newman run tests/postman/rent-maintenance.postman_collection.json');
  expect(pkg.scripts['test:load']).toContain('k6 run tests/load/k6-dashboard.js');
});

test('the k6 load test only reads, and takes the login from K6_EMAIL and K6_PASSWORD (no built-in account)', () => {
  expect(k6).toContain('__ENV.K6_EMAIL');
  expect(k6).toContain('__ENV.K6_PASSWORD');
  expect(k6).not.toMatch(/example\.com|Rental#2026/);
  expect(k6).not.toMatch(/http\.(post|patch|put|del)\(`\$\{BASE\}\/api\/(?!auth\/login)/);
});

test('the k6 load test has pass/fail thresholds', () => {
  expect(k6).toContain("http_req_failed: ['rate<0.01']");
  expect(k6).toContain("http_req_duration: ['p(95)<800']");
  expect(k6).toContain('vus: 20');
});
