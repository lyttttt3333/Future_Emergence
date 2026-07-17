#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROVIDER="${PROVIDER:-deepseek}"

log() {
  printf '\n==> %s\n' "$1"
}

write_deepseek_backend_env() {
  local file="$1"
  local socket="$2"
  local origin="$3"
  local extra="${4:-}"
  cat > "$file" <<EOF
CLAUDE_CLI=claude
CLAUDE_MODEL=deepseek-v4-pro[1m]
CLAUDE_TIMEOUT_SECONDS=300
CLAUDE_MAX_TURNS=100
CLAUDE_EFFORT=low
ANTHROPIC_BASE_URL=https://api.deepseek.com/anthropic
ANTHROPIC_AUTH_TOKEN=${DEEPSEEK_API_KEY:-replace-with-your-deepseek-api-key}
ANTHROPIC_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_OPUS_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_SONNET_MODEL=deepseek-v4-pro[1m]
ANTHROPIC_DEFAULT_HAIKU_MODEL=deepseek-v4-flash
CLAUDE_CODE_SUBAGENT_MODEL=deepseek-v4-flash
CLAUDE_CODE_EFFORT_LEVEL=max
KID_VIBE_TMUX_SOCKET=$socket
FRONTEND_ORIGIN=$origin
MAX_UPLOAD_MB=10
$extra
EOF
}

write_kimi_backend_env() {
  local file="$1"
  local socket="$2"
  local origin="$3"
  local extra="${4:-}"
  cat > "$file" <<EOF
CLAUDE_CLI=claude
CLAUDE_MODEL=kimi-for-coding
CLAUDE_TIMEOUT_SECONDS=300
CLAUDE_MAX_TURNS=100
CLAUDE_EFFORT=high
ANTHROPIC_BASE_URL=https://api.kimi.com/coding/
ANTHROPIC_API_KEY=${KIMI_API_KEY:-replace-with-your-kimi-code-api-key}
ANTHROPIC_MODEL=kimi-for-coding
ANTHROPIC_DEFAULT_OPUS_MODEL=kimi-for-coding
ANTHROPIC_DEFAULT_SONNET_MODEL=kimi-for-coding
ANTHROPIC_DEFAULT_HAIKU_MODEL=kimi-for-coding
CLAUDE_CODE_SUBAGENT_MODEL=kimi-for-coding
CLAUDE_CODE_EFFORT_LEVEL=max
CLAUDE_CODE_AUTO_COMPACT_WINDOW=262144
ENABLE_TOOL_SEARCH=false
KID_VIBE_TMUX_SOCKET=$socket
FRONTEND_ORIGIN=$origin
MAX_UPLOAD_MB=10
$extra
EOF
}

main() {
  cd "$ROOT_DIR"
  log "生成本地 .env 配置文件"

  mkdir -p web/backend mini-program/backend

  if [[ -n "${KIMI_API_KEY:-}" || "$PROVIDER" == "kimi" ]]; then
    write_kimi_backend_env "web/backend/.env" "kid-vibe-frame" "http://localhost:3500"
    write_kimi_backend_env "mini-program/backend/.env" "mini-vibe-frame" "http://localhost:3100" $'WECHAT_APP_ID=\nWECHAT_DEVTOOLS_PORT=9420'
  else
    write_deepseek_backend_env "web/backend/.env" "kid-vibe-frame" "http://localhost:3500"
    write_deepseek_backend_env "mini-program/backend/.env" "mini-vibe-frame" "http://localhost:3100" $'WECHAT_APP_ID=\nWECHAT_DEVTOOLS_PORT=9420'
  fi

  cat > "web/.env" <<'EOF'
NEXT_PUBLIC_AGENT_API_URL=http://localhost:8000
EOF

  cat > "mini-program/.env" <<'EOF'
NEXT_PUBLIC_AGENT_API_URL=http://localhost:8100
EOF

  cat > "home/.env" <<'EOF'
NEXT_PUBLIC_WEB_PLATFORM_URL=http://localhost:3500
NEXT_PUBLIC_MINI_PROGRAM_PLATFORM_URL=http://localhost:3100
NEXT_PUBLIC_KNOWLEDGE_GRAPH_URL=http://localhost:3300
NEXT_PUBLIC_AGENT_WORKFLOW_URL=http://localhost:3600
NEXT_PUBLIC_MEMORY_SYSTEM_URL=http://localhost:8765
NEXT_PUBLIC_MARIO_DEMO_URL=http://localhost:3900
NEXT_PUBLIC_SKI_ADVENTURE_ASSETS_URL=http://localhost:4000/Ski_Adventure_Assets/
NEXT_PUBLIC_SKI_ADVENTURE_DEMO_URL=http://localhost:4000/Ski_Adventure_Demo/
NEXT_PUBLIC_FPS_ROOM_SHOOTER_URL=http://localhost:4000/FPS_Room_Shooter_Demo/
EOF

  if [[ -n "${DEEPSEEK_API_KEY:-}" ]]; then
    cat > "agent-workflow/.env.local" <<EOF
DEEPSEEK_API_KEY=$DEEPSEEK_API_KEY
DEEPSEEK_BASE_URL=https://api.deepseek.com
DEEPSEEK_MODEL=deepseek-v4-flash
EOF
  elif [[ ! -f "agent-workflow/.env.local" ]]; then
    cp "agent-workflow/.env.example" "agent-workflow/.env.local"
  fi

  if [[ -z "${DEEPSEEK_API_KEY:-}" && -z "${KIMI_API_KEY:-}" ]]; then
    cat <<'EOF'

没有检测到 DEEPSEEK_API_KEY 或 KIMI_API_KEY。
已生成占位 .env 文件。请部署者稍后编辑：

  web/backend/.env
  mini-program/backend/.env
  agent-workflow/.env.local

EOF
  fi
}

main "$@"
