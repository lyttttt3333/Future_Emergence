#!/usr/bin/env bash
set -euo pipefail

mode="${1:-}"
shift || true

project_env_file="${PROJECT_AGENT_ENV_FILE:-.env.local}"
if [[ -f "$project_env_file" ]]; then
  set -a
  source "$project_env_file"
  set +a
fi

agent_env_file="${AGENT_ENV_FILE:-../mini-program/backend/.env}"
if [[ -z "${DEEPSEEK_API_KEY:-${ANTHROPIC_AUTH_TOKEN:-${ANTHROPIC_API_KEY:-}}}" && -f "$agent_env_file" ]]; then
  set -a
  source "$agent_env_file"
  set +a
fi

export DEEPSEEK_API_KEY="${DEEPSEEK_API_KEY:-${ANTHROPIC_AUTH_TOKEN:-${ANTHROPIC_API_KEY:-}}}"
anthropic_base_url="${ANTHROPIC_BASE_URL:-}"
export DEEPSEEK_BASE_URL="${DEEPSEEK_BASE_URL:-${anthropic_base_url%/anthropic}}"
export DEEPSEEK_BASE_URL="${DEEPSEEK_BASE_URL:-https://api.deepseek.com}"
export DEEPSEEK_MODEL="${DEEPSEEK_MODEL:-deepseek-v4-flash}"

case "$mode" in
  dev)
    exec npm run dev:raw -- "$@"
    ;;
  start)
    exec npm run start:raw -- "$@"
    ;;
  *)
    echo "usage: scripts/with-agent-env.sh <dev|start> [arguments...]" >&2
    exit 2
    ;;
esac
