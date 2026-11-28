#!/bin/sh
# One-command install on macOS: ./install.sh
set -e
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 20+ is needed: https://nodejs.org  ·  لازم Node.js 20 أو أحدث"
  exit 1
fi
exec node bin/cli.js install "$@"
