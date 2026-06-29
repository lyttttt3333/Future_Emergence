"""Constrained local storage for AI-generated teaching projects."""

from __future__ import annotations

import re
from pathlib import Path
from typing import Mapping


PROJECTS_DIR = Path(__file__).resolve().parent / "generated_projects"
PROJECTS_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_FILES = ("index.html", "style.css", "script.js")
PROJECT_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{8,64}$")
MAX_FILE_CHARS = 60_000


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
