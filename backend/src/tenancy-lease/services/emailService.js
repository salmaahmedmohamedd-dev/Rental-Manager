// External API #1: Brevo transactional email (REST).
// API key comes from Secrets Manager, sender address from SSM Parameter Store.
// Failure never breaks the app: sendEmail returns false and the in-app notification stays.
const { SecretsManagerClient, GetSecretValueCommand } = require('@aws-sdk/client-secrets-manager');
const { SSMClient, GetParameterCommand } = require('@aws-sdk/client-ssm');

const KEY_SECRET = process.env.BREVO_SECRET_NAME || 'brevo/api-key';
const SENDER_PARAM = '/rental-manager/tenancy/sender-email';

const awsOpts = () => ({
  region: process.env.AWS_REGION || 'us-east-1',
  ...(process.env.AWS_ENDPOINT_URL ? { endpoint: process.env.AWS_ENDPOINT_URL } : {}),
});

let cache = null; // only successful lookups are cached
async function config() {
  if (cache) return cache;
  if (process.env.NODE_ENV === 'test') return null; // tests never call AWS or Brevo
  try {
    const [secret, param] = await Promise.all([
      new SecretsManagerClient(awsOpts()).send(new GetSecretValueCommand({ SecretId: KEY_SECRET })),
      new SSMClient(awsOpts()).send(new GetParameterCommand({ Name: SENDER_PARAM })),
    ]);
    cache = { apiKey: secret.SecretString, sender: param.Parameter.Value };
    return cache;
  } catch (err) {
    console.error('[email] not configured:', err.name);
    return null;
  }
}

const isConfigured = async () => Boolean(await config());

async function sendEmail({ to, subject, text }) {
  const cfg = await config();
  if (!cfg || !to) return false;
  try {
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json', 'api-key': cfg.apiKey },
      body: JSON.stringify({
        sender: { name: 'Property Rental Manager', email: cfg.sender },
        to: [{ email: to }],
        subject,
        textContent: text,
      }),
    });
    if (!res.ok) { console.error('[email] Brevo returned status', res.status); return false; }
    return true;
  } catch (err) {
    console.error('[email] send failed:', err.name);
    return false;
  }
}

module.exports = { sendEmail, isConfigured };
