#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

choose_python() {
  if [[ -n "${PYTHON_BIN:-}" ]]; then
    echo "$PYTHON_BIN"
    return
  fi

  local codex_python="$HOME/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3"
  if [[ -x "$codex_python" ]] && "$codex_python" -c 'import sys; raise SystemExit(sys.version_info < (3, 10))'; then
    echo "$codex_python"
    return
  fi

  for candidate in python3.12 python3.11 python3.10 python3; do
    if command -v "$candidate" >/dev/null 2>&1 && "$candidate" -c 'import sys; raise SystemExit(sys.version_info < (3, 10))'; then
      echo "$candidate"
      return
    fi
  done
  return 1
}

PYTHON="$(choose_python || true)"
if [[ -z "$PYTHON" ]]; then
  echo "需要 Python 3.10 或更高版本。可通过 PYTHON_BIN=/path/to/python 指定。"
  exit 1
fi

if ! command -v claude >/dev/null 2>&1; then
  echo "需要先安装 Claude Code：npm install -g @anthropic-ai/claude-code"
  exit 1
fi

if ! command -v tmux >/dev/null 2>&1; then
  echo "需要先安装 tmux。macOS 可运行：brew install tmux"
  exit 1
fi

if [[ ! -d node_modules ]]; then
  echo "安装网页依赖…"
  npm ci
fi

if [[ ! -d .venv ]]; then
  echo "创建 Python 虚拟环境…"
  "$PYTHON" -m venv .venv
fi

echo "安装 Agent 后端依赖…"
.venv/bin/python -m pip install -r backend/requirements.txt

if [[ ! -f backend/.env ]]; then
  cp backend/.env.example backend/.env
  echo "已创建 backend/.env，请确认 Claude Code 已安装并配置 GLM。"
fi

echo "准备完成。确认 claude --version 可用后运行 ./scripts/start.sh"
