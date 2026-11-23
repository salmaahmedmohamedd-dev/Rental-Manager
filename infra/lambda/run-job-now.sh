#!/usr/bin/env bash
# "Run now" trigger for the daily-reminders job - bypasses the Step Functions loop's
# Wait interval so a demo never has to sit and wait for the next scheduled cycle.
# Usage: AWS_PROFILE=floci ./infra/lambda/run-job-now.sh
set -euo pipefail
cd "$(dirname "$0")/../../backend"

SECRET="$(grep '^INTERNAL_JOBS_SECRET=' .env | cut -d= -f2-)"
if [ -z "$SECRET" ]; then echo "INTERNAL_JOBS_SECRET not set in backend/.env" >&2; exit 1; fi

PAYLOAD="$(node -e "
console.log(JSON.stringify({
  version: '2.0', routeKey: 'POST /internal/jobs/daily-reminders', rawPath: '/internal/jobs/daily-reminders',
  requestContext: { http: { method: 'POST', path: '/internal/jobs/daily-reminders' } },
  headers: { 'x-internal-secret': process.argv[1] },
}));
" "$SECRET")"

OUT="$(mktemp)"
aws lambda invoke --function-name rental-manager-health --cli-binary-format raw-in-base64-out --payload "$PAYLOAD" "$OUT" >/dev/null
cat "$OUT"
echo
rm -f "$OUT"
