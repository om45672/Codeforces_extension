#!/bin/bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"
NODE_BIN="/opt/homebrew/bin/node"

if [ ! -x "$NODE_BIN" ]; then
  NODE_BIN="$(command -v node || true)"
fi

if [ -z "$NODE_BIN" ]; then
  echo "Node.js not found" >&2
  exit 1
fi

exec "$NODE_BIN" "$DIR/host.js"
