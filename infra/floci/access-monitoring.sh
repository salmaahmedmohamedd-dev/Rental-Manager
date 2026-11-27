#!/usr/bin/env bash
# Access & Property service (Miriam) - CloudWatch + WAF.
#
#   CloudWatch Logs    log group /aws/lambda/rental-manager-access, kept 14 days
#   CloudWatch alarms  (all notify the SNS topic rental-alerts)
#                      - access-dlq-not-empty: a vacancy event failed 3 times and landed in the DLQ
#                      - access-lambda-errors: the Access Lambda threw errors in the last 5 minutes
#                      - access-lambda-slow:   average duration above 3 s (Neon cold starts, slow queries)
#   WAF (wafv2)        web ACL "access-web-acl" from infra/waf/access-web-acl-rules.json:
#                      login rate limit (100 requests / 5 min / IP on /api/auth/*), general rate limit,
#                      AWS managed rules (common, known bad inputs, SQL injection)
#
# Run after access-setup.sh, from the repo root in Git Bash:  bash infra/floci/access-monitoring.sh
set -euo pipefail
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-us-east-1}"
cd "$(dirname "$0")/../.."
EP="--endpoint-url ${AWS_ENDPOINT_URL:-http://localhost:4566}"
REGION="$AWS_DEFAULT_REGION"
TOPIC_ARN="arn:aws:sns:$REGION:000000000000:rental-alerts"
FN=rental-manager-access
LOG_GROUP=/aws/lambda/$FN
winpath() { if command -v cygpath >/dev/null 2>&1; then cygpath -m "$1"; else echo "$1"; fi; }

echo "==> CloudWatch Logs: $LOG_GROUP (14 days)"
aws $EP logs create-log-group --log-group-name "$LOG_GROUP" >/dev/null 2>&1 && echo "    created" || echo "    already exists"
aws $EP logs put-retention-policy --log-group-name "$LOG_GROUP" --retention-in-days 14

alarm() {  # name metric namespace dimension statistic threshold description
  aws $EP cloudwatch put-metric-alarm --alarm-name "$1" --metric-name "$2" --namespace "$3" --dimensions "$4" \
    --statistic "$5" --period 300 --evaluation-periods 1 --threshold "$6" --comparison-operator GreaterThanThreshold \
    --treat-missing-data notBreaching --alarm-actions "$TOPIC_ARN" --alarm-description "$7"
  echo "    $1"
}
echo "==> CloudWatch alarms -> SNS rental-alerts"
alarm access-dlq-not-empty ApproximateNumberOfMessagesVisible AWS/SQS Name=QueueName,Value=access-unit-vacant-dlq Maximum 0 \
  "A UnitVacant event failed 3 times and is waiting in the dead-letter queue"
alarm access-lambda-errors Errors AWS/Lambda Name=FunctionName,Value=$FN Sum 0 \
  "The Access Lambda returned errors in the last 5 minutes"
alarm access-lambda-slow Duration AWS/Lambda Name=FunctionName,Value=$FN Average 3000 \
  "The Access Lambda takes more than 3 s on average"
aws $EP cloudwatch describe-alarms --alarm-name-prefix access- --query 'MetricAlarms[].[AlarmName,StateValue]' --output text | sed 's/^/    /'

echo "==> WAF web ACL access-web-acl"
RULES="file://$(winpath "$(pwd)/infra/waf/access-web-acl-rules.json")"
if aws $EP wafv2 list-web-acls --scope REGIONAL --query "WebACLs[?Name=='access-web-acl'].Id" --output text 2>/dev/null | grep -q .; then
  echo "    already exists"
elif ERR=$(aws $EP wafv2 create-web-acl --name access-web-acl --scope REGIONAL --default-action '{"Allow":{}}' --rules "$RULES" --cli-binary-format raw-in-base64-out \
     --visibility-config SampledRequestsEnabled=true,CloudWatchMetricsEnabled=true,MetricName=accessWebAcl 2>&1 >/dev/null); then
  echo "    created (5 rules)"
else
  echo "    Floci could not create it: $(echo "$ERR" | tr -d '\r' | grep -v '^$' | tail -1)"
  echo "    The rules are still defined in infra/waf/access-web-acl-rules.json (config only)"
fi
cat <<'MSG'
    Note: on real AWS a WAF web ACL attaches to a REST API stage, CloudFront or an ALB - not to an
    HTTP API directly - so in production it would sit on the CloudFront distribution in front of the API.

Done.
MSG
