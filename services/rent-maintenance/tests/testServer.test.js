const { spawn } = require('child_process');
const path = require('path');

test('npm run test:server starts a throwaway API with test data on port 3199, never touching .env or Neon', async () => {
  const child = spawn('node', ['scripts/test-server.js'], {
    cwd: path.join(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: 'postgresql://must-not-be-used/neon', TEST_SERVER_PORT: '3198' }
  });
  try {
    let health = null;
    for (let i = 0; i < 40 && !health; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      health = await fetch('http://localhost:3198/api/rm/health').then((r) => r.json()).catch(() => null);
    }
    expect(health).toMatchObject({ status: 'ok', storage: 'pglite' });
    const login = await fetch('http://localhost:3198/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'landlord@example.com', password: 'Rental#2026' })
    });
    expect(login.status).toBe(200);
  } finally {
    child.kill();
  }
});
