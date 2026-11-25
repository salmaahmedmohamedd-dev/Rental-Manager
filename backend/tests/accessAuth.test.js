// Access & Property service - login / register / me (owner: Miriam).
const request = require('supertest');
const accessApp = require('../src/accessApp');
const app = require('../src/app');
const db = require('../src/db/pool');
const { migrate } = require('../src/db/migrate');
const { createTestDatabase, dropTestDatabase } = require('./helpers/testDb');
const { hashPassword } = require('../src/access-property/auth/password');

let testDb;
const auth = (t) => ({ Authorization: `Bearer ${t}` });

beforeAll(async () => {
  testDb = await createTestDatabase();
  process.env.DATABASE_URL = testDb.url;
  await migrate();
});
afterAll(async () => {
  await db.close();
  if (testDb) await dropTestDatabase(testDb);
});

describe('POST /api/auth/register', () => {
  test('creates a landlord, stores a hash (not the password) and returns a token', async () => {
    const res = await request(accessApp).post('/api/auth/register')
      .send({ name: 'Mona Landlord', email: '  Mona@Example.com ', password: 'secret123' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ name: 'Mona Landlord', email: 'mona@example.com', role: 'landlord', status: 'active' });
    expect(res.body.token).toEqual(expect.any(String));
    const row = (await db.query("select password_hash from access.users where email = 'mona@example.com'")).rows[0];
    expect(row.password_hash).toMatch(/^scrypt\$/);
    expect(row.password_hash).not.toContain('secret123');
  });
  test('rejects a duplicate email with 409', async () => {
    const res = await request(accessApp).post('/api/auth/register').send({ name: 'X', email: 'mona@example.com', password: 'secret123' });
    expect(res.status).toBe(409);
  });
  test('validates input', async () => {
    const res = await request(accessApp).post('/api/auth/register').send({ name: '', email: 'bad', password: '123' });
    expect(res.status).toBe(400);
    expect(res.body.errors).toHaveLength(3);
  });
  test('never lets anyone register as manager or tenant', async () => {
    const res = await request(accessApp).post('/api/auth/register').send({ name: 'Sneaky', email: 'sneaky@x.com', password: 'secret123', role: 'manager' });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('landlord');
  });
});

describe('POST /api/auth/login', () => {
  test('logs in with the right password (email is case-insensitive)', async () => {
    const res = await request(accessApp).post('/api/auth/login').send({ email: 'MONA@example.com', password: 'secret123' });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('mona@example.com');
  });
  test('wrong password and unknown email give the same 401', async () => {
    const a = await request(accessApp).post('/api/auth/login').send({ email: 'mona@example.com', password: 'wrong-pass' });
    const b = await request(accessApp).post('/api/auth/login').send({ email: 'nobody@example.com', password: 'secret123' });
    expect(a.status).toBe(401);
    expect(b.status).toBe(401);
    expect(a.body).toEqual(b.body);
  });
  test('a manager created by the landlord can log in; a suspended one cannot', async () => {
    const hash = await hashPassword('manager123');
    await db.query("insert into access.users (name, email, password_hash, role) values ('Man', 'man@x.com', $1, 'manager')", [hash]);
    await db.query("insert into access.users (name, email, password_hash, role, status) values ('Old', 'old@x.com', $1, 'manager', 'suspended')", [hash]);
    expect((await request(accessApp).post('/api/auth/login').send({ email: 'man@x.com', password: 'manager123' })).body.user.role).toBe('manager');
    expect((await request(accessApp).post('/api/auth/login').send({ email: 'old@x.com', password: 'manager123' })).status).toBe(403);
  });
  test('users without a password (seeded rows) cannot log in', async () => {
    await db.query("insert into access.users (name, email, role) values ('Seed', 'seed@x.com', 'tenant')");
    expect((await request(accessApp).post('/api/auth/login').send({ email: 'seed@x.com', password: 'anything1' })).status).toBe(401);
  });
  test('blocks after 10 failed attempts', async () => {
    for (let i = 0; i < 10; i++) await request(accessApp).post('/api/auth/login').send({ email: 'brute@x.com', password: 'nope-nope' });
    expect((await request(accessApp).post('/api/auth/login').send({ email: 'brute@x.com', password: 'nope-nope' })).status).toBe(429);
  });
});

describe('GET /api/auth/me and tokens across services', () => {
  test('returns the current user for a valid token, 401 without one', async () => {
    const { body } = await request(accessApp).post('/api/auth/login').send({ email: 'mona@example.com', password: 'secret123' });
    const me = await request(accessApp).get('/api/auth/me').set(auth(body.token));
    expect(me.status).toBe(200);
    expect(me.body.user.email).toBe('mona@example.com');
    expect((await request(accessApp).get('/api/auth/me')).status).toBe(401);
    expect((await request(accessApp).get('/api/auth/me').set(auth('garbage'))).status).toBe(401);
  });
  test("the login token is accepted by Salma's tenancy routes, and /api/auth is reachable in the combined app", async () => {
    const login = await request(app).post('/api/auth/login').send({ email: 'mona@example.com', password: 'secret123' });
    expect(login.status).toBe(200);
    const notes = await request(app).get('/api/notifications').set(auth(login.body.token));
    expect(notes.status).toBe(200);
  });
});
