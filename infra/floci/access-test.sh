#!/usr/bin/env bash
# Tests the deployed Access service on Floci: API Gateway -> Lambda -> Secrets Manager -> Neon,
# then runs the vacancy check once on the Lambda and shows the Step Functions loop.
# Usage (Git Bash, repo root):  bash infra/floci/access-test.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-us-east-1}"
cd "$(dirname "$0")/../.."
EP="--endpoint-url ${AWS_ENDPOINT_URL:-http://localhost:4566}"
API_ID="$(tr -d '\r\n' < infra/floci/.access-api-url 2>/dev/null || true)"
if [ -z "$API_ID" ]; then echo "Run infra/floci/access-deploy.sh first" >&2; exit 1; fi
# Call Floci on localhost with the API's host name in the Host header (works even if *.localhost.floci.io DNS doesn't).
API_URL="http://localhost:4566"
HOST="Host: $API_ID.execute-api.localhost.floci.io:4566"
JOBS_SECRET="$(grep -E '^INTERNAL_JOBS_SECRET=' backend/.env | tail -1 | cut -d= -f2- | tr -d '\r')"

echo "==> 1. API Gateway -> Lambda -> Neon: login with a wrong password (expect 401)"
curl -s -H "$HOST" -w '\n    HTTP %{http_code}\n' -X POST "$API_URL/api/auth/login" \
  -H 'content-type: application/json' -d '{"email":"nobody@example.com","password":"wrong-pass"}' | sed 's/^/    /'

echo "==> 2. Protected route without a token (expect 401)"
curl -s -H "$HOST" -w '\n    HTTP %{http_code}\n' "$API_URL/api/properties" | tail -1

echo "==> 3. Run the vacancy check once on the Lambda"
WORK="$(mktemp -d)"; if command -v cygpath >/dev/null 2>&1; then WORK="$(cygpath -m "$WORK")"; fi; trap 'rm -rf "$WORK"' EXIT
node -e 'console.log(JSON.stringify({ version: "2.0", routeKey: "POST /internal/jobs/vacancy-check", rawPath: "/internal/jobs/vacancy-check",
  rawQueryString: "", headers: { "x-internal-secret": process.argv[1] }, requestContext: { http: { method: "POST", path: "/internal/jobs/vacancy-check", sourceIp: "127.0.0.1" } }, isBase64Encoded: false }))' \
  "$JOBS_SECRET" > "$WORK/event.json"
P="$WORK/event.json"; O="$WORK/out.json"
if command -v cygpath >/dev/null 2>&1; then P="$(cygpath -m "$P")"; O="$(cygpath -m "$O")"; fi
aws $EP lambda invoke --function-name rental-manager-access --cli-binary-format raw-in-base64-out --payload "file://$P" "$O" >/dev/null
node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8"));console.log("    HTTP",r.statusCode,r.body)' "$WORK/out.json"

echo "==> 4. Step Functions loop"
aws $EP stepfunctions list-executions --state-machine-arn arn:aws:states:us-east-1:000000000000:stateMachine:access-vacancy-check-loop \
  --query 'executions[0].[status,startDate]' --output text | sed 's/^/    /'
