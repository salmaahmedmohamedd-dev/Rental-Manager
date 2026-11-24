// Where the database connection string comes from:
//   - locally / tests: the DATABASE_URL environment variable (loaded by dotenv in server.js)
//   - inside Lambda:   AWS Secrets Manager, secret name in SECRET_NAME (e.g. "neon/database-url")
// The value is never logged, printed or returned to a client.
let cached = null;

async function resolveDatabaseUrl() {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  if (cached) return cached;
  const secretId = process.env.SECRET_NAME;
  if (!secretId) throw new Error('Set DATABASE_URL (local) or SECRET_NAME (Lambda)');

  const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
  // On Floci the SDK must be pointed at the emulator. AWS_ENDPOINT_URL is read by SDK v3 automatically,
  // but we pass it explicitly so the behaviour is visible. On real AWS leave it unset.
  const client = new SecretsManagerClient({
    region: process.env.AWS_REGION || 'us-east-1',
    ...(process.env.AWS_ENDPOINT_URL ? { endpoint: process.env.AWS_ENDPOINT_URL } : {}),
  });
  const res = await client.send(new GetSecretValueCommand({ SecretId: secretId }));
  if (!res.SecretString) throw new Error('Secret has no string value');
  cached = res.SecretString.trim();
  return cached;
}

module.exports = { resolveDatabaseUrl };
