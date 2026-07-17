"""Constrained local storage for AI-generated teaching projects."""

from __future__ import annotations

import fcntl
import hashlib
import json
import re
from contextlib import contextmanager
from pathlib import Path
from typing import Any, Iterator, Mapping


PROJECTS_DIR = Path(__file__).resolve().parent / "generated_projects"
PROJECTS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_FILES = ("index.html", "style.css", "script.js")
PROJECT_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{8,64}$")
MAX_FILE_CHARS = 60_000
MATERIALS_DIRNAME = "materials"
MATERIALS_MANIFEST = ".kid-vibe/materials.json"
MAX_PROJECT_MATERIALS = 64
MAX_MATERIAL_PATH_CHARS = 260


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


def sanitize_material_relative_path(value: str | None, fallback: str = "material") -> str:
    """Return a safe POSIX-style material path while preserving folder context."""
    raw = (value or fallback or "material").replace("\\", "/").strip()
    parts: list[str] = []
    for segment in raw.split("/"):
        cleaned = segment.strip()
        if not cleaned or cleaned == ".":
            continue
        if cleaned == "..":
            continue
        cleaned = re.sub(r"[^\w.\-\u4e00-\u9fff]", "_", cleaned)[:80]
        cleaned = cleaned.strip("._") or "material"
        parts.append(cleaned)

    if not parts:
        parts = [sanitize_material_relative_path(fallback, "material")]
    if len(parts) == 1 and "." not in parts[0]:
        parts[0] = f"{parts[0]}.bin"

    path = "/".join(parts)
    if len(path) <= MAX_MATERIAL_PATH_CHARS:
        return path

    filename = parts[-1]
    prefix_parts = parts[:-1]
    trimmed_prefix: list[str] = []
    remaining = MAX_MATERIAL_PATH_CHARS - len(filename) - 1
    for part in prefix_parts:
        if remaining <= 0:
            break
        trimmed = part[: min(len(part), max(1, remaining))]
        trimmed_prefix.append(trimmed)
        remaining -= len(trimmed) + 1
    return "/".join([*trimmed_prefix, filename])[-MAX_MATERIAL_PATH_CHARS:]


def _safe_material_path(directory: Path, stored_name: str) -> Path:
    safe_name = sanitize_material_relative_path(stored_name)
    if safe_name != stored_name:
        raise FileNotFoundError(stored_name)
    path = (directory / safe_name).resolve()
    if directory.resolve() not in (path, *path.parents):
        raise FileNotFoundError(stored_name)
    return path


def _deduplicate_material_path(directory: Path, requested_path: str, digest: str) -> str:
    candidate = sanitize_material_relative_path(requested_path)
    destination = _safe_material_path(directory, candidate)
    if not destination.exists():
        return candidate

    path = Path(candidate)
    stem = path.stem or "material"
    suffix = path.suffix
    parent = path.parent.as_posix()
    parent_prefix = "" if parent == "." else f"{parent}/"
    for index in range(1, 100):
        next_candidate = sanitize_material_relative_path(
            f"{parent_prefix}{stem}-{digest[:8]}-{index}{suffix}",
        )
        if not _safe_material_path(directory, next_candidate).exists():
            return next_candidate
    raise ValueError("素材文件名冲突过多，请换一个文件夹名")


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
        stored_name = str(item.get("stored_name") or "")
        try:
            candidate = _safe_material_path(directory, stored_name)
        except FileNotFoundError:
            continue
        if not stored_name or not candidate.is_file():
            continue
        original_name = str(item.get("original_name") or Path(stored_name).name)[:100]
        folder_relative_path = str(item.get("relative_path") or stored_name)
        materials.append(
            {
                "original_name": original_name,
                "relative_path": folder_relative_path,
                "stored_name": stored_name,
                "size": int(item.get("size") or candidate.stat().st_size),
                "content_type": str(item.get("content_type") or "application/octet-stream")[:120],
                "sha256": str(item.get("sha256") or hashlib.sha256(candidate.read_bytes()).hexdigest()),
                "project_path": f"{MATERIALS_DIRNAME}/{stored_name}",
                "web_path": f"{MATERIALS_DIRNAME}/{stored_name}",
            },
        )
    return materials


def add_project_material(
    project_id: str,
    *,
    original_name: str,
    data: bytes,
    content_type: str,
    relative_path: str | None = None,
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
        requested_path = sanitize_material_relative_path(
            relative_path or original_name,
            original_name,
        )
        stored_name = _deduplicate_material_path(directory, requested_path, digest)
        destination = _safe_material_path(directory, stored_name)
        destination.parent.mkdir(parents=True, exist_ok=True)
        temporary_file = destination.with_name(f".{destination.name}.tmp")
        temporary_file.write_bytes(data)
        temporary_file.replace(destination)
        material = {
            "original_name": Path(original_name).name[:100] or "material",
            "relative_path": requested_path,
            "stored_name": stored_name,
            "size": len(data),
            "content_type": content_type[:120] or "application/octet-stream",
            "sha256": digest,
            "project_path": f"{MATERIALS_DIRNAME}/{stored_name}",
            "web_path": f"{MATERIALS_DIRNAME}/{stored_name}",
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
    directory = project_materials_directory(project_id).resolve()
    path = _safe_material_path(directory, stored_name)
    if not path.is_file() or path.is_symlink():
        raise FileNotFoundError(stored_name)
    return path


def read_project(project_id: str) -> dict[str, str]:
    directory = project_directory(project_id)
    result: dict[str, str] = {}
    for filename in ALLOWED_FILES:
        path = directory / filename
        if path.is_file() and not path.is_symlink():
            result[filename] = path.read_text(encoding="utf-8")[:MAX_FILE_CHARS]
    return result


def write_project(
    project_id: str,
    files: Mapping[str, str],
) -> list[dict[str, int | str]]:
    """Atomically write only the three allowlisted website files."""
    directory = project_directory(project_id)
    directory.mkdir(parents=True, exist_ok=True)

    written: list[dict[str, int | str]] = []
    for filename in ALLOWED_FILES:
        content = files.get(filename)
        if not isinstance(content, str):
            raise ValueError(f"生成结果缺少 {filename}")
        if not content.strip():
            raise ValueError(f"生成的 {filename} 是空文件")
        if len(content) > MAX_FILE_CHARS:
            raise ValueError(f"生成的 {filename} 太大")

        destination = directory / filename
        temporary = directory / f".{filename}.tmp"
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
    destination = directory / filename
    temporary = directory / f".{filename}.tmp"
    temporary.write_text(content, encoding="utf-8")
    temporary.replace(destination)
    return {
        "name": filename,
        "size": len(content.encode("utf-8")),
    }


def read_project_file(project_id: str, filename: str) -> str:
    if filename not in ALLOWED_FILES:
        raise FileNotFoundError(filename)
    path = project_directory(project_id) / filename
    if not path.is_file() or path.is_symlink():
        raise FileNotFoundError(filename)
    return path.read_text(encoding="utf-8")
