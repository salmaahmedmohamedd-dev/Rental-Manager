const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');

const { withTimeout } = require('./timeout');

const KEYS = ['DATABASE_URL', 'JWT_SECRET', 'INTERNAL_JOBS_SECRET', 'INTERNAL_SECRET'];
const TIMEOUT_MS = 2500;
let loaded = false;
let client = null;

function secretsManager() {
  if (!client) client = new SecretsManagerClient({ region: process.env.AWS_REGION || 'us-east-1' });
  return client;
}

async function load() {
  const secretId = process.env.APP_SECRET_ID;
  if (!secretId || loaded) return;
  const result = await withTimeout(secretsManager().send(new GetSecretValueCommand({ SecretId: secretId })), TIMEOUT_MS, 'Secrets Manager');
  const values = JSON.parse(result.SecretString || '{}');
  for (const key of KEYS) {
    if (values[key]) process.env[key] = values[key];
  }
  loaded = true;
}

function reset() {
  loaded = false;
}

module.exports = { load, reset };
