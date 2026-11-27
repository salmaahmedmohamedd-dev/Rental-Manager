#!/usr/bin/env bash
# Sends a test UnitVacant event to EventBridge and reads it back from the SQS queue,
# proving bus -> rule -> queue works. Then shows the SSM setting.
# Usage (Git Bash or WSL, from the repo root):  bash infra/floci/access-check.sh
set -euo pipefail
# Git Bash / MSYS on Windows turns arguments like /rental-manager/... into C:/.../rental-manager/...
# before passing them to aws.exe. These two lines switch that off.
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'
# Uses your default AWS CLI profile (or AWS_PROFILE if you set one, e.g. AWS_PROFILE=floci).
export AWS_DEFAULT_REGION="${AWS_DEFAULT_REGION:-us-east-1}"
EP="--endpoint-url ${AWS_ENDPOINT_URL:-http://localhost:4566}"

echo "==> SSM vacancy threshold: $(aws $EP ssm get-parameter --name /rental-manager/access/vacancy-threshold-days --query Parameter.Value --output text) days"

echo "==> Sending a test UnitVacant event"
aws $EP events put-events --entries \
  '[{"EventBusName":"rental-events","Source":"rental.access","DetailType":"UnitVacant","Detail":"{\"unitNumber\":\"TEST-1\",\"daysVacant\":45,\"message\":\"test event from access-check.sh\"}"}]' \
  --query 'FailedEntryCount' --output text | sed 's/^/    failed entries: /'

echo "==> Reading it from SQS (waits up to 10 s)"
URL=$(aws $EP sqs get-queue-url --queue-name access-unit-vacant --query QueueUrl --output text)
MSG=$(aws $EP sqs receive-message --queue-url "$URL" --wait-time-seconds 10 --max-number-of-messages 1 --output json)
if [ -z "$MSG" ] || ! echo "$MSG" | grep -q Body; then echo "    nothing arrived - check that access-setup.sh ran"; exit 1; fi
echo "$MSG" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const m=JSON.parse(s).Messages[0];const b=JSON.parse(m.Body);console.log("    received:",b["detail-type"]||"",JSON.stringify(b.detail||b));})'
HANDLE=$(echo "$MSG" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).Messages[0].ReceiptHandle))')
aws $EP sqs delete-message --queue-url "$URL" --receipt-handle "$HANDLE"
echo "    OK - EventBridge -> SQS works"

echo "==> Redis"
docker exec rental-redis redis-cli ping | sed 's/^/    /'
