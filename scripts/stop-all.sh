#!/usr/bin/env bash
set -euo pipefail

sessions=(
  kidvibe-static
  kidvibe-home
  kidvibe-web-backend
  kidvibe-web-frontend
  kidvibe-mini-backend
  kidvibe-mini-frontend
  kidvibe-knowledge
  kidvibe-agent-workflow
  kidvibe-memory-system
)

for session in "${sessions[@]}"; do
  if tmux has-session -t "$session" 2>/dev/null; then
    tmux kill-session -t "$session"
    echo "stopped $session"
  fi
done

echo "KIDVIBE services stopped."
