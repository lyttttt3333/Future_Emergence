"""Non-secret Claude Code model configuration helpers."""

from __future__ import annotations

import json
import os
from pathlib import Path


MODEL_SETTING_KEYS = {
    "opus": "ANTHROPIC_DEFAULT_OPUS_MODEL",
    "sonnet": "ANTHROPIC_DEFAULT_SONNET_MODEL",
    "haiku": "ANTHROPIC_DEFAULT_HAIKU_MODEL",
}


def configured_model_alias() -> str:
    return os.getenv("CLAUDE_MODEL", "opus").strip() or "opus"


def resolved_model_name(alias: str | None = None) -> str:
    """Resolve a Claude alias through the user's settings without exposing secrets."""
    selected = (alias or configured_model_alias()).strip()
    setting_key = MODEL_SETTING_KEYS.get(selected.lower())
    if not setting_key:
        return selected
    configured = os.getenv(setting_key, "").strip()
    if configured:
        return configured
    settings_path = Path.home() / ".claude" / "settings.json"
    try:
        payload = json.loads(settings_path.read_text(encoding="utf-8"))
        value = payload.get("env", {}).get(setting_key)
        return str(value).strip() or selected
    except (OSError, json.JSONDecodeError, TypeError, AttributeError):
        return selected
