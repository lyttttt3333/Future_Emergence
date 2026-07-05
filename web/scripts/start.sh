#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

if [[ ! -x .venv/bin/uvicorn || ! -d node_modules ]]; then
  echo "依赖还没有准备好，请先运行 ./scripts/setup.sh"
  exit 1
fi

cleanup() {
  kill "${BACKEND_PID:-}" "${FRONTEND_PID:-}" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo "启动 Agent 后端：http://127.0.0.1:8000"
.venv/bin/uvicorn backend.app:app --reload --host 127.0.0.1 --port 8000 &
BACKEND_PID=$!

echo "启动小搭网页：http://localhost:3000"
npm run dev &
FRONTEND_PID=$!

wait "$BACKEND_PID" "$FRONTEND_PID"
