// Settings of the Access service, read from AWS SSM Parameter Store (Floci locally).
// Falls back to an environment variable, then to a default, so local runs and tests need no AWS.
//   SSM name: <SSM_PREFIX>/<name>   e.g. /rental-manager/access/vacancy-threshold-days
const TTL_MS = 5 * 60 * 1000;
const cache = new Map();
let client = null;

function ssm() {
  if (!client) {
    const { SSMClient } = require('@aws-sdk/client-ssm');
    client = new SSMClient({
      region: process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'us-east-1',
      ...(process.env.AWS_ENDPOINT_URL ? { endpoint: process.env.AWS_ENDPOINT_URL } : {}),
    });
  }
  return client;
}

/** Number setting: SSM -> env var -> default. Cached for 5 minutes per Lambda container. */
async function getNumber(name, envVar, fallback) {
  const hit = cache.get(name);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;

  let value = Number(process.env[envVar]);
  if (!Number.isFinite(value) || value <= 0) value = fallback;
  if (process.env.SSM_PREFIX) {
    try {
      const { GetParameterCommand } = require('@aws-sdk/client-ssm');
      const res = await ssm().send(new GetParameterCommand({ Name: `${process.env.SSM_PREFIX}/${name}` }));
      const n = Number(res.Parameter?.Value);
      if (Number.isFinite(n) && n > 0) value = n;
    } catch (err) {
      console.warn(`[settings] ${name}: SSM unavailable, using ${value} (${err.name})`);
    }
  }
  cache.set(name, { value, at: Date.now() });
  return value;
}

const clearCache = () => cache.clear();
module.exports = { getNumber, clearCache };
