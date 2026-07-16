"""Claude Code CLI harness backed by a configured Anthropic-compatible model."""

from __future__ import annotations

import asyncio
import ast
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import time
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field, ValidationError

from .claude_config import (
    configuration_signature,
    configured_model_alias,
    configured_provider,
    resolved_model_name,
)
from .project_store import MAX_FILE_CHARS, project_directory, read_project_file
from .workspace_protocol import (
    append_activity_event,
    create_job,
    ensure_workspace_protocol,
    read_json,
    restore_unexpected_site_changes,
    save_request,
    snapshot_site_files,
)


SYSTEM_PROMPT = """
你叫“小搭”，是一位面向 8～14 岁孩子的 vibe coding 创作伙伴。
你帮助孩子把网页、故事和小游戏的点子说清楚，并给出简单、鼓励性且可执行的下一步。
系统允许你生成一组受限的 HTML、CSS 和 JavaScript 文件，但没有终端、网络搜索或部署工具。
使用自然、简短的中文。遇到模糊需求时，优先给出一个合理方案，再问至多一个容易回答的问题。
不要展示隐藏推理过程，只给孩子看简洁计划和最终回答。
""".strip()


class PlanStep(BaseModel):
    title: str = Field(description="不超过 12 个汉字的步骤标题")
    detail: str = Field(description="不超过 24 个汉字的儿童友好说明")
    output: Literal["index.html", "style.css", "script.js", "preview"]
    needs_change: bool = Field(
        default=True,
        description="修改模式下审阅该文件后，是否确实需要改动",
    )


class CreationPlan(BaseModel):
    summary: str = Field(description="一句话复述孩子想做的作品")
    steps: list[PlanStep] = Field(min_length=4, max_length=4)
    runtime_metrics: dict[str, Any] = Field(default_factory=dict, exclude=True)


class HistoryMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str


class GeneratedSite(BaseModel):
    summary: str = Field(
        min_length=4,
        max_length=240,
        description="告诉孩子这次完成了什么",
    )
    html: str = Field(min_length=30, max_length=60_000)
    css: str = Field(min_length=10, max_length=60_000)
    javascript: str = Field(min_length=1, max_length=60_000)


class GeneratedFile(BaseModel):
    summary: str = Field(min_length=4, max_length=180)
    content: str = Field(min_length=1, max_length=60_000)
    runtime_metrics: dict[str, Any] = Field(default_factory=dict, exclude=True)


class GeneratedFileFormatError(RuntimeError):
    """The model response could not be decoded into one complete file."""


def _resolve_executable(command: str) -> str:
    resolved = shutil.which(command)
    if resolved:
        return resolved
    path = Path(command)
    return str(path) if path.is_file() else ""


def _configured_tmux_command() -> str:
    configured = os.getenv("TMUX_CLI", "tmux").strip() or "tmux"
    return _resolve_executable(configured)


def _tmux_working_directory(path: Path) -> str:
    if os.name != "nt":
        return str(path)
    resolved = path.resolve()
    drive = resolved.drive.rstrip(":").lower()
    rest = resolved.relative_to(resolved.anchor).as_posix()
    return f"/{drive}/{rest}" if drive else resolved.as_posix()


def claude_runtime_status() -> dict[str, Any]:
    """Return non-secret information about the local Claude Code harness."""
    command = os.getenv("CLAUDE_CLI", "claude").strip() or "claude"
    resolved = _resolve_executable(command)
    return {
        "configured": bool(resolved),
        "command": resolved or command,
        "provider": configured_provider(),
        "model": configured_model_alias(),
        "resolved_model": resolved_model_name(),
        "persistent_runtime": bool(_configured_tmux_command()),
    }


def _write_runtime_json(path: Any, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    temporary.replace(path)


def _run_tmux_command(args: tuple[str, ...]) -> tuple[int, str]:
    socket_name = os.getenv("KID_VIBE_TMUX_SOCKET", "kid-vibe-frame").strip() or "kid-vibe-frame"
    try:
        completed = subprocess.run(
            [_configured_tmux_command() or "tmux", "-L", socket_name, *args],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
            check=False,
        )
    except FileNotFoundError:
        return 127, "没有找到 tmux"
    except subprocess.TimeoutExpired as exc:
        output = exc.stdout or "tmux 命令超时"
        if isinstance(output, bytes):
            output = output.decode("utf-8", errors="replace")
        return 124, str(output)
    return completed.returncode or 0, completed.stdout


async def _tmux(*args: str) -> tuple[int, str]:
    return await asyncio.to_thread(_run_tmux_command, tuple(args))


def _worker_session_name(project_id: str) -> str:
    return f"kid-vibe-{project_id[-32:]}"


async def _ensure_tmux_worker(project_id: str) -> str:
    if not _configured_tmux_command():
        raise RuntimeError("没有找到 tmux，请先运行 brew install tmux")
    session = _worker_session_name(project_id)
    protocol = ensure_workspace_protocol(project_id)
    status_file = protocol / "runtime" / "status.json"
    code, _ = await _tmux("has-session", "-t", session)
    if code == 0 and status_file.is_file():
        worker_status = read_json(status_file)
        configuration_changed = (
            worker_status.get("model") != configured_model_alias()
            or worker_status.get("resolved_model") != resolved_model_name()
            or worker_status.get("provider") != configured_provider()
            or worker_status.get("configuration_signature") != configuration_signature()
        )
        queue_dir = protocol / "runtime" / "queue"
        worker_busy = queue_dir.is_dir() and any(queue_dir.glob("*.json"))
        if configuration_changed and not worker_busy:
            await _tmux("kill-session", "-t", session)
            code = 1
    if code != 0:
        status_file.unlink(missing_ok=True)
        root = project_directory(project_id).parents[2]
        command = shlex.join(
            [
                shutil.which("env") or "/usr/bin/env",
                f"CLAUDE_MODEL={configured_model_alias()}",
                sys.executable,
                "-m",
                "backend.claude_worker",
                "--project-id",
                project_id,
            ],
        )
        code, output = await _tmux(
            "new-session",
            "-d",
            "-s",
            session,
            "-c",
            _tmux_working_directory(root),
            command,
        )
        if code != 0:
            raise RuntimeError(f"无法启动 Claude tmux worker：{output[-500:]}")

    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        if status_file.is_file():
            status = read_json(status_file)
            if status.get("ready"):
                return session
        await asyncio.sleep(0.15)
    raise RuntimeError("Claude tmux worker 启动超时")


async def _run_claude_job(
    project_id: str,
    job_path: Any,
    max_turns: int | None = None,
    return_on_target: bool = False,
) -> dict[str, Any]:
    """Queue a job for the project's persistent Claude stream process."""
    status = claude_runtime_status()
    if not status["configured"]:
        raise RuntimeError("没有找到 Claude Code，请先运行 npm install -g @anthropic-ai/claude-code")

    project = project_directory(project_id)
    try:
        relative_job = job_path.resolve().relative_to(project.resolve())
    except ValueError as exc:
        raise RuntimeError("Claude Code 任务文件不在当前项目中") from exc

    session = await _ensure_tmux_worker(project_id)
    protocol = ensure_workspace_protocol(project_id)
    job = read_json(job_path)
    job_id = str(job["job_id"])
    activity_id = str(job.get("activity_id") or "")
    target_file = str(job.get("target_file") or "")
    target_path = project / target_file if target_file else None
    initial_target_mtime = (
        target_path.stat().st_mtime_ns
        if target_path is not None and target_path.is_file()
        else None
    )
    queue = protocol / "runtime" / "queue" / f"{job_id}.json"
    completed = protocol / "runtime" / "completed" / f"{job_id}.json"
    completed.unlink(missing_ok=True)
    queued_at_ms = time.time_ns() // 1_000_000
    wait_started_ns = time.perf_counter_ns()
    _write_runtime_json(
        queue,
        {
            "job_id": job_id,
            "job_file": relative_job.as_posix(),
            "max_turns": max_turns or int(os.getenv("CLAUDE_MAX_TURNS", "100")),
            "queued_at_ms": queued_at_ms,
            "activity_id": activity_id,
        },
    )
    if activity_id:
        append_activity_event(
            project_id,
            activity_id,
            "queued",
            "任务已进入 Claude 队列",
        )
    timeout = max(30, int(os.getenv("CLAUDE_TIMEOUT_SECONDS", "300")))
    deadline = time.monotonic() + timeout
    stable_signature: tuple[int, int] | None = None
    stable_since = 0.0
    while time.monotonic() < deadline:
        if completed.is_file():
            result = read_json(completed)
            result["job_id"] = job_id
            harness_wait_ms = round(
                (time.perf_counter_ns() - wait_started_ns) / 1_000_000,
                2,
            )
            result["harness_wait_ms"] = harness_wait_ms
            if not isinstance(result.get("queue_wait_ms"), (int, float)):
                agent_duration_ms = result.get("duration_ms")
                result["queue_wait_ms"] = (
                    round(max(0, harness_wait_ms - float(agent_duration_ms)), 2)
                    if isinstance(agent_duration_ms, (int, float))
                    else None
                )
                result["worker_elapsed_ms"] = agent_duration_ms
                result["timing_source"] = "harness_estimate"
            else:
                result["timing_source"] = "worker_clock"
            if result.get("success"):
                return result
            result_file = project / str(job.get("result_file", ""))
            target_file = project / str(job.get("target_file", "")) if job.get("target_file") else None
            if target_file is not None and target_file.is_file():
                return result
            if target_file is None and result_file.is_file():
                return result
            errors = "；".join(str(item) for item in result.get("errors", []))
            raise RuntimeError(f"Claude Code 执行失败：{errors or result.get('result') or '未知错误'}")
        if return_on_target and target_path is not None and target_path.is_file():
            target_stat = target_path.stat()
            changed = initial_target_mtime is None or target_stat.st_mtime_ns != initial_target_mtime
            if changed and target_stat.st_size > 0:
                signature = (target_stat.st_mtime_ns, target_stat.st_size)
                if signature != stable_signature:
                    stable_signature = signature
                    stable_since = time.monotonic()
                    if activity_id:
                        append_activity_event(
                            project_id,
                            activity_id,
                            "file_change_detected",
                            f"检测到 {target_file} 已写入",
                            f"{target_stat.st_size} bytes",
                        )
                elif time.monotonic() - stable_since >= 0.5:
                    if activity_id:
                        append_activity_event(
                            project_id,
                            activity_id,
                            "file_landed",
                            f"{target_file} 已稳定落盘",
                            state="landed",
                        )
                    return {
                        "job_id": job_id,
                        "early_return": True,
                        "harness_wait_ms": round(
                            (time.perf_counter_ns() - wait_started_ns) / 1_000_000,
                            2,
                        ),
                        "timing_source": "file_watcher",
                    }
        code, _ = await _tmux("has-session", "-t", session)
        if code != 0:
            session = await _ensure_tmux_worker(project_id)
        await asyncio.sleep(0.2)

    await _tmux("kill-session", "-t", session)
    raise RuntimeError(f"Claude Code 超过 {timeout} 秒没有完成")


def _aggregate_runtime_metrics(
    runs: list[dict[str, Any]],
    attempt_count: int,
) -> dict[str, Any]:
    """Normalize one or more Claude attempts for the HTTP latency record."""

    def total(key: str) -> float | None:
        values = [
            float(run[key])
            for run in runs
            if isinstance(run.get(key), (int, float))
        ]
        return round(sum(values), 2) if values else None

    latest = runs[-1] if runs else {}
    return {
        "job_id": latest.get("job_id"),
        "session_id": latest.get("session_id"),
        "attempt_count": attempt_count,
        "queue_wait_ms": total("queue_wait_ms"),
        "worker_elapsed_ms": total("worker_elapsed_ms"),
        "agent_duration_ms": total("duration_ms"),
        "harness_wait_ms": total("harness_wait_ms"),
        "agent_turns": total("num_turns"),
        "timing_source": latest.get("timing_source"),
        "early_return": bool(latest.get("early_return")),
    }


def _attachment_hint(attachments: list[dict[str, Any]]) -> str:
    if not attachments:
        return ""
    names = "、".join(item["original_name"] for item in attachments)
    image_guidance = (
        "文本和图片材料都可以按需读取；结合实际内容和 Prompt 使用。"
        if configured_provider().startswith("Kimi")
        else "文本材料可以读取；图片材料直接通过 web_path 作为网页资源使用。"
    )
    return (
        f"\n孩子同时附上了这些材料：{names}。"
        f"材料已经放在当前项目的 materials 目录中；{image_guidance}"
    )


def _plan_material_instruction() -> str:
    if configured_provider().startswith("Kimi"):
        return "如果 attachments 非空，按需读取 project_path 指向的文本或图片素材，并结合实际内容与 Prompt 判断用途。"
    return "如果 attachments 非空，文本素材可读取 project_path；图片素材不要用 Read 打开，规划时根据文件名与 Prompt 判断用途。"


def _file_material_instruction() -> str:
    if configured_provider().startswith("Kimi"):
        return "如果 attachments 非空，按需读取 project_path 指向的文本或图片素材；网页中使用其 web_path。Prompt 点名素材时必须采用，不要改写或清空 materials 目录。"
    return "如果 attachments 非空，文本素材可按需读取 project_path；图片素材不要用 Read 打开，直接在网页中使用其 web_path。Prompt 提到素材时必须优先采用，不要改写或清空 materials 目录。"


def _conversation_hint(history: list[HistoryMessage]) -> str:
    if not history:
        return ""
    lines = ["最近对话："]
    for item in history[-8:]:
        speaker = "孩子" if item.role == "user" else "小搭"
        lines.append(f"{speaker}：{item.content[:500]}")
    return "\n".join(lines) + "\n\n"


def _fallback_plan(message: str, revision: bool = False) -> CreationPlan:
    subject = message.strip()[:28] or "这个新点子"
    is_game = any(word in message for word in ("游戏", "闯关", "得分", "角色"))
    if revision:
        return CreationPlan(
            summary=f"针对“{subject}”规划本次修改，并保留作品原有内容",
            steps=[
                PlanStep(
                    title="调整页面内容",
                    detail=f"检查结构并落实“{subject[:16]}”",
                    output="index.html",
                    needs_change=True,
                ),
                PlanStep(
                    title="同步视觉样式",
                    detail="配合结构变化更新布局、颜色和状态",
                    output="style.css",
                    needs_change=True,
                ),
                PlanStep(
                    title="更新互动逻辑",
                    detail="修改相关操作并保持原有功能可用",
                    output="script.js",
                    needs_change=True,
                ),
                PlanStep(
                    title="回归检查修改",
                    detail="重新组合三个文件并检查修改结果",
                    output="preview",
                    needs_change=True,
                ),
            ],
        )
    return CreationPlan(
        summary=f"一起把“{subject}”变成一个清楚的作品",
        steps=[
            PlanStep(
                title="搭建游戏场景" if is_game else "搭建页面骨架",
                detail=f"放入“{subject[:12]}”的主要区域",
                output="index.html",
            ),
            PlanStep(
                title="设计游戏画面" if is_game else "设计视觉风格",
                detail="确定场景颜色、布局和角色造型" if is_game else "确定页面颜色、布局和视觉层次",
                output="style.css",
            ),
            PlanStep(
                title="实现玩法规则" if is_game else "加入互动逻辑",
                detail="实现需求中的操作、规则和得分反馈" if is_game else "实现点击、状态变化和内容反馈",
                output="script.js",
            ),
            PlanStep(
                title="试玩并检查" if is_game else "运行作品检查",
                detail="组合三个文件，试玩操作并检查结果" if is_game else "组合三个文件并打开完整预览",
                output="preview",
            ),
        ],
    )


def _parse_plan(text: Any, message: str, revision: bool = False) -> CreationPlan:
    try:
        if isinstance(text, dict):
            payload = text
        else:
            rendered = str(text)
            match = re.search(r"\{.*\}", rendered, re.DOTALL)
            candidate = match.group(0) if match else rendered
            try:
                payload = json.loads(candidate)
            except json.JSONDecodeError:
                payload = ast.literal_eval(candidate)

        expected = ["index.html", "style.css", "script.js", "preview"]
        fallback = _fallback_plan(message, revision)
        raw_steps = payload.get("steps", []) if isinstance(payload, dict) else []
        normalized = []
        for index, output in enumerate(expected):
            by_output = next(
                (
                    item
                    for item in raw_steps
                    if isinstance(item, dict) and item.get("output") == output
                ),
                None,
            )
            source = by_output or (
                raw_steps[index]
                if index < len(raw_steps) and isinstance(raw_steps[index], dict)
                else {}
            )
            normalized.append(
                PlanStep(
                    title=str(source.get("title") or fallback.steps[index].title)[:30],
                    detail=str(source.get("detail") or fallback.steps[index].detail)[:80],
                    output=output,
                    needs_change=(
                        True
                        if not revision or output == "preview"
                        else source.get("needs_change", True) is True
                    ),
                ),
            )
        summary = (
            str(payload.get("summary") or fallback.summary)[:160]
            if isinstance(payload, dict)
            else fallback.summary
        )
        return CreationPlan(summary=summary, steps=normalized)
    except (json.JSONDecodeError, ValueError, AttributeError, SyntaxError, TypeError):
        return _fallback_plan(message, revision)


async def create_plan(
    project_id: str,
    message: str,
    history: list[HistoryMessage],
    attachments: list[dict[str, Any]],
    existing_files: dict[str, str] | None = None,
    activity_id: str = "",
) -> CreationPlan:
    """Ask Claude Code to fill a durable plan/review questionnaire on disk."""
    current_files = existing_files or {}
    revision = bool(current_files)
    ensure_workspace_protocol(project_id)
    save_request(
        project_id,
        {
            "activity_id": activity_id,
            "mode": "revise" if revision else "create",
            "message": message,
            "history": [item.model_dump() for item in history[-8:]],
            "attachments": attachments,
            "existing_files": list(current_files),
        },
    )
    template = ".kid-vibe/templates/review.template.json" if revision else ".kid-vibe/templates/plan.template.json"
    result_relative = ".kid-vibe/review.json" if revision else ".kid-vibe/plan.json"
    before = snapshot_site_files(project_id)
    job, result = create_job(
        project_id,
        "review" if revision else "plan",
        {
            "activity_id": activity_id,
            "request_file": ".kid-vibe/request.json",
            "template_file": template,
            "allowed_write_files": [result_relative],
            "instructions": [
                "读取 request_file。修改模式下先读取现有 index.html、style.css、script.js。",
                _plan_material_instruction(),
                "复制 template_file 的字段和四个固定 output，不得增删步骤。",
                "填写简短中文 title、detail 和 summary。",
                "创建模式 needs_change 全部为 true。",
                "修改模式逐文件判断 needs_change；不要为了凑步骤全部写 true，preview 固定为 true。",
                f"把完整且合法的 JSON 写入 {result_relative}，不要修改任何网站代码。",
            ],
        },
        result_relative,
    )
    result.unlink(missing_ok=True)
    last_error: Exception | None = None
    runs: list[dict[str, Any]] = []
    attempt_count = 0
    for attempt in range(2):
        attempt_count += 1
        try:
            runs.append(await _run_claude_job(project_id, job, max_turns=100))
            last_error = None
        except Exception as exc:
            last_error = exc
        finally:
            restore_unexpected_site_changes(project_id, before, set())
        if result.is_file():
            break
        if attempt == 1:
            raise last_error or RuntimeError("Claude Code 没有填写规划问卷")
    if not result.is_file():
        raise RuntimeError("Claude Code 没有填写规划问卷")
    plan = _parse_plan(read_json(result), message, revision)
    return plan.model_copy(
        update={"runtime_metrics": _aggregate_runtime_metrics(runs, attempt_count)},
    )


def _parse_generated_file(value: Any, filename: str) -> GeneratedFile:
    try:
        if isinstance(value, dict):
            payload = value
        else:
            text = str(value).strip()
            if text.startswith("```"):
                text = re.sub(r"^```(?:json)?\s*", "", text, count=1)
                text = re.sub(r"\s*```$", "", text, count=1)
            match = re.search(r"\{.*\}", text, re.DOTALL)
            payload = json.loads(match.group(0) if match else text)
        generated = GeneratedFile.model_validate(payload)
    except (json.JSONDecodeError, ValidationError, TypeError, AttributeError) as exc:
        raise GeneratedFileFormatError(
            f"{filename} 的模型返回格式不完整",
        ) from exc

    content = generated.content.strip()

    if filename == "index.html":
        if "style.css" not in content:
            link = '<link rel="stylesheet" href="style.css">'
            content = (
                content.replace("</head>", f"  {link}\n</head>")
                if "</head>" in content
                else link + content
            )
        if "script.js" not in content:
            script = '<script src="script.js"></script>'
            content = (
                content.replace("</body>", f"  {script}\n</body>")
                if "</body>" in content
                else content + script
            )

    return generated.model_copy(update={"content": content})


async def generate_file(
    project_id: str,
    message: str,
    attachments: list[dict[str, Any]],
    plan: CreationPlan,
    step: PlanStep,
    existing_files: dict[str, str],
    activity_id: str = "",
) -> GeneratedFile:
    """Let Claude Code edit one target file and report through a small result form."""
    if step.output == "preview":
        raise ValueError("预览节点不生成代码文件")
    if not step.needs_change:
        raise ValueError(f"审阅结论是 {step.output} 无需修改")

    filename = step.output
    ensure_workspace_protocol(project_id)
    before = snapshot_site_files(project_id)
    target_rule = {
        "index.html": (
            "只写语义化 HTML 结构，不写内联 <style> 或游戏 JavaScript；"
            "必须用相对路径引用 style.css 和 script.js。"
        ),
        "style.css": "只写完整 CSS；根据现有 HTML 选择器设计画面，不修改 HTML 或 JavaScript。",
        "script.js": "只写完整原生 JavaScript；根据现有 HTML/CSS 实现互动，不修改其他文件。",
    }[filename]
    job, result = create_job(
        project_id,
        "update_file" if filename in existing_files else "create_file",
        {
            "activity_id": activity_id,
            "request": message,
            "plan": plan.model_dump(),
            "step": step.model_dump(),
            "attachments": attachments,
            "target_file": filename,
            "allowed_write_files": [filename],
            "instructions": [
                "读取当前目录中已经存在的网站文件，理解后再动手。",
                _file_material_instruction(),
                f"只创建或修改 {filename}；与本步无关的已有内容必须保留。",
                target_rule,
                "只使用原生 HTML、CSS、JavaScript，不使用外部网址、CDN、网络请求或第三方资源。",
                "index.html 必须引用相对路径 style.css 和 script.js。",
                "先完成读取和分析，再一次性把最终完整代码写入 target_file。",
                "写入 target_file 后不得再次调用工具，只用一句中文说明完成状态。",
            ],
        },
        None,
    )
    last_error: Exception | None = None
    runs: list[dict[str, Any]] = []
    attempt_count = 0
    target_path = project_directory(project_id) / filename
    for attempt in range(2):
        attempt_count += 1
        try:
            runs.append(
                await _run_claude_job(
                    project_id,
                    job,
                    max_turns=100,
                    return_on_target=True,
                ),
            )
            last_error = None
        except Exception as exc:
            last_error = exc
        if target_path.is_file():
            break
        if attempt == 1:
            restore_unexpected_site_changes(project_id, before, set())
            raise last_error or RuntimeError(f"Claude Code 没有写入 {filename}")
    if not runs or not runs[-1].get("early_return"):
        restore_unexpected_site_changes(project_id, before, {filename})

    try:
        content = read_project_file(project_id, filename).strip()
    except FileNotFoundError as exc:
        raise RuntimeError(f"Claude Code 没有写入 {filename}") from exc
    if not content or len(content) > MAX_FILE_CHARS:
        raise RuntimeError(f"Claude Code 写入的 {filename} 为空或过大")
    if filename == "index.html":
        if "style.css" not in content:
            content = content.replace("</head>", '  <link rel="stylesheet" href="style.css">\n</head>')
        if "script.js" not in content:
            content = content.replace("</body>", '  <script src="script.js"></script>\n</body>')

    summary = f"Claude Code 已直接写入并稳定落盘 {filename}"
    return GeneratedFile(
        summary=summary,
        content=content,
        runtime_metrics=_aggregate_runtime_metrics(runs, attempt_count),
    )


def _parse_generated_site(text: str) -> GeneratedSite:
    match = re.search(r"\{.*\}", text, re.DOTALL)
    payload = json.loads(match.group(0) if match else text)
    site = GeneratedSite.model_validate(payload)

    html = site.html.strip()
    if "style.css" not in html:
        link = '<link rel="stylesheet" href="style.css">'
        html = html.replace("</head>", f"  {link}\n</head>") if "</head>" in html else link + html
    if "script.js" not in html:
        script = '<script src="script.js"></script>'
        html = html.replace("</body>", f"  {script}\n</body>") if "</body>" in html else html + script

    return site.model_copy(update={"html": html})


async def generate_site(
    project_id: str,
    message: str,
    history: list[HistoryMessage],
    attachments: list[dict[str, Any]],
    plan: CreationPlan,
    existing_files: dict[str, str],
) -> GeneratedSite:
    """Compatibility path: run the same three durable file jobs in sequence."""
    current = dict(existing_files)
    summaries = []
    for filename in ("index.html", "style.css", "script.js"):
        step = next(item for item in plan.steps if item.output == filename)
        if not step.needs_change and filename in current:
            continue
        generated = await generate_file(
            project_id,
            message,
            attachments,
            plan,
            step,
            current,
        )
        current[filename] = generated.content
        summaries.append(generated.summary)
    missing = [name for name in ("index.html", "style.css", "script.js") if name not in current]
    if missing:
        raise RuntimeError(f"Claude Code 没有完成文件：{'、'.join(missing)}")
    return GeneratedSite(
        summary="；".join(summaries)[:240] or "作品文件已经完成",
        html=current["index.html"],
        css=current["style.css"],
        javascript=current["script.js"],
    )
