#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
NODE_VERSION="${NODE_VERSION:-22.13.1}"
NPM_REGISTRY="${NPM_REGISTRY:-https://registry.npmmirror.com}"
PIP_INDEX_URL="${PIP_INDEX_URL:-https://pypi.tuna.tsinghua.edu.cn/simple}"
USE_CHINA_MIRRORS="${USE_CHINA_MIRRORS:-1}"
INSTALL_DEPS=0
CREATE_ENV=0

for arg in "$@"; do
  case "$arg" in
    --install-deps) INSTALL_DEPS=1 ;;
    --create-env) CREATE_ENV=1 ;;
    *)
      echo "未知参数：$arg" >&2
      exit 2
      ;;
  esac
done

log() {
  printf '\n==> %s\n' "$1"
}

append_path_once() {
  local line='export PATH="$HOME/.local/bin:$HOME/.local/npm-global/bin:$PATH"'
  if ! grep -Fq "$line" "$HOME/.bashrc" 2>/dev/null; then
    {
      echo ""
      echo "# KIDVIBE local Node/npm/Claude Code path"
      echo "$line"
    } >> "$HOME/.bashrc"
  fi
}

configure_apt_mirror() {
  if [[ "$USE_CHINA_MIRRORS" != "1" ]]; then
    return
  fi
  if [[ ! -f /etc/os-release ]] || ! grep -qi ubuntu /etc/os-release; then
    return
  fi

  log "尝试把 Ubuntu apt 源切换到阿里云镜像"
  local files=()
  [[ -f /etc/apt/sources.list ]] && files+=("/etc/apt/sources.list")
  while IFS= read -r file; do
    files+=("$file")
  done < <(find /etc/apt/sources.list.d -maxdepth 1 -type f \( -name '*.list' -o -name '*.sources' \) 2>/dev/null || true)

  for file in "${files[@]}"; do
    sudo cp -n "$file" "$file.kidvibe.bak" 2>/dev/null || true
    sudo sed -i \
      -e 's|http://archive.ubuntu.com/ubuntu/?|https://mirrors.aliyun.com/ubuntu/|g' \
      -e 's|https://archive.ubuntu.com/ubuntu/?|https://mirrors.aliyun.com/ubuntu/|g' \
      -e 's|http://security.ubuntu.com/ubuntu/?|https://mirrors.aliyun.com/ubuntu/|g' \
      -e 's|https://security.ubuntu.com/ubuntu/?|https://mirrors.aliyun.com/ubuntu/|g' \
      "$file" 2>/dev/null || true
  done
}

install_system_packages() {
  log "安装系统依赖：git / curl / Python / tmux"
  configure_apt_mirror
  sudo apt-get update
  sudo apt-get install -y ca-certificates curl git build-essential xz-utils tmux python3 python3-venv python3-pip
}

install_node_from_mirror() {
  log "安装 Node.js $NODE_VERSION 和 npm（从 npmmirror 下载，不要求 Windows 预装 npm）"
  local machine node_arch archive node_dir url tmp_file
  machine="$(uname -m)"
  case "$machine" in
    x86_64|amd64) node_arch="x64" ;;
    aarch64|arm64) node_arch="arm64" ;;
    *)
      echo "暂不支持的 CPU 架构：$machine" >&2
      exit 1
      ;;
  esac

  archive="node-v${NODE_VERSION}-linux-${node_arch}.tar.xz"
  node_dir="$HOME/.local/node-v${NODE_VERSION}-linux-${node_arch}"
  url="https://npmmirror.com/mirrors/node/v${NODE_VERSION}/${archive}"
  tmp_file="/tmp/${archive}"

  mkdir -p "$HOME/.local/bin" "$HOME/.local/npm-global"
  if [[ ! -x "$node_dir/bin/node" ]]; then
    curl -fL "$url" -o "$tmp_file"
    tar -xJf "$tmp_file" -C "$HOME/.local"
  fi

  ln -sf "$node_dir/bin/node" "$HOME/.local/bin/node"
  ln -sf "$node_dir/bin/npm" "$HOME/.local/bin/npm"
  ln -sf "$node_dir/bin/npx" "$HOME/.local/bin/npx"
  append_path_once

  export PATH="$HOME/.local/bin:$HOME/.local/npm-global/bin:$PATH"
  npm config set prefix "$HOME/.local/npm-global"
  npm config set registry "$NPM_REGISTRY"
  node -v
  npm -v
}

configure_pip_mirror() {
  log "配置 pip 镜像"
  python3 -m pip config set global.index-url "$PIP_INDEX_URL" >/dev/null 2>&1 || true
  python3 -m pip config set global.trusted-host "pypi.tuna.tsinghua.edu.cn" >/dev/null 2>&1 || true
}

install_claude_harness() {
  log "安装 Claude Code CLI / Harness（通过 npm 镜像）"
  export PATH="$HOME/.local/bin:$HOME/.local/npm-global/bin:$PATH"
  npm config set registry "$NPM_REGISTRY"
  npm install -g @anthropic-ai/claude-code
  claude --version
}

main() {
  cd "$ROOT_DIR"
  install_system_packages
  install_node_from_mirror
  configure_pip_mirror
  install_claude_harness

  if [[ "$CREATE_ENV" == "1" ]]; then
    bash "$ROOT_DIR/scripts/setup-env.sh"
  fi

  if [[ "$INSTALL_DEPS" == "1" ]]; then
    bash "$ROOT_DIR/scripts/install-deps.sh"
  fi

  log "基础环境完成"
}

main "$@"
