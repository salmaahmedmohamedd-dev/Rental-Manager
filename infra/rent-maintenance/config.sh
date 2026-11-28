#!/usr/bin/env bash
export AWS_PROFILE="${AWS_PROFILE:-floci}"
if ! aws configure list-profiles 2>/dev/null | grep -qx "$AWS_PROFILE"; then
  unset AWS_PROFILE
  export AWS_ACCESS_KEY_ID="${AWS_ACCESS_KEY_ID:-test}"
  export AWS_SECRET_ACCESS_KEY="${AWS_SECRET_ACCESS_KEY:-test}"
  export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-us-east-1}"
  export AWS_ENDPOINT_URL="${AWS_ENDPOINT_URL:-http://localhost:4566}"
fi
export AWS_PAGER=""
export MSYS_NO_PATHCONV=1

ACCOUNT=000000000000
REGION=us-east-1
RUNTIME=nodejs24.x

API_NAME=rental-manager-api
BUS_NAME=rental-events

PHOTOS_BUCKET=rental-photos
DOCUMENTS_BUCKET=rental-documents
REPORTS_BUCKET=rental-reports
QUEUES="rent-queue reports-queue notifications-queue rm-alerts-queue"
API_FUNCTION=rm-api
RENT_WORKER=rm-rent-worker
REPORTS_WORKER=rm-reports-worker
STEP_TASKS=rm-step-tasks
API_TIMEOUT=15
WORKER_TIMEOUT=60
QUEUE_VISIBILITY_TIMEOUT=120
SCHEDULER_ROLE=rm-scheduler-role
SCHEDULE_TIMEZONE=Africa/Cairo

KMS_ALIAS=alias/rental-rm
SECRET_ID=rental/rm/app
SSM_PREFIX=/rental/rm/
CACHE_ID=rm-cache
ALERTS_TOPIC=rm-alerts
ALERTS_QUEUE=rm-alerts-queue
STATE_MACHINE=rm-monthly-rent
SFN_ROLE=rm-sfn-role
WAF_NAME=rm-waf
REDIS_URL_FOR_LAMBDA="redis://floci:6379"

CORS_ORIGINS="${CORS_ORIGINS:-http://localhost:5173,http://localhost:5174,http://localhost:4566}"
S3_PUBLIC_ENDPOINT=http://localhost:4566

INFRA_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" && (pwd -W 2>/dev/null || pwd))"
REPO_DIR="$(cd "$INFRA_DIR/../.." && (pwd -W 2>/dev/null || pwd))"
SERVICE_DIR="$REPO_DIR/services/rent-maintenance"
OUT_DIR="$INFRA_DIR/out"
ZIP_FILE="$SERVICE_DIR/lambda.zip"
mkdir -p "$OUT_DIR"

env_value() { if [ -n "${!1:-}" ]; then printf '%s' "${!1}"; return; fi; { grep -E "^$1=" "$SERVICE_DIR/.env" 2>/dev/null || true; } | head -1 | cut -d= -f2- | tr -d '\r' | sed -e 's/^"//' -e 's/"$//'; }

queue_url() { aws sqs get-queue-url --queue-name "$1" --query QueueUrl --output text; }
queue_arn() { echo "arn:aws:sqs:$REGION:$ACCOUNT:$1"; }
function_arn() { echo "arn:aws:lambda:$REGION:$ACCOUNT:function:$1"; }
api_url() { echo "http://$1.execute-api.localhost.floci.io:4566"; }
api_id() { aws apigatewayv2 get-apis --query "Items[?Name=='$API_NAME'].ApiId | [0]" --output text; }
