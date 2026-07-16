"""FastAPI bridge between the browser and the local Claude Code harness."""

from __future__ import annotations

import asyncio
import io
import json
import logging
import os
import re
import time
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from fastapi.responses import (
    FileResponse,
    HTMLResponse,
    PlainTextResponse,
    RedirectResponse,
    StreamingResponse,
)

from .agent_service import (
    CreationPlan,
    HistoryMessage,
    PlanStep,
    claude_runtime_status,
    create_plan,
    generate_file,
    generate_site,
)
from .project_store import (
    ALLOWED_FILES,
    MATERIALS_DIRNAME,
    MAX_PROJECT_MATERIALS,
    add_project_material,
    project_directory,
    project_material_path,
    read_project,
    read_project_file,
    read_project_materials,
    validate_project_id,
    write_project,
    write_project_file,
)
from .workspace_protocol import (
    append_activity_event,
    append_latency_record,
    begin_activity,
    read_activity,
    read_latency_records,
    summarize_latency,
)
from .version_store import (
    begin_revision,
    finalize_current_version,
    list_versions,
    read_revision,
    read_version_file,
    read_version_material,
)


BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env")

MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_MB", "10")) * 1024 * 1024
INLINE_MATERIAL_TYPES = frozenset(
    {"image/png", "image/jpeg", "image/webp", "image/gif", "image/avif"}
)
logger = logging.getLogger(__name__)


def configured_frontend_origins() -> list[str]:
    origins = [
        origin.strip()
        for origin in os.getenv("FRONTEND_ORIGIN", "http://localhost:3000").split(",")
        if origin.strip()
    ]
    origins.extend(
        [
            "http://localhost:3000",
            "http://localhost:3001",
            "http://127.0.0.1:3000",
            "http://127.0.0.1:3001",
        ],
    )
    return list(dict.fromkeys(origins))


def frontend_frame_ancestors() -> str:
    origins = [
        *configured_frontend_origins(),
        "http://localhost:*",
        "http://127.0.0.1:*",
    ]
    return " ".join(dict.fromkeys(origins))


app = FastAPI(title="小搭 Agent Bridge", version="0.2.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


class GenerateWorkflowRequest(BaseModel):
    project_id: str
    message: str = Field(min_length=1, max_length=4_000)
    plan: CreationPlan
    history: list[HistoryMessage] = Field(default_factory=list)
    attachments: list[dict[str, Any]] = Field(default_factory=list)


class GenerateStepRequest(BaseModel):
    project_id: str
    message: str = Field(min_length=1, max_length=4_000)
    plan: CreationPlan
    step: PlanStep
    attachments: list[dict[str, Any]] = Field(default_factory=list)
    client_started_at_ms: float | None = None


class FinalizeVersionRequest(BaseModel):
    project_id: str
    message: str = Field(default="", max_length=4_000)
    summary: str = Field(default="作品检查完成", max_length=500)


def sse(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def safe_filename(filename: str | None) -> str:
    name = Path(filename or "material").name
    name = re.sub(r"[^\w.\-\u4e00-\u9fff]", "_", name)
    return name[:100] or "material"


async def save_file(file: UploadFile, project_id: str) -> dict[str, Any]:
    original_name = safe_filename(file.filename)
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValueError(f"{original_name} 超过上传大小限制")
    return add_project_material(
        project_id,
        original_name=original_name,
        data=data,
        content_type=file.content_type or "application/octet-stream",
    )


def parse_history(raw: str) -> list[HistoryMessage]:
    try:
        items = json.loads(raw)
        return [HistoryMessage.model_validate(item) for item in items[-8:]]
    except (json.JSONDecodeError, TypeError, ValueError):
        return []


def now_ms() -> float:
    return time.time_ns() / 1_000_000


def valid_start_ms(client_started_at_ms: float | None, received_at_ms: float) -> tuple[float, str]:
    """Use the browser click time when it is plausibly from this local machine."""
    if (
        isinstance(client_started_at_ms, (int, float))
        and received_at_ms - 86_400_000 <= client_started_at_ms <= received_at_ms + 300_000
    ):
        return float(client_started_at_ms), "browser_click"
    return received_at_ms, "api_received"


def iso_from_ms(value: float | None) -> str | None:
    if value is None:
        return None
    return datetime.fromtimestamp(value / 1_000, tz=timezone.utc).isoformat()


def record_latency(project_id: str, payload: dict[str, Any]) -> None:
    """Keep observability best-effort so a log failure cannot break a child's build."""
    try:
        append_latency_record(project_id, payload)
    except (OSError, ValueError, TypeError):
        logger.exception("Failed to persist latency for project %s", project_id)


async def wait_for_project_worker(
    project_id: str,
    activity_id: str,
    timeout_seconds: int = 300,
) -> None:
    queue = project_directory(project_id) / ".kid-vibe" / "runtime" / "queue"
    deadline = time.monotonic() + timeout_seconds
    announced = False
    while queue.is_dir() and any(queue.glob("*.json")):
        if not announced:
            append_activity_event(
                project_id,
                activity_id,
                "wait_background",
                "正在等待上一节点的 Agent 后台收尾",
            )
            announced = True
        if time.monotonic() >= deadline:
            raise RuntimeError("等待 Agent 后台收尾超时")
        await asyncio.sleep(0.2)


def project_html_response(html: str, request: Request) -> HTMLResponse:
    backend_origin = str(request.base_url).rstrip("/")
    return HTMLResponse(
        html,
        headers={
            "Cache-Control": "no-store",
            "Content-Security-Policy": (
                "default-src 'none'; "
                f"style-src 'self' {backend_origin} 'unsafe-inline'; "
                f"script-src 'self' {backend_origin} 'unsafe-inline'; "
                "img-src 'self' data: blob:; "
                "font-src 'self' data:; "
                "media-src 'self' data: blob:; "
                "connect-src 'none'; object-src 'none'; "
                "base-uri 'self'; form-action 'none'; "
                f"frame-ancestors {frontend_frame_ancestors()}"
            ),
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
        },
    )


def version_material_urls(content: str, project_id: str, version_id: str) -> str:
    """Point an archived page at its immutable material snapshot."""
    current_prefix = f"/api/projects/{project_id}/materials/"
    version_prefix = f"/api/projects/{project_id}/versions/{version_id}/materials/"
    return content.replace(current_prefix, version_prefix)


def offline_project_urls(content: str, project_id: str) -> str:
    """Point downloaded files at sibling files and the local materials folder."""
    material_api_pattern = (
        rf"(?:https?://(?:127\.0\.0\.1|localhost)(?::\d+)?)?"
        rf"/api/projects/{re.escape(project_id)}/materials/"
    )
    asset_api_pattern = (
        rf"(?:https?://(?:127\.0\.0\.1|localhost)(?::\d+)?)?"
        rf"/api/projects/{re.escape(project_id)}/(?:source/)?"
        rf"(?P<filename>{'|'.join(re.escape(filename) for filename in ALLOWED_FILES)})"
    )
    content = re.sub(material_api_pattern, f"{MATERIALS_DIRNAME}/", content)
    return re.sub(asset_api_pattern, lambda match: match.group("filename"), content)


@app.get("/api/health")
async def health() -> dict[str, Any]:
    runtime = claude_runtime_status()
    return {
        "ok": True,
        "agent": "Claude Code",
        "provider": runtime["provider"],
        "model": runtime["model"],
        "resolved_model": runtime["resolved_model"],
        "configured": runtime["configured"],
        "persistent": runtime["persistent_runtime"],
    }


@app.post("/api/projects/new")
async def new_project() -> dict[str, str]:
    """Issue a fresh project id without creating files or loading old work."""
    return {"project_id": f"studio-{uuid.uuid4().hex[:12]}"}


@app.get("/api/projects/{project_id}/preview", response_class=HTMLResponse)
async def preview_project(project_id: str, request: Request) -> HTMLResponse:
    try:
        safe_id = validate_project_id(project_id)
        html = read_project_file(safe_id, "index.html")
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail="作品还没有生成") from exc

    return project_html_response(html, request)


@app.get("/p/{project_id}", response_class=RedirectResponse)
async def open_project(project_id: str) -> RedirectResponse:
    try:
        safe_id = validate_project_id(project_id)
        read_project_file(safe_id, "index.html")
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail="作品还没有生成") from exc
    return RedirectResponse(
        url=f"/api/projects/{safe_id}/preview",
        status_code=307,
        headers={"Cache-Control": "no-store"},
    )


@app.get("/api/projects/{project_id}/files")
async def project_files(project_id: str) -> dict[str, Any]:
    try:
        safe_id = validate_project_id(project_id)
        files = read_project(safe_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    items = [
        {
            "name": filename,
            "size": len(content.encode("utf-8")),
        }
        for filename, content in files.items()
    ]
    return {
        "project_id": safe_id,
        "files": items,
        "preview_ready": all(
            name in files
            for name in ("index.html", "style.css", "script.js")
        ),
    }


@app.get("/api/projects/{project_id}/download")
async def download_project(project_id: str) -> StreamingResponse:
    try:
        safe_id = validate_project_id(project_id)
        files = read_project(safe_id)
        missing = [filename for filename in ALLOWED_FILES if filename not in files]
        if missing:
            raise HTTPException(
                status_code=409,
                detail=f"还有文件未生成：{'、'.join(missing)}",
            )
        materials = read_project_materials(safe_id)

        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w", zipfile.ZIP_DEFLATED) as zip_file:
            for filename in ALLOWED_FILES:
                zip_file.writestr(filename, offline_project_urls(files[filename], safe_id))

            for material in materials:
                stored_name = str(material["stored_name"])
                zip_file.write(
                    project_material_path(safe_id, stored_name),
                    f"{MATERIALS_DIRNAME}/{stored_name}",
                )

            manifest = {
                "project_id": safe_id,
                "exported_at": datetime.now(timezone.utc).isoformat(),
                "files": [
                    {
                        "name": filename,
                        "size": len(files[filename].encode("utf-8")),
                    }
                    for filename in ALLOWED_FILES
                ],
                "materials": materials,
            }
            zip_file.writestr(
                "manifest.json",
                json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
            )
            zip_file.writestr(
                "README.txt",
                (
                    "解压后直接用浏览器打开 index.html。\n"
                    "style.css、script.js 和 materials/ 需要和 index.html 保持在同一目录下。\n"
                ),
            )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="下载素材不存在") from exc
    except OSError as exc:
        raise HTTPException(status_code=500, detail="打包项目文件失败") from exc

    archive.seek(0)
    payload = archive.getvalue()
    return StreamingResponse(
        iter([payload]),
        media_type="application/zip",
        headers={
            "Cache-Control": "no-store",
            "Content-Disposition": f'attachment; filename="{safe_id}.zip"',
            "Content-Length": str(len(payload)),
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.get("/api/projects/{project_id}/materials")
async def project_materials(project_id: str) -> dict[str, Any]:
    try:
        safe_id = validate_project_id(project_id)
        materials = read_project_materials(safe_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"project_id": safe_id, "materials": materials}


@app.post("/api/projects/{project_id}/materials")
async def upload_project_materials(
    project_id: str,
    files: list[UploadFile] = File(default=[]),
) -> dict[str, Any]:
    try:
        safe_id = validate_project_id(project_id)
        existing = read_project_materials(safe_id)
        available = max(0, MAX_PROJECT_MATERIALS - len(existing))
        for file in files[:available]:
            await save_file(file, safe_id)
        materials = read_project_materials(safe_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except OSError as exc:
        raise HTTPException(status_code=500, detail="素材保存失败") from exc
    return {
        "project_id": safe_id,
        "materials": materials,
        "added_count": max(0, len(materials) - len(existing)),
    }


@app.get("/api/projects/{project_id}/materials/{stored_name}")
async def project_material(project_id: str, stored_name: str) -> FileResponse:
    try:
        safe_id = validate_project_id(project_id)
        path = project_material_path(safe_id, stored_name)
        material = next(
            (
                item
                for item in read_project_materials(safe_id)
                if item["stored_name"] == stored_name
            ),
            None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail="素材不存在") from exc
    content_type = str((material or {}).get("content_type", "application/octet-stream"))
    return FileResponse(
        path,
        media_type=content_type,
        filename=(material or {}).get("original_name", stored_name),
        content_disposition_type="inline" if content_type in INLINE_MATERIAL_TYPES else "attachment",
        headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"},
    )


@app.get("/api/projects/{project_id}/latency")
async def project_latency(project_id: str, limit: int = 100) -> dict[str, Any]:
    """Return recent click-to-disk measurements and a per-step summary."""
    try:
        safe_id = validate_project_id(project_id)
        records = read_latency_records(safe_id, limit=limit)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "project_id": safe_id,
        "records": records,
        "summary": summarize_latency(records),
    }


@app.get("/api/projects/{project_id}/activity")
async def project_activity(
    project_id: str,
    activity_id: str | None = None,
) -> dict[str, Any]:
    try:
        safe_id = validate_project_id(project_id)
        activity = read_activity(safe_id, activity_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"project_id": safe_id, "activity": activity}


@app.get("/api/projects/{project_id}/versions")
async def project_versions(project_id: str) -> dict[str, Any]:
    try:
        safe_id = validate_project_id(project_id)
        versions = list_versions(safe_id)
        revision = read_revision(safe_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {
        "project_id": safe_id,
        "versions": versions,
        "revision": revision,
    }


@app.get(
    "/api/projects/{project_id}/versions/{version_id}/preview",
    response_class=HTMLResponse,
)
async def preview_project_version(
    project_id: str,
    version_id: str,
    request: Request,
) -> HTMLResponse:
    try:
        html = read_version_file(project_id, version_id, "index.html")
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail="历史版本不存在") from exc
    return project_html_response(
        version_material_urls(html, project_id, version_id),
        request,
    )


@app.get("/api/projects/{project_id}/versions/{version_id}/materials/{stored_name}")
async def project_version_material(
    project_id: str,
    version_id: str,
    stored_name: str,
) -> FileResponse:
    try:
        path = read_version_material(project_id, version_id, stored_name)
        manifest = next(
            (item for item in list_versions(project_id) if item.get("version_id") == version_id),
            {},
        )
        material = next(
            (
                item
                for item in manifest.get("materials", [])
                if item.get("stored_name") == stored_name
            ),
            {},
        )
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail="历史素材不存在") from exc
    content_type = str(material.get("content_type") or "application/octet-stream")
    return FileResponse(
        path,
        media_type=content_type,
        filename=str(material.get("original_name") or stored_name),
        content_disposition_type="inline" if content_type in INLINE_MATERIAL_TYPES else "attachment",
        headers={"Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff"},
    )


@app.get("/api/projects/{project_id}/versions/{version_id}/{filename}")
async def project_version_asset(
    project_id: str,
    version_id: str,
    filename: str,
) -> PlainTextResponse:
    media_types = {
        "style.css": "text/css",
        "script.js": "text/javascript",
        "index.html": "text/plain",
    }
    if filename not in media_types:
        raise HTTPException(status_code=404, detail="历史文件不存在")
    try:
        content = read_version_file(project_id, version_id, filename)
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail="历史文件不存在") from exc
    return PlainTextResponse(
        version_material_urls(content, project_id, version_id),
        media_type=media_types[filename],
        headers={"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"},
    )


@app.post("/api/workflow/finalize")
async def finalize_workflow(payload: FinalizeVersionRequest) -> dict[str, Any]:
    activity_id = ""
    try:
        safe_id = validate_project_id(payload.project_id)
        activity_id = begin_activity(safe_id, "finalize", "preview", "归档正式版本")
        await wait_for_project_worker(safe_id, activity_id)
        append_activity_event(safe_id, activity_id, "validate_site", "正在检查三个网站文件")
        append_activity_event(safe_id, activity_id, "hash_site", "正在计算当前版本文件指纹")
        append_activity_event(safe_id, activity_id, "archive_version", "正在原子归档当前版本")
        manifest, created = finalize_current_version(
            safe_id,
            payload.message,
            payload.summary,
        )
    except (ValueError, OSError, RuntimeError) as exc:
        if activity_id:
            append_activity_event(
                safe_id,
                activity_id,
                "finalize_error",
                "版本归档失败",
                str(exc),
                state="error",
            )
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    append_activity_event(
        safe_id,
        activity_id,
        "version_ready",
        f"{manifest['version_id']} 已归档，可以打开",
        state="completed",
    )
    return {
        "project_id": safe_id,
        "version": manifest,
        "created": created,
        "versions": list_versions(safe_id),
        "preview_url": f"/api/projects/{safe_id}/versions/{manifest['version_id']}/preview",
        "activity_id": activity_id,
    }


@app.get("/api/projects/{project_id}/{filename}")
async def project_asset(project_id: str, filename: str) -> PlainTextResponse:
    media_types = {
        "style.css": "text/css",
        "script.js": "text/javascript",
    }
    if filename not in media_types:
        raise HTTPException(status_code=404, detail="文件不存在")
    try:
        content = read_project_file(project_id, filename)
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail="文件不存在") from exc
    return PlainTextResponse(
        content,
        media_type=media_types[filename],
        headers={
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.get("/api/projects/{project_id}/source/{filename}")
async def project_source(project_id: str, filename: str) -> PlainTextResponse:
    try:
        content = read_project_file(project_id, filename)
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail="源码文件不存在") from exc
    return PlainTextResponse(
        content,
        media_type="text/plain",
        headers={
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@app.post("/api/workflow/plan")
async def workflow_plan(
    message: str = Form(...),
    project_id: str = Form(...),
    mode: str = Form("create"),
    client_started_at_ms: float | None = Form(None),
    files: list[UploadFile] = File(default=[]),
) -> dict[str, Any]:
    received_at_ms = now_ms()
    started_at_ms, start_source = valid_start_ms(client_started_at_ms, received_at_ms)
    try:
        safe_project_id = validate_project_id(project_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    activity_id = begin_activity(
        safe_project_id,
        "review" if mode == "revise" else "plan",
        "review" if mode == "revise" else "plan",
        "审阅修改需求" if mode == "revise" else "分析作品需求",
    )
    append_activity_event(
        safe_project_id,
        activity_id,
        "validate_request",
        "正在校验项目和 Prompt",
    )

    uploaded_count = 0
    try:
        available = max(0, MAX_PROJECT_MATERIALS - len(read_project_materials(safe_project_id)))
        for file in files[:available]:
            await save_file(file, safe_project_id)
            uploaded_count += 1
        attachments = read_project_materials(safe_project_id)
        if uploaded_count:
            append_activity_event(
                safe_project_id,
                activity_id,
                "attachments_ready",
                f"已加入 {uploaded_count} 个素材，暂存区共 {len(attachments)} 个",
            )
    except (ValueError, OSError) as exc:
        append_activity_event(
            safe_project_id,
            activity_id,
            "attachment_error",
            "材料处理失败",
            str(exc),
            state="error",
        )
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if mode not in {"create", "revise"}:
        raise HTTPException(status_code=400, detail="未知的规划模式")
    existing_files = read_project(safe_project_id) if mode == "revise" else {}
    if mode == "revise" and not existing_files:
        raise HTTPException(status_code=409, detail="当前项目还没有可修改的文件")
    revision = None
    if mode == "revise":
        append_activity_event(
            safe_project_id,
            activity_id,
            "revision_lock",
            "正在确认当前正式版本",
        )
        revision = begin_revision(safe_project_id, message)
        append_activity_event(
            safe_project_id,
            activity_id,
            "draft_ready",
            f"已建立 {revision['draft_version']} 修改草稿",
            f"基于 {revision['base_version']}",
        )

    step_name = "review" if mode == "revise" else "plan"
    try:
        plan = await create_plan(
            safe_project_id,
            message.strip(),
            [],
            attachments,
            existing_files,
            activity_id,
        )
        result_path = project_directory(safe_project_id) / ".kid-vibe" / (
            "review.json" if mode == "revise" else "plan.json"
        )
        landed_at_ms = result_path.stat().st_mtime_ns / 1_000_000
    except (OSError, RuntimeError, json.JSONDecodeError) as exc:
        finished_at_ms = now_ms()
        record_latency(
            safe_project_id,
            {
                "event": "workflow_plan",
                "step": step_name,
                "mode": mode,
                "status": "error",
                "start_source": start_source,
                "started_at": iso_from_ms(started_at_ms),
                "api_received_at": iso_from_ms(received_at_ms),
                "finished_at": iso_from_ms(finished_at_ms),
                "to_disk_ms": None,
                "total_ms": round(max(0, finished_at_ms - started_at_ms), 2),
                "message_chars": len(message.strip()),
                "error": str(exc)[:500],
            },
        )
        append_activity_event(
            safe_project_id,
            activity_id,
            "plan_error",
            "规划任务失败",
            str(exc),
            state="error",
        )
        raise
    finished_at_ms = now_ms()
    record_latency(
        safe_project_id,
        {
            "event": "workflow_plan",
            "step": step_name,
            "mode": mode,
            "status": "success",
            "start_source": start_source,
            "started_at": iso_from_ms(started_at_ms),
            "api_received_at": iso_from_ms(received_at_ms),
            "disk_landed_at": iso_from_ms(landed_at_ms),
            "finished_at": iso_from_ms(finished_at_ms),
            "to_disk_ms": round(max(0, landed_at_ms - started_at_ms), 2),
            "backend_to_disk_ms": round(max(0, landed_at_ms - received_at_ms), 2),
            "total_ms": round(max(0, finished_at_ms - started_at_ms), 2),
            "message_chars": len(message.strip()),
            **plan.runtime_metrics,
        },
    )
    append_activity_event(
        safe_project_id,
        activity_id,
        "plan_landed",
        "修改问卷已落盘" if mode == "revise" else "创作计划已落盘",
    )
    append_activity_event(
        safe_project_id,
        activity_id,
        "plan_validated",
        "已校验四个固定节点",
    )
    append_activity_event(
        safe_project_id,
        activity_id,
        "response_ready",
        "规划结果已返回页面",
        state="completed",
    )
    return {
        "project_id": safe_project_id,
        "message": message.strip(),
        "mode": mode,
        "existing_files": list(existing_files),
        "plan": plan.model_dump(),
        "attachments": attachments,
        "revision": revision,
        "activity_id": activity_id,
    }


@app.post("/api/workflow/generate")
async def workflow_generate(
    payload: GenerateWorkflowRequest,
) -> StreamingResponse:
    try:
        safe_project_id = validate_project_id(payload.project_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    async def event_stream():
        try:
            existing_files = read_project(safe_project_id)
            yield sse(
                {
                    "type": "status",
                    "content": "正在修改现有文件…" if existing_files else "正在创建项目文件…",
                },
            )
            site = await generate_site(
                safe_project_id,
                payload.message.strip(),
                payload.history,
                payload.attachments,
                payload.plan,
                existing_files,
            )
            written = write_project(
                safe_project_id,
                {
                    "index.html": site.html,
                    "style.css": site.css,
                    "script.js": site.javascript,
                },
            )
            for item in written:
                yield sse({"type": "file_written", **item})

            yield sse(
                {
                    "type": "preview",
                    "project_id": safe_project_id,
                    "url": f"/api/projects/{safe_project_id}/preview",
                    "link": f"/p/{safe_project_id}",
                },
            )
            yield sse({"type": "summary", "content": site.summary.strip()})
            yield sse({"type": "done"})
        except Exception as exc:
            yield sse({"type": "error", "content": str(exc)})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )


@app.post("/api/workflow/step")
async def workflow_step(payload: GenerateStepRequest) -> dict[str, Any]:
    """Generate and persist one file when the child runs one visible node."""
    received_at_ms = now_ms()
    started_at_ms, start_source = valid_start_ms(
        payload.client_started_at_ms,
        received_at_ms,
    )
    try:
        safe_project_id = validate_project_id(payload.project_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    activity_id = begin_activity(
        safe_project_id,
        "file_step",
        payload.step.output,
        f"生成 {payload.step.output}",
    )
    append_activity_event(
        safe_project_id,
        activity_id,
        "validate_dependencies",
        "正在检查前置文件和节点依赖",
    )

    if payload.step.output == "preview":
        raise HTTPException(status_code=400, detail="预览节点不会写代码文件")

    existing_files = read_project(safe_project_id)
    required = {
        "index.html": [],
        "style.css": ["index.html"],
        "script.js": ["index.html", "style.css"],
    }[payload.step.output]
    missing = [name for name in required if name not in existing_files]
    if missing:
        raise HTTPException(
            status_code=409,
            detail=f"请先运行前面的节点：{'、'.join(missing)}",
        )

    operation = "update" if payload.step.output in existing_files else "create"
    target_path = project_directory(safe_project_id) / payload.step.output
    try:
        generated = await generate_file(
            safe_project_id,
            payload.message.strip(),
            payload.attachments,
            payload.plan,
            payload.step,
            existing_files,
            activity_id,
        )
        append_activity_event(
            safe_project_id,
            activity_id,
            "validate_output",
            f"正在读取并检查 {payload.step.output}",
        )
        landed_at_ms = target_path.stat().st_mtime_ns / 1_000_000
        written = write_project_file(
            safe_project_id,
            payload.step.output,
            generated.content,
        )
    except (ValueError, OSError, RuntimeError, json.JSONDecodeError) as exc:
        finished_at_ms = now_ms()
        record_latency(
            safe_project_id,
            {
                "event": "workflow_step",
                "step": payload.step.output,
                "operation": operation,
                "status": "error",
                "start_source": start_source,
                "started_at": iso_from_ms(started_at_ms),
                "api_received_at": iso_from_ms(received_at_ms),
                "finished_at": iso_from_ms(finished_at_ms),
                "to_disk_ms": None,
                "total_ms": round(max(0, finished_at_ms - started_at_ms), 2),
                "message_chars": len(payload.message.strip()),
                "error": str(exc)[:500],
            },
        )
        append_activity_event(
            safe_project_id,
            activity_id,
            "step_error",
            f"{payload.step.output} 执行失败",
            str(exc),
            state="error",
        )
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    final_files = read_project(safe_project_id)
    finished_at_ms = now_ms()
    record_latency(
        safe_project_id,
        {
            "event": "workflow_step",
            "step": payload.step.output,
            "operation": operation,
            "status": "success",
            "start_source": start_source,
            "started_at": iso_from_ms(started_at_ms),
            "api_received_at": iso_from_ms(received_at_ms),
            "disk_landed_at": iso_from_ms(landed_at_ms),
            "finished_at": iso_from_ms(finished_at_ms),
            "to_disk_ms": round(max(0, landed_at_ms - started_at_ms), 2),
            "backend_to_disk_ms": round(max(0, landed_at_ms - received_at_ms), 2),
            "total_ms": round(max(0, finished_at_ms - started_at_ms), 2),
            "message_chars": len(payload.message.strip()),
            "file_size": written["size"],
            **generated.runtime_metrics,
        },
    )
    append_activity_event(
        safe_project_id,
        activity_id,
        "source_ready",
        f"{payload.step.output} 已通过基础检查",
    )
    append_activity_event(
        safe_project_id,
        activity_id,
        "response_ready",
        "文件已返回页面，Agent 将在后台完成收尾",
        state="landed" if generated.runtime_metrics.get("early_return") else "completed",
    )
    return {
        "summary": generated.summary.strip(),
        "file": {
            **written,
            "content": generated.content,
        },
        "preview_ready": all(name in final_files for name in ("index.html", "style.css", "script.js")),
        "activity_id": activity_id,
        "agent_finalizing": bool(generated.runtime_metrics.get("early_return")),
    }


@app.post("/api/chat")
async def chat(
    message: str = Form(...),
    history: str = Form("[]"),
    project_id: str = Form(...),
    files: list[UploadFile] = File(default=[]),
) -> StreamingResponse:
    parsed_history = parse_history(history)
    try:
        safe_project_id = validate_project_id(project_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    attachments: list[dict[str, Any]] = []
    upload_error: str | None = None
    try:
        available = max(0, MAX_PROJECT_MATERIALS - len(read_project_materials(safe_project_id)))
        for file in files[:available]:
            await save_file(file, safe_project_id)
        attachments = read_project_materials(safe_project_id)
    except (ValueError, OSError) as exc:
        upload_error = str(exc)

    async def event_stream():
        try:
            if upload_error:
                yield sse({"type": "error", "content": upload_error})
                return
            if attachments:
                yield sse({"type": "status", "content": "已经整理好你添加的材料"})
                yield sse({"type": "attachments", "items": attachments})

            yield sse({"type": "status", "content": "小搭正在想一个好计划…"})
            plan = await create_plan(
                safe_project_id,
                message.strip(),
                parsed_history,
                attachments,
            )
            yield sse(
                {
                    "type": "plan",
                    "summary": plan.summary,
                    "steps": [step.model_dump() for step in plan.steps],
                },
            )

            existing_files = read_project(safe_project_id)
            yield sse(
                {
                    "type": "status",
                    "content": "小搭正在修改代码…" if existing_files else "小搭正在写真实代码…",
                },
            )
            site = await generate_site(
                safe_project_id,
                message.strip(),
                parsed_history,
                attachments,
                plan,
                existing_files,
            )
            written = write_project(
                safe_project_id,
                {
                    "index.html": site.html,
                    "style.css": site.css,
                    "script.js": site.javascript,
                },
            )
            for item in written:
                yield sse({"type": "file_written", **item})

            preview_url = f"/api/projects/{safe_project_id}/preview"
            link_url = f"/p/{safe_project_id}"
            yield sse(
                {
                    "type": "preview",
                    "project_id": safe_project_id,
                    "url": preview_url,
                    "link": link_url,
                },
            )
            reply = (
                site.summary.strip()
                + "\n\n作品已经写进三个真实文件，并显示在右侧。你可以继续告诉我想改哪里。"
            )
            for start in range(0, len(reply), 12):
                yield sse({"type": "delta", "content": reply[start : start + 12]})
            yield sse({"type": "done"})
        except Exception as exc:  # The frontend turns backend failures into a friendly bubble.
            yield sse({"type": "error", "content": str(exc)})

    return StreamingResponse(
        event_stream(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
