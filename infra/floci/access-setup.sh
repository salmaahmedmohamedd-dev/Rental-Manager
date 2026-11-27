#!/usr/bin/env bash
# Access & Property service (Miriam) - creates its AWS resources on Floci.
# Idempotent: safe to run again at any time (after a Floci restart, for example).
#
#   SSM Parameter Store   /rental-manager/access/vacancy-threshold-days = 30   (feature 2 setting)
#   EventBridge           bus "rental-events" + rule "access-unit-vacant"      (feature 2 events)
#   SQS                   queue "access-unit-vacant" + dead-letter queue        (rule target, retries)
#   SNS                   topic "rental-alerts"                                 (rule target, emails/notifications)
#   Redis (ElastiCache)   local container "rental-redis" on port 6379           (feature 1 cache)
#
# Usage (Git Bash or WSL, from the repo root):  bash infra/floci/access-setup.sh
set -euo pipefail
# Git Bash / MSYS on Windows turns arguments like /rental-manager/... into C:/.../rental-manager/...
# before passing them to aws.exe. These two lines switch that off.
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'
# Uses your default AWS CLI profile (or AWS_PROFILE if you set one, e.g. AWS_PROFILE=floci).
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-us-east-1}"
EP="--endpoint-url ${AWS_ENDPOINT_URL:-http://localhost:4566}"
ACCOUNT=000000000000
REGION="$AWS_DEFAULT_REGION"

BUS=rental-events
RULE=access-unit-vacant
QUEUE=access-unit-vacant
DLQ=access-unit-vacant-dlq
TOPIC=rental-alerts
PARAM=/rental-manager/access/vacancy-threshold-days

echo "==> SSM parameter $PARAM"
if aws $EP ssm get-parameter --name "$PARAM" >/dev/null 2>&1; then
  echo "    already exists ($(aws $EP ssm get-parameter --name "$PARAM" --query Parameter.Value --output text) days)"
else
  aws $EP ssm put-parameter --name "$PARAM" --type String --value 30 >/dev/null
  echo "    created (30 days)"
fi

echo "==> SNS topic $TOPIC"
TOPIC_ARN=$(aws $EP sns create-topic --name "$TOPIC" --query TopicArn --output text)   # create-topic is idempotent
echo "    $TOPIC_ARN"

echo "==> SQS dead-letter queue $DLQ"
DLQ_URL=$(aws $EP sqs create-queue --queue-name "$DLQ" --query QueueUrl --output text)
DLQ_ARN=$(aws $EP sqs get-queue-attributes --queue-url "$DLQ_URL" --attribute-names QueueArn --query Attributes.QueueArn --output text)
echo "    $DLQ_ARN"

echo "==> SQS queue $QUEUE (3 failed receives -> DLQ)"
QUEUE_URL=$(aws $EP sqs create-queue --queue-name "$QUEUE" --query QueueUrl --output text)
QUEUE_ARN=$(aws $EP sqs get-queue-attributes --queue-url "$QUEUE_URL" --attribute-names QueueArn --query Attributes.QueueArn --output text)
ATTRS=$(node -e '
const [dlq, queue] = process.argv.slice(1);
console.log(JSON.stringify({
  RedrivePolicy: JSON.stringify({ deadLetterTargetArn: dlq, maxReceiveCount: "3" }),
  Policy: JSON.stringify({ Version: "2012-10-17", Statement: [{ Effect: "Allow", Principal: { Service: "events.amazonaws.com" }, Action: "sqs:SendMessage", Resource: queue }] }),
}));' "$DLQ_ARN" "$QUEUE_ARN")
aws $EP sqs set-queue-attributes --queue-url "$QUEUE_URL" --attributes "$ATTRS"
echo "    $QUEUE_ARN"

echo "==> EventBridge bus $BUS"
if aws $EP events describe-event-bus --name "$BUS" >/dev/null 2>&1; then echo "    already exists"
else aws $EP events create-event-bus --name "$BUS" >/dev/null; echo "    created"; fi

echo "==> EventBridge rule $RULE (UnitVacant -> SQS + SNS)"
aws $EP events put-rule --name "$RULE" --event-bus-name "$BUS" \
  --event-pattern '{"source":["rental.access"],"detail-type":["UnitVacant"]}' >/dev/null
aws $EP events put-targets --rule "$RULE" --event-bus-name "$BUS" \
  --targets "Id=sqs,Arn=$QUEUE_ARN" "Id=sns,Arn=$TOPIC_ARN" >/dev/null
echo "    targets: $QUEUE, $TOPIC"

echo "==> Redis (stands in for ElastiCache locally)"
if docker ps --format '{{.Names}}' | grep -qx rental-redis; then echo "    running"
elif docker ps -a --format '{{.Names}}' | grep -qx rental-redis; then docker start rental-redis >/dev/null; echo "    started"
else docker run -d --name rental-redis -p 6379:6379 redis:7-alpine >/dev/null; echo "    created and started"; fi

cat <<MSG

Done. Add these lines to backend/.env so the Access service uses them, then restart the backend:
  SSM_PREFIX=/rental-manager/access
  EVENT_BUS_NAME=$BUS
  REDIS_URL=redis://localhost:6379
Check it end to end with:  bash infra/floci/access-check.sh
MSG
