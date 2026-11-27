#!/usr/bin/env bash
# Shows every AWS resource of the Access & Property service on Floci - for the discussion / demo.
# Usage (Git Bash, repo root):  bash infra/floci/access-show.sh
set -uo pipefail
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-us-east-1}"
EP="--endpoint-url ${AWS_ENDPOINT_URL:-http://localhost:4566}"
q() { "$@" 2>/dev/null || echo "    (not created yet)"; }
h() { printf '\n\033[1m%s\033[0m  %s\n' "$1" "$2"; }

h "SSM Parameter Store" "- settings the code reads at runtime (vacancy alerts)"
q aws $EP ssm get-parameters-by-path --path /rental-manager/access --query 'Parameters[].[Name,Value]' --output text | sed 's/^/    /'

h "Secrets Manager" "- database login, never in the code"
q aws $EP secretsmanager list-secrets --query 'SecretList[].Name' --output text | tr '\t' '\n' | sed 's/^/    /'

h "EventBridge" "- bus + rule that routes UnitVacant events"
q aws $EP events list-rules --event-bus-name rental-events --query 'Rules[].[Name,EventPattern]' --output text | sed 's/^/    /'
q aws $EP events list-targets-by-rule --rule access-unit-vacant --event-bus-name rental-events --query 'Targets[].Arn' --output text | tr '\t' '\n' | sed 's/^/    target: /'

h "SQS" "- queue for vacancy events + dead-letter queue (after 3 failed tries)"
for Q in access-unit-vacant access-unit-vacant-dlq; do
  URL=$(aws $EP sqs get-queue-url --queue-name $Q --query QueueUrl --output text 2>/dev/null) || { echo "    $Q (not created yet)"; continue; }
  N=$(aws $EP sqs get-queue-attributes --queue-url "$URL" --attribute-names ApproximateNumberOfMessages --query Attributes.ApproximateNumberOfMessages --output text)
  echo "    $Q  ($N messages waiting)"
done

h "SNS" "- topics that deliver alerts and notifications"
q aws $EP sns list-topics --query 'Topics[].TopicArn' --output text | tr '\t' '\n' | sed 's/^/    /'

h "ElastiCache (Redis)" "- rent suggestion cache"
if docker ps --format '{{.Names}}' | grep -qx rental-redis; then
  echo "    running: $(docker exec rental-redis redis-cli ping), cached rent suggestions: $(docker exec rental-redis redis-cli --raw eval "return #redis.call('keys','rent:*')" 0)"
else echo "    (not running - docker start rental-redis)"; fi

h "Lambda" "- the Access service code"
q aws $EP lambda get-function --function-name rental-manager-access --query 'Configuration.[FunctionName,Runtime,Handler,Timeout]' --output text | sed 's/^/    /'

h "API Gateway" "- the team's shared HTTP API and the Access routes"
API_ID=$(aws $EP apigatewayv2 get-apis --query "Items[?Name=='rental-manager-api'].ApiId | [0]" --output text 2>/dev/null)
if [ -n "$API_ID" ] && [ "$API_ID" != "None" ]; then
  aws $EP apigatewayv2 get-routes --api-id "$API_ID" --query 'Items[].RouteKey' --output text | tr '\t' '\n' | sed 's/^/    /'
else echo "    (not created yet)"; fi

h "Step Functions" "- daily vacancy check loop"
q aws $EP stepfunctions list-executions --state-machine-arn arn:aws:states:$AWS_DEFAULT_REGION:000000000000:stateMachine:access-vacancy-check-loop \
  --query 'executions[0].[status,startDate]' --output text | sed 's/^/    /'

h "CloudWatch" "- alarms that notify SNS"
q aws $EP cloudwatch describe-alarms --alarm-name-prefix access- --query 'MetricAlarms[].[AlarmName,StateValue]' --output text | sed 's/^/    /'

h "WAF" "- web ACL rules"
q aws $EP wafv2 list-web-acls --scope REGIONAL --query 'WebACLs[].Name' --output text | sed 's/^/    /'
echo
