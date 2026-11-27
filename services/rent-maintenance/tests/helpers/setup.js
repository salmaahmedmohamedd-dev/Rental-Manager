const { initLocalDb, closeDb } = require('../../lib/db');
const { signToken } = require('../../lib/auth');
const path = require('path');
const { users } = require('./fixtures');

const TEST_DATA = path.join(__dirname, '..', 'fixtures', 'test-data.sql');

afterAll(async () => {
  await closeDb();
});

async function freshApp() {
  await initLocalDb({ dataDir: null, seedFile: TEST_DATA });
  return require('../../app');
}

function tokenFor(userOrKey) {
  const user = typeof userOrKey === 'string' ? users[userOrKey] : userOrKey;
  return `Bearer ${signToken(user)}`;
}

module.exports = { freshApp, tokenFor, TEST_DATA };
