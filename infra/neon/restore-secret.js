// Local-only tooling script (not part of the Lambda package): loads DATABASE_URL via dotenv
// and sends it straight to Secrets Manager on Floci. Never logs, returns, or echoes the value -
// not even in an error path (some SDK error messages can embed the request payload).
require('dotenv').config({ path: require('path').join(__dirname, '..', '..', 'backend', '.env') });
const { SecretsManagerClient, PutSecretValueCommand, CreateSecretCommand } = require('@aws-sdk/client-secrets-manager');

async function main() {
  const value = process.env.DATABASE_URL;
  if (!value) {
    console.error('DATABASE_URL not set in backend/.env');
    process.exit(1);
  }
  const client = new SecretsManagerClient({ endpoint: 'http://localhost:4566', region: 'us-east-1' });
  try {
    await client.send(new PutSecretValueCommand({ SecretId: 'neon/database-url', SecretString: value }));
    console.log('Secret updated (value not shown).');
  } catch (err) {
    if (err.name === 'ResourceNotFoundException') {
      await client.send(new CreateSecretCommand({ Name: 'neon/database-url', SecretString: value }));
      console.log('Secret created (value not shown).');
    } else {
      console.error('Failed:', err.name);
      process.exit(1);
    }
  }
}
main();
