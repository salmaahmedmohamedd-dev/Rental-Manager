const { SSMClient, GetParametersByPathCommand } = require('@aws-sdk/client-ssm');
const log = require('./log');
const { withTimeout } = require('./timeout');

const DEFAULTS = { cacheTtlSeconds: 60, rateLimitPerMinute: 120, writeLimitPerMinute: 30, maxPhotoMb: 5, pdfExport: true };
const PARAMETERS = {
  'cache-ttl-seconds': 'cacheTtlSeconds',
  'rate-limit-per-minute': 'rateLimitPerMinute',
  'write-limit-per-minute': 'writeLimitPerMinute',
  'max-photo-mb': 'maxPhotoMb',
  'flags/pdf-export': 'pdfExport'
};
const REFRESH_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 2500;

let values = { ...DEFAULTS };
let loadedAt = 0;
let client = null;

function ssm() {
  if (!client) client = new SSMClient({ region: process.env.AWS_REGION || 'us-east-1' });
  return client;
}

function parse(name, raw) {
  if (typeof DEFAULTS[name] === 'boolean') {
    if (raw === 'true' || raw === 'false') return raw === 'true';
    return undefined;
  }
  const number = Number(raw);
  return Number.isInteger(number) && number > 0 ? number : undefined;
}

async function readAll(prefix) {
  const found = {};
  let NextToken;
  do {
    const page = await ssm().send(new GetParametersByPathCommand({ Path: prefix, Recursive: true, WithDecryption: true, NextToken }));
    for (const parameter of page.Parameters || []) found[parameter.Name.slice(prefix.length)] = parameter.Value;
    NextToken = page.NextToken;
  } while (NextToken);
  return found;
}

async function load() {
  const prefix = process.env.SSM_PREFIX;
  if (!prefix || Date.now() - loadedAt < REFRESH_MS) return;
  try {
    const found = await withTimeout(readAll(prefix), TIMEOUT_MS, 'SSM');
    const next = { ...DEFAULTS };
    for (const [parameter, name] of Object.entries(PARAMETERS)) {
      const value = parse(name, found[parameter]);
      if (value !== undefined) next[name] = value;
    }
    values = next;
  } catch (error) {
    log.warn(`[settings] SSM not reachable, keeping current values: ${error.message}`);
  }
  loadedAt = Date.now();
}

function get(name) {
  return values[name];
}

function override(changes) {
  values = { ...values, ...changes };
}

function reset() {
  values = { ...DEFAULTS };
  loadedAt = 0;
}

module.exports = { load, get, override, reset, DEFAULTS };
