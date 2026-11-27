const { mockClient } = require('aws-sdk-client-mock');
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const secrets = require('../lib/secrets');
const { ready, resetReady } = require('../lib/ready');

const sm = mockClient(SecretsManagerClient);
const saved = { url: process.env.DATABASE_URL, jwt: process.env.JWT_SECRET };
beforeEach(() => { sm.reset(); secrets.reset(); resetReady(); delete process.env.APP_SECRET_ID; });
afterEach(() => {
  if (saved.url === undefined) delete process.env.DATABASE_URL; else process.env.DATABASE_URL = saved.url;
  process.env.JWT_SECRET = saved.jwt;
});
afterAll(() => sm.restore());

test('without APP_SECRET_ID nothing is fetched and the environment is left alone', async () => {
  await ready();
  expect(sm.calls()).toHaveLength(0);
  expect(process.env.JWT_SECRET).toBe('test-secret');
});

test('the secret fills DATABASE_URL and JWT_SECRET once', async () => {
  process.env.APP_SECRET_ID = 'rental/rm/app';
  sm.on(GetSecretValueCommand).resolves({ SecretString: JSON.stringify({ DATABASE_URL: 'postgresql://x/y', JWT_SECRET: 'from-secret' }) });
  await ready();
  await ready();
  expect(sm.commandCalls(GetSecretValueCommand)).toHaveLength(1);
  expect(sm.commandCalls(GetSecretValueCommand)[0].args[0].input).toEqual({ SecretId: 'rental/rm/app' });
  expect(process.env.DATABASE_URL).toBe('postgresql://x/y');
  expect(process.env.JWT_SECRET).toBe('from-secret');
});

test('a secret that cannot be read gives CONFIG_UNAVAILABLE, and the next call tries again', async () => {
  process.env.APP_SECRET_ID = 'rental/rm/app';
  sm.on(GetSecretValueCommand).rejectsOnce(new Error('AccessDenied'))
    .resolves({ SecretString: JSON.stringify({ JWT_SECRET: 'later' }) });
  await expect(ready()).rejects.toMatchObject({ status: 500, code: 'CONFIG_UNAVAILABLE' });
  await ready();
  expect(process.env.JWT_SECRET).toBe('later');
});

test('a Secrets Manager call that never answers gives CONFIG_UNAVAILABLE within the time limit', async () => {
  process.env.APP_SECRET_ID = 'rental/rm/app';
  sm.on(GetSecretValueCommand).callsFake(() => new Promise(() => {}));
  const started = Date.now();
  await expect(ready()).rejects.toMatchObject({ code: 'CONFIG_UNAVAILABLE' });
  expect(Date.now() - started).toBeLessThan(4000);
});
