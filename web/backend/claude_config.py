"""Non-secret Claude Code model configuration helpers."""

from __future__ import annotations

import json
import hashlib
import os
from pathlib import Path


MODEL_SETTING_KEYS = {
    "opus": "ANTHROPIC_DEFAULT_OPUS_MODEL",
    "sonnet": "ANTHROPIC_DEFAULT_SONNET_MODEL",
    "haiku": "ANTHROPIC_DEFAULT_HAIKU_MODEL",
}
CONFIGURATION_VERSION = "project-provider-v2"
CLAUDE_ENV_KEYS = (
    "ANTHROPIC_BASE_URL",
    "ANTHROPIC_AUTH_TOKEN",
    "ANTHROPIC_API_KEY",
    "ANTHROPIC_MODEL",
    "ANTHROPIC_DEFAULT_OPUS_MODEL",
    "ANTHROPIC_DEFAULT_SONNET_MODEL",
    "ANTHROPIC_DEFAULT_HAIKU_MODEL",
    "CLAUDE_CODE_SUBAGENT_MODEL",
    "CLAUDE_CODE_EFFORT_LEVEL",
    "CLAUDE_CODE_AUTO_COMPACT_WINDOW",
    "ENABLE_TOOL_SEARCH",
)


def configured_model_alias() -> str:
    return os.getenv("CLAUDE_MODEL", "opus").strip() or "opus"


def _user_setting(key: str) -> str:
    settings_path = Path.home() / ".claude" / "settings.json"
    try:
        payload = json.loads(settings_path.read_text(encoding="utf-8"))
        return str(payload.get("env", {}).get(key) or "").strip()
    except (OSError, json.JSONDecodeError, TypeError, AttributeError):
        return ""


def configured_base_url() -> str:
    return os.getenv("ANTHROPIC_BASE_URL", "").strip() or _user_setting("ANTHROPIC_BASE_URL")


def configured_provider() -> str:
    base_url = configured_base_url().lower()
    if "api.kimi.com/coding" in base_url:
        return "Kimi Code"
    if "moonshot.cn" in base_url or "platform.kimi.com" in base_url:
        return "Kimi Open Platform"
    if "deepseek.com" in base_url:
        return "DeepSeek API"
    if "bigmodel.cn" in base_url:
        return "Zhipu GLM Coding Plan"
    return "Anthropic API" if "anthropic.com" in base_url else "Claude-compatible API"


def configured_claude_environment() -> dict[str, str]:
    """Return only explicitly configured Claude variables for a project-local setting."""
    return {
        key: value
        for key in CLAUDE_ENV_KEYS
        if (value := os.getenv(key, "").strip())
    }


def configuration_signature() -> str:
    """Detect provider/key/model changes without exposing the credential."""
    token = (
        os.getenv("ANTHROPIC_AUTH_TOKEN", "").strip()
        or os.getenv("ANTHROPIC_API_KEY", "").strip()
        or _user_setting("ANTHROPIC_AUTH_TOKEN")
        or _user_setting("ANTHROPIC_API_KEY")
    )
    value = "\0".join(
        (CONFIGURATION_VERSION, configured_base_url(), token, configured_model_alias())
    )
    return hashlib.sha256(value.encode("utf-8")).hexdigest()[:16]


def resolved_model_name(alias: str | None = None) -> str:
    """Resolve a Claude alias through the user's settings without exposing secrets."""
    selected = (alias or configured_model_alias()).strip()
    setting_key = MODEL_SETTING_KEYS.get(selected.lower())
    if not setting_key:
        return selected
    configured = os.getenv(setting_key, "").strip()
    if configured:
        return configured
    return _user_setting(setting_key) or selected
