"""AgentScope + DeepSeek integration for the web chat shell."""

from __future__ import annotations

import asyncio
import ast
import json
import os
import re
from typing import Any, Literal

import agentscope
from agentscope.agents import DialogAgent
from agentscope.message import Msg
from pydantic import BaseModel, Field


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


class CreationPlan(BaseModel):
    summary: str = Field(description="一句话复述孩子想做的作品")
    steps: list[PlanStep] = Field(min_length=4, max_length=4)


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


_runtime_signature: tuple[str, str, str] | None = None


def _settings() -> tuple[str, str, str]:
    api_key = os.getenv("DEEPSEEK_API_KEY", "").strip()
    if not api_key or api_key.startswith("请替换"):
        raise RuntimeError("尚未配置 DEEPSEEK_API_KEY，请先填写 backend/.env")
    return (
        api_key,
        os.getenv("DEEPSEEK_BASE_URL", "https://api.deepseek.com").rstrip("/"),
        os.getenv("DEEPSEEK_MODEL", "deepseek-v4-flash"),
    )


def _ensure_agentscope_runtime() -> None:
    """Initialize AgentScope's stable PyPI runtime once for DialogAgent."""
    global _runtime_signature
    signature = _settings()
    if _runtime_signature == signature:
        return

    api_key, base_url, model_name = signature
    agentscope.init(
        model_configs=[
            {
                "config_name": "deepseek_planner",
                "model_type": "openai_chat",
                "model_name": model_name,
                "api_key": api_key,
                "client_args": {"base_url": base_url},
                "stream": False,
                "generate_args": {
                    "temperature": 0.25,
                    "max_tokens": 1800,
                    "response_format": {"type": "json_object"},
                },
            },
            {
                "config_name": "deepseek_coder",
                "model_type": "openai_chat",
                "model_name": model_name,
                "api_key": api_key,
                "client_args": {"base_url": base_url},
                "stream": False,
                "generate_args": {
                    "temperature": 0.35,
                    "max_tokens": 6000,
                    "response_format": {"type": "json_object"},
                },
            },
        ],
        project="kid-vibe-frame",
        disable_saving=True,
        use_monitor=False,
        logger_level="ERROR",
    )
    _runtime_signature = signature


def _attachment_hint(attachments: list[dict[str, Any]]) -> str:
    if not attachments:
        return ""
    names = "、".join(item["original_name"] for item in attachments)
    return (
        f"\n孩子同时附上了这些材料：{names}。"
        "当前只把它们当作创作参考的文件名，不要声称已经读取文件内容。"
    )


def _conversation_hint(history: list[HistoryMessage]) -> str:
    if not history:
        return ""
    lines = ["最近对话："]
    for item in history[-8:]:
        speaker = "孩子" if item.role == "user" else "小搭"
        lines.append(f"{speaker}：{item.content[:500]}")
    return "\n".join(lines) + "\n\n"


def _fallback_plan(message: str) -> CreationPlan:
    subject = message.strip()[:28] or "这个新点子"
    is_game = any(word in message for word in ("游戏", "闯关", "得分", "角色"))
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


def _parse_plan(text: Any, message: str) -> CreationPlan:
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
        fallback = _fallback_plan(message)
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
                ),
            )
        summary = (
            str(payload.get("summary") or fallback.summary)[:160]
            if isinstance(payload, dict)
            else fallback.summary
        )
        return CreationPlan(summary=summary, steps=normalized)
    except (json.JSONDecodeError, ValueError, AttributeError, SyntaxError, TypeError):
        return _fallback_plan(message)


async def create_plan(
    message: str,
    history: list[HistoryMessage],
    attachments: list[dict[str, Any]],
) -> CreationPlan:
    """Use an AgentScope DialogAgent to produce a structured creation plan."""
    _ensure_agentscope_runtime()
    planner = DialogAgent(
        name="小搭规划师",
        sys_prompt=(
            SYSTEM_PROMPT
            + "\n你现在只负责把需求拆成四个可执行的网页构建节点。"
            + '\n严格返回：{"summary":"一句话",'
            + '"steps":[{"title":"步骤名","detail":"简短说明","output":"index.html"}]}。'
            + "steps 必须正好四项，output 必须依次是 index.html、style.css、script.js、preview。"
            + "标题和说明要结合孩子的具体作品，不要添加 Markdown。"
        ),
        model_config_name="deepseek_planner",
        use_memory=False,
    )
    prompt = (
        _conversation_hint(history)
        + f"孩子的新想法：{message}"
        + _attachment_hint(attachments)
    )
    try:
        response = await asyncio.to_thread(
            planner,
            Msg(name="孩子", role="user", content=prompt),
        )
        return _parse_plan(response.content, message)
    except Exception:
        # Some compatible endpoints do not implement JSON mode. The chat can
        # still continue with a deterministic plan instead of failing here.
        return _parse_plan("", message)


def _parse_generated_file(text: str, filename: str) -> GeneratedFile:
    match = re.search(r"\{.*\}", text, re.DOTALL)
    payload = json.loads(match.group(0) if match else text)
    generated = GeneratedFile.model_validate(payload)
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
    message: str,
    attachments: list[dict[str, Any]],
    plan: CreationPlan,
    step: PlanStep,
    existing_files: dict[str, str],
) -> GeneratedFile:
    """Generate exactly one allowlisted file for a visible workflow node."""
    if step.output == "preview":
        raise ValueError("预览节点不生成代码文件")

    _ensure_agentscope_runtime()
    filename = step.output
    file_rules = {
        "index.html": (
            "只生成完整 HTML。必须引用相对路径 style.css 和 script.js，"
            "包含清楚的页面区域和适合后续交互使用的 id 或 class。"
        ),
        "style.css": (
            "只生成完整 CSS。要根据现有 HTML 选择器完成布局、角色造型、"
            "状态反馈和适合儿童的清晰视觉。"
        ),
        "script.js": (
            "只生成完整 JavaScript。要根据现有 HTML 和 CSS 加入可操作的互动、"
            "状态变化与必要的键盘或指针事件。"
        ),
    }[filename]
    agent = DialogAgent(
        name=f"小搭 {filename} 节点",
        sys_prompt=(
            SYSTEM_PROMPT
            + f"\n你现在只负责工作流中的 {filename} 节点。"
            + "只使用原生 HTML、CSS、JavaScript，不使用外部网址、CDN、网络请求或第三方资源。"
            + file_rules
            + '\n严格只返回 JSON：{"summary":"本节点完成说明","content":"完整文件内容"}。'
            + "不要返回其他文件，不要添加 Markdown 代码围栏。"
        ),
        model_config_name="deepseek_coder",
        use_memory=False,
    )

    plan_text = "；".join(
        f"{item.title}（{item.output}）：{item.detail}"
        for item in plan.steps
    )
    context = []
    for current_name in ("index.html", "style.css", "script.js"):
        if current_name in existing_files:
            context.append(
                f"\n--- 已落盘 {current_name} ---\n"
                + existing_files[current_name][:18_000],
            )
    prompt = (
        f"孩子的作品需求：{message}"
        + _attachment_hint(attachments)
        + f"\n完整构建路线：{plan_text}。"
        + f"\n当前节点：{step.title}。要求：{step.detail}。"
        + ("\n可以参考这些已经落盘的文件：" + "".join(context) if context else "")
    )
    response = await asyncio.to_thread(
        agent,
        Msg(name="孩子", role="user", content=prompt),
    )
    return _parse_generated_file(str(response.content), filename)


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
    message: str,
    history: list[HistoryMessage],
    attachments: list[dict[str, Any]],
    plan: CreationPlan,
    existing_files: dict[str, str],
) -> GeneratedSite:
    """Generate complete allowlisted website files with an AgentScope agent."""
    _ensure_agentscope_runtime()
    coder = DialogAgent(
        name="小搭程序员",
        sys_prompt=(
            SYSTEM_PROMPT
            + "\n你现在负责真正编写一个可直接运行的儿童网页作品。"
            + "只使用原生 HTML、CSS、JavaScript，不使用外部网址、CDN、网络请求或第三方资源。"
            + "作品必须有明显的视觉效果和至少一个有趣互动，文字适合儿童。"
            + "HTML 必须引用相对路径 style.css 和 script.js。"
            + "如果提供了已有代码，要在它的基础上按孩子的新要求修改，并返回三个文件的完整内容，不返回 diff。"
            + '\n严格只返回 JSON：{"summary":"完成说明","html":"完整 HTML",'
            + '"css":"完整 CSS","javascript":"完整 JavaScript"}。'
            + "不要添加 Markdown 代码围栏，也不要解释 JSON。"
        ),
        model_config_name="deepseek_coder",
        use_memory=False,
    )

    plan_text = "；".join(
        f"{step.title}：{step.detail}"
        for step in plan.steps
    )
    existing_hint = ""
    if existing_files:
        sections = []
        for filename in ("index.html", "style.css", "script.js"):
            if filename in existing_files:
                sections.append(
                    f"\n--- 当前 {filename} ---\n{existing_files[filename][:18_000]}",
                )
        existing_hint = "\n这是当前作品，请继续修改而不是另起炉灶：" + "".join(sections)

    prompt = (
        _conversation_hint(history)
        + f"孩子这次说：{message}"
        + _attachment_hint(attachments)
        + f"\n已经确认的创作计划：{plan_text}。"
        + existing_hint
    )
    response = await asyncio.to_thread(
        coder,
        Msg(name="孩子", role="user", content=prompt),
    )
    return _parse_generated_site(str(response.content))
