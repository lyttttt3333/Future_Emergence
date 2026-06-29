"""FastAPI bridge that exposes AgentScope events to the browser as SSE."""

from __future__ import annotations

import json
import os
import re
import uuid
from pathlib import Path
from typing import Any

from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from fastapi.responses import (
    HTMLResponse,
    PlainTextResponse,
    RedirectResponse,
    StreamingResponse,
)

from .agent_service import (
    CreationPlan,
    HistoryMessage,
    PlanStep,
    create_plan,
    generate_file,
    generate_site,
)
from .project_store import (
    read_project,
    read_project_file,
    validate_project_id,
    write_project,
    write_project_file,
)


BACKEND_DIR = Path(__file__).resolve().parent
load_dotenv(BACKEND_DIR / ".env")

UPLOAD_DIR = BACKEND_DIR / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
MAX_UPLOAD_BYTES = int(os.getenv("MAX_UPLOAD_MB", "10")) * 1024 * 1024

app = FastAPI(title="小搭 Agent Bridge", version="0.1.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[os.getenv("FRONTEND_ORIGIN", "http://localhost:3000")],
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


def sse(payload: dict[str, Any]) -> str:
    return f"data: {json.dumps(payload, ensure_ascii=False)}\n\n"


def safe_filename(filename: str | None) -> str:
    name = Path(filename or "material").name
    name = re.sub(r"[^\w.\-\u4e00-\u9fff]", "_", name)
    return name[:100] or "material"


async def save_file(file: UploadFile) -> dict[str, Any]:
    original_name = safe_filename(file.filename)
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise ValueError(f"{original_name} 超过上传大小限制")

    stored_name = f"{uuid.uuid4().hex[:10]}-{original_name}"
    path = UPLOAD_DIR / stored_name
    path.write_bytes(data)
    return {
        "original_name": original_name,
        "stored_name": stored_name,
        "size": len(data),
        "content_type": file.content_type or "application/octet-stream",
    }


def parse_history(raw: str) -> list[HistoryMessage]:
    try:
        items = json.loads(raw)
        return [HistoryMessage.model_validate(item) for item in items[-8:]]
    except (json.JSONDecodeError, TypeError, ValueError):
        return []


@app.get("/api/health")
async def health() -> dict[str, Any]:
    key = os.getenv("DEEPSEEK_API_KEY", "").strip()
    return {
        "ok": True,
        "agent": "AgentScope",
        "model": os.getenv("DEEPSEEK_MODEL", "deepseek-v4-flash"),
        "configured": bool(key and not key.startswith("请替换")),
    }


@app.get("/api/projects/{project_id}/preview", response_class=HTMLResponse)
async def preview_project(project_id: str, request: Request) -> HTMLResponse:
    try:
        safe_id = validate_project_id(project_id)
        html = read_project_file(safe_id, "index.html")
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=404, detail="作品还没有生成") from exc

    frontend_origin = os.getenv("FRONTEND_ORIGIN", "http://localhost:3000")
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
                f"frame-ancestors {frontend_origin}"
            ),
            "Referrer-Policy": "no-referrer",
            "X-Content-Type-Options": "nosniff",
        },
    )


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
    files: list[UploadFile] = File(default=[]),
) -> dict[str, Any]:
    try:
        safe_project_id = validate_project_id(project_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    attachments: list[dict[str, Any]] = []
    try:
        for file in files[:5]:
            attachments.append(await save_file(file))
    except (ValueError, OSError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    plan = await create_plan(message.strip(), [], attachments)
    return {
        "project_id": safe_project_id,
        "message": message.strip(),
        "plan": plan.model_dump(),
        "attachments": attachments,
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
    try:
        safe_project_id = validate_project_id(payload.project_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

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

    try:
        generated = await generate_file(
            payload.message.strip(),
            payload.attachments,
            payload.plan,
            payload.step,
            existing_files,
        )
        written = write_project_file(
            safe_project_id,
            payload.step.output,
            generated.content,
        )
    except (ValueError, OSError, RuntimeError, json.JSONDecodeError) as exc:
        raise HTTPException(status_code=500, detail=str(exc)) from exc

    final_files = read_project(safe_project_id)
    return {
        "summary": generated.summary.strip(),
        "file": {
            **written,
            "content": generated.content,
        },
        "preview_ready": all(name in final_files for name in ("index.html", "style.css", "script.js")),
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
        for file in files[:5]:
            attachments.append(await save_file(file))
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
            plan = await create_plan(message.strip(), parsed_history, attachments)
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
