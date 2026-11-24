#!/usr/bin/env bash
# Builds the Stage 3 Neon-test Lambda package (infra/neon/lambda.zip).
set -euo pipefail
cd "$(dirname "$0")"

BUILD_DIR="$(mktemp -d)"
trap 'rm -rf "$BUILD_DIR"' EXIT

cp package.json "$BUILD_DIR/"
cp index.js "$BUILD_DIR/"
(cd "$BUILD_DIR" && npm install --omit=dev --silent)

rm -f lambda.zip
(cd "$BUILD_DIR" && zip -qr "$OLDPWD/lambda.zip" index.js node_modules package.json)

echo "Built $(pwd)/lambda.zip ($(du -h lambda.zip | cut -f1))"
