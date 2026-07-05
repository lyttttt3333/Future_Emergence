"""Deterministic, immutable snapshots for completed teaching projects."""

from __future__ import annotations

import fcntl
import hashlib
import json
import os
import re
import shutil
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

from .project_store import (
    ALLOWED_FILES,
    MATERIALS_DIRNAME,
    project_directory,
    project_material_path,
    ensure_miniprogram_scaffold,
    read_project,
    read_project_materials,
    validate_project_id,
)


VERSION_STORE_DIR = Path(__file__).resolve().parent / "project_versions"
VERSION_STORE_DIR.mkdir(parents=True, exist_ok=True)
VERSION_ID_PATTERN = re.compile(r"^v\d{3,}$")
CONTENT_FINGERPRINT_FILES = tuple(
    filename for filename in ALLOWED_FILES if filename != "project.config.json"
)


def _write_json(path: Path, payload: dict[str, Any]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_suffix(path.suffix + ".tmp")
    temporary.write_text(
        json.dumps(payload, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    temporary.replace(path)


def version_project_directory(project_id: str) -> Path:
    safe_id = validate_project_id(project_id)
    path = (VERSION_STORE_DIR / safe_id).resolve()
    if path.parent != VERSION_STORE_DIR.resolve():
        raise ValueError("版本目录不安全")
    return path


@contextmanager
def _version_lock(project_id: str) -> Iterator[Path]:
    directory = version_project_directory(project_id)
    directory.mkdir(parents=True, exist_ok=True)
    lock_path = directory / ".versions.lock"
    with lock_path.open("a", encoding="utf-8") as lock:
        fcntl.flock(lock.fileno(), fcntl.LOCK_EX)
        try:
            yield directory
        finally:
            fcntl.flock(lock.fileno(), fcntl.LOCK_UN)


def _file_manifest(filename: str, content: str) -> dict[str, Any]:
    encoded = content.encode("utf-8")
    return {
        "name": filename,
        "size": len(encoded),
        "sha256": hashlib.sha256(encoded).hexdigest(),
    }


def _fingerprint(files: dict[str, str], materials: list[dict[str, Any]] | None = None) -> str:
    """Hash authored mini-program content, excluding DevTools-owned project settings."""
    digest = hashlib.sha256()
    for filename in CONTENT_FINGERPRINT_FILES:
        digest.update(filename.encode("utf-8"))
        digest.update(b"\0")
        digest.update(files[filename].encode("utf-8"))
        digest.update(b"\0")
    for material in sorted(materials or [], key=lambda item: str(item.get("stored_name", ""))):
        digest.update(str(material.get("stored_name", "")).encode("utf-8"))
        digest.update(b"\0")
        digest.update(str(material.get("sha256", "")).encode("utf-8"))
        digest.update(b"\0")
    return digest.hexdigest()


def _manifest_content_fingerprint(directory: Path, manifest: dict[str, Any]) -> str:
    stored = str(manifest.get("content_fingerprint") or "")
    if stored:
        return stored
    version_id = str(manifest.get("version_id") or "")
    files: dict[str, str] = {}
    try:
        for filename in CONTENT_FINGERPRINT_FILES:
            files[filename] = (directory / version_id / filename).read_text(encoding="utf-8")
    except OSError:
        return str(manifest.get("fingerprint") or "")
    materials = manifest.get("materials")
    return _fingerprint(files, materials if isinstance(materials, list) else [])


def _read_manifests_unlocked(directory: Path) -> list[dict[str, Any]]:
    manifests: list[dict[str, Any]] = []
    for child in sorted(directory.iterdir()) if directory.is_dir() else []:
        if not child.is_dir() or not VERSION_ID_PATTERN.fullmatch(child.name):
            continue
        manifest_path = child / "manifest.json"
        try:
            manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            continue
        if isinstance(manifest, dict):
            manifests.append(manifest)
    return sorted(manifests, key=lambda item: int(item.get("sequence", -1)))


def list_versions(project_id: str) -> list[dict[str, Any]]:
    directory = version_project_directory(project_id)
    if not directory.is_dir():
        return []
    return _read_manifests_unlocked(directory)


def archive_current_version(
    project_id: str,
    message: str,
    summary: str,
) -> tuple[dict[str, Any], bool]:
    """Atomically archive the complete current site, deduplicating identical files."""
    ensure_miniprogram_scaffold(project_id)
    files = read_project(project_id)
    missing = [filename for filename in ALLOWED_FILES if filename not in files]
    if missing:
        raise ValueError(f"版本归档缺少文件：{'、'.join(missing)}")
    materials = read_project_materials(project_id)
    fingerprint = _fingerprint(files, materials)

    with _version_lock(project_id) as directory:
        manifests = _read_manifests_unlocked(directory)
        if manifests and _manifest_content_fingerprint(directory, manifests[-1]) == fingerprint:
            return manifests[-1], False

        sequence = int(manifests[-1]["sequence"]) + 1 if manifests else 0
        version_id = f"v{sequence:03d}"
        parent_version = manifests[-1]["version_id"] if manifests else None
        label = "初始作品" if sequence == 0 else f"第 {sequence} 轮修改"
        manifest = {
            "version_id": version_id,
            "sequence": sequence,
            "label": label,
            "parent_version": parent_version,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "message": message.strip()[:4_000],
            "summary": summary.strip()[:500],
            "fingerprint": fingerprint,
            "content_fingerprint": fingerprint,
            "fingerprint_schema": "mini-source-v2",
            "files": [_file_manifest(filename, files[filename]) for filename in ALLOWED_FILES],
            "materials": materials,
        }
        staging = directory / f".{version_id}-{uuid.uuid4().hex}.tmp"
        destination = directory / version_id
        staging.mkdir(parents=False, exist_ok=False)
        try:
            for filename in ALLOWED_FILES:
                destination_file = staging / filename
                destination_file.parent.mkdir(parents=True, exist_ok=True)
                destination_file.write_text(files[filename], encoding="utf-8")
            if materials:
                material_directory = staging / MATERIALS_DIRNAME
                material_directory.mkdir()
                for material in materials:
                    source = project_material_path(project_id, str(material["stored_name"]))
                    shutil.copy2(source, material_directory / str(material["stored_name"]))
            (staging / "manifest.json").write_text(
                json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
                encoding="utf-8",
            )
            os.replace(staging, destination)
        except Exception:
            shutil.rmtree(staging, ignore_errors=True)
            raise
        _write_json(directory / "index.json", {"project_id": project_id, "versions": [*manifests, manifest]})
        return manifest, True


def read_version_file(project_id: str, version_id: str, filename: str) -> str:
    if not VERSION_ID_PATTERN.fullmatch(version_id):
        raise FileNotFoundError(version_id)
    if filename not in ALLOWED_FILES:
        raise FileNotFoundError(filename)
    path = version_project_directory(project_id) / version_id / filename
    if not path.is_file() or path.is_symlink():
        raise FileNotFoundError(filename)
    return path.read_text(encoding="utf-8")


def read_version_material(project_id: str, version_id: str, stored_name: str) -> Path:
    if not VERSION_ID_PATTERN.fullmatch(version_id):
        raise FileNotFoundError(version_id)
    safe_name = Path(stored_name).name
    if safe_name != stored_name or not safe_name:
        raise FileNotFoundError(stored_name)
    directory = (version_project_directory(project_id) / version_id / MATERIALS_DIRNAME).resolve()
    path = (directory / safe_name).resolve()
    if path.parent != directory or not path.is_file() or path.is_symlink():
        raise FileNotFoundError(stored_name)
    return path


def revision_path(project_id: str) -> Path:
    return project_directory(project_id) / ".kid-vibe" / "revision.json"


def read_revision(project_id: str) -> dict[str, Any] | None:
    path = revision_path(project_id)
    if not path.is_file():
        return None
    try:
        payload = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return None
    return payload if isinstance(payload, dict) else None


def begin_revision(project_id: str, message: str) -> dict[str, Any]:
    """Open or update one draft; replanning never creates duplicate versions."""
    current = read_revision(project_id)
    if current and current.get("status") == "draft":
        updated = {
            **current,
            "message": message.strip()[:4_000],
            "replanned_at": datetime.now(timezone.utc).isoformat(),
        }
        _write_json(revision_path(project_id), updated)
        return updated

    versions = list_versions(project_id)
    if not versions:
        base, _ = archive_current_version(project_id, "初始作品", "首次生成完成")
    else:
        base = versions[-1]
        files = read_project(project_id)
        if all(filename in files for filename in ALLOWED_FILES):
            current_fingerprint = _fingerprint(files, read_project_materials(project_id))
            base_fingerprint = _manifest_content_fingerprint(
                version_project_directory(project_id),
                base,
            )
            if base_fingerprint != current_fingerprint:
                raise ValueError("当前工作区与最新正式版本不一致，请先完成预览归档再开始新修改")
    revision = {
        "status": "draft",
        "base_version": base["version_id"],
        "draft_version": f"v{int(base['sequence']) + 1:03d}",
        "message": message.strip()[:4_000],
        "started_at": datetime.now(timezone.utc).isoformat(),
    }
    _write_json(revision_path(project_id), revision)
    return revision


def finalize_current_version(
    project_id: str,
    message: str,
    summary: str,
) -> tuple[dict[str, Any], bool]:
    manifest, created = archive_current_version(project_id, message, summary)
    current = read_revision(project_id)
    if current and current.get("status") == "draft":
        _write_json(
            revision_path(project_id),
            {
                **current,
                "status": "completed",
                "completed_version": manifest["version_id"],
                "completed_at": datetime.now(timezone.utc).isoformat(),
            },
        )
    return manifest, created
