#!/usr/bin/env bash
# Access & Property service (Miriam) - deploys the service on Floci like it runs on AWS:
#
#   Secrets Manager  "access/database-url"   <- DATABASE_URL from backend/.env (never printed)
#   IAM              role "lambda-exec-role" and "sfn-exec-role"
#   Lambda           "rental-manager-access" (src/accessLambda.handler = accessApp in serverless-http)
#   API Gateway v2   the team's shared HTTP API "rental-manager-api" (created if it doesn't exist yet).
#                    This script only adds the Access routes -> the Access Lambda:
#                    /api/auth/*, /api/properties*, /api/units/*, /api/managers*, /api/vacancies, /api/accounts/*
#                    Tenancy (Salma) and Rent (Mazen) add their routes to the same API with their own scripts.
#   Step Functions   "access-vacancy-check-loop": calls POST /internal/jobs/vacancy-check on the Lambda,
#                    waits VACANCY_LOOP_SECONDS (default 86400 = once a day), repeats.
#                    (A loop because Floci does not fire EventBridge schedules - same approach as Salma's.)
#
# Run access-setup.sh first (SSM, EventBridge, SQS, SNS, Redis). Then, from the repo root in Git Bash:
#   bash infra/floci/access-deploy.sh
# Safe to run again: it updates the code and settings of what already exists.
set -euo pipefail
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-us-east-1}"
cd "$(dirname "$0")/../.."
ROOT="$(pwd)"
FLOCI="${AWS_ENDPOINT_URL:-http://localhost:4566}"
EP="--endpoint-url $FLOCI"
REGION="$AWS_DEFAULT_REGION"
ACCOUNT=000000000000
FN=rental-manager-access
API_NAME=rental-manager-api   # ONE gateway for the whole team; each service adds only its own routes
SM_NAME=access-vacancy-check-loop
SECRET_NAME=access/database-url
LOOP_SECONDS="${VACANCY_LOOP_SECONDS:-86400}"
FN_ARN="arn:aws:lambda:$REGION:$ACCOUNT:function:$FN"

# Windows paths for aws.exe / tar.exe when running in Git Bash (no-op on Linux/macOS)
winpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else echo "$1"; fi; }
envval() { grep -E "^$1=" backend/.env | tail -1 | cut -d= -f2- | tr -d '\r'; }

for k in DATABASE_URL JWT_SECRET INTERNAL_JOBS_SECRET; do
  if [ -z "$(envval $k)" ]; then echo "$k is empty in backend/.env" >&2; exit 1; fi
done
JOBS_SECRET="$(envval INTERNAL_JOBS_SECRET)"
WORK="$(mktemp -d)"
# On Windows, give Node/aws.exe the real Windows path (C:/Users/.../Temp/...), not /tmp/...
if command -v cygpath >/dev/null 2>&1; then WORK="$(cygpath -m "$WORK")"; fi
trap 'rm -rf "$WORK"' EXIT

echo "==> Secrets Manager: $SECRET_NAME (value not shown)"
(cd backend && SECRET_ID="$SECRET_NAME" FLOCI="$FLOCI" node -e '
require("dotenv").config();
const { SecretsManagerClient, PutSecretValueCommand, CreateSecretCommand } = require("@aws-sdk/client-secrets-manager");
const c = new SecretsManagerClient({ endpoint: process.env.FLOCI, region: process.env.AWS_DEFAULT_REGION || "us-east-1" });
const id = process.env.SECRET_ID, v = process.env.DATABASE_URL;
c.send(new PutSecretValueCommand({ SecretId: id, SecretString: v }))
  .then(() => console.log("    updated"))
  .catch((e) => e.name === "ResourceNotFoundException"
    ? c.send(new CreateSecretCommand({ Name: id, SecretString: v })).then(() => console.log("    created"))
    : Promise.reject(new Error(e.name)))
  .catch((e) => { console.error("    failed:", e.message); process.exit(1); });')

echo "==> IAM roles"
for pair in "lambda-exec-role:lambda.amazonaws.com" "sfn-exec-role:states.amazonaws.com"; do
  role="${pair%%:*}"; svc="${pair#*:}"
  if aws $EP iam get-role --role-name "$role" >/dev/null 2>&1; then echo "    $role exists"
  else aws $EP iam create-role --role-name "$role" --assume-role-policy-document \
      "{\"Version\":\"2012-10-17\",\"Statement\":[{\"Effect\":\"Allow\",\"Principal\":{\"Service\":\"$svc\"},\"Action\":\"sts:AssumeRole\"}]}" >/dev/null
    echo "    created $role"; fi
done

echo "==> Building the Lambda package (production dependencies only)"
B="$WORK/build"; mkdir -p "$B/src"
cp backend/package.json backend/package-lock.json "$B/"
cp -r backend/src/db backend/src/config backend/src/shared backend/src/access-property "$B/src/"
cp backend/src/accessApp.js backend/src/accessLambda.js "$B/src/"
(cd "$B" && npm ci --omit=dev --silent --no-audit --no-fund)
ZIP="$WORK/access-service.zip"
if command -v zip >/dev/null 2>&1; then (cd "$B" && zip -qr "$ZIP" src node_modules package.json)
else (cd "$B" && /c/Windows/System32/tar.exe -a -c -f "$(winpath "$ZIP")" src node_modules package.json); fi
echo "    $(du -h "$ZIP" | cut -f1)"

node -e '
const [file, jobs] = process.argv.slice(1);
const fs = require("fs");
const env = {};
for (const l of fs.readFileSync("backend/.env", "utf8").split(/\r?\n/)) { const m = l.match(/^([A-Z_]+)=(.*)$/); if (m) env[m[1]] = m[2]; }
const Variables = {
  SECRET_NAME: "access/database-url",
  JWT_SECRET: env.JWT_SECRET, INTERNAL_SECRET: env.INTERNAL_SECRET || jobs, INTERNAL_JOBS_SECRET: jobs,
  SSM_PREFIX: env.SSM_PREFIX || "/rental-manager/access", EVENT_BUS_NAME: env.EVENT_BUS_NAME || "rental-events",
  REDIS_URL: "redis://host.docker.internal:6379", CLIENT_ORIGIN: "*", NODE_OPTIONS: "--enable-source-maps",
  REMINDER_TOPIC_ARN: env.REMINDER_TOPIC_ARN,   // team notification topic (Salma) - vacancy alerts become in-app + email notifications
};
fs.writeFileSync(file, JSON.stringify({ Variables }));' "$WORK/env.json" "$JOBS_SECRET"
ENVFILE="file://$(winpath "$WORK/env.json")"

echo "==> Lambda $FN"
if aws $EP lambda get-function --function-name "$FN" >/dev/null 2>&1; then
  aws $EP lambda update-function-code --function-name "$FN" --zip-file "fileb://$(winpath "$ZIP")" >/dev/null
  aws $EP lambda wait function-updated --function-name "$FN" 2>/dev/null || true
  aws $EP lambda update-function-configuration --function-name "$FN" --environment "$ENVFILE" --timeout 30 >/dev/null
  echo "    updated"
else
  aws $EP lambda create-function --function-name "$FN" --runtime nodejs20.x \
    --role "arn:aws:iam::$ACCOUNT:role/lambda-exec-role" --handler src/accessLambda.handler \
    --zip-file "fileb://$(winpath "$ZIP")" --timeout 30 --memory-size 512 --environment "$ENVFILE" >/dev/null
  echo "    created"
fi
aws $EP lambda wait function-active --function-name "$FN" 2>/dev/null || true

echo "==> API Gateway HTTP API $API_NAME"
API_ID=$(aws $EP apigatewayv2 get-apis --query "Items[?Name=='$API_NAME'].ApiId | [0]" --output text)
if [ -z "$API_ID" ] || [ "$API_ID" = "None" ]; then
  API_ID=$(aws $EP apigatewayv2 create-api --name "$API_NAME" --protocol-type HTTP --query ApiId --output text)
  echo "    created api $API_ID"
else echo "    api $API_ID exists"; fi
# Our integration = the one pointing at the Access Lambda (other services have their own on the same API)
INT_ID=$(aws $EP apigatewayv2 get-integrations --api-id "$API_ID" --output json | node -e '
let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const i=(JSON.parse(s||"{}").Items||[]).find(x=>String(x.IntegrationUri||"").includes(process.argv[1]));console.log(i?i.IntegrationId:"None")})' "$FN")
if [ -z "$INT_ID" ] || [ "$INT_ID" = "None" ]; then
  INT_ID=$(aws $EP apigatewayv2 create-integration --api-id "$API_ID" --integration-type AWS_PROXY \
    --integration-uri "$FN_ARN" --payload-format-version 2.0 --query IntegrationId --output text)
fi
EXISTING=$(aws $EP apigatewayv2 get-routes --api-id "$API_ID" --query "Items[].RouteKey" --output text)
for path in "/api/auth/{proxy+}" "/api/properties" "/api/properties/{proxy+}" "/api/units/{proxy+}" \
            "/api/managers" "/api/managers/{proxy+}" "/api/vacancies" "/api/accounts/{proxy+}"; do
  if ! echo "$EXISTING" | tr '\t' '\n' | grep -qxF "ANY $path"; then
    aws $EP apigatewayv2 create-route --api-id "$API_ID" --route-key "ANY $path" --target "integrations/$INT_ID" >/dev/null
  fi
done
if ! aws $EP apigatewayv2 get-stage --api-id "$API_ID" --stage-name '$default' >/dev/null 2>&1; then
  aws $EP apigatewayv2 create-stage --api-id "$API_ID" --stage-name '$default' --auto-deploy >/dev/null
fi
aws $EP lambda add-permission --function-name "$FN" --statement-id apigw-invoke --action lambda:InvokeFunction \
  --principal apigateway.amazonaws.com >/dev/null 2>&1 || true
API_URL="http://$API_ID.execute-api.localhost.floci.io:4566"
echo "    routes: /api/auth/*, /api/properties*, /api/units/*, /api/managers*, /api/vacancies, /api/accounts/*"
echo "$API_ID" > "$ROOT/infra/floci/.access-api-url"

echo "==> Step Functions $SM_NAME (every $LOOP_SECONDS s)"
DEF="$WORK/sm.json"
node -e '
const [file, fn, secret, wait] = process.argv.slice(1);
const event = { version: "2.0", routeKey: "POST /internal/jobs/vacancy-check", rawPath: "/internal/jobs/vacancy-check",
  rawQueryString: "", headers: { "x-internal-secret": secret, "content-type": "application/json" },
  requestContext: { http: { method: "POST", path: "/internal/jobs/vacancy-check", sourceIp: "127.0.0.1" } }, isBase64Encoded: false };
require("fs").writeFileSync(file, JSON.stringify({
  Comment: "Daily vacancy check of the Access service (feature 2). Floci does not fire EventBridge schedules, so a Wait loop runs it.",
  StartAt: "RunVacancyCheck",
  States: {
    RunVacancyCheck: { Type: "Task", Resource: fn, Parameters: event, ResultPath: "$.lastRun",
      Retry: [{ ErrorEquals: ["States.ALL"], IntervalSeconds: 30, MaxAttempts: 2, BackoffRate: 2 }],
      Catch: [{ ErrorEquals: ["States.ALL"], ResultPath: "$.lastError", Next: "Wait" }], Next: "Wait" },
    Wait: { Type: "Wait", Seconds: Number(wait), Next: "Count" },
    Count: { Type: "Pass", Parameters: { "iteration.$": "States.MathAdd($.iteration, 1)" }, Next: "Again" },
    Again: { Type: "Choice", Choices: [{ Variable: "$.iteration", NumericLessThan: 100000, Next: "RunVacancyCheck" }], Default: "Done" },
    Done: { Type: "Succeed" },
  },
}));' "$DEF" "$FN_ARN" "$JOBS_SECRET" "$LOOP_SECONDS"
SM_ARN="arn:aws:states:$REGION:$ACCOUNT:stateMachine:$SM_NAME"
if aws $EP stepfunctions describe-state-machine --state-machine-arn "$SM_ARN" >/dev/null 2>&1; then
  aws $EP stepfunctions update-state-machine --state-machine-arn "$SM_ARN" --definition "file://$(winpath "$DEF")" >/dev/null
  echo "    updated"
else
  aws $EP stepfunctions create-state-machine --name "$SM_NAME" --definition "file://$(winpath "$DEF")" \
    --role-arn "arn:aws:iam::$ACCOUNT:role/sfn-exec-role" >/dev/null
  echo "    created"
fi
RUNNING=$(aws $EP stepfunctions list-executions --state-machine-arn "$SM_ARN" --status-filter RUNNING --query 'executions[0].executionArn' --output text)
if [ "$RUNNING" = "None" ] || [ -z "$RUNNING" ]; then
  aws $EP stepfunctions start-execution --state-machine-arn "$SM_ARN" --input '{"iteration":0}' >/dev/null
  echo "    loop started"
else echo "    loop already running"; fi

cat <<MSG

Done. Your Access service API on Floci:
  $API_URL/api/auth/login
  $API_URL/api/properties   (needs a Bearer token)
Test it with:  bash infra/floci/access-test.sh
MSG
