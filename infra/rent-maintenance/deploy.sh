#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/config.sh"

(cd "$SERVICE_DIR" && npm run zip --silent)
for fn in "$API_FUNCTION" "$RENT_WORKER" "$REPORTS_WORKER" "$STEP_TASKS"; do
  aws lambda update-function-code --function-name "$fn" --zip-file "fileb://$ZIP_FILE" >/dev/null
  aws lambda wait function-updated-v2 --function-name "$fn"
  echo "updated $fn"
done
