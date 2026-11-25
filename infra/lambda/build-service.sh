#!/usr/bin/env bash
# Builds one service as its own Lambda package: backend/<service>-service.zip
#   bash infra/lambda/build-service.sh tenancy     (or: access)
set -euo pipefail
SERVICE="${1:-}"
case "$SERVICE" in
  tenancy) FOLDER=tenancy-lease ;;
  access)  FOLDER=access-property ;;
  *) echo "Usage: build-service.sh tenancy|access" >&2; exit 1 ;;
esac
cd "$(dirname "$0")/../../backend"

BUILD_DIR="$(mktemp -d)"
trap 'rm -rf "$BUILD_DIR"' EXIT

cp package.json package-lock.json "$BUILD_DIR/"
mkdir -p "$BUILD_DIR/src"
cp -r src/db src/config src/shared "$BUILD_DIR/src/"
cp -r "src/$FOLDER" "$BUILD_DIR/src/"
if [ "$SERVICE" = tenancy ]; then cp -r src/workers "$BUILD_DIR/src/"; fi
cp "src/${SERVICE}App.js" "src/${SERVICE}Lambda.js" "$BUILD_DIR/src/"
(cd "$BUILD_DIR" && npm ci --omit=dev --silent)

rm -f "${SERVICE}-service.zip"
(cd "$BUILD_DIR" && zip -qr "$OLDPWD/${SERVICE}-service.zip" src node_modules package.json)
echo "Built $(pwd)/${SERVICE}-service.zip ($(du -h "${SERVICE}-service.zip" | cut -f1))"
