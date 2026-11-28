#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/config.sh"

step() { printf '\n== %s\n' "$*"; }
exists() { "$@" >/dev/null 2>&1; }
to_json() { node -e "$1" > "$2"; }

step "0. Checking tools, Floci and settings"
for tool in aws node npm; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "$tool is not installed. Install it, then run this again."
    exit 1
  fi
done
if [ ! -d "$SERVICE_DIR/node_modules" ]; then
  echo "Installing packages in services/rent-maintenance..."
  (cd "$SERVICE_DIR" && npm ci --no-audit --no-fund)
fi
floci_up() { [ "$(aws sts get-caller-identity --query Account --output text 2>/dev/null)" = "$ACCOUNT" ]; }
if ! floci_up && command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  echo "Starting Floci..."
  docker compose -f "$REPO_DIR/infra/floci/docker-compose.yml" up -d
  for _ in $(seq 1 30); do floci_up && break; sleep 2; done
fi
if ! floci_up; then
  echo "Floci is not answering on http://localhost:4566."
  echo "Start it: docker compose -f infra/floci/docker-compose.yml up -d   (and check: aws sts get-caller-identity)"
  exit 1
fi
DATABASE_URL="$(env_value DATABASE_URL)"
JWT_SECRET="$(env_value JWT_SECRET)"
INTERNAL_JOBS_SECRET="$(env_value INTERNAL_JOBS_SECRET)"
INTERNAL_SECRET="$(env_value INTERNAL_SECRET)"
ACCESS_SERVICE_URL="$(env_value ACCESS_SERVICE_URL)"
ALERT_EMAIL="$(env_value ALERT_EMAIL)"
if [ -z "$DATABASE_URL" ] || [ -z "$JWT_SECRET" ]; then
  echo "DATABASE_URL and JWT_SECRET are missing."
  echo "Put them in services/rent-maintenance/.env (copy .env.example), or export them before running this script."
  exit 1
fi
echo "Floci OK (account $ACCOUNT, region $REGION). DATABASE_URL and JWT_SECRET found (not shown)."
case "$ACCESS_SERVICE_URL" in
  *localhost:[0-9]*|*127.0.0.1*)
    if [ "${ACCESS_SERVICE_URL#*floci.io}" = "$ACCESS_SERVICE_URL" ]; then
      echo "Note: ACCESS_SERVICE_URL points to this computer; a Lambda inside Floci cannot reach it, so it is left out and access is read from the database."
      ACCESS_SERVICE_URL=""
    fi ;;
esac

step "1. KMS key $KMS_ALIAS"
if ! exists aws kms describe-key --key-id "$KMS_ALIAS"; then
  KEY_ID="$(aws kms create-key --description "Rent & Maintenance: secret, settings and files" --query KeyMetadata.KeyId --output text)"
  aws kms create-alias --alias-name "$KMS_ALIAS" --target-key-id "$KEY_ID"
fi
echo "key $KMS_ALIAS ready"

step "2. Secrets Manager secret $SECRET_ID (DATABASE_URL, JWT_SECRET, INTERNAL_JOBS_SECRET, INTERNAL_SECRET), encrypted with $KMS_ALIAS"
SECRET_FILE="$OUT_DIR/secret.json"
DATABASE_URL="$DATABASE_URL" JWT_SECRET="$JWT_SECRET" INTERNAL_JOBS_SECRET="$INTERNAL_JOBS_SECRET" INTERNAL_SECRET="$INTERNAL_SECRET" \
  to_json 'console.log(JSON.stringify({ DATABASE_URL: process.env.DATABASE_URL, JWT_SECRET: process.env.JWT_SECRET, INTERNAL_JOBS_SECRET: process.env.INTERNAL_JOBS_SECRET || "", INTERNAL_SECRET: process.env.INTERNAL_SECRET || "" }))' "$SECRET_FILE"
chmod 600 "$SECRET_FILE"
if exists aws secretsmanager describe-secret --secret-id "$SECRET_ID"; then
  aws secretsmanager put-secret-value --secret-id "$SECRET_ID" --secret-string "file://$SECRET_FILE" >/dev/null
else
  aws secretsmanager create-secret --name "$SECRET_ID" --secret-string "file://$SECRET_FILE" --kms-key-id "$KMS_ALIAS" >/dev/null
fi
rm -f "$SECRET_FILE"
echo "secret $SECRET_ID ready (values not shown)"

step "3. SSM Parameter Store settings under $SSM_PREFIX"
while read -r name value; do
  aws ssm put-parameter --name "$SSM_PREFIX$name" --value "$value" --type String --overwrite >/dev/null
  echo "$SSM_PREFIX$name = $value"
done <<'PARAMS'
cache-ttl-seconds 60
rate-limit-per-minute 120
write-limit-per-minute 30
max-photo-mb 5
flags/pdf-export true
PARAMS

step "4. S3 buckets: CORS, KMS encryption, report PDFs expire after 30 days"
CORS_FILE="$OUT_DIR/cors.json"
CORS_ORIGINS="$CORS_ORIGINS" to_json '
  const origins = process.env.CORS_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean);
  console.log(JSON.stringify({ CORSRules: [{ AllowedOrigins: origins, AllowedMethods: ["GET", "PUT"],
    AllowedHeaders: ["*"], MaxAgeSeconds: 3000 }] }));' "$CORS_FILE"
ENCRYPTION="{\"Rules\":[{\"ApplyServerSideEncryptionByDefault\":{\"SSEAlgorithm\":\"aws:kms\",\"KMSMasterKeyID\":\"$KMS_ALIAS\"},\"BucketKeyEnabled\":true}]}"
for bucket in "$PHOTOS_BUCKET" "$DOCUMENTS_BUCKET" "$REPORTS_BUCKET"; do
  exists aws s3api head-bucket --bucket "$bucket" || aws s3api create-bucket --bucket "$bucket" >/dev/null
  aws s3api put-bucket-cors --bucket "$bucket" --cors-configuration "file://$CORS_FILE"
  aws s3api put-bucket-encryption --bucket "$bucket" --server-side-encryption-configuration "$ENCRYPTION"
  echo "bucket $bucket ready (encrypted with $KMS_ALIAS)"
done
aws s3api put-bucket-lifecycle-configuration --bucket "$REPORTS_BUCKET" --lifecycle-configuration \
  '{"Rules":[{"ID":"expire-report-pdfs","Status":"Enabled","Filter":{"Prefix":"reports/"},"Expiration":{"Days":30}}]}'
echo "report PDFs in $REPORTS_BUCKET expire after 30 days"

step "5. SQS queues, each with a dead-letter queue (maxReceiveCount 3)"
for queue in $QUEUES; do
  dlq="$queue-dlq"
  exists aws sqs get-queue-url --queue-name "$dlq" || aws sqs create-queue --queue-name "$dlq" >/dev/null
  ATTRS_FILE="$OUT_DIR/attrs-$queue.json"
  DLQ_ARN="$(queue_arn "$dlq")" TIMEOUT="$QUEUE_VISIBILITY_TIMEOUT" to_json '
    console.log(JSON.stringify({ VisibilityTimeout: process.env.TIMEOUT,
      RedrivePolicy: JSON.stringify({ deadLetterTargetArn: process.env.DLQ_ARN, maxReceiveCount: "3" }) }));' "$ATTRS_FILE"
  if exists aws sqs get-queue-url --queue-name "$queue"; then
    aws sqs set-queue-attributes --queue-url "$(queue_url "$queue")" --attributes "file://$ATTRS_FILE"
  else
    aws sqs create-queue --queue-name "$queue" --attributes "file://$ATTRS_FILE" >/dev/null
  fi
  echo "queue $queue -> $dlq ready"
done
RENT_QUEUE_URL="$(queue_url rent-queue)"
REPORTS_QUEUE_URL="$(queue_url reports-queue)"

step "6. SNS topic $ALERTS_TOPIC fans out to $ALERTS_QUEUE"
ALERTS_TOPIC_ARN="$(aws sns create-topic --name "$ALERTS_TOPIC" --query TopicArn --output text)"
POLICY_FILE="$OUT_DIR/alerts-queue-policy.json"
ARN="$(queue_arn "$ALERTS_QUEUE")" TOPIC="$ALERTS_TOPIC_ARN" to_json '
  const policy = { Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "sns.amazonaws.com" },
    Action: "sqs:SendMessage", Resource: process.env.ARN, Condition: { ArnEquals: { "aws:SourceArn": process.env.TOPIC } } }] };
  console.log(JSON.stringify({ Policy: JSON.stringify(policy) }));' "$POLICY_FILE"
aws sqs set-queue-attributes --queue-url "$(queue_url "$ALERTS_QUEUE")" --attributes "file://$POLICY_FILE"
SUBSCRIBED="$(aws sns list-subscriptions-by-topic --topic-arn "$ALERTS_TOPIC_ARN" \
  --query "Subscriptions[?Endpoint=='$(queue_arn "$ALERTS_QUEUE")'] | length(@)" --output text)"
if [ "$SUBSCRIBED" = "0" ]; then
  aws sns subscribe --topic-arn "$ALERTS_TOPIC_ARN" --protocol sqs --notification-endpoint "$(queue_arn "$ALERTS_QUEUE")" \
    --attributes RawMessageDelivery=true >/dev/null
fi
echo "$ALERTS_TOPIC -> $ALERTS_QUEUE"
if [ -n "$ALERT_EMAIL" ]; then
  aws sns subscribe --topic-arn "$ALERTS_TOPIC_ARN" --protocol email --notification-endpoint "$ALERT_EMAIL" >/dev/null
  echo "$ALERTS_TOPIC -> email (ALERT_EMAIL from .env)"
fi

step "7. ElastiCache Redis cluster $CACHE_ID"
if ! exists aws elasticache describe-cache-clusters --cache-cluster-id "$CACHE_ID"; then
  aws elasticache create-cache-cluster --cache-cluster-id "$CACHE_ID" --engine redis --cache-node-type cache.t3.micro \
    --num-cache-nodes 1 >/dev/null
fi
for _ in $(seq 1 30); do
  [ "$(aws elasticache describe-cache-clusters --cache-cluster-id "$CACHE_ID" --query 'CacheClusters[0].CacheClusterStatus' --output text)" = available ] && break
  sleep 2
done
CACHE_PORT="$(aws elasticache describe-cache-clusters --cache-cluster-id "$CACHE_ID" --show-cache-node-info \
  --query 'CacheClusters[0].CacheNodes[0].Endpoint.Port' --output text)"
REDIS_URL="${REDIS_URL_FOR_LAMBDA%:*}:$CACHE_PORT"
echo "cache $CACHE_ID available on port $CACHE_PORT (Lambdas use $REDIS_URL)"

step "8. Event bus $BUS_NAME (create only if missing)"
exists aws events describe-event-bus --name "$BUS_NAME" || aws events create-event-bus --name "$BUS_NAME" >/dev/null
echo "bus $BUS_NAME ready"

step "9. IAM roles (one per function, least privilege) + Step Functions and scheduler roles"
make_role() {
  local role=$1 trust=$2 policy=$3
  exists aws iam get-role --role-name "$role" || \
    aws iam create-role --role-name "$role" --assume-role-policy-document "file://$INFRA_DIR/iam/$trust" >/dev/null
  aws iam put-role-policy --role-name "$role" --policy-name "$role-access" --policy-document "file://$INFRA_DIR/iam/$policy"
  echo "role $role ready"
}
for fn in "$API_FUNCTION" "$RENT_WORKER" "$REPORTS_WORKER" "$STEP_TASKS"; do
  make_role "$fn-role" trust-lambda.json "$fn-policy.json"
done
make_role "$SFN_ROLE" trust-sfn.json rm-sfn-policy.json
make_role "$SCHEDULER_ROLE" trust-scheduler.json scheduler-policy.json

step "10. Lambda functions (one zip, four handlers, X-Ray active tracing)"
(cd "$SERVICE_DIR" && npm run zip --silent)
ENV_FILE="$OUT_DIR/lambda-env.json"
SECRET="$SECRET_ID" PREFIX="$SSM_PREFIX" REDIS="$REDIS_URL" TOPIC="$ALERTS_TOPIC_ARN" RENT_QUEUE_URL="$RENT_QUEUE_URL" \
REPORTS_QUEUE_URL="$REPORTS_QUEUE_URL" BUS="$BUS_NAME" PHOTOS="$PHOTOS_BUCKET" REPORTS="$REPORTS_BUCKET" \
S3_PUBLIC="$S3_PUBLIC_ENDPOINT" ORIGINS="$CORS_ORIGINS" ACCESS_URL="$ACCESS_SERVICE_URL" to_json '
  const e = process.env;
  console.log(JSON.stringify({ Variables: {
    NODE_ENV: "production", APP_SECRET_ID: e.SECRET, SSM_PREFIX: e.PREFIX, REDIS_URL: e.REDIS,
    XRAY_ENABLED: "true", ALERTS_TOPIC_ARN: e.TOPIC,
    RENT_QUEUE_URL: e.RENT_QUEUE_URL, REPORTS_QUEUE_URL: e.REPORTS_QUEUE_URL, EVENT_BUS_NAME: e.BUS,
    PHOTOS_BUCKET: e.PHOTOS, REPORTS_BUCKET: e.REPORTS, S3_PUBLIC_ENDPOINT: e.S3_PUBLIC,
    CORS_ORIGINS: e.ORIGINS, APP_TIMEZONE: "Africa/Cairo",
    ...(e.ACCESS_URL ? { ACCESS_SERVICE_URL: e.ACCESS_URL } : {}) } }));' "$ENV_FILE"

deploy_function() {
  local name=$1 handler=$2 timeout=$3
  if exists aws lambda get-function --function-name "$name"; then
    aws lambda update-function-code --function-name "$name" --zip-file "fileb://$ZIP_FILE" >/dev/null
    aws lambda wait function-updated-v2 --function-name "$name"
    aws lambda update-function-configuration --function-name "$name" --handler "$handler" --timeout "$timeout" \
      --runtime "$RUNTIME" --environment "file://$ENV_FILE" --tracing-config Mode=Active >/dev/null
    aws lambda wait function-updated-v2 --function-name "$name"
  else
    aws lambda create-function --function-name "$name" --runtime "$RUNTIME" --handler "$handler" \
      --role "arn:aws:iam::$ACCOUNT:role/$name-role" --zip-file "fileb://$ZIP_FILE" \
      --timeout "$timeout" --memory-size 512 --environment "file://$ENV_FILE" --tracing-config Mode=Active >/dev/null
    aws lambda wait function-active-v2 --function-name "$name"
  fi
  echo "function $name ($handler) ready"
}
deploy_function "$API_FUNCTION" lambda.handler "$API_TIMEOUT"
deploy_function "$RENT_WORKER" workers/rentWorker.handler "$WORKER_TIMEOUT"
deploy_function "$REPORTS_WORKER" workers/reportsWorker.handler "$WORKER_TIMEOUT"
deploy_function "$STEP_TASKS" workers/stepTasks.handler "$WORKER_TIMEOUT"

step "11. Queues trigger the workers (event source mappings, batch size 1)"
map_queue() {
  local existing
  existing="$(aws lambda list-event-source-mappings --function-name "$1" --event-source-arn "$(queue_arn "$2")" \
    --query 'EventSourceMappings[0].UUID' --output text)"
  if [ "$existing" = "None" ] || [ -z "$existing" ]; then
    aws lambda create-event-source-mapping --function-name "$1" --event-source-arn "$(queue_arn "$2")" --batch-size 1 >/dev/null
  fi
  echo "$2 -> $1"
}
map_queue "$RENT_WORKER" rent-queue
map_queue "$REPORTS_WORKER" reports-queue

step "12. Step Functions state machine $STATE_MACHINE (monthly rent job loop)"
ASL_FILE="$OUT_DIR/$STATE_MACHINE.asl.json"
sed "s|\${StepTasksFunctionArn}|$(function_arn "$STEP_TASKS")|g" "$INFRA_DIR/stepfunctions/$STATE_MACHINE.asl.json" > "$ASL_FILE"
STATE_MACHINE_ARN="arn:aws:states:$REGION:$ACCOUNT:stateMachine:$STATE_MACHINE"
if exists aws stepfunctions describe-state-machine --state-machine-arn "$STATE_MACHINE_ARN"; then
  aws stepfunctions update-state-machine --state-machine-arn "$STATE_MACHINE_ARN" --definition "file://$ASL_FILE" \
    --role-arn "arn:aws:iam::$ACCOUNT:role/$SFN_ROLE" >/dev/null
else
  aws stepfunctions create-state-machine --name "$STATE_MACHINE" --definition "file://$ASL_FILE" \
    --role-arn "arn:aws:iam::$ACCOUNT:role/$SFN_ROLE" --tracing-configuration enabled=true >/dev/null
fi
echo "state machine $STATE_MACHINE ready"

step "13. EventBridge Scheduler: monthly rent workflow, daily overdue check ($SCHEDULE_TIMEZONE)"
schedule() {
  local target="$OUT_DIR/target-$1.json"
  ARN="$3" ROLE="arn:aws:iam::$ACCOUNT:role/$SCHEDULER_ROLE" INPUT="$4" to_json '
    console.log(JSON.stringify({ Arn: process.env.ARN, RoleArn: process.env.ROLE, Input: process.env.INPUT }));' "$target"
  local verb=create-schedule
  exists aws scheduler get-schedule --name "$1" && verb=update-schedule
  aws scheduler "$verb" --name "$1" --schedule-expression "$2" --schedule-expression-timezone "$SCHEDULE_TIMEZONE" \
    --flexible-time-window Mode=OFF --target "file://$target" >/dev/null
  echo "schedule $1: $2"
}
schedule rm-generate-rent 'cron(0 1 1 * ? *)' "$STATE_MACHINE_ARN" '{}'
schedule rm-mark-overdue 'cron(0 2 * * ? *)' "$(queue_arn rent-queue)" '{"type":"MarkOverdue"}'

step "14. LeaseCreated (Salma's service) -> first rent charge for the new lease"
aws events put-rule --name rm-lease-created --event-bus-name "$BUS_NAME" \
  --event-pattern '{"detail-type":["LeaseCreated"]}' >/dev/null
TARGETS_FILE="$OUT_DIR/lease-created-targets.json"
ARN="$(queue_arn rent-queue)" to_json '
  console.log(JSON.stringify([{ Id: "rent-queue", Arn: process.env.ARN, InputTransformer: {
    InputPathsMap: { leaseId: "$.detail.leaseId" },
    InputTemplate: "{\"type\":\"GenerateRent\",\"leaseId\":<leaseId>}" } }]));' "$TARGETS_FILE"
aws events put-targets --rule rm-lease-created --event-bus-name "$BUS_NAME" --targets "file://$TARGETS_FILE" >/dev/null
POLICY_FILE="$OUT_DIR/rent-queue-policy.json"
ARN="$(queue_arn rent-queue)" to_json '
  const policy = { Version: "2012-10-17", Statement: [{ Effect: "Allow",
    Principal: { Service: ["events.amazonaws.com", "scheduler.amazonaws.com"] },
    Action: "sqs:SendMessage", Resource: process.env.ARN }] };
  console.log(JSON.stringify({ Policy: JSON.stringify(policy) }));' "$POLICY_FILE"
aws sqs set-queue-attributes --queue-url "$RENT_QUEUE_URL" --attributes "file://$POLICY_FILE"
echo "rule rm-lease-created -> rent-queue"

step "15. API Gateway HTTP API $API_NAME: integration, routes, stage throttling"
API_ID="$(api_id)"
if [ "$API_ID" = "None" ] || [ -z "$API_ID" ]; then
  API_ID="$(aws apigatewayv2 create-api --name "$API_NAME" --protocol-type HTTP --query ApiId --output text)"
  echo "created $API_NAME ($API_ID)"
fi
if [ "$(aws apigatewayv2 get-stages --api-id "$API_ID" --query "Items[?StageName=='\$default'] | length(@)" --output text)" = "0" ]; then
  aws apigatewayv2 create-stage --api-id "$API_ID" --stage-name '$default' --auto-deploy >/dev/null
fi
aws apigatewayv2 update-stage --api-id "$API_ID" --stage-name '$default' \
  --default-route-settings ThrottlingBurstLimit=50,ThrottlingRateLimit=20 >/dev/null
echo "stage \$default throttled: burst 50, 20 requests/second"
INTEGRATION_ID="$(aws apigatewayv2 get-integrations --api-id "$API_ID" \
  --query "Items[?contains(IntegrationUri || '', 'function:$API_FUNCTION')].IntegrationId | [0]" --output text)"
if [ "$INTEGRATION_ID" = "None" ] || [ -z "$INTEGRATION_ID" ]; then
  INTEGRATION_ID="$(aws apigatewayv2 create-integration --api-id "$API_ID" --integration-type AWS_PROXY \
    --payload-format-version 2.0 --integration-uri "$(function_arn "$API_FUNCTION")" --query IntegrationId --output text)"
fi

ROUTES=(
  "GET /api/rm/health"
  "GET /internal/rent-charges"
  "GET /api/rm/scope" "GET /api/rm/holidays"
  "GET /api/rent-charges" "GET /api/rent-charges/{id}"
  "POST /api/rent-charges/generate" "POST /api/rent-charges/mark-overdue"
  "GET /api/payments" "POST /api/payments" "DELETE /api/payments/{id}"
  "POST /api/maintenance/photo-url" "GET /api/maintenance" "POST /api/maintenance"
  "GET /api/maintenance/{id}" "PATCH /api/maintenance/{id}/status"
  "GET /api/dashboard" "GET /api/reports/rent" "GET /api/reports/maintenance"
  "POST /api/reports/export" "GET /api/reports/jobs/{id}"
)
for route in "${ROUTES[@]}"; do
  path="${route#* }"
  case " ${ROUTES[*]} " in *"OPTIONS $path "*) ;; *) ROUTES+=("OPTIONS $path") ;; esac
done
EXISTING_ROUTES="$(aws apigatewayv2 get-routes --api-id "$API_ID" --query 'Items[].RouteKey' --output text | tr '\t' '\n')"
for route in "${ROUTES[@]}"; do
  if printf '%s\n' "$EXISTING_ROUTES" | grep -Fxq "$route"; then
    continue
  fi
  aws apigatewayv2 create-route --api-id "$API_ID" --route-key "$route" --target "integrations/$INTEGRATION_ID" >/dev/null
  echo "route $route"
done
aws lambda add-permission --function-name "$API_FUNCTION" --statement-id apigw-invoke-rm-api \
  --action lambda:InvokeFunction --principal apigateway.amazonaws.com \
  --source-arn "arn:aws:execute-api:$REGION:$ACCOUNT:$API_ID/*" >/dev/null 2>&1 || true

step "16. WAF web ACL $WAF_NAME (config only: Floci stores it but does not filter traffic)"
IP_SET_ARN="$(aws wafv2 list-ip-sets --scope REGIONAL --query "IPSets[?Name=='rm-blocked-ips'].ARN | [0]" --output text)"
if [ "$IP_SET_ARN" = "None" ] || [ -z "$IP_SET_ARN" ]; then
  IP_SET_ARN="$(aws wafv2 create-ip-set --name rm-blocked-ips --scope REGIONAL --ip-address-version IPV4 --addresses '[]' \
    --query Summary.ARN --output text)"
fi
RULES_FILE="$OUT_DIR/waf-rules.json"
IPSET="$IP_SET_ARN" to_json '
  const visibility = (name) => ({ SampledRequestsEnabled: true, CloudWatchMetricsEnabled: true, MetricName: name });
  console.log(JSON.stringify([
    { Name: "block-listed-ips", Priority: 0, Action: { Block: {} },
      Statement: { IPSetReferenceStatement: { ARN: process.env.IPSET } }, VisibilityConfig: visibility("rm-blocked-ips") },
    { Name: "limit-per-ip", Priority: 1, Action: { Block: {} },
      Statement: { RateBasedStatement: { Limit: 500, AggregateKeyType: "IP" } }, VisibilityConfig: visibility("rm-rate-limit") }
  ]));' "$RULES_FILE"
if [ "$(aws wafv2 list-web-acls --scope REGIONAL --query "WebACLs[?Name=='$WAF_NAME'] | length(@)" --output text)" = "0" ]; then
  aws wafv2 create-web-acl --name "$WAF_NAME" --scope REGIONAL --default-action Allow={} --rules "file://$RULES_FILE" \
    --visibility-config SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=rm-waf >/dev/null
fi
echo "web ACL $WAF_NAME: block list + 500 requests per 5 minutes per IP"

step "17. CloudWatch alarms -> $ALERTS_TOPIC"
for queue in $QUEUES; do
  aws cloudwatch put-metric-alarm --alarm-name "$queue-dlq-has-messages" --namespace AWS/SQS \
    --metric-name ApproximateNumberOfMessagesVisible --dimensions "Name=QueueName,Value=$queue-dlq" \
    --statistic Maximum --period 60 --evaluation-periods 1 --threshold 0 --comparison-operator GreaterThanThreshold \
    --alarm-actions "$ALERTS_TOPIC_ARN"
  echo "alarm $queue-dlq-has-messages"
done
aws cloudwatch put-metric-alarm --alarm-name rm-api-errors --namespace AWS/Lambda --metric-name Errors \
  --dimensions "Name=FunctionName,Value=$API_FUNCTION" --statistic Sum --period 300 --evaluation-periods 1 \
  --threshold 0 --comparison-operator GreaterThanThreshold --alarm-actions "$ALERTS_TOPIC_ARN"
aws cloudwatch put-metric-alarm --alarm-name rm-monthly-rent-failed --namespace AWS/States --metric-name ExecutionsFailed \
  --dimensions "Name=StateMachineArn,Value=$STATE_MACHINE_ARN" --statistic Sum --period 300 --evaluation-periods 1 \
  --threshold 0 --comparison-operator GreaterThanThreshold --alarm-actions "$ALERTS_TOPIC_ARN"
echo "alarm rm-api-errors, alarm rm-monthly-rent-failed"

API_URL="$(api_url "$API_ID")"
printf 'API_ID=%s\nAPI_URL=%s\n' "$API_ID" "$API_URL" > "$OUT_DIR/vars.env"

step "Done"
echo "API_URL=$API_URL"
echo "Next: put VITE_API_URL=$API_URL in frontend/.env, then run: bash infra/rent-maintenance/check.sh"
