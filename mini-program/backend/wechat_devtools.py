"""Safe, preview-only bridge to the WeChat Developer Tools CLI."""

from __future__ import annotations

import asyncio
import json
import os
import re
import shutil
from pathlib import Path
from typing import Any

from .project_store import EDITABLE_FILES, project_directory, read_project, validate_project_id


CLI_CANDIDATES = (
    "/Applications/wechatwebdevtools.app/Contents/MacOS/cli",
    "/Applications/微信开发者工具.app/Contents/MacOS/cli",
)
DEVTOOLS_OPEN_LOCK = asyncio.Lock()
ANSI_ESCAPE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")


def _find_cli() -> Path | None:
    configured = os.getenv("WECHAT_DEVTOOLS_CLI", "").strip()
    candidates = [configured, *CLI_CANDIDATES] if configured else list(CLI_CANDIDATES)
    resolved = shutil.which(configured) if configured else None
    if resolved:
        candidates.insert(0, resolved)
    for value in candidates:
        path = Path(value).expanduser()
        if path.is_file() and os.access(path, os.X_OK):
            return path
    return None


def _project_appid(project_id: str) -> str:
    path = project_directory(project_id) / "project.config.json"
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return ""
    return str(payload.get("appid") or "").strip() if isinstance(payload, dict) else ""


def devtools_status(project_id: str | None = None) -> dict[str, Any]:
    cli = _find_cli()
    appid = _project_appid(validate_project_id(project_id)) if project_id else os.getenv("WECHAT_APP_ID", "").strip()
    valid_appid = bool(appid and appid != "touristappid")
    ready = bool(cli and valid_appid)
    if not cli:
        reason = "未检测到微信开发者工具，请先安装并登录"
    elif not valid_appid:
        reason = "缺少真实小程序 AppID，请在 backend/.env 设置 WECHAT_APP_ID 后新建作品"
    else:
        reason = "可以生成微信扫码预览码"
    return {
        "installed": bool(cli),
        "appid_configured": valid_appid,
        "ready": ready,
        "reason": reason,
        "download_url": "https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html",
    }


def preview_qr_path(project_id: str) -> Path:
    return project_directory(validate_project_id(project_id)) / ".kid-vibe" / "wechat-preview.png"


async def generate_preview_qr(project_id: str) -> dict[str, Any]:
    safe_id = validate_project_id(project_id)
    status = devtools_status(safe_id)
    if not status["ready"]:
        raise RuntimeError(str(status["reason"]))
    files = read_project(safe_id)
    missing = [filename for filename in EDITABLE_FILES if filename not in files]
    if missing:
        raise RuntimeError(f"请先生成完整小程序文件：{'、'.join(missing)}")

    cli = _find_cli()
    if not cli:
        raise RuntimeError("未检测到微信开发者工具")
    output = preview_qr_path(safe_id)
    output.parent.mkdir(parents=True, exist_ok=True)
    output.unlink(missing_ok=True)
    process = await asyncio.create_subprocess_exec(
        str(cli),
        "preview",
        "--project",
        str(project_directory(safe_id)),
        "--qr-format",
        "image",
        "--qr-output",
        str(output),
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )
    try:
        stdout, _ = await asyncio.wait_for(process.communicate(), timeout=120)
    except TimeoutError as exc:
        process.kill()
        await process.communicate()
        raise RuntimeError("微信开发者工具生成预览码超时，请确认已经登录并开启服务端口") from exc
    detail = stdout.decode("utf-8", errors="replace").strip()
    if process.returncode != 0 or not output.is_file():
        suffix = f"：{detail[-500:]}" if detail else ""
        raise RuntimeError(f"微信开发者工具未能生成预览码，请确认已登录并开启服务端口{suffix}")
    return {
        "ready": True,
        "qr_url": f"/api/projects/{safe_id}/wechat-preview/qr",
        "message": "预览码已生成，请使用开发者或体验者微信扫码",
    }


async def open_project_in_devtools(project_id: str) -> dict[str, Any]:
    """Open one complete local project in the desktop simulator, without uploading."""
    safe_id = validate_project_id(project_id)
    files = read_project(safe_id)
    missing = [filename for filename in EDITABLE_FILES if filename not in files]
    if missing:
        raise RuntimeError(f"请先生成完整小程序文件：{'、'.join(missing)}")
    cli = _find_cli()
    if not cli:
        raise RuntimeError("未检测到微信开发者工具，请先安装后再试")

    port = os.getenv("WECHAT_DEVTOOLS_PORT", "9420").strip() or "9420"
    async with DEVTOOLS_OPEN_LOCK:
        return await _open_project_locked(safe_id, cli, port)


async def _devtools_port_ready(port: str) -> bool:
    try:
        reader, writer = await asyncio.wait_for(
            asyncio.open_connection("127.0.0.1", int(port)),
            timeout=1.5,
        )
        writer.close()
        await writer.wait_closed()
        return True
    except (OSError, TimeoutError, ValueError):
        return False


def _clear_stale_ide_files(port: str) -> int:
    root = Path.home() / "Library" / "Application Support" / "微信开发者工具"
    removed = 0
    for path in root.glob("*/Default/.ide") if root.is_dir() else []:
        try:
            recorded = path.read_text(encoding="utf-8").strip()
            if not recorded or recorded == port:
                path.unlink()
                removed += 1
        except OSError:
            continue
    return removed


async def _run_cli_open(cli: Path, project_id: str, port: str) -> tuple[int, str]:
    process = await asyncio.create_subprocess_exec(
        str(cli),
        "open",
        "--project",
        str(project_directory(project_id)),
        "--port",
        port,
        "--lang",
        "zh",
        "--disable-gpu",
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.STDOUT,
    )
    try:
        stdout, _ = await asyncio.wait_for(process.communicate(input=b"y\n"), timeout=45)
    except TimeoutError as exc:
        process.kill()
        await process.communicate()
        raise RuntimeError("微信开发者工具打开超时，请先手动启动一次后重试") from exc
    detail = ANSI_ESCAPE.sub("", stdout.decode("utf-8", errors="replace")).strip()
    return process.returncode or 0, detail


async def _focus_devtools(cli: Path) -> None:
    app_path = cli.parents[2]
    opener = await asyncio.create_subprocess_exec(
        "/usr/bin/open",
        str(app_path),
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.DEVNULL,
    )
    await asyncio.wait_for(opener.wait(), timeout=5)
    focus = await asyncio.create_subprocess_exec(
        "/usr/bin/osascript",
        "-e",
        'tell application "System Events" to set frontmost of process "wechatdevtools" to true',
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.DEVNULL,
    )
    await asyncio.wait_for(focus.wait(), timeout=5)


async def _open_project_locked(project_id: str, cli: Path, port: str) -> dict[str, Any]:
    details: list[str] = []
    recovered = False
    for attempt in range(1, 4):
        code, detail = await _run_cli_open(cli, project_id, port)
        details.append(detail)
        port_ready = await _devtools_port_ready(port)
        if code == 0 and port_ready and "✔ open" in detail:
            try:
                await _focus_devtools(cli)
            except (OSError, TimeoutError):
                pass
            return {
                "opened": True,
                "message": "已在微信开发者工具中打开当前项目",
                "runtime_note": "右侧为兼容预览；微信开发者工具为官方运行结果",
                "attempts": attempt,
                "recovered": recovered,
            }

        if not port_ready:
            removed = _clear_stale_ide_files(port)
            recovered = recovered or removed > 0
            try:
                app_path = cli.parents[2]
                starter = await asyncio.create_subprocess_exec(
                    "/usr/bin/open",
                    str(app_path),
                    stdout=asyncio.subprocess.DEVNULL,
                    stderr=asyncio.subprocess.DEVNULL,
                )
                await asyncio.wait_for(starter.wait(), timeout=5)
            except (OSError, TimeoutError):
                pass
        await asyncio.sleep(0.8 * attempt)

    detail = next((item for item in reversed(details) if item), "未知错误")
    if "service port disabled" in detail or "服务端口已关闭" in detail:
        raise RuntimeError("微信开发者工具服务端口未开启，请在设置 → 安全设置中开启后重试")
    raise RuntimeError(f"微信开发者工具未能稳定打开项目：{detail[-700:]}")
