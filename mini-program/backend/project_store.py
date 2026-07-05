"""Constrained local storage for AI-generated teaching projects."""

from __future__ import annotations

import fcntl
import hashlib
import json
import os
import re
import uuid
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator, Mapping


PROJECTS_DIR = Path(__file__).resolve().parent / "generated_projects"
PROJECTS_DIR.mkdir(parents=True, exist_ok=True)

EDITABLE_FILES = (
    "pages/index/index.wxml",
    "pages/index/index.wxss",
    "pages/index/index.js",
)
SCAFFOLD_FILES = (
    "app.json",
    "app.js",
    "app.wxss",
    "project.config.json",
    "sitemap.json",
    "pages/index/index.json",
)
ALLOWED_FILES = SCAFFOLD_FILES + EDITABLE_FILES
PROJECT_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{8,64}$")
MAX_FILE_CHARS = 60_000
MATERIALS_DIRNAME = "materials"
MATERIALS_MANIFEST = ".kid-vibe/materials.json"
MAX_PROJECT_MATERIALS = 12


def validate_project_id(project_id: str) -> str:
    value = project_id.strip()
    if not PROJECT_ID_PATTERN.fullmatch(value):
        raise ValueError("项目编号格式不正确，请新建作品后再试")
    return value


def project_directory(project_id: str) -> Path:
    safe_id = validate_project_id(project_id)
    path = (PROJECTS_DIR / safe_id).resolve()
    if path.parent != PROJECTS_DIR.resolve():
        raise ValueError("项目目录不安全")
    return path


def project_materials_directory(project_id: str) -> Path:
    directory = project_directory(project_id) / MATERIALS_DIRNAME
    directory.mkdir(parents=True, exist_ok=True)
    return directory


def _materials_manifest_path(project_id: str) -> Path:
    path = project_directory(project_id) / MATERIALS_MANIFEST
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


@contextmanager
def _materials_lock(project_id: str) -> Iterator[None]:
    path = project_directory(project_id) / ".kid-vibe" / "materials.lock"
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


def read_project_materials(project_id: str) -> list[dict[str, Any]]:
    path = _materials_manifest_path(project_id)
    if not path.is_file() or path.is_symlink():
        return []
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return []
    if not isinstance(payload, list):
        return []

    directory = project_materials_directory(project_id).resolve()
    materials: list[dict[str, Any]] = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        stored_name = Path(str(item.get("stored_name") or "")).name
        candidate = (directory / stored_name).resolve()
        if not stored_name or candidate.parent != directory or not candidate.is_file():
            continue
        materials.append(
            {
                "original_name": str(item.get("original_name") or stored_name)[:100],
                "stored_name": stored_name,
                "size": int(item.get("size") or candidate.stat().st_size),
                "content_type": str(item.get("content_type") or "application/octet-stream")[:120],
                "sha256": str(item.get("sha256") or hashlib.sha256(candidate.read_bytes()).hexdigest()),
                "project_path": f"{MATERIALS_DIRNAME}/{stored_name}",
                "web_path": f"/{MATERIALS_DIRNAME}/{stored_name}",
            },
        )
    return materials


def add_project_material(
    project_id: str,
    *,
    original_name: str,
    data: bytes,
    content_type: str,
) -> dict[str, Any]:
    if not data:
        raise ValueError("素材文件不能为空")
    digest = hashlib.sha256(data).hexdigest()
    with _materials_lock(project_id):
        materials = read_project_materials(project_id)
        duplicate = next((item for item in materials if item.get("sha256") == digest), None)
        if duplicate:
            return duplicate
        if len(materials) >= MAX_PROJECT_MATERIALS:
            raise ValueError(f"素材暂存区最多保存 {MAX_PROJECT_MATERIALS} 个文件")

        directory = project_materials_directory(project_id)
        stored_name = f"{uuid.uuid4().hex[:10]}-{Path(original_name).name}"
        destination = directory / stored_name
        temporary_file = directory / f".{stored_name}.tmp"
        temporary_file.write_bytes(data)
        temporary_file.replace(destination)
        material = {
            "original_name": Path(original_name).name[:100] or "material",
            "stored_name": stored_name,
            "size": len(data),
            "content_type": content_type[:120] or "application/octet-stream",
            "sha256": digest,
            "project_path": f"{MATERIALS_DIRNAME}/{stored_name}",
            "web_path": f"/{MATERIALS_DIRNAME}/{stored_name}",
        }
        materials.append(material)
        manifest = _materials_manifest_path(project_id)
        temporary_manifest = manifest.with_suffix(".json.tmp")
        temporary_manifest.write_text(
            json.dumps(materials, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        temporary_manifest.replace(manifest)
        return material


def project_material_path(project_id: str, stored_name: str) -> Path:
    safe_name = Path(stored_name).name
    if safe_name != stored_name or not safe_name:
        raise FileNotFoundError(stored_name)
    directory = project_materials_directory(project_id).resolve()
    path = (directory / safe_name).resolve()
    if path.parent != directory or not path.is_file() or path.is_symlink():
        raise FileNotFoundError(stored_name)
    return path


def _project_file_path(project_id: str, filename: str) -> Path:
    if filename not in ALLOWED_FILES:
        raise FileNotFoundError(filename)
    directory = project_directory(project_id).resolve()
    path = (directory / filename).resolve()
    if path == directory or directory not in path.parents:
        raise FileNotFoundError(filename)
    return path


def ensure_miniprogram_scaffold(project_id: str) -> dict[str, str]:
    """Create the deterministic files that make this a real mini-program project."""
    safe_id = validate_project_id(project_id)
    appid = os.getenv("WECHAT_APP_ID", "touristappid").strip() or "touristappid"
    defaults = {
        "app.json": json.dumps(
            {
                "pages": ["pages/index/index"],
                "window": {
                    "navigationBarTitleText": "Kid Vibe 小程序",
                    "navigationBarBackgroundColor": "#ffffff",
                    "navigationBarTextStyle": "black",
                    "backgroundColor": "#f5f7fb",
                },
                "sitemapLocation": "sitemap.json",
            },
            ensure_ascii=False,
            indent=2,
        ) + "\n",
        "app.js": "App({})\n",
        "app.wxss": (
            "page {\n"
            "  min-height: 100%;\n"
            "  background: #f5f7fb;\n"
            "  color: #172033;\n"
            "  font-family: -apple-system, BlinkMacSystemFont, 'PingFang SC', sans-serif;\n"
            "}\n"
            "button::after { border: 0; }\n"
        ),
        "project.config.json": json.dumps(
            {
                "appid": appid,
                "projectname": f"kid-vibe-{safe_id}",
                "compileType": "miniprogram",
                "miniprogramRoot": "./",
                "setting": {
                    "es6": True,
                    "enhance": True,
                    "postcss": True,
                    "minified": True,
                    "urlCheck": False,
                },
            },
            ensure_ascii=False,
            indent=2,
        ) + "\n",
        "sitemap.json": json.dumps(
            {"desc": "Kid Vibe generated mini-program", "rules": [{"action": "allow", "page": "*"}]},
            ensure_ascii=False,
            indent=2,
        ) + "\n",
        "pages/index/index.json": json.dumps(
            {"navigationBarTitleText": "我的小程序"},
            ensure_ascii=False,
            indent=2,
        ) + "\n",
    }
    directory = project_directory(safe_id)
    directory.mkdir(parents=True, exist_ok=True)
    for filename, content in defaults.items():
        destination = _project_file_path(safe_id, filename)
        if destination.exists():
            continue
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = destination.with_name(f".{destination.name}.tmp")
        temporary.write_text(content, encoding="utf-8")
        temporary.replace(destination)
    return defaults


def read_project(project_id: str) -> dict[str, str]:
    directory = project_directory(project_id)
    result: dict[str, str] = {}
    for filename in ALLOWED_FILES:
        path = _project_file_path(project_id, filename)
        if path.is_file() and not path.is_symlink():
            result[filename] = path.read_text(encoding="utf-8")[:MAX_FILE_CHARS]
    return result


def write_project(
    project_id: str,
    files: Mapping[str, str],
) -> list[dict[str, int | str]]:
    """Atomically write the three AI-editable mini-program page files."""
    ensure_miniprogram_scaffold(project_id)
    directory = project_directory(project_id)
    directory.mkdir(parents=True, exist_ok=True)

    written: list[dict[str, int | str]] = []
    for filename in EDITABLE_FILES:
        content = files.get(filename)
        if not isinstance(content, str):
            raise ValueError(f"生成结果缺少 {filename}")
        if not content.strip():
            raise ValueError(f"生成的 {filename} 是空文件")
        if len(content) > MAX_FILE_CHARS:
            raise ValueError(f"生成的 {filename} 太大")

        destination = _project_file_path(project_id, filename)
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary = destination.with_name(f".{destination.name}.tmp")
        temporary.write_text(content, encoding="utf-8")
        temporary.replace(destination)
        written.append(
            {
                "name": filename,
                "size": len(content.encode("utf-8")),
            },
        )
    return written


def write_project_file(
    project_id: str,
    filename: str,
    content: str,
) -> dict[str, int | str]:
    """Atomically write one visible workflow output to the project folder."""
    if filename not in ALLOWED_FILES:
        raise ValueError("这个节点不能写入该文件")
    if not isinstance(content, str) or not content.strip():
        raise ValueError(f"生成的 {filename} 是空文件")
    if len(content) > MAX_FILE_CHARS:
        raise ValueError(f"生成的 {filename} 太大")

    directory = project_directory(project_id)
    directory.mkdir(parents=True, exist_ok=True)
    destination = _project_file_path(project_id, filename)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary = destination.with_name(f".{destination.name}.tmp")
    temporary.write_text(content, encoding="utf-8")
    temporary.replace(destination)
    return {
        "name": filename,
        "size": len(content.encode("utf-8")),
    }


def read_project_file(project_id: str, filename: str) -> str:
    if filename not in ALLOWED_FILES:
        raise FileNotFoundError(filename)
    path = _project_file_path(project_id, filename)
    if not path.is_file() or path.is_symlink():
        raise FileNotFoundError(filename)
    return path.read_text(encoding="utf-8")
