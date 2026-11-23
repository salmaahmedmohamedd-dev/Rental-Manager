#!/usr/bin/env bash
# Builds backend/src as a Lambda deployment package (backend/lambda.zip).
# Production deps only; existing backend/node_modules (with devDependencies) is left untouched.
set -euo pipefail
cd "$(dirname "$0")/../../backend"

BUILD_DIR="$(mktemp -d)"
trap 'rm -rf "$BUILD_DIR"' EXIT

cp package.json package-lock.json "$BUILD_DIR/"
cp -r src "$BUILD_DIR/src"
(cd "$BUILD_DIR" && npm ci --omit=dev --silent)

rm -f lambda.zip
(cd "$BUILD_DIR" && zip -qr "$OLDPWD/lambda.zip" src node_modules package.json)

echo "Built $(pwd)/lambda.zip ($(du -h lambda.zip | cut -f1))"
