#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PUBLIC_HOST="${PUBLIC_HOST:-localhost}"
export PATH="$HOME/.local/bin:$HOME/.local/npm-global/bin:$PATH"

tmux_bin="$(command -v tmux || true)"
if [[ -z "$tmux_bin" ]]; then
  echo "没有找到 tmux。请先运行 bash scripts/bootstrap-cn.sh --install-deps --create-env" >&2
  exit 1
fi

require_file() {
  if [[ ! -e "$1" ]]; then
    echo "缺少 $1，请先运行 bash scripts/bootstrap-cn.sh --install-deps --create-env" >&2
    exit 1
  fi
}

require_file "$ROOT_DIR/home/node_modules"
require_file "$ROOT_DIR/web/node_modules"
require_file "$ROOT_DIR/mini-program/node_modules"
require_file "$ROOT_DIR/knowledge-graph/node_modules"
require_file "$ROOT_DIR/agent-workflow/node_modules"
require_file "$ROOT_DIR/memory-system/app.py"
require_file "$ROOT_DIR/web/.venv/bin/python"
require_file "$ROOT_DIR/mini-program/.venv/bin/python"

start_session() {
  local name="$1"
  local dir="$2"
  local cmd="$3"
  if tmux has-session -t "$name" 2>/dev/null; then
    tmux kill-session -t "$name"
  fi
  tmux new-session -d -s "$name" -c "$dir" "$cmd"
}

echo "启动 KIDVIBE，PUBLIC_HOST=$PUBLIC_HOST"

start_session kidvibe-static "$ROOT_DIR" \
  "python3 -m http.server 4000 --bind 0.0.0.0"

start_session kidvibe-home "$ROOT_DIR/home" \
  "NEXT_PUBLIC_WEB_PLATFORM_URL=http://$PUBLIC_HOST:3500 NEXT_PUBLIC_MINI_PROGRAM_PLATFORM_URL=http://$PUBLIC_HOST:3100 NEXT_PUBLIC_KNOWLEDGE_GRAPH_URL=http://$PUBLIC_HOST:3300 NEXT_PUBLIC_AGENT_WORKFLOW_URL=http://$PUBLIC_HOST:3600 NEXT_PUBLIC_MEMORY_SYSTEM_URL=http://$PUBLIC_HOST:8765 NEXT_PUBLIC_MARIO_DEMO_URL=http://$PUBLIC_HOST:3900 NEXT_PUBLIC_SKI_ADVENTURE_ASSETS_URL=http://$PUBLIC_HOST:4000/Ski_Adventure_Assets/ NEXT_PUBLIC_SKI_ADVENTURE_DEMO_URL=http://$PUBLIC_HOST:4000/Ski_Adventure_Demo/ NEXT_PUBLIC_FPS_ROOM_SHOOTER_URL=http://$PUBLIC_HOST:4000/FPS_Room_Shooter_Demo/ npm run dev -- --host 0.0.0.0 --port 3400"

start_session kidvibe-memory-system "$ROOT_DIR/memory-system" \
  "MEMORY_SYSTEM_HOST=0.0.0.0 python3 app.py 8765"

start_session kidvibe-web-backend "$ROOT_DIR/web" \
  "FRONTEND_ORIGIN=http://$PUBLIC_HOST:3500 ./.venv/bin/python -m uvicorn backend.app:app --host 0.0.0.0 --port 8000"

start_session kidvibe-web-frontend "$ROOT_DIR/web" \
  "NEXT_PUBLIC_AGENT_API_URL=http://$PUBLIC_HOST:8000 npm run dev -- --host 0.0.0.0 --port 3500"

start_session kidvibe-mini-backend "$ROOT_DIR/mini-program" \
  "FRONTEND_ORIGIN=http://$PUBLIC_HOST:3100 ./.venv/bin/python -m uvicorn backend.app:app --host 0.0.0.0 --port 8100"

start_session kidvibe-mini-frontend "$ROOT_DIR/mini-program" \
  "NEXT_PUBLIC_AGENT_API_URL=http://$PUBLIC_HOST:8100 npm run dev -- --host 0.0.0.0 --port 3100"

start_session kidvibe-knowledge "$ROOT_DIR/knowledge-graph" \
  "npm run dev -- --host 0.0.0.0 --port 3300"

start_session kidvibe-agent-workflow "$ROOT_DIR/agent-workflow" \
  "npm run dev -- --host 0.0.0.0 --port 3600"

cat <<EOF

已启动。请打开：

  Home:                  http://$PUBLIC_HOST:3400
  Web 制作平台:           http://$PUBLIC_HOST:3500
  小程序制作平台:          http://$PUBLIC_HOST:3100
  知识图谱:               http://$PUBLIC_HOST:3300
  Agent Workflow:        http://$PUBLIC_HOST:3600
  个人知识库/记忆教练:      http://$PUBLIC_HOST:8765
  滑雪素材:               http://$PUBLIC_HOST:4000/Ski_Adventure_Assets/
  滑雪 Demo:             http://$PUBLIC_HOST:4000/Ski_Adventure_Demo/
  FPS Demo:              http://$PUBLIC_HOST:4000/FPS_Room_Shooter_Demo/

查看服务：

  tmux ls

停止全部服务：

  bash scripts/stop-all.sh

EOF
