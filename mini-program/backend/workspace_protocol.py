"""Durable, file-based protocol shared by FastAPI and Claude Code."""

from __future__ import annotations

import json
import os
import re
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .project_store import ALLOWED_FILES, project_directory, write_project_file


PLAN_TEMPLATE = {
    "summary": "",
    "steps": [
        {
            "title": "",
            "detail": "",
            "output": "pages/index/index.wxml",
            "needs_change": True,
        },
        {
            "title": "",
            "detail": "",
            "output": "pages/index/index.wxss",
            "needs_change": True,
        },
        {
            "title": "",
            "detail": "",
            "output": "pages/index/index.js",
            "needs_change": True,
        },
        {
            "title": "",
            "detail": "",
            "output": "preview",
            "needs_change": True,
        },
    ],
}

REVIEW_TEMPLATE = {
    "summary": "",
    "steps": [
        {
            "title": "审阅页面 WXML",
            "detail": "",
            "output": "pages/index/index.wxml",
            "needs_change": False,
        },
        {
            "title": "审阅页面 WXSS",
            "detail": "",
            "output": "pages/index/index.wxss",
            "needs_change": False,
        },
        {
            "title": "审阅页面 JS",
            "detail": "",
            "output": "pages/index/index.js",
            "needs_change": False,
        },
        {
            "title": "预览修改结果",
            "detail": "检查需要修改的文件完成后的效果",
            "output": "preview",
            "needs_change": True,
        },
    ],
}

RESULT_TEMPLATE = {
    "job_id": "",
    "success": False,
    "changed_files": [],
    "summary": "",
}


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    temporary.replace(path)


def read_json(path: Path) -> dict[str, Any]:
    payload = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"{path.name} 必须是 JSON 对象")
    return payload


def begin_activity(
    project_id: str,
    kind: str,
    step: str,
    label: str,
) -> str:
    protocol = project_directory(project_id) / ".kid-vibe"
    (protocol / "runtime" / "activities").mkdir(parents=True, exist_ok=True)
    activity_id = uuid.uuid4().hex
    runtime = protocol / "runtime"
    activity = {
        "activity_id": activity_id,
        "kind": kind,
        "step": step,
        "label": label,
        "started_at": datetime.now(timezone.utc).isoformat(),
    }
    _write_json(runtime / "activity-current.json", activity)
    append_activity_event(project_id, activity_id, "request_received", "已接收任务")
    return activity_id


def append_activity_event(
    project_id: str,
    activity_id: str,
    code: str,
    label: str,
    detail: str = "",
    state: str = "running",
) -> dict[str, Any]:
    if not re.fullmatch(r"[a-f0-9]{32}", activity_id):
        raise ValueError("活动编号格式不正确")
    protocol = project_directory(project_id) / ".kid-vibe"
    (protocol / "runtime" / "activities").mkdir(parents=True, exist_ok=True)
    event = {
        "event_id": uuid.uuid4().hex,
        "code": code,
        "label": label,
        "detail": detail[:500],
        "state": state,
        "at": datetime.now(timezone.utc).isoformat(),
        "at_ms": time.time_ns() // 1_000_000,
    }
    path = protocol / "runtime" / "activities" / f"{activity_id}.jsonl"
    path.parent.mkdir(parents=True, exist_ok=True)
    encoded = (json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n").encode(
        "utf-8",
    )
    descriptor = os.open(path, os.O_APPEND | os.O_CREAT | os.O_WRONLY, 0o600)
    try:
        os.write(descriptor, encoded)
    finally:
        os.close(descriptor)
    return event


def read_activity(project_id: str, activity_id: str | None = None) -> dict[str, Any] | None:
    protocol = project_directory(project_id) / ".kid-vibe"
    current_path = protocol / "runtime" / "activity-current.json"
    if not current_path.is_file() and not activity_id:
        return None
    current = read_json(current_path) if current_path.is_file() else {}
    selected = activity_id or str(current.get("activity_id", ""))
    if not re.fullmatch(r"[a-f0-9]{32}", selected):
        return None
    path = protocol / "runtime" / "activities" / f"{selected}.jsonl"
    events: list[dict[str, Any]] = []
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines()[-200:]:
            try:
                event = json.loads(line)
            except json.JSONDecodeError:
                continue
            if isinstance(event, dict):
                events.append(event)
    latest_state = str(events[-1].get("state", "running")) if events else "running"
    if any(event.get("state") == "error" for event in events):
        latest_state = "error"
    elif any(event.get("state") == "completed" for event in events):
        latest_state = "completed"
    return {
        **current,
        "activity_id": selected,
        "events": events,
        "status": latest_state,
    }


def append_latency_record(project_id: str, payload: dict[str, Any]) -> dict[str, Any]:
    """Append one durable latency event without rewriting previous measurements."""
    protocol = ensure_workspace_protocol(project_id)
    record = {
        "record_id": uuid.uuid4().hex,
        "recorded_at": datetime.now(timezone.utc).isoformat(),
        "project_id": project_id,
        **payload,
    }
    encoded = (json.dumps(record, ensure_ascii=False, separators=(",", ":")) + "\n").encode(
        "utf-8",
    )
    path = protocol / "latency.jsonl"
    descriptor = os.open(path, os.O_APPEND | os.O_CREAT | os.O_WRONLY, 0o600)
    try:
        os.write(descriptor, encoded)
    finally:
        os.close(descriptor)
    return record


def read_latency_records(project_id: str, limit: int = 100) -> list[dict[str, Any]]:
    """Read the newest valid latency events in chronological order."""
    path = ensure_workspace_protocol(project_id) / "latency.jsonl"
    if not path.is_file():
        return []
    records: list[dict[str, Any]] = []
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            record = json.loads(line)
        except json.JSONDecodeError:
            continue
        if isinstance(record, dict):
            records.append(record)
    return records[-max(1, min(limit, 1_000)) :]


def summarize_latency(records: list[dict[str, Any]]) -> dict[str, Any]:
    """Build a compact per-step summary from successful and failed events."""
    groups: dict[str, list[dict[str, Any]]] = {}
    for record in records:
        key = str(record.get("step") or record.get("event") or "unknown")
        groups.setdefault(key, []).append(record)

    by_step: list[dict[str, Any]] = []
    for step, items in groups.items():
        successful = [item for item in items if item.get("status") == "success"]
        disk_values = [
            float(item["to_disk_ms"])
            for item in successful
            if isinstance(item.get("to_disk_ms"), (int, float))
        ]
        total_values = [
            float(item["total_ms"])
            for item in successful
            if isinstance(item.get("total_ms"), (int, float))
        ]

        def average(values: list[float]) -> float | None:
            return round(sum(values) / len(values), 2) if values else None

        latest = items[-1]
        by_step.append(
            {
                "step": step,
                "count": len(items),
                "success_count": len(successful),
                "error_count": len(items) - len(successful),
                "average_to_disk_ms": average(disk_values),
                "minimum_to_disk_ms": round(min(disk_values), 2) if disk_values else None,
                "maximum_to_disk_ms": round(max(disk_values), 2) if disk_values else None,
                "average_total_ms": average(total_values),
                "latest_to_disk_ms": latest.get("to_disk_ms"),
                "latest_total_ms": latest.get("total_ms"),
                "latest_status": latest.get("status"),
            },
        )
    return {
        "record_count": len(records),
        "success_count": sum(record.get("status") == "success" for record in records),
        "error_count": sum(record.get("status") != "success" for record in records),
        "by_step": by_step,
    }


def ensure_workspace_protocol(project_id: str) -> Path:
    project = project_directory(project_id)
    project.mkdir(parents=True, exist_ok=True)
    protocol = project / ".kid-vibe"
    for name in ("templates", "jobs", "results", "requests"):
        (protocol / name).mkdir(parents=True, exist_ok=True)

    _write_json(protocol / "templates" / "plan.template.json", PLAN_TEMPLATE)
    _write_json(protocol / "templates" / "review.template.json", REVIEW_TEMPLATE)
    _write_json(protocol / "templates" / "result.template.json", RESULT_TEMPLATE)
    if not (protocol / "project.json").exists():
        _write_json(
            protocol / "project.json",
            {
                "protocol_version": 1,
                "project_id": project_id,
                "created_at": datetime.now(timezone.utc).isoformat(),
            },
        )
    return protocol


def save_request(project_id: str, payload: dict[str, Any]) -> Path:
    protocol = ensure_workspace_protocol(project_id)
    request_id = f"{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S')}-{uuid.uuid4().hex[:8]}"
    current = protocol / "request.json"
    archived = protocol / "requests" / f"{request_id}.json"
    request = {"request_id": request_id, **payload}
    _write_json(current, request)
    _write_json(archived, request)
    return archived


def create_job(
    project_id: str,
    kind: str,
    payload: dict[str, Any],
    result_relative: str | None,
) -> tuple[Path, Path | None]:
    protocol = ensure_workspace_protocol(project_id)
    job_id = f"{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S')}-{uuid.uuid4().hex[:8]}"
    result = project_directory(project_id) / result_relative if result_relative else None
    job = {
        "protocol_version": 1,
        "job_id": job_id,
        "kind": kind,
        "created_at": datetime.now(timezone.utc).isoformat(),
        **payload,
    }
    if result_relative:
        job["result_file"] = result_relative
    path = protocol / "jobs" / f"{job_id}.json"
    _write_json(path, job)
    return path, result


def snapshot_site_files(project_id: str) -> dict[str, str | None]:
    project = project_directory(project_id)
    return {
        filename: (
            (project / filename).read_text(encoding="utf-8")
            if (project / filename).is_file() and not (project / filename).is_symlink()
            else None
        )
        for filename in ALLOWED_FILES
    }


def restore_unexpected_site_changes(
    project_id: str,
    before: dict[str, str | None],
    allowed: set[str],
) -> None:
    project = project_directory(project_id)
    for filename in ALLOWED_FILES:
        if filename in allowed:
            continue
        previous = before.get(filename)
        current = project / filename
        if previous is None:
            if current.exists() and not current.is_symlink():
                current.unlink()
        else:
            write_project_file(project_id, filename, previous)
