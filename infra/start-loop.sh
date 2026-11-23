#!/usr/bin/env bash
# Ensures the daily-reminders scheduling mechanism is running against Floci: recreates the
# Lambda, its IAM role, and the Step Functions loop state machine if Floci lost them (e.g. after
# a restart, since the local docker-compose.yml does not set FLOCI_STORAGE_MODE=persistent - see
# docs/infrastructure.md), then starts (or confirms) a RUNNING execution of the loop.
# Idempotent: safe to re-run at any time, whether resources exist or not.
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_PROFILE="${AWS_PROFILE:-floci}"

FUNCTION_NAME=rental-manager-health
SM_NAME=rental-manager-scheduled-jobs-loop
SECRET="$(grep '^INTERNAL_JOBS_SECRET=' backend/.env | cut -d= -f2-)"
if [ -z "$SECRET" ]; then echo "INTERNAL_JOBS_SECRET not set in backend/.env" >&2; exit 1; fi

echo "==> Checking Lambda execution role..."
if ! aws iam get-role --role-name lambda-exec-role >/dev/null 2>&1; then
  aws iam create-role --role-name lambda-exec-role --assume-role-policy-document \
    '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"lambda.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
  echo "    created lambda-exec-role"
else
  echo "    already exists"
fi

echo "==> Checking Step Functions execution role..."
if ! aws iam get-role --role-name sfn-exec-role >/dev/null 2>&1; then
  aws iam create-role --role-name sfn-exec-role --assume-role-policy-document \
    '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":{"Service":"states.amazonaws.com"},"Action":"sts:AssumeRole"}]}' >/dev/null
  echo "    created sfn-exec-role"
else
  echo "    already exists"
fi

echo "==> Checking Lambda function..."
if ! aws lambda get-function --function-name "$FUNCTION_NAME" >/dev/null 2>&1; then
  ./infra/lambda/build.sh
  aws lambda create-function \
    --function-name "$FUNCTION_NAME" \
    --runtime nodejs20.x \
    --role arn:aws:iam::000000000000:role/lambda-exec-role \
    --handler src/lambda.handler \
    --zip-file fileb://backend/lambda.zip \
    --timeout 15 \
    --environment "Variables={CLIENT_ORIGIN=*,MONGODB_URI=mongodb://rental-manager-test-mongo:27017/rental-manager-test,INTERNAL_JOBS_SECRET=$SECRET}" >/dev/null
  aws lambda wait function-active --function-name "$FUNCTION_NAME"
  echo "    created $FUNCTION_NAME"
else
  echo "    already exists"
fi

echo "==> Checking Step Functions state machine..."
SM_ARN="arn:aws:states:us-east-1:000000000000:stateMachine:$SM_NAME"
if ! aws stepfunctions describe-state-machine --state-machine-arn "$SM_ARN" >/dev/null 2>&1; then
  DEFINITION="$(python3 -c "
import json, sys
secret = sys.argv[1]
defn = {
  'Comment': 'Perpetual-for-practical-purposes scheduling loop for the daily-reminders job (Floci does not fire EventBridge schedules).',
  'StartAt': 'RunJob',
  'States': {
    'RunJob': {
      'Type': 'Task',
      'Resource': 'arn:aws:lambda:us-east-1:000000000000:function:rental-manager-health',
      'Parameters': {
        'version': '2.0', 'routeKey': 'POST /internal/jobs/daily-reminders', 'rawPath': '/internal/jobs/daily-reminders',
        'requestContext': {'http': {'method': 'POST', 'path': '/internal/jobs/daily-reminders'}},
        'headers': {'x-internal-secret': secret}
      },
      'ResultPath': '\$.lastRun',
      'Next': 'WaitInterval'
    },
    'WaitInterval': {'Type': 'Wait', 'Seconds': 60, 'Next': 'Increment'},
    'Increment': {'Type': 'Pass', 'Parameters': {'iteration.\$': 'States.MathAdd(\$.iteration, 1)'}, 'Next': 'CheckContinue'},
    'CheckContinue': {'Type': 'Choice', 'Choices': [{'Variable': '\$.iteration', 'NumericLessThan': 100000, 'Next': 'RunJob'}], 'Default': 'Done'},
    'Done': {'Type': 'Succeed'}
  }
}
print(json.dumps(defn))
" "$SECRET")"
  aws stepfunctions create-state-machine \
    --name "$SM_NAME" \
    --definition "$DEFINITION" \
    --role-arn arn:aws:iam::000000000000:role/sfn-exec-role >/dev/null
  echo "    created $SM_NAME"
else
  echo "    already exists"
fi

echo "==> Checking for a RUNNING execution..."
RUNNING=$(aws stepfunctions list-executions --state-machine-arn "$SM_ARN" --status-filter RUNNING --query 'executions[0].executionArn' --output text)
if [ "$RUNNING" = "None" ] || [ -z "$RUNNING" ]; then
  EXEC_ARN=$(aws stepfunctions start-execution --state-machine-arn "$SM_ARN" --input '{"iteration":0}' --query 'executionArn' --output text)
  echo "    started new execution: $EXEC_ARN"
else
  echo "    already running: $RUNNING"
fi
