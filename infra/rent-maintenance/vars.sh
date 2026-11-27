#!/usr/bin/env bash
source "$(dirname "${BASH_SOURCE[0]:-$0}")/config.sh"

API_ID="$(api_id)"
if [ "$API_ID" = "None" ] || [ -z "$API_ID" ]; then
  echo "No API named $API_NAME found. Run: bash infra/rent-maintenance/setup.sh"
else
  API_URL="$(api_url "$API_ID")"
  RENT_QUEUE_URL="$(queue_url rent-queue 2>/dev/null || true)"
  REPORTS_QUEUE_URL="$(queue_url reports-queue 2>/dev/null || true)"
  export API_ID API_URL RENT_QUEUE_URL REPORTS_QUEUE_URL
  echo "API_ID=$API_ID"
  echo "API_URL=$API_URL"
fi
