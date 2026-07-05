"""Long-lived Claude Code stream-json worker for one teaching project."""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv

from .claude_config import (
    configuration_signature,
    configured_claude_environment,
    configured_model_alias,
    configured_provider,
    resolved_model_name,
)
from .project_store import ALLOWED_FILES, project_directory, write_project_file
from .workspace_protocol import append_activity_event


SYSTEM_PROMPT = (
    "你是小搭 Studio 的本机文件执行器。使用 Read、Write、Edit、Glob、Grep、Bash 等内置工具完成任务。"
    "任务 JSON 是唯一指令来源；先读取它，只修改 allowed_write_files 列出的文件。"
    "代码必须直接写入磁盘，不要把完整代码放进终端回复。任务含 result_file 时才填写该结果文件。"
    "不要访问网络，不要修改当前项目目录之外的内容。"
    "每条用户消息都是一个独立 job；历史 job 只可作为代码背景，不可作为当前需求。"
)

WORKER_PROTOCOL_VERSION = 2


def write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    temporary.replace(path)


def start_claude(project: Path) -> subprocess.Popen[str]:
    settings_path = project / ".claude" / "settings.local.json"
    write_json(settings_path, {"env": configured_claude_environment()})
    settings_path.chmod(0o600)
    command = [
        os.getenv("CLAUDE_CLI", "claude"),
        "--print",
        "--input-format",
        "stream-json",
        "--output-format",
        "stream-json",
        "--replay-user-messages",
        "--verbose",
        "--max-turns",
        os.getenv("CLAUDE_MAX_TURNS", "100"),
        "--effort",
        os.getenv("CLAUDE_EFFORT", "low"),
        "--tools",
        "default",
        "--dangerously-skip-permissions",
        "--safe-mode",
        "--disable-slash-commands",
        "--model",
        configured_model_alias(),
        "--system-prompt",
        SYSTEM_PROMPT,
    ]
    runtime = project / ".kid-vibe" / "runtime"
    runtime.mkdir(parents=True, exist_ok=True)
    stderr_log = (runtime / "claude.stderr.log").open("a", encoding="utf-8")
    process = subprocess.Popen(
        command,
        cwd=project,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=stderr_log,
        text=True,
        bufsize=1,
    )
    stderr_log.close()
    return process


def _tool_activity(name: str, tool_input: dict[str, Any]) -> tuple[str, str, str]:
    path = str(tool_input.get("file_path") or tool_input.get("path") or "")
    short_path = Path(path).name if path else "项目文件"
    mapping = {
        "Read": ("tool_read", f"正在读取 {short_path}", path),
        "Glob": ("tool_glob", "正在扫描项目文件", str(tool_input.get("pattern") or "")),
        "Grep": ("tool_grep", "正在查找相关代码", str(tool_input.get("pattern") or "")),
        "Write": ("tool_write", f"正在写入 {short_path}", path),
        "Edit": ("tool_edit", f"正在修改 {short_path}", path),
        "Bash": ("tool_bash", "正在运行代码检查", str(tool_input.get("description") or "本地命令")),
    }
    return mapping.get(name, ("tool_use", f"正在使用 {name}", short_path))


def run_job(
    process: subprocess.Popen[str],
    relative_job: str,
    job: dict[str, Any],
    project_id: str,
    activity_id: str,
) -> dict[str, Any]:
    if process.stdin is None or process.stdout is None:
        raise RuntimeError("Claude stream pipe 不可用")
    turn_marker = f"kid-vibe-job:{Path(relative_job).stem}"
    request = job.get("request") if isinstance(job.get("request"), dict) else {}
    request_id = str(request.get("request_id") or job.get("job_id") or "")
    current_message = str(request.get("message") or job.get("request") or "").strip()
    prompt = (
        f"本轮唯一标识：{turn_marker}。这是独立新任务，忽略历史任务的需求、计划和结论。"
        f"当前 request_id：{request_id}；当前需求：{current_message[:2000]}。"
        f"必须重新读取 {relative_job}，并只按其中本轮 request 和 instructions 完成任务。"
        "所有中间状态、计划和结果都写入任务指定的文件；终端最后只回复一句完成状态。"
    )
    message = {
        "type": "user",
        "message": {
            "role": "user",
            "content": [{"type": "text", "text": prompt}],
        },
    }
    process.stdin.write(json.dumps(message, ensure_ascii=False) + "\n")
    process.stdin.flush()

    session_id = None
    actual_model = None
    last_activity: tuple[str, str, str] | None = None
    current_turn_acknowledged = False
    while True:
        line = process.stdout.readline()
        if not line:
            raise RuntimeError("Claude 持久进程意外退出，请查看 .kid-vibe/runtime/claude.stderr.log")
        try:
            event = json.loads(line)
        except json.JSONDecodeError:
            continue
        session_id = event.get("session_id") or session_id
        if event.get("type") == "system" and event.get("subtype") == "init":
            actual_model = str(event.get("model") or resolved_model_name())
            if activity_id:
                append_activity_event(
                    project_id,
                    activity_id,
                    "agent_ready",
                    "Claude Code 已接收任务",
                    f"{configured_model_alias()} → {actual_model}",
                )
        if event.get("type") == "user":
            replay_message = event.get("message") or {}
            replay_content = replay_message.get("content") or []
            if isinstance(replay_content, str):
                replay_text = replay_content
            else:
                replay_text = "\n".join(
                    str(block.get("text") or "")
                    for block in replay_content
                    if isinstance(block, dict) and block.get("type") == "text"
                )
            if turn_marker in replay_text:
                current_turn_acknowledged = True
            continue
        if not current_turn_acknowledged:
            continue
        if activity_id and event.get("type") == "assistant":
            message_payload = event.get("message") or {}
            for block in message_payload.get("content") or []:
                if not isinstance(block, dict):
                    continue
                if block.get("type") == "thinking":
                    activity = ("model_thinking", "模型正在分析下一步", "")
                elif block.get("type") == "tool_use":
                    activity = _tool_activity(
                        str(block.get("name") or "工具"),
                        block.get("input") if isinstance(block.get("input"), dict) else {},
                    )
                elif block.get("type") == "text":
                    activity = ("model_response", "模型正在整理完成结果", "")
                else:
                    continue
                if activity != last_activity:
                    append_activity_event(project_id, activity_id, *activity)
                    last_activity = activity
        if event.get("type") == "result":
            return {
                "success": not bool(event.get("is_error")),
                "subtype": event.get("subtype"),
                "result": event.get("result", ""),
                "errors": event.get("errors", []),
                "session_id": session_id,
                "num_turns": event.get("num_turns"),
                "duration_ms": event.get("duration_ms"),
                "model": actual_model or resolved_model_name(),
            }


def snapshot_site_files(project: Path) -> dict[str, str | None]:
    return {
        filename: (
            (project / filename).read_text(encoding="utf-8")
            if (project / filename).is_file() and not (project / filename).is_symlink()
            else None
        )
        for filename in ALLOWED_FILES
    }


def restore_unexpected_files(
    project_id: str,
    project: Path,
    before: dict[str, str | None],
    allowed: set[str],
) -> None:
    for filename in ALLOWED_FILES:
        if filename in allowed:
            continue
        previous = before[filename]
        path = project / filename
        if previous is None:
            if path.exists() and not path.is_symlink():
                path.unlink()
        else:
            write_project_file(project_id, filename, previous)


def main() -> None:
    load_dotenv(Path(__file__).resolve().parent / ".env", override=True)
    parser = argparse.ArgumentParser()
    parser.add_argument("--project-id", required=True)
    args = parser.parse_args()

    project = project_directory(args.project_id)
    runtime = project / ".kid-vibe" / "runtime"
    queue = runtime / "queue"
    completed = runtime / "completed"
    queue.mkdir(parents=True, exist_ok=True)
    completed.mkdir(parents=True, exist_ok=True)
    process = start_claude(project)
    write_json(
        runtime / "status.json",
        {
            "ready": True,
            "worker_pid": os.getpid(),
            "claude_pid": process.pid,
            "project_id": args.project_id,
            "worker_protocol_version": WORKER_PROTOCOL_VERSION,
            "provider": configured_provider(),
            "configuration_signature": configuration_signature(),
            "model": configured_model_alias(),
            "resolved_model": resolved_model_name(),
            "started_at": datetime.now(timezone.utc).isoformat(),
        },
    )

    while True:
        jobs = sorted(queue.glob("*.json"), key=lambda path: path.stat().st_mtime)
        if not jobs:
            if process.poll() is not None:
                process = start_claude(project)
            time.sleep(0.15)
            continue

        marker = jobs[0]
        payload = json.loads(marker.read_text(encoding="utf-8"))
        job_id = str(payload["job_id"])
        activity_id = str(payload.get("activity_id") or "")
        job_path = project / str(payload["job_file"])
        job = json.loads(job_path.read_text(encoding="utf-8"))
        allowed = {
            Path(str(path)).as_posix()
            for path in job.get("allowed_write_files", [])
            if Path(str(path)).as_posix() in ALLOWED_FILES
        }
        before = snapshot_site_files(project)
        worker_started_at_ms = time.time_ns() // 1_000_000
        queued_at_ms = int(payload.get("queued_at_ms") or worker_started_at_ms)
        try:
            if activity_id:
                append_activity_event(
                    args.project_id,
                    activity_id,
                    "worker_started",
                    "常驻 Agent 开始执行任务",
                )
            if process.poll() is not None:
                process = start_claude(project)
            result = run_job(
                process,
                str(payload["job_file"]),
                job,
                args.project_id,
                activity_id,
            )
        except Exception as exc:
            if process.poll() is None:
                process.terminate()
                try:
                    process.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    process.kill()
            process = start_claude(project)
            result = {"success": False, "errors": [str(exc)], "result": ""}
        if activity_id:
            append_activity_event(
                args.project_id,
                activity_id,
                "scope_check",
                "正在检查是否只修改了目标文件",
            )
        restore_unexpected_files(args.project_id, project, before, allowed)
        worker_finished_at_ms = time.time_ns() // 1_000_000
        result.update(
            {
                "queued_at_ms": queued_at_ms,
                "worker_started_at_ms": worker_started_at_ms,
                "worker_finished_at_ms": worker_finished_at_ms,
                "queue_wait_ms": max(0, worker_started_at_ms - queued_at_ms),
                "worker_elapsed_ms": max(0, worker_finished_at_ms - worker_started_at_ms),
            },
        )
        write_json(completed / f"{job_id}.json", {"job_id": job_id, **result})
        if activity_id:
            append_activity_event(
                args.project_id,
                activity_id,
                "agent_complete" if result.get("success") else "agent_error",
                "Agent 后台收尾完成" if result.get("success") else "Agent 执行失败",
                state="completed" if result.get("success") else "error",
            )
        status_path = runtime / "status.json"
        status = json.loads(status_path.read_text(encoding="utf-8")) if status_path.is_file() else {}
        write_json(
            status_path,
            {
                **status,
                "ready": True,
                "claude_pid": process.pid,
                "session_id": result.get("session_id"),
                "last_job_id": job_id,
                "last_job_success": result.get("success"),
                "last_job_finished_at": datetime.now(timezone.utc).isoformat(),
                "last_queue_wait_ms": result.get("queue_wait_ms"),
                "last_worker_elapsed_ms": result.get("worker_elapsed_ms"),
                "last_agent_duration_ms": result.get("duration_ms"),
                "last_job_model": result.get("model"),
            },
        )
        marker.unlink(missing_ok=True)


if __name__ == "__main__":
    main()
