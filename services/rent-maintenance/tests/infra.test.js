const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const INFRA = path.join(__dirname, '..', '..', '..', 'infra', 'rent-maintenance');
const hasZsh = spawnSync('zsh', ['-c', 'true']).status === 0;

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'rm-infra-'));
}

test('config.sh knows its own folder when sourced from bash', () => {
  const out = execFileSync('bash', ['-c', `source "${INFRA}/config.sh" && printf '%s' "$INFRA_DIR"`]).toString();
  expect(fs.realpathSync(out)).toBe(fs.realpathSync(INFRA));
});

test('api_url builds the Floci API Gateway address that Floci actually routes (localhost.floci.io)', () => {
  const out = execFileSync('bash', ['-c', `source "${INFRA}/config.sh" && api_url abc123`]).toString().trim();
  expect(out).toBe('http://abc123.execute-api.localhost.floci.io:4566');
});

test('env_value reads .env values without Windows line endings (review fix)', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, '.env'), 'JWT_SECRET=abc\r\nDATABASE_URL="postgresql://u:p@host/db"\r\n');
  const out = execFileSync('bash', ['-c',
    `source "${INFRA}/config.sh" && SERVICE_DIR="${dir}" && printf '[%s][%s]' "$(env_value JWT_SECRET)" "$(env_value DATABASE_URL)"`
  ]).toString();
  expect(out).toBe('[abc][postgresql://u:p@host/db]');
});

(hasZsh ? test : test.skip)('vars.sh can be sourced from zsh, the default macOS shell (review fix)', () => {
  const bin = tempDir();
  fs.writeFileSync(path.join(bin, 'aws'), '#!/bin/sh\necho None\n');
  fs.chmodSync(path.join(bin, 'aws'), 0o755);
  const result = spawnSync('zsh', ['-c', `source "${INFRA}/vars.sh"`], {
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` }
  });
  expect(result.stderr.toString()).not.toMatch(/config\.sh/);
  expect(result.stdout.toString()).toContain('No API named rental-manager-api found');
});

test('env_value returns an empty value for a missing key without stopping a strict script', () => {
  const dir = tempDir();
  fs.writeFileSync(path.join(dir, '.env'), 'JWT_SECRET=abc\n');
  const out = execFileSync('bash', ['-c',
    `set -euo pipefail; source "${INFRA}/config.sh"; SERVICE_DIR="${dir}"; V="$(env_value SENDGRID_API_KEY)"; printf 'after[%s]' "$V"`
  ]).toString();
  expect(out).toBe('after[]');
});

describe('full Floci architecture in setup.sh', () => {
  const setup = fs.readFileSync(path.join(INFRA, 'setup.sh'), 'utf8');
  const check = fs.readFileSync(path.join(INFRA, 'check.sh'), 'utf8');
  const deploy = fs.readFileSync(path.join(INFRA, 'deploy.sh'), 'utf8');
  const compose = fs.readFileSync(path.join(INFRA, '..', 'floci', 'docker-compose.yml'), 'utf8');
  const policy = (name) => JSON.parse(fs.readFileSync(path.join(INFRA, 'iam', `${name}.json`), 'utf8'));
  const actions = (doc) => doc.Statement.flatMap((s) => [].concat(s.Action));
  const config = (name) => execFileSync('bash', ['-c', `source "${INFRA}/config.sh" && printf '%s' "$${name}"`]).toString();

  test('config.sh names every new resource', () => {
    expect(config('KMS_ALIAS')).toBe('alias/rental-rm');
    expect(config('SECRET_ID')).toBe('rental/rm/app');
    expect(config('SSM_PREFIX')).toBe('/rental/rm/');
    expect(config('CACHE_ID')).toBe('rm-cache');
    expect(config('ALERTS_TOPIC')).toBe('rm-alerts');
    expect(config('STATE_MACHINE')).toBe('rm-monthly-rent');
    expect(config('STEP_TASKS')).toBe('rm-step-tasks');
    expect(config('WAF_NAME')).toBe('rm-waf');
    expect(config('QUEUES')).toContain('rm-alerts-queue');
  });

  test.each([
    ['KMS key and alias', /aws kms create-key[\s\S]*aws kms create-alias --alias-name "\$KMS_ALIAS"/],
    ['secret encrypted with the KMS key', /aws secretsmanager create-secret --name "\$SECRET_ID"[^\n]*--kms-key-id "\$KMS_ALIAS"/],
    ['secret value updated on every run', /aws secretsmanager put-secret-value --secret-id "\$SECRET_ID"/],
    ['SSM parameters', /aws ssm put-parameter --name "\$SSM_PREFIX\$name"/],
    ['buckets encrypted with KMS', /aws:kms[\s\S]*put-bucket-encryption[^\n]*\$ENCRYPTION/],
    ['report PDFs expire after 30 days', /put-bucket-lifecycle-configuration --bucket "\$REPORTS_BUCKET"/],
    ['SNS topic', /aws sns create-topic --name "\$ALERTS_TOPIC"/],
    ['SNS fans out to the alerts queue', /aws sns subscribe --topic-arn "\$ALERTS_TOPIC_ARN" --protocol sqs/],
    ['ElastiCache Redis cluster', /aws elasticache create-cache-cluster --cache-cluster-id "\$CACHE_ID" --engine redis/],
    ['WAF web ACL', /aws wafv2 create-web-acl --name "\$WAF_NAME" --scope REGIONAL/],
    ['WAF rate-based rule', /RateBasedStatement/],
    ['API Gateway stage throttling', /update-stage[\s\S]*ThrottlingBurstLimit=50,ThrottlingRateLimit=20/],
    ['Step Functions state machine', /aws stepfunctions create-state-machine --name "\$STATE_MACHINE"/],
    ['monthly schedule starts the state machine', /schedule rm-generate-rent 'cron\(0 1 1 \* \? \*\)' "\$STATE_MACHINE_ARN"/],
    ['X-Ray active tracing', /--tracing-config Mode=Active/],
    ['DLQ alarms', /put-metric-alarm[\s\S]*ApproximateNumberOfMessagesVisible/],
    ['API error alarm', /--alarm-name rm-api-errors/],
    ['workflow failure alarm', /--alarm-name rm-monthly-rent-failed/]
  ])('setup.sh: %s', (name, pattern) => {
    expect(setup).toMatch(pattern);
  });

  test('the Lambdas get the secret id, not the secrets, plus the new settings', () => {
    const start = setup.indexOf('Variables: {');
    const env = setup.slice(start, setup.indexOf('} }));', start));
    expect(env).not.toMatch(/DATABASE_URL|JWT_SECRET/);
    for (const name of ['APP_SECRET_ID', 'SSM_PREFIX', 'REDIS_URL', 'XRAY_ENABLED', 'ALERTS_TOPIC_ARN']) expect(env).toContain(name);
  });

  test('the step tasks Lambda is deployed and kept up to date', () => {
    expect(setup).toMatch(/deploy_function "\$STEP_TASKS" workers\/stepTasks\.handler/);
    expect(deploy).toContain('$STEP_TASKS');
  });

  test('a Redis on localhost:6379 is available so the API on the PC can use the cache', () => {
    const teamSetup = path.join(INFRA, '..', 'floci', 'access-setup.sh');
    const teamRedis = fs.existsSync(teamSetup) && /-p 6379:6379 redis/.test(fs.readFileSync(teamSetup, 'utf8'));
    expect(compose.includes('"6379:6379"') || teamRedis).toBe(true);
  });

  test('Floci keeps up to 20 warm containers per function, so a load of 20 users does not cold-start on every request', () => {
    expect(compose).toMatch(/FLOCI_SERVICES_LAMBDA_WARM_POOL_MAX_PER_FUNCTION["']?\s*[:=]\s*["']?20\b/);
  });

  test('IAM: each function may use exactly the new services it needs', () => {
    for (const name of ['rm-api', 'rm-rent-worker', 'rm-reports-worker', 'rm-step-tasks']) {
      const list = actions(policy(`${name}-policy`));
      expect(list).toEqual(expect.arrayContaining(['secretsmanager:GetSecretValue', 'kms:Decrypt', 'ssm:GetParametersByPath', 'xray:PutTraceSegments']));
    }
    expect(actions(policy('rm-step-tasks-policy'))).toContain('sns:Publish');
    expect(actions(policy('rm-sfn-policy'))).toContain('lambda:InvokeFunction');
    expect(actions(policy('scheduler-policy'))).toContain('states:StartExecution');
    expect(policy('trust-sfn').Statement[0].Principal.Service).toBe('states.amazonaws.com');
  });

  test('check.sh only reads the API, and takes the login from CHECK_EMAIL / CHECK_PASSWORD or asks for it', () => {
    expect(check).not.toMatch(/example\.com|Rental#2026/);
    for (const write of ['call POST /api/payments', 'call POST /api/maintenance ', 'call POST /api/reports/export']) {
      expect(check).not.toContain(write);
    }
    expect(check).toContain('CHECK_EMAIL');
    expect(check).toContain('CHECK_PASSWORD');
    expect(check).toMatch(/read -r -s/);
  });

  test('check.sh never empties a queue, so real alerts are not lost', () => {
    expect(check).not.toContain('purge-queue');
    expect(check).toContain('CHECK_TOKEN');
  });

  test('check.sh proves each new box', () => {
    for (const word of ['KMS', 'Secrets Manager', 'SSM', 'ElastiCache', 'WAF', 'throttling', 'Step Functions', 'SNS', 'alarms', 'X-Ray', 'encrypted']) {
      expect(check).toContain(word);
    }
  });
});
