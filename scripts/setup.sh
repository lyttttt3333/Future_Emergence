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
  echo "已创建 backend/.env，请在里面填写 DEEPSEEK_API_KEY。"
fi

echo "准备完成。填写 API Key 后运行 ./scripts/start.sh"
