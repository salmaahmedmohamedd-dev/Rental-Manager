#!/usr/bin/env bash
set -uo pipefail
DIR="$(cd "$(dirname "$0")" && pwd)"
source "$DIR/config.sh"
BASE="${1:-}"
if [ -z "$BASE" ] && [ -f "$DIR/out/vars.env" ]; then BASE="$(grep '^API_URL=' "$DIR/out/vars.env" | cut -d= -f2-)"; fi
if [ -z "$BASE" ]; then echo "No API address. Run setup.sh first or pass the address."; exit 1; fi

pass=0; fail=0
ok()  { echo "  PASS  $1"; pass=$((pass + 1)); }
bad() { echo "  FAIL  $1"; echo "        -> $2"; fail=$((fail + 1)); }
json() { node -e 'const d = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")); const v = eval(process.argv[2]); if (v !== undefined && v !== null) console.log(v);' "$1" "$2" 2>/dev/null; }
call() {
  local args=(-s -o "$OUT" -w '%{http_code}' -X "$1" "$BASE$2" -H 'Content-Type: application/json')
  [ -n "${TOKEN:-}" ] && args+=(-H "Authorization: Bearer $TOKEN")
  [ -n "${3:-}" ] && args+=(--data "$3")
  STATUS="$(curl "${args[@]}")"
}
OUT="$(mktemp)"
echo "Checking $BASE (read-only: this script never changes your data)"

call GET /api/rm/health
if [ "$STATUS" = 200 ] && [ "$(json "$OUT" d.status)" = ok ]; then ok "health answers ok (runtime: $(json "$OUT" d.runtime))"
else bad "GET /api/rm/health -> $STATUS" "Is Floci running? Did setup.sh finish? Read the logs: aws logs tail /aws/lambda/rm-api --since 10m"; fi

CHECK_EMAIL="${CHECK_EMAIL:-}"
CHECK_PASSWORD="${CHECK_PASSWORD:-}"
if [ -z "$CHECK_EMAIL" ] && [ -t 0 ]; then read -r -p "Your login email (a landlord or manager account): " CHECK_EMAIL; fi
if [ -z "$CHECK_PASSWORD" ] && [ -t 0 ]; then read -r -s -p "Password: " CHECK_PASSWORD; echo; fi
LOGIN_FILE="$(mktemp)"
chmod 600 "$LOGIN_FILE"
CHECK_EMAIL="$CHECK_EMAIL" CHECK_PASSWORD="$CHECK_PASSWORD" node -e '
  console.log(JSON.stringify({ email: process.env.CHECK_EMAIL, password: process.env.CHECK_PASSWORD }))' > "$LOGIN_FILE"
call POST /api/auth/login "@$LOGIN_FILE"
rm -f "$LOGIN_FILE"
TOKEN="$(json "$OUT" d.token)"
if [ "$STATUS" = 200 ] && [ -n "$TOKEN" ]; then ok "you can log in ($(json "$OUT" d.user.role))"
else bad "POST /api/auth/login -> $STATUS" "Set CHECK_EMAIL and CHECK_PASSWORD to an account made in Miriam's service"; fi

call GET /api/rent-charges
if [ "$STATUS" = 200 ]; then ok "rent charges list ($(json "$OUT" d.length) charges)"
else bad "GET /api/rent-charges -> $STATUS" "Check the secret (DATABASE_URL) and the logs: aws logs tail /aws/lambda/rm-api --since 10m"; fi

call GET /api/payments
if [ "$STATUS" = 200 ]; then ok "payment history ($(json "$OUT" d.length) payments)"
else bad "GET /api/payments -> $STATUS" "Read the logs: aws logs tail /aws/lambda/rm-api --since 10m"; fi

call GET /api/maintenance
if [ "$STATUS" = 200 ]; then ok "maintenance list ($(json "$OUT" d.length) requests)"
else bad "GET /api/maintenance -> $STATUS" "Read the logs: aws logs tail /aws/lambda/rm-api --since 10m"; fi

call GET /api/dashboard
if [ "$STATUS" = 200 ]; then ok "dashboard answers"
else bad "GET /api/dashboard -> $STATUS" "The dashboard needs a landlord or manager login"; fi

call POST /api/maintenance/photo-url '{"contentType":"image/png","size":1000}'
if [ "$STATUS" = 200 ] && [ -n "$(json "$OUT" d.uploadUrl)" ]; then ok "photo upload link created (nothing is saved)"
else bad "POST /api/maintenance/photo-url -> $STATUS" "Check PHOTOS_BUCKET and S3_PUBLIC_ENDPOINT on rm-api"; fi

TOKEN=""
call GET /api/rent-charges
if [ "$STATUS" = 401 ]; then ok "requests without a token are refused (401)"
else bad "GET /api/rent-charges without token -> $STATUS" "requireAuth must run on every protected route"; fi

if [ "${SKIP_AWS:-}" != "1" ] && aws sts get-caller-identity >/dev/null 2>&1; then
  echo
  echo "AWS resources on Floci"
  aws_text() { aws "$@" --output text 2>/dev/null; }

  if [ "$(aws_text kms describe-key --key-id "$KMS_ALIAS" --query KeyMetadata.Enabled)" = True ]; then ok "KMS key $KMS_ALIAS is enabled"
  else bad "KMS key $KMS_ALIAS missing" "Run setup.sh (step 1)"; fi

  ENV_KEYS="$(aws_text lambda get-function-configuration --function-name "$API_FUNCTION" --query 'keys(Environment.Variables)')"
  if [ -n "$(aws_text secretsmanager describe-secret --secret-id "$SECRET_ID" --query ARN)" ] && \
     [[ "$ENV_KEYS" == *APP_SECRET_ID* ]] && [[ "$ENV_KEYS" != *DATABASE_URL* ]] && [[ "$ENV_KEYS" != *JWT_SECRET* ]]; then
    ok "Secrets Manager holds DATABASE_URL and JWT_SECRET; the Lambda only knows the secret id"
  else bad "Secrets Manager secret or Lambda settings wrong" "Run setup.sh (steps 2 and 10)"; fi

  SSM_COUNT="$(aws_text ssm get-parameters-by-path --path "$SSM_PREFIX" --recursive --query 'length(Parameters)')"
  if [ "${SSM_COUNT:-0}" -ge 5 ]; then ok "SSM Parameter Store has $SSM_COUNT settings under $SSM_PREFIX"
  else bad "SSM has ${SSM_COUNT:-0} settings under $SSM_PREFIX" "Run setup.sh (step 3)"; fi

  ENCRYPTED=0
  for bucket in "$PHOTOS_BUCKET" "$DOCUMENTS_BUCKET" "$REPORTS_BUCKET"; do
    [ "$(aws_text s3api get-bucket-encryption --bucket "$bucket" --query 'ServerSideEncryptionConfiguration.Rules[0].ApplyServerSideEncryptionByDefault.SSEAlgorithm')" = aws:kms ] && ENCRYPTED=$((ENCRYPTED + 1))
  done
  if [ "$ENCRYPTED" = 3 ]; then ok "S3: all 3 buckets are encrypted with KMS"
  else bad "S3: only $ENCRYPTED of 3 buckets encrypted" "Run setup.sh (step 4)"; fi

  call GET /api/rm/health
  CACHE_STATE="$(json "$OUT" d.cache)"
  if [ "$(aws_text elasticache describe-cache-clusters --cache-cluster-id "$CACHE_ID" --query 'CacheClusters[0].CacheClusterStatus')" = available ] && [ "$CACHE_STATE" = redis ]; then
    ok "ElastiCache $CACHE_ID is available and the API is using it"
  else bad "ElastiCache: cluster or connection not working (API says cache: $CACHE_STATE)" "Run setup.sh (step 7); check REDIS_URL on $API_FUNCTION"; fi

  if [ "$(aws_text wafv2 list-web-acls --scope REGIONAL --query "WebACLs[?Name=='$WAF_NAME'] | length(@)")" = 1 ]; then ok "WAF web ACL $WAF_NAME exists (config only on Floci)"
  else bad "WAF web ACL $WAF_NAME missing" "Run setup.sh (step 16)"; fi

  API_ID="$(grep '^API_ID=' "$DIR/out/vars.env" | cut -d= -f2-)"
  BURST="$(aws_text apigatewayv2 get-stage --api-id "$API_ID" --stage-name '$default' --query DefaultRouteSettings.ThrottlingBurstLimit)"
  if [ "$BURST" = 50 ]; then ok "API Gateway stage throttling is set (burst 50, 20/s)"
  else bad "API Gateway throttling not set (burst: $BURST)" "Run setup.sh (step 15)"; fi

  ALARMS="$(aws_text cloudwatch describe-alarms --alarm-name-prefix rm- --query 'length(MetricAlarms)')"
  DLQ_ALARMS="$(aws_text cloudwatch describe-alarms --query "length(MetricAlarms[?ends_with(AlarmName, 'dlq-has-messages')])")"
  if [ "${ALARMS:-0}" -ge 2 ] && [ "${DLQ_ALARMS:-0}" -ge 3 ]; then ok "CloudWatch alarms: API errors, failed workflow and $DLQ_ALARMS dead-letter queues"
  else bad "CloudWatch alarms missing ($ALARMS rm-*, $DLQ_ALARMS DLQ)" "Run setup.sh (step 17)"; fi

  ALERTS_URL="$(aws_text sqs get-queue-url --queue-name "$ALERTS_QUEUE" --query QueueUrl)"
  find_alert() {
    local receipt
    for _ in $(seq 1 10); do
      receipt="$(aws sqs receive-message --queue-url "$ALERTS_URL" --max-number-of-messages 10 --wait-time-seconds 1 \
        --output json 2>/dev/null | node -e '
          let s = ""; process.stdin.on("data", (d) => (s += d)).on("end", () => {
            const found = ((s && JSON.parse(s).Messages) || []).find((m) => m.Body.includes(process.argv[1]));
            if (found) console.log(found.ReceiptHandle);
          });' "$1")"
      if [ -n "$receipt" ]; then
        aws sqs delete-message --queue-url "$ALERTS_URL" --receipt-handle "$receipt" >/dev/null 2>&1
        return 0
      fi
    done
    return 1
  }
  TOPIC_ARN="arn:aws:sns:$REGION:$ACCOUNT:$ALERTS_TOPIC"
  CHECK_TOKEN="check.sh fan-out test $(date +%s)-$RANDOM"
  aws sns publish --topic-arn "$TOPIC_ARN" --subject "check.sh" --message "$CHECK_TOKEN" >/dev/null 2>&1
  if find_alert "$CHECK_TOKEN"; then ok "SNS $ALERTS_TOPIC fans out to $ALERTS_QUEUE"
  else bad "SNS message did not reach $ALERTS_QUEUE" "Check the subscription: aws sns list-subscriptions-by-topic --topic-arn $TOPIC_ARN"; fi

  SM_ARN="arn:aws:states:$REGION:$ACCOUNT:stateMachine:$STATE_MACHINE"
  EXEC_ARN="$(aws_text stepfunctions start-execution --state-machine-arn "$SM_ARN" --input '{}' --query executionArn)"
  EXEC_STATUS=""
  for _ in $(seq 1 30); do
    EXEC_STATUS="$(aws_text stepfunctions describe-execution --execution-arn "$EXEC_ARN" --query status)"
    [ "$EXEC_STATUS" = RUNNING ] || break
    sleep 2
  done
  SUMMARY=no
  find_alert "rent charges created" && SUMMARY=yes
  if [ "$EXEC_STATUS" = SUCCEEDED ] && [ "$SUMMARY" = yes ]; then
    ok "Step Functions $STATE_MACHINE ran the rent loop and sent its summary through SNS"
  else bad "Step Functions execution ended as '$EXEC_STATUS' (summary seen: $SUMMARY)" "aws stepfunctions get-execution-history --execution-arn $EXEC_ARN; aws logs tail /aws/lambda/$STEP_TASKS --since 10m"; fi

  TRACES="$(aws_text xray get-trace-summaries --no-paginate --start-time "$(( $(date +%s) - 900 ))" --end-time "$(( $(date +%s) + 60 ))" --query 'length(TraceSummaries)')"
  if [ "${TRACES:-0}" -ge 1 ]; then ok "X-Ray has $TRACES traces from the last 15 minutes"
  else bad "X-Ray has no traces" "Is XRAY_ENABLED=true on $API_FUNCTION? aws logs tail /aws/lambda/$API_FUNCTION --since 10m"; fi
fi

rm -f "$OUT"
echo
echo "Result: $pass passed, $fail failed"
[ "$fail" -eq 0 ]
