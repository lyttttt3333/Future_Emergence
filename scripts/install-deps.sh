#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NPM_REGISTRY="${NPM_REGISTRY:-https://registry.npmmirror.com}"
PIP_INDEX_URL="${PIP_INDEX_URL:-https://pypi.tuna.tsinghua.edu.cn/simple}"
export PATH="$HOME/.local/bin:$HOME/.local/npm-global/bin:$PATH"

log() {
  printf '\n==> %s\n' "$1"
}

install_node_project() {
  local dir="$1"
  log "安装 npm 依赖：$dir"
  cd "$ROOT_DIR/$dir"
  npm config set registry "$NPM_REGISTRY"
  npm install --registry="$NPM_REGISTRY"
}

install_python_backend() {
  local dir="$1"
  log "安装 Python 后端依赖：$dir"
  cd "$ROOT_DIR/$dir"
  python3 -m venv .venv
  ./.venv/bin/python -m pip install --upgrade pip -i "$PIP_INDEX_URL"
  ./.venv/bin/python -m pip install -r backend/requirements.txt -i "$PIP_INDEX_URL"
}

main() {
  install_node_project home
  install_node_project web
  install_node_project mini-program
  install_node_project knowledge-graph
  install_node_project agent-workflow

  install_python_backend web
  install_python_backend mini-program

  log "全部项目依赖安装完成"
}

main "$@"
