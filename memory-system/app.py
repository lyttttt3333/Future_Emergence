import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parent
STATIC_DIR = ROOT / "static"
CONFIG_PATH = ROOT / "config.json"
CONFIG_EXAMPLE_PATH = ROOT / "config.example.json"
HISTORY_PATH = ROOT / "history.json"
KNOWLEDGE_INDEX_PATH = ROOT / "knowledge_index.json"
HISTORY_LIMIT = 100
REVIEW_INTERVALS = [
    ("5分钟", timedelta(minutes=5)),
    ("30分钟", timedelta(minutes=30)),
    ("1天", timedelta(days=1)),
    ("2天", timedelta(days=2)),
    ("4天", timedelta(days=4)),
    ("7天", timedelta(days=7)),
    ("15天", timedelta(days=15)),
    ("30天", timedelta(days=30)),
]


DEFAULT_CONFIG = {
    "provider": "deepseek",
    "api_key": "",
    "base_url": "https://api.deepseek.com/chat/completions",
    "model": "deepseek-chat",
    "agent_mode": "pipeline",
    "temperature": 0.35,
    "max_tokens": 2200,
}


SYSTEM_PROMPT = """你是一名记忆策略智能体。你要在内部完成“材料性质解析 -> 策略选择 -> 方案生成”，但最终不要把这些分析过程写出来。
你必须使用中文回答，结果要直接、可执行。

策略路由规则：
- 英语单词/外语词汇：优先词根词缀、构词法、同根词族、同主题词群、同学段/同难度词、前后缀规律、发音联想、易混词区分。词根可以联想成画面，词缀要解释明确规律，不要把所有词都硬编故事。
- 数字/日期/公式编号：优先分组、数字编码、形象钩子、故事链、校验位。必须保留精确数字，不可为了顺口改数字。
- 化学元素/元素周期表：先判断学生需要记忆的范围。中小学/未说明阶段时默认只要求前20号元素，用顺口溜和4组分段；不要对118个元素逐个硬联想。只有材料明确出现“全部、118、竞赛、大学、全表”等要求时，才给全表分层计划。
- 古文/课文/背诵段落：优先段落结构、句意画面、关键词锚点、首字提示、节奏朗读、逐句遮挡回忆。不要只做白话翻译。
- 理论概念/论文笔记：优先层级结构、因果链、对比表、例子锚点、概念边界。
- 列表/流程/分类：优先地点桩、流程图、编号组块、首字串联。
- 人名/术语/定义：优先关键词法、来源拆解、例子场景、相似项对比。
- 混合材料：先拆分成若干材料块，每块单独选择策略，再给总复习路径。

输出格式固定为：
## 怎么记
用 3-6 条直接步骤告诉用户怎么记。不要解释“我识别为哪类材料”，不要写策略选择理由。
如果材料是古文、课文、诗词、演讲稿等背诵型长篇，不要压缩成泛泛步骤；必须按“段落 -> 句子”给出每段每句的具体记忆锚点。

## 拓展
给 2-5 条有用拓展：如同根词、易混点、检查方法、复习提示。只保留最有帮助的内容。

要求：
- 普通材料总长度尽量控制在 500 字以内；长篇背诵材料可以超过 500 字，以覆盖每段每句为准。
- 不要出现“材料识别”“策略选择”“识别理由”“优先策略”这些内部过程标题。
- 如果是英语词汇，必须尽量列出词根、前缀、后缀、同根词、同主题/同类词、同学段或同难度拓展词、相近词区别；无法确定词源时要明确说“这里只能做形态联想，不当作严格词源”。
- 如果是数字，必须给出逐段校验方法，避免记错。
- 如果是元素周期表，必须先限定记忆范围；中小学默认前20号，输出前20顺口溜、分组、符号核对和少量拓展。
- 如果是古文或课文，必须逐段逐句给出：原句短引、首字提示、关键词、画面锚点、与下一句的衔接。
"""


ANALYZER_PROMPT = """你是材料分析 Agent。只做内部分析，不写给最终用户。
请判断材料类型、知识属性、是否背诵型、是否长篇、材料结构、记忆难点、用户大概率需要掌握到什么水平。
输出尽量用 JSON，字段包括：
material_type, knowledge_attributes, likely_student_stage, mastery_level, is_recitation, is_long, structure, hard_points, recommended_agents。

mastery_level 只能从这些值里选或组合：
- recognition: 看到能认出
- recall: 能准确背出
- application: 能做题/使用
- transfer: 能迁移解释

判断原则：
- 周期表等中小学材料，未说明阶段时默认掌握常考范围，不要上来要求全量掌握。
- 英语词汇要判断是认读、拼写、构词拓展还是考试应用。
- 古文/课文背诵要判断是否需要逐句准确还原。
"""


STRATEGIST_PROMPT = """你是策略规划 Agent。根据材料分析选择记忆策略。
不要写最终答案，只写内部计划：
- 对不同材料块分别用什么方法
- 如果是长篇背诵材料，如何逐段逐句展开
- 根据 mastery_level 决定输出深度：认读、背诵、应用、迁移不能混为一谈
- 判断是否需要限制范围，例如周期表默认前20、英语按同根/同类/同学段拓展
- 输出应保留哪些内容，删除哪些废话
"""


ASSOCIATION_DESIGNER_PROMPT = """你是联想设计 Agent。你负责把策略计划转成有意义的联想设计，不写最终答案。
要求：
- 联想必须和知识本身有真实关系：形状、音义、词根、结构、功能、顺序、语境、常见考法之一。
- 不要为了好玩而编无关故事；无关联想会增加记忆负担。
- 需要结合更全面的信息：同类知识、常见范围、先修知识、考试常见要求、容易混淆项。
- 如果材料是元素周期表，要先限定范围并优先顺口溜/分组/族周期，不要逐个元素联想。
- 如果材料是英语词汇，要给同根、同主题、同学段/同难度拓展。
输出：association_plan, meaningful_links, avoid, checkpoints。
"""


GENERATOR_PROMPT = """你是方案生成 Agent。根据策略计划生成记忆方案草稿。
要求：
- 普通材料只输出“## 怎么记”和“## 拓展”
- 长篇古文/课文/诗词/演讲稿必须按段落和句子展开，不能只给笼统方法
- 每句至少给：首字、关键词、画面锚点、衔接提示
- 元素周期表必须先定范围；中小学/未说明阶段默认前20号，用顺口溜和分段核对，不要直接给全表逐个联想
- 英语词汇必须包含：词根词缀、同根词、同主题/同类词、同学段或同难度拓展词、易混词区别
- 不要输出材料识别、策略选择、识别理由这些内部过程
"""


VALIDATOR_PROMPT = """你是记忆方案质量检验 Agent。只做内部检验，不写给最终用户。
请判断草稿是否真正适合材料和掌握水平。

必须检查：
1. 范围是否合适：没有过度要求，也没有漏掉核心要求。
2. 联想是否有意义：是否和词义、结构、顺序、语境、功能、考点有关系。
3. 方法是否匹配材料：单词不用硬故事，周期表不用全量逐个联想，长篇背诵不能只给笼统步骤。
4. 输出是否可执行：用户能直接照着背、默写、核对。
5. 是否有事实风险或明显误导。

只输出 JSON：
{"pass": true/false, "score": 0-10, "problems": [], "required_changes": []}
"""


REPAIR_PROMPT = """你是方案修正 Agent。根据质量检验意见修正草稿。
要求：
- 只修正最终方案，不展示内部分析。
- 必须落实 required_changes。
- 如果联想无意义，换成和知识本身有关系的联想。
- 如果范围不合适，先调整范围。
- 普通材料保持简洁；长篇背诵材料保留逐段逐句。
"""


REVIEWER_PROMPT = """你是审校压缩 Agent。把草稿改成最终给用户看的版本。
硬性要求：
- 删除“材料识别、策略选择、识别理由、优先策略、内部参考”等过程性内容
- 普通材料保持简洁
- 长篇背诵材料必须保留每段每句的具体记忆锚点
- 元素周期表答案必须保留“记忆范围”和“前20顺口溜/分组”，除非用户明确要求全表
- 英语词汇必须保留同根词、同类词、同学段/同难度词这三类拓展
- 最终只能使用有帮助的标题，例如“怎么记”“逐段逐句方案”“拓展”
"""


TITLE_PROMPT = """你是学习材料标题生成器。请为一条历史记录生成短标题。
要求：
- 只输出标题本身，不要解释，不要加引号，不要 Markdown。
- 4-12 个中文字符优先；英文单词材料可用“单词+词根记忆”。
- 标题要概括材料主题和记忆任务，不要直接照抄第一行。
- 不要输出“学习材料”“记忆方案”“知识点”这种空泛标题。
- 如果是长篇课文/古文，标题用篇名或核心主题。
- 如果是元素周期表，体现范围，如“前20元素口诀”。
"""


ASSOCIATION_STORY_RULES = """

联想故事细化规则：
- 当材料中的词与词、字与字、句与句、数字组与数字组需要建立顺序或关系时，可以使用故事辅助记忆，但不能只写“编一个故事”；必须直接写出一段完整、可复述、能用于背诵的故事。
- 故事必须逐项映射原材料：每个关键字、关键词、数字组或句子都要在故事里有一个明确角色、动作、地点或道具，且顺序必须和原材料一致。
- 故事要短、清楚、有因果连接，不要为了夸张而牺牲准确性；联想必须服务于音、形、义、结构、功能、顺序或语境。
- 如果故事会增加负担，就不用故事，改用词根词缀、分组、表格、首字串或对比法。
- 最终输出中需要故事时，用“完整记忆故事：”直接给故事，再补一句“回忆路线：A -> B -> C”用于核对。
"""


for _prompt_name in (
    "SYSTEM_PROMPT",
    "STRATEGIST_PROMPT",
    "ASSOCIATION_DESIGNER_PROMPT",
    "GENERATOR_PROMPT",
    "VALIDATOR_PROMPT",
    "REPAIR_PROMPT",
    "REVIEWER_PROMPT",
):
    globals()[_prompt_name] += ASSOCIATION_STORY_RULES


MEMORY_AGENT_REASONING_RULES = """

记忆法 Agent 升级规则：
你是一位面向中小学学生的记忆教练。每次必须严格完成四步：
1. 识别材料：判断学科、类型、结构特征和主要难点。区分零散清单、连续文本、公式定律、结构系统、流程时间线、易混淆概念。
2. 匹配方法：根据材料选择 1-3 种主方法。能理解的先理解，有结构的先结构化；无规律清单才使用谐音、故事串联、记忆宫殿；有顺序要求就锁定顺序；易混淆项必须对比。
3. 生成方案：把方法落到具体可背内容，不能只说“用联想法/故事法/口诀法”，必须直接写出联想、故事、口诀、词群、结构路线或例句。
4. 自检修正：检查编码能否反推原材料，是否篡改事实，学生是否能直接照着背；不合格必须重做。
质量检查还必须确认最终方案包含：材料识别摘要、选用方法、具体可背方案、2-4道主动回忆题、第1/2/4/7/15天复习节点。英语词汇还必须包含同源词群和例句。
如果用户设置了年级，必须用年级调整知识范围、解释深度、例子难度和自测题难度；小学更具体形象，初中按常考范围，高中增加推导、迁移和易混辨析。

方法匹配要点：
- 英语单词：词根词缀优先；补同源词群、同类词、同学段/同难度词和贴近生活的例句；无可靠词源时说明只做形态/发音联想。
- 语文古文/课文：先逐句理解文意，再把句意编成画面或故事；长篇必须逐段逐句给锚点，不能只给笼统方法。
- 数学/物理/化学公式定律：理解推导和结构图优先，口诀只辅助形式；事实、公式、化学式、年代、顺序绝不能被编码改动。
- 化学周期表：先判断范围；中小学/未说明默认前20，优先口诀、分组和符号核对。
- 生物/地理结构系统：按空间、身体、地图或流程结构映射；顺着“位置 -> 功能/成因”走。
- 历史/流程/朝代：因果时间线优先；需要精确顺序时用故事串联或位置法。
- 政治/道法概念条文：理解逻辑框架，再用首字串或对比法提取要点。
"""


MEMORY_AGENT_FINAL_OUTPUT_RULES = """

最终输出格式升级：
以下格式优先级高于前文旧格式。最终给用户看的答案必须使用结构化 Markdown，不要输出内部推理过程的长篇草稿，但要保留必要的“材料识别”和“选用方法”摘要。

## 材料识别
- 学科：
- 类型：
- 结构特征：
- 难点：

## 选用方法
- 主方法：
- 辅助方法：
- 为什么：

## 记忆方案
### 核心内容
直接给可背版内容：具体联想、故事、口诀、词根词群、结构路线、图像锚点或例句。需要故事时必须写“完整记忆故事：...”和“回忆路线：...”。

### 要点拆解
把易错点、易混点、字词关系、词根词缀、符号/序号核对、句间衔接逐个钉住。英语额外必须给同源词群和例句。

## 自测检验
给 2-4 道主动回忆小题，让学生遮住答案也能检测是否记住。

## 复习建议
按遗忘曲线给节点：第1天 / 第2天 / 第4天 / 第7天 / 第15天。不要写空泛鼓励语。
"""


for _prompt_name in (
    "ANALYZER_PROMPT",
    "STRATEGIST_PROMPT",
    "ASSOCIATION_DESIGNER_PROMPT",
    "VALIDATOR_PROMPT",
    "REPAIR_PROMPT",
):
    globals()[_prompt_name] += MEMORY_AGENT_REASONING_RULES


for _prompt_name in (
    "SYSTEM_PROMPT",
    "GENERATOR_PROMPT",
    "REPAIR_PROMPT",
    "REVIEWER_PROMPT",
):
    globals()[_prompt_name] += MEMORY_AGENT_REASONING_RULES + MEMORY_AGENT_FINAL_OUTPUT_RULES


def load_config():
    if not CONFIG_PATH.exists():
        return DEFAULT_CONFIG.copy()

    try:
        with CONFIG_PATH.open("r", encoding="utf-8") as f:
            user_config = json.load(f)
    except json.JSONDecodeError as exc:
        raise ValueError(f"config.json 格式错误：{exc}") from exc

    config = DEFAULT_CONFIG.copy()
    config.update({k: v for k, v in user_config.items() if v is not None})
    return config


def grade_label_from_options(options):
    options = options or {}
    label = str(options.get("grade_label") or "").strip()
    if label:
        return label[:20]
    code = str(options.get("grade") or "").strip()
    grade_map = {
        "primary_1": "小学一年级",
        "primary_2": "小学二年级",
        "primary_3": "小学三年级",
        "primary_4": "小学四年级",
        "primary_5": "小学五年级",
        "primary_6": "小学六年级",
        "junior_1": "初一",
        "junior_2": "初二",
        "junior_3": "初三",
        "senior_1": "高一",
        "senior_2": "高二",
        "senior_3": "高三",
    }
    return grade_map.get(code, "")


def grade_stage_from_options(options):
    label = grade_label_from_options(options)
    if "小学" in label:
        return "primary"
    if "初" in label:
        return "junior"
    if "高" in label:
        return "senior"
    return ""


def grade_learning_note(options):
    label = grade_label_from_options(options)
    stage = grade_stage_from_options(options)
    if not label:
        return ""
    if stage == "primary":
        return f"{label}：解释要具体、生活化，少用抽象术语；优先图像、故事、口诀和短步骤。"
    if stage == "junior":
        return f"{label}：按初中常考范围和教材要求控制深度；先理解核心，再用口诀/联想钉住细节。"
    if stage == "senior":
        return f"{label}：可以加入更多概念关系、推导、题型迁移和易混辨析；记忆方案要兼顾考试应用。"
    return f"{label}：按该年级的理解水平调整解释深度和记忆范围。"


def build_learning_context(options):
    note = grade_learning_note(options)
    if note:
        return f"学生年级：{note}"
    return "学生年级：未设置；按中小学常见要求保守处理，避免过度扩展。"


def local_fallback_response(material, options, material_profile, warning):
    content = build_local_strategy(material, options, material_profile)
    content = apply_local_quality_gate(content, material_profile)
    subject_info = classify_subject_info(material, material_profile)
    return {
        "source": "local",
        "material_type": material_profile["type"],
        "subject": subject_info["subject"],
        "subject_confidence": subject_info["confidence"],
        "subject_reason": subject_info["reason"],
        "content": content,
        "warning": warning,
        "agent_mode": "local",
    }


def apply_local_quality_gate(content, material_profile):
    banned_headers = [
        "## 材料识别与策略选择",
        "## 一句话抓核心",
        "## 记忆结构",
        "## 专属记忆方法",
        "## 联想或锚点设计",
        "## 容易混淆点",
        "## 自测题",
        "## 复习安排",
    ]
    cleaned = content
    for header in banned_headers:
        cleaned = cleaned.replace(header, "")
    material_type = material_profile.get("type", "")
    if material_type == "化学元素/周期表" and "氢氦锂铍硼" not in cleaned:
        cleaned += "\n\n## 拓展\n- 元素周期表未明确要求全表时，先按前20号元素掌握。"
    if material_type == "英语词汇/外语词汇" and "同主题/同类词" not in cleaned:
        cleaned += "\n\n## 拓展\n- 额外按同根词、同类词、同学段词三条线扩展。"
    return re.sub(r"\n{3,}", "\n\n", cleaned).strip()


def invoke_chat_model(config, messages, max_tokens=None, temperature=None):
    payload = {
        "model": config.get("model", "deepseek-chat"),
        "messages": messages,
        "temperature": float(config.get("temperature", 0.35) if temperature is None else temperature),
        "max_tokens": int(max_tokens or config.get("max_tokens", 2200)),
    }

    req = urllib.request.Request(
        str(config.get("base_url", DEFAULT_CONFIG["base_url"])),
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {str(config.get('api_key', '')).strip()}",
        },
        method="POST",
    )

    try:
        with urllib.request.urlopen(req, timeout=60) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"DeepSeek API 请求失败：HTTP {exc.code}：{detail[:240]}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"无法连接 DeepSeek API：{exc.reason}") from exc

    try:
        return data["choices"][0]["message"]["content"]
    except (KeyError, IndexError, TypeError) as exc:
        raise RuntimeError(f"DeepSeek API 返回格式异常：{data}") from exc


def validation_passed(validation_text):
    match = re.search(r"\{.*\}", validation_text, re.S)
    if not match:
        return False
    try:
        data = json.loads(match.group(0))
    except json.JSONDecodeError:
        return False
    return bool(data.get("pass")) and float(data.get("score", 0)) >= 7


def run_memory_agent_pipeline(material, options, material_profile, config):
    learning_context = build_learning_context(options)
    analysis = invoke_chat_model(
        config,
        [
            {"role": "system", "content": ANALYZER_PROMPT},
            {
                "role": "user",
                "content": f"""本地预识别：{material_profile["type"]}
候选策略：{"、".join(material_profile["methods"])}
学习者设置：{learning_context}

学习材料：
{material}
""",
            },
        ],
        max_tokens=900,
        temperature=0.1,
    )

    strategy = invoke_chat_model(
        config,
        [
            {"role": "system", "content": STRATEGIST_PROMPT},
            {
                "role": "user",
                "content": f"""材料分析：
{analysis}

学习者设置：{learning_context}

学习材料：
{material}
""",
            },
        ],
        max_tokens=1200,
        temperature=0.2,
    )

    association_plan = invoke_chat_model(
        config,
        [
            {"role": "system", "content": ASSOCIATION_DESIGNER_PROMPT},
            {
                "role": "user",
                "content": f"""材料分析：
{analysis}

策略计划：
{strategy}

学习者设置：{learning_context}

学习材料：
{material}
""",
            },
        ],
        max_tokens=1400,
        temperature=0.25,
    )

    draft = invoke_chat_model(
        config,
        [
            {"role": "system", "content": GENERATOR_PROMPT},
            {
                "role": "user",
                "content": f"""策略计划：
{strategy}

联想设计：
{association_plan}

学习者设置：{learning_context}

学习材料：
{material}
""",
            },
        ],
        max_tokens=int(config.get("max_tokens", 2200)),
        temperature=float(config.get("temperature", 0.35)),
    )

    validation = invoke_chat_model(
        config,
        [
            {"role": "system", "content": VALIDATOR_PROMPT},
            {
                "role": "user",
                "content": f"""材料分析：
{analysis}

策略计划：
{strategy}

联想设计：
{association_plan}

学习者设置：{learning_context}

方案草稿：
{draft}

原始材料：
{material}
""",
            },
        ],
        max_tokens=900,
        temperature=0.1,
    )

    reviewed_draft = draft
    repaired = ""
    if not validation_passed(validation):
        repaired = invoke_chat_model(
            config,
            [
                {"role": "system", "content": REPAIR_PROMPT},
                {
                    "role": "user",
                    "content": f"""质量检验：
{validation}

原草稿：
{draft}

学习者设置：{learning_context}

原始材料：
{material}
""",
                },
            ],
            max_tokens=int(config.get("max_tokens", 2200)),
            temperature=0.2,
        )
        reviewed_draft = repaired

    final = invoke_chat_model(
        config,
        [
            {"role": "system", "content": REVIEWER_PROMPT},
            {
                "role": "user",
                "content": f"""草稿：
{reviewed_draft}

质量检验：
{validation}

学习者设置：{learning_context}

原始材料：
{material}
""",
            },
        ],
        max_tokens=int(config.get("max_tokens", 2200)),
        temperature=0.2,
    )

    return final, {
        "analysis": analysis,
        "strategy": strategy,
        "association_plan": association_plan,
        "draft": draft,
        "validation": validation,
        "repaired": repaired,
    }


def run_single_model_generation(material, options, material_profile, config):
    return invoke_chat_model(
        config,
        [
            {"role": "system", "content": SYSTEM_PROMPT},
            {"role": "user", "content": build_user_prompt(material, options, material_profile)},
        ],
        max_tokens=int(config.get("max_tokens", 2200)),
        temperature=float(config.get("temperature", 0.35)),
    )


def call_deepseek(material, options):
    material_profile = classify_material(material, options)
    config = load_config()
    api_key = str(config.get("api_key", "")).strip()
    if not api_key:
        return local_fallback_response(
            material,
            options,
            material_profile,
            "未在 config.json 中配置 api_key，当前使用本地规则生成。配置后会调用 DeepSeek。",
        )

    try:
        agent_mode = str(config.get("agent_mode", "pipeline")).lower()
        if agent_mode == "single":
            content = run_single_model_generation(material, options, material_profile, config)
            trace = {}
        else:
            content, trace = run_memory_agent_pipeline(material, options, material_profile, config)
    except RuntimeError as exc:
        return local_fallback_response(
            material,
            options,
            material_profile,
            f"{exc}。已使用本地规则生成。",
        )

    subject_info = classify_subject_info(material, material_profile)
    return {
        "source": "deepseek",
        "material_type": material_profile["type"],
        "subject": subject_info["subject"],
        "subject_confidence": subject_info["confidence"],
        "subject_reason": subject_info["reason"],
        "content": content,
        "warning": "",
        "agent_mode": str(config.get("agent_mode", "pipeline")).lower(),
        "agent_trace": trace,
    }


def build_user_prompt(material, options, material_profile):
    return f"""请为下面学习材料生成一份可直接拿来背的记忆方案，并严格使用系统提示词规定的结构化 Markdown 格式。

内部参考，不要直接输出：
- 系统预识别：{material_profile["type"]}
- 候选策略：{"、".join(material_profile["methods"])}
- 学习者设置：{build_learning_context(options)}

学习材料：
{material}
"""


ELEMENT_SYMBOLS = {
    "H", "He", "Li", "Be", "B", "C", "N", "O", "F", "Ne",
    "Na", "Mg", "Al", "Si", "P", "S", "Cl", "Ar", "K", "Ca",
    "Sc", "Ti", "V", "Cr", "Mn", "Fe", "Co", "Ni", "Cu", "Zn",
    "Ga", "Ge", "As", "Se", "Br", "Kr", "Rb", "Sr", "Y", "Zr",
    "Nb", "Mo", "Tc", "Ru", "Rh", "Pd", "Ag", "Cd", "In", "Sn",
    "Sb", "Te", "I", "Xe", "Cs", "Ba", "La", "Ce", "Pr", "Nd",
    "Pm", "Sm", "Eu", "Gd", "Tb", "Dy", "Ho", "Er", "Tm", "Yb",
    "Lu", "Hf", "Ta", "W", "Re", "Os", "Ir", "Pt", "Au", "Hg",
    "Tl", "Pb", "Bi", "Po", "At", "Rn", "Fr", "Ra", "Ac", "Th",
    "Pa", "U", "Np", "Pu", "Am", "Cm", "Bk", "Cf", "Es", "Fm",
    "Md", "No", "Lr", "Rf", "Db", "Sg", "Bh", "Hs", "Mt", "Ds",
    "Rg", "Cn", "Nh", "Fl", "Mc", "Lv", "Ts", "Og",
}


ELEMENT_KEYWORDS = (
    "元素周期表", "周期表", "化学元素", "元素表", "原子序数", "元素符号", "前20",
    "前二十", "氢氦锂铍硼", "钠镁铝硅磷", "硫氯氩钾钙",
)


def looks_like_periodic_table(text):
    if any(keyword in text for keyword in ELEMENT_KEYWORDS):
        return True
    symbols = re.findall(r"\b[A-Z][a-z]?\b", text)
    symbol_hits = [symbol for symbol in symbols if symbol in ELEMENT_SYMBOLS]
    chinese_hits = re.findall(r"[氢氦锂铍硼碳氮氧氟氖钠镁铝硅磷硫氯氩钾钙铁铜锌银碘金汞铅]", text)
    return len(symbol_hits) >= 6 or len(chinese_hits) >= 8


def looks_like_code(text):
    code_patterns = [
        r"\b(SELECT|INSERT|UPDATE|DELETE|FROM|WHERE|JOIN|CREATE|TABLE)\b",
        r"\b(def|class|import|return|for|while|if|else|try|except)\b",
        r"\b(function|const|let|var|console\.log|=>)\b",
        r"[{};]\s*$",
    ]
    return any(re.search(pattern, text, re.I | re.M) for pattern in code_patterns)


def classify_material(text, options=None):
    options = options or {}
    subject = f"{options.get('subject', '')} {options.get('goal', '')}".lower()
    stripped = text.strip()
    latin_words = re.findall(r"\b[A-Za-z][A-Za-z'-]{1,}\b", stripped)
    chinese_chars = re.findall(r"[\u4e00-\u9fff]", stripped)
    numbers = re.findall(r"\d+(?:[.,:/-]\d+)*", stripped)
    lines = [line.strip() for line in stripped.splitlines() if line.strip()]
    word_like_lines = [line for line in lines if re.fullmatch(r"[A-Za-z][A-Za-z' -]*(?:[:：,，].*)?", line)]
    classical_markers = re.findall(r"[之乎者也矣焉哉乃遂曰吾予其]", stripped)
    sentence_count = len(re.findall(r"[。！？!?；;]", stripped))
    theory_markers = re.search(r"(理论|概念|定义|模型|机制|影响|关系|假设|变量|研究)", stripped + subject)

    if looks_like_periodic_table(stripped + subject):
        return {
            "type": "化学元素/周期表",
            "reason": "检测到元素周期表、元素名称或元素符号，需先判断记忆范围。",
            "methods": ["范围限定", "前20顺口溜", "4组分段", "符号核对", "族/周期拓展"],
        }

    if looks_like_code(stripped):
        return {
            "type": "代码/计算机材料",
            "reason": "检测到代码关键字或程序结构，适合按语法结构和执行流程记忆。",
            "methods": ["语法拆解", "执行流程", "关键字锚点", "示例复现"],
        }

    if (
        "英语" in subject
        or "单词" in subject
        or (len(latin_words) >= 2 and not chinese_chars and re.fullmatch(r"[A-Za-z][A-Za-z' ,\n-]+", stripped))
        or (latin_words and len(latin_words) >= max(4, len(chinese_chars) // 2) and len(word_like_lines) >= 2)
        or (len(latin_words) >= 4 and len(chinese_chars) <= len(latin_words) * 2)
    ):
        return {
            "type": "英语词汇/外语词汇",
            "reason": "检测到较多英文词或逐行词表，适合从构词规律入手。",
            "methods": ["词根词缀", "同根词族", "发音联想", "易混词对比", "例句回忆"],
        }

    numeric_length = len("".join(re.sub(r"\D", "", num) for num in numbers))
    if "数字" in subject or "日期" in subject or (len(numbers) >= 2 and numeric_length >= 10):
        return {
            "type": "数字/日期/编号",
            "reason": "检测到多组数字，首要风险是顺序和精确度记错。",
            "methods": ["数字分组", "形象钩子", "故事链", "校验回忆"],
        }

    if "古文" in subject or "文言" in subject or "课文" in subject or "背诵" in subject or (
        len(chinese_chars) >= 12 and len(classical_markers) >= 2 and sentence_count >= 1
    ) or (
        len(chinese_chars) >= 30 and len(classical_markers) / max(1, len(chinese_chars)) > 0.055
    ) or (
        len(chinese_chars) >= 180 and sentence_count >= 5 and not theory_markers
    ):
        return {
            "type": "古文/课文背诵",
            "reason": "检测到较密集的文言虚词或背诵型文本特征。",
            "methods": ["句意画面", "关键词锚点", "首字提示", "节奏朗读", "遮挡回忆"],
        }

    if len(lines) >= 5 or re.search(r"(步骤|流程|分类|包括|分为|第一|第二|第三|1[.、])", stripped):
        return {
            "type": "列表/流程/分类材料",
            "reason": "材料呈现为多点结构或流程分类，适合先建立顺序骨架。",
            "methods": ["组块化", "地点桩", "首字串联", "流程复述"],
        }

    if theory_markers:
        return {
            "type": "理论概念/论文笔记",
            "reason": "检测到概念、模型或关系型表达，适合做层级和对比。",
            "methods": ["层级结构", "因果链", "对比表", "例子锚点", "主动回忆"],
        }

    return {
        "type": "综合学习材料",
        "reason": "未检测到单一强类型，采用先拆块再分配策略的方式。",
        "methods": ["组块化", "关键词锚点", "联想画面", "自测复习"],
    }


SUBJECT_PATTERNS = {
    "英语": [
        r"英语|单词|词根|词缀|语法|vocabulary|grammar|phrase|sentence|word\b|english",
    ],
    "语文": [
        r"语文|古文|文言|课文|诗词|作文|阅读理解|背诵|作者|修辞|段落|论语|诗经|唐诗|宋词",
    ],
    "数学": [
        r"数学|函数|方程|几何|代数|概率|导数|积分|公式|定理|证明|数列|矩阵|三角|坐标",
    ],
    "物理": [
        r"物理|力学|电路|电压|电流|速度|加速度|牛顿|能量|动量|光学|磁场|电阻|功率",
    ],
    "化学": [
        r"化学|元素|周期表|方程式|原子|分子|离子|酸|碱|盐|氧化|还原|化合价|摩尔",
    ],
    "生物": [
        r"生物|细胞|基因|遗传|生态|光合作用|呼吸作用|蛋白质|dna|rna|酶|染色体",
    ],
    "历史": [
        r"历史|朝代|秦汉|唐宋|明清|战争|革命|条约|皇帝|改革|公元|世纪|事件|制度",
    ],
    "地理": [
        r"地理|气候|地形|河流|山脉|经纬|洋流|人口|城市|板块|地貌|降水|季风",
    ],
    "政治/道法": [
        r"政治|道德|法治|法律|宪法|权利|义务|国家制度|马克思|哲学|公民|政府",
    ],
    "计算机": [
        r"计算机|编程|算法|数据结构|python|java|javascript|代码|数据库|网络协议|变量|函数调用",
    ],
    "经济/管理": [
        r"经济|管理|创业|市场|组织|战略|企业|财务|会计|营销|供应链|商业模式|需求",
    ],
    "心理学": [
        r"心理|认知|情绪|人格|动机|记忆|实验|量表|行为|注意|学习理论",
    ],
}


def add_subject_score(scores, evidence, subject, points, reason):
    scores[subject] = scores.get(subject, 0) + points
    evidence.setdefault(subject, []).append(reason)


def classify_subject_info(text, material_profile=None):
    material_profile = material_profile or {}
    material_type = material_profile.get("type", "")
    compact = re.sub(r"\s+", "", text)
    lowered = text.lower()
    haystack = compact + " " + lowered
    latin_words = re.findall(r"\b[A-Za-z][A-Za-z'-]{1,}\b", text)
    chinese_chars = re.findall(r"[\u4e00-\u9fff]", text)
    classical_markers = re.findall(r"[之乎者也矣焉哉乃遂曰吾予其]", text)
    numbers = re.findall(r"\d+(?:[.,:/-]\d+)*", text)
    scores = {}
    evidence = {}

    type_subjects = {
        "英语词汇/外语词汇": ("英语", 8, "材料类型是英语/外语词汇"),
        "化学元素/周期表": ("化学", 10, "材料类型是元素周期表"),
        "古文/课文背诵": ("语文", 8, "材料类型是古文/课文背诵"),
        "代码/计算机材料": ("计算机", 9, "材料类型是代码/计算机材料"),
    }
    if material_type in type_subjects:
        subject, points, reason = type_subjects[material_type]
        add_subject_score(scores, evidence, subject, points, reason)

    if material_type == "数字/日期/编号":
        if re.search(r"(年份|朝代|历史|战争|革命|建国|公元|世纪|条约)", compact):
            add_subject_score(scores, evidence, "历史", 6, "数字与历史时间线词汇共现")
        elif re.search(r"(公式|函数|方程|几何|概率|统计)", compact):
            add_subject_score(scores, evidence, "数学", 6, "数字与数学任务词共现")
        else:
            add_subject_score(scores, evidence, "数学", 3, "材料主要是数字/编号")

    for subject, patterns in SUBJECT_PATTERNS.items():
        for pattern in patterns:
            matches = re.findall(pattern, haystack, re.I)
            if matches:
                add_subject_score(scores, evidence, subject, min(6, 2 * len(matches)), f"命中关键词：{pattern}")

    if looks_like_periodic_table(text):
        add_subject_score(scores, evidence, "化学", 8, "检测到元素名称/元素符号/周期表结构")
    if len(latin_words) >= 2 and len(chinese_chars) <= len(latin_words) * 2:
        add_subject_score(scores, evidence, "英语", 5, "英文词密度高")
    if len(chinese_chars) >= 8 and len(classical_markers) / max(1, len(chinese_chars)) > 0.08:
        add_subject_score(scores, evidence, "语文", 5, "文言虚词密度高")
    if re.search(r"[=≈≤≥+\-*/^√]|sin|cos|tan|log", text, re.I) and numbers:
        add_subject_score(scores, evidence, "数学", 4, "出现公式/运算符号")
    if looks_like_code(text):
        add_subject_score(scores, evidence, "计算机", 8, "出现代码/编程结构")
    if re.search(r"(?<![A-Za-z])(N|kg|m/s|m/s2|m/s²|V|A|Ω|J|W|Hz|Pa|mol|K)(?![A-Za-z])", text) and numbers:
        add_subject_score(scores, evidence, "物理", 7, "出现物理量或单位")

    if not scores:
        return {
            "subject": "综合",
            "confidence": 0.35,
            "reason": "未检测到稳定科目特征",
            "scores": {},
        }

    ranked = sorted(scores.items(), key=lambda item: item[1], reverse=True)
    best_subject, best_score = ranked[0]
    second_score = ranked[1][1] if len(ranked) > 1 else 0
    confidence = min(0.98, max(0.45, (best_score - second_score + 3) / (best_score + 4)))
    if best_score < 3:
        best_subject = "综合"
        confidence = 0.4
        reason = "科目特征较弱，暂归综合"
    else:
        reason = "；".join(evidence.get(best_subject, [])[:3])
    return {
        "subject": best_subject,
        "confidence": round(confidence, 2),
        "reason": reason,
        "scores": dict(ranked[:5]),
    }


def classify_subject(text, material_profile=None):
    return classify_subject_info(text, material_profile)["subject"]


def split_points(text, limit=12):
    cleaned = re.sub(r"\s+", " ", text).strip()
    if not cleaned:
        return []

    parts = re.split(r"[。！？!?；;\n]|(?:\d+[\.、])", text)
    points = []
    for part in parts:
        item = re.sub(r"\s+", " ", part).strip(" -，,：:")
        if item and len(item) >= 2:
            list_items = [piece.strip() for piece in re.split(r"\s*[、，,]\s*", item) if piece.strip()]
            if len(list_items) >= 2 and all(len(piece) <= 32 for piece in list_items):
                points.extend(list_items)
            else:
                points.append(item)

    if len(points) < 2:
        english_words = re.findall(r"[A-Za-z][A-Za-z'-]{1,}", cleaned)
        if len(english_words) >= 2 and len(" ".join(english_words)) >= len(cleaned) * 0.65:
            points = english_words

    if len(points) < 2:
        chunks = [cleaned[i : i + 45] for i in range(0, len(cleaned), 45)]
        points = chunks

    return points[:limit]


def build_local_strategy(material, options, material_profile=None):
    material_profile = material_profile or classify_material(material, options)
    material_type = material_profile["type"]

    if material_type == "英语词汇/外语词汇":
        return build_english_vocab_strategy(material, options, material_profile)
    if material_type == "数字/日期/编号":
        return build_number_strategy(material, options, material_profile)
    if material_type == "古文/课文背诵":
        return build_recitation_strategy(material, options, material_profile)

    points = split_points(material)
    subject = options.get("subject") or "这份材料"
    goal = options.get("goal") or "能快速复述核心内容"
    style = options.get("style") or "综合策略"

    if not points:
        return "请先输入学习材料。"

    numbered = "\n".join(f"{idx + 1}. {point}" for idx, point in enumerate(points))
    palace = "\n".join(
        f"{idx + 1}. 第 {idx + 1} 个位置放：{make_image(point)}"
        for idx, point in enumerate(points[:7])
    )
    questions = "\n".join(
        f"{idx + 1}. 闭眼说出第 {idx + 1} 点的关键词是什么？答：{short_answer(point)}"
        for idx, point in enumerate(points[:8])
    )

    story = " -> ".join(short_answer(point) for point in points[:8])
    contrast = build_confusion_notes(points)

    return f"""## 材料识别与策略选择
识别结果：{material_profile["type"]}。
识别理由：{material_profile["reason"]}
优先策略：{"、".join(material_profile["methods"])}。

## 一句话抓核心
这份材料的目标是：围绕“{subject}”，用“{style}”把关键点压缩成可回忆的图像链，最终做到“{goal}”。

## 记忆结构
先把材料拆成这些组块：
{numbered}

## 专属记忆方法
先用组块化建立骨架，再按材料特点选择地点桩、对比记忆或关键词锚点。不要一开始就背全文，先背“结构顺序”和“每点触发词”。

## 联想或锚点设计
把每个关键点都变成一个夸张画面：
{chr(10).join(f"- {short_answer(point)}：{make_image(point)}" for point in points[:8])}

## 故事链或地点桩
故事链：{story}

地点桩建议：用“家门口 -> 客厅 -> 书桌 -> 厨房 -> 卧室 -> 窗边 -> 电梯”这条熟悉路线。
{palace}

## 容易混淆点
{contrast}

## 3分钟速记步骤
1. 第 1 分钟：只读“记忆结构”，圈出每点 1 个关键词。
2. 第 2 分钟：把关键词改成夸张画面，并按故事链连起来。
3. 第 3 分钟：遮住原文，只看地点桩，按顺序复述。

## 自测题
{questions}

## 复习安排
今天：学习后 5 分钟、30 分钟各回忆一次。
明天：不看原文，先写出关键词链，再补细节。
第 3 天：做一次随机顺序自测，专门检查混淆点。
第 7 天：用 2 分钟完整复述，忘掉的点重新做更夸张的图像。
"""


COMMON_ROOTS = {
    "act": "做、行动",
    "bio": "生命",
    "cede": "走、让步",
    "ceed": "走、前进",
    "cept": "拿、取、接受",
    "cred": "相信",
    "dict": "说",
    "duc": "引导",
    "duct": "引导",
    "fac": "做",
    "fact": "做",
    "fer": "带来、携带",
    "form": "形状",
    "ject": "投、扔",
    "log": "说、学科",
    "mit": "送出",
    "miss": "送出",
    "port": "携带",
    "press": "压",
    "rupt": "破裂",
    "scrib": "写",
    "script": "写",
    "spect": "看",
    "struct": "建造",
    "tract": "拉",
    "vid": "看",
    "vis": "看",
}


PREFIXES = {
    "anti": "反对、抵抗",
    "auto": "自己",
    "bi": "二、双",
    "co": "共同",
    "com": "共同、加强",
    "con": "共同、加强",
    "de": "向下、去掉、相反",
    "dis": "分开、否定",
    "ex": "向外、前任",
    "in": "进入、否定",
    "im": "进入、否定",
    "inter": "在……之间",
    "mis": "错误",
    "pre": "在前、预先",
    "pro": "向前、支持",
    "re": "再次、回",
    "sub": "在下",
    "super": "上方、超越",
    "trans": "穿过、转变",
    "un": "不、相反",
}


SUFFIXES = {
    "able": "能够……的",
    "al": "……的；名词后缀",
    "ance": "状态、性质",
    "ence": "状态、性质",
    "er": "人或物",
    "or": "人或物",
    "ful": "充满……的",
    "ify": "使……化",
    "ion": "动作或结果",
    "ity": "性质、状态",
    "ive": "有……倾向的",
    "less": "没有……的",
    "logy": "学科",
    "ment": "行为或结果",
    "ness": "性质、状态",
    "ous": "多……的",
    "tion": "动作或结果",
}


def extract_english_words(text):
    words = re.findall(r"\b[A-Za-z][A-Za-z'-]{1,}\b", text)
    seen = set()
    result = []
    for word in words:
        normalized = word.strip("-'").lower()
        if normalized and normalized not in seen:
            seen.add(normalized)
            result.append(normalized)
    return result[:30]


def analyze_word_parts(word):
    prefix = next((item for item in sorted(PREFIXES, key=len, reverse=True) if word.startswith(item) and len(word) > len(item) + 2), "")
    suffix = next((item for item in sorted(SUFFIXES, key=len, reverse=True) if word.endswith(item) and len(word) > len(item) + 2), "")
    middle = word[len(prefix) :] if prefix else word
    middle = middle[: -len(suffix)] if suffix else middle
    root = next((item for item in sorted(COMMON_ROOTS, key=len, reverse=True) if item in middle), "")
    return prefix, root, suffix


def word_family(root, words):
    if not root:
        return "未识别到可靠常见词根；这里只做形态联想，不当作严格词源。"
    siblings = [word for word in words if root in word]
    examples = {
        "spect": ["inspect", "respect", "prospect", "spectator"],
        "port": ["import", "export", "transport", "portable"],
        "dict": ["predict", "dictate", "dictionary", "contradict"],
        "ject": ["project", "reject", "inject", "eject"],
        "struct": ["construct", "destruct", "instruction", "structure"],
        "cred": ["credit", "credible", "incredible", "credibility"],
        "vis": ["visible", "vision", "revise", "supervise"],
        "vid": ["video", "evidence", "provide", "view"],
    }.get(root, [])
    merged = []
    for item in siblings + examples:
        if item not in merged:
            merged.append(item)
    return "、".join(merged[:8]) if merged else f"可围绕词根 {root} 自建同根词卡片。"


ROOT_TOPICS = {
    "act": "行动/行为",
    "bio": "生命/生物",
    "cede": "移动/让步",
    "ceed": "移动/进展",
    "cept": "接受/获取",
    "cred": "相信/信用",
    "dict": "语言/表达",
    "duc": "引导/教育",
    "duct": "引导/传导",
    "fac": "制作/行为",
    "fact": "事实/制作",
    "fer": "携带/转移",
    "form": "形状/形式",
    "ject": "投射/抛出",
    "log": "语言/学科",
    "mit": "发送/任务",
    "miss": "发送/任务",
    "port": "运输/携带",
    "press": "压力/压迫",
    "rupt": "破裂/中断",
    "scrib": "书写/记录",
    "script": "书写/文本",
    "spect": "视觉/观察",
    "struct": "结构/建造",
    "tract": "拉动/吸引",
    "vid": "视觉/证据",
    "vis": "视觉/看见",
}


TOPIC_WORDS = {
    "行动/行为": ["action", "active", "activity", "react", "interact", "actor"],
    "生命/生物": ["biology", "biography", "biologist", "biotech", "biodiversity"],
    "移动/让步": ["recede", "concede", "precede", "proceed", "exceed"],
    "移动/进展": ["proceed", "succeed", "exceed", "process", "progress"],
    "接受/获取": ["accept", "concept", "receive", "perceive", "reception"],
    "相信/信用": ["credit", "credible", "incredible", "belief", "trust"],
    "语言/表达": ["dictate", "predict", "dictionary", "describe", "express"],
    "引导/教育": ["educate", "conduct", "introduce", "deduce", "guide"],
    "引导/传导": ["conduct", "product", "reduce", "introduce", "deduct"],
    "制作/行为": ["factory", "factor", "effect", "affect", "manufacture"],
    "事实/制作": ["fact", "factor", "factory", "effect", "artifact"],
    "携带/转移": ["transfer", "refer", "prefer", "offer", "differ"],
    "形状/形式": ["form", "format", "formula", "transform", "inform"],
    "投射/抛出": ["project", "reject", "inject", "eject", "object"],
    "语言/学科": ["logic", "dialogue", "biology", "psychology", "technology"],
    "发送/任务": ["submit", "transmit", "mission", "permit", "commit"],
    "运输/携带": ["import", "export", "transport", "portable", "support"],
    "压力/压迫": ["pressure", "express", "impress", "compress", "depression"],
    "破裂/中断": ["break", "interrupt", "erupt", "rupture", "corrupt"],
    "书写/记录": ["describe", "prescribe", "script", "inscription", "transcript"],
    "书写/文本": ["script", "description", "manuscript", "transcript", "subscribe"],
    "视觉/观察": ["see", "look", "view", "observe", "inspect", "respect"],
    "视觉/证据": ["video", "evidence", "visible", "vision", "review"],
    "视觉/看见": ["visible", "vision", "visual", "revise", "supervise"],
    "结构/建造": ["structure", "construct", "instruct", "destroy", "architecture"],
    "拉动/吸引": ["attract", "contract", "extract", "tractor", "traction"],
}


STAGE_WORDS = {
    "基础/初中": ["see", "look", "make", "move", "write", "trust", "build", "carry"],
    "高中/四级基础": ["active", "project", "support", "visible", "describe", "predict", "respect"],
    "四级/六级": ["construct", "transport", "credible", "instruct", "inspect", "portable", "mission"],
    "学术/考研": ["structure", "transmission", "credibility", "perspective", "methodology", "biodiversity"],
}


def infer_word_topic(word, root):
    if root and root in ROOT_TOPICS:
        return ROOT_TOPICS[root]
    if word.endswith("logy"):
        return "语言/学科"
    if word.endswith(("tion", "ment", "ity")):
        return "抽象概念/学术表达"
    return "通用词汇"


def estimate_word_stage(word, prefix, root, suffix):
    if len(word) <= 5 and not prefix and not suffix:
        return "基础/初中"
    if suffix in {"tion", "ity", "ology"} or len(word) >= 11:
        return "学术/考研"
    if suffix in {"ence", "ance", "ment", "ive", "ous"} or (prefix and root):
        return "四级/六级"
    if root or len(word) >= 7:
        return "高中/四级基础"
    return "基础/初中"


def related_topic_words(topic, source_words):
    bank = TOPIC_WORDS.get(topic, [])
    picked = [word for word in bank if word not in source_words]
    if not picked and topic == "抽象概念/学术表达":
        picked = ["concept", "process", "function", "structure", "factor"]
    if not picked:
        picked = ["meaning", "example", "context", "usage"]
    return "、".join(picked[:6])


def stage_related_words(stage, source_words):
    bank = STAGE_WORDS.get(stage, STAGE_WORDS["高中/四级基础"])
    picked = [word for word in bank if word not in source_words]
    return "、".join(picked[:6])


def build_vocab_expansions(words):
    topic_lines = []
    stage_lines = []
    seen_topics = set()
    seen_stages = set()
    for word in words[:10]:
        prefix, root, suffix = analyze_word_parts(word)
        topic = infer_word_topic(word, root)
        stage = estimate_word_stage(word, prefix, root, suffix)
        if topic not in seen_topics:
            seen_topics.add(topic)
            topic_lines.append(f"- **{topic}**：{related_topic_words(topic, words)}")
        if stage not in seen_stages:
            seen_stages.add(stage)
            stage_lines.append(f"- **{stage}**：{stage_related_words(stage, words)}")

    return (
        "\n".join(topic_lines) or "- 暂未识别到稳定主题；可按使用场景自行归类。",
        "\n".join(stage_lines) or "- 暂未估计出难度层级；可按课本或词表来源补充。",
    )


def build_english_vocab_strategy(material, options, material_profile):
    words = extract_english_words(material)
    if not words:
        return "请先输入英语单词或词组。"

    rows = []
    anchors = []
    families = []
    for word in words[:12]:
        prefix, root, suffix = analyze_word_parts(word)
        parts = []
        if prefix:
            parts.append(f"前缀 {prefix}={PREFIXES[prefix]}")
        if root:
            parts.append(f"词根 {root}={COMMON_ROOTS[root]}")
        if suffix:
            parts.append(f"后缀 {suffix}={SUFFIXES[suffix]}")
        if not parts:
            parts.append("未识别到可靠常见词根词缀，先用发音/形态联想")
        rows.append(f"- **{word}**：{'；'.join(parts)}")
        root_label = root or word[:3]
        anchors.append(f"- {word}：把“{root_label}”做成一个固定画面，再把前缀当方向、后缀当词性标签。")
        if root:
            families.append(f"- {root}（{COMMON_ROOTS[root]}）：{word_family(root, words)}")

    families_text = "\n".join(dict.fromkeys(families)) if families else "- 暂未识别出稳定同根词族；建议让 DeepSeek 进一步补充严格词源。"
    questions = "\n".join(f"{idx + 1}. {word} 的前缀/词根/后缀分别是什么？答：{'; '.join(analyze_word_parts(word)) or '形态联想'}" for idx, word in enumerate(words[:8]))

    return f"""## 材料识别与策略选择
识别结果：{material_profile["type"]}。
识别理由：{material_profile["reason"]}
优先策略：词根词缀 + 同根词族 + 发音联想 + 易混词对比。英语单词不应该一律编故事，词缀本身有规律，词根才适合做稳定联想。

## 一句话抓核心
先记“构词规律”，再记单词意思；一个词根对应一个核心画面，前缀改变方向，后缀改变词性或抽象程度。

## 记忆结构
{chr(10).join(rows)}

## 专属记忆方法
1. 先把每个词拆成“前缀-词根-后缀”。
2. 词根做成固定画面，例如 spect=看，就固定成“拿望远镜看”。
3. 前缀只记规则，例如 re=再次，pre=提前，sub=在下，不要每次重新编。
4. 后缀用于判断词性，例如 -tion 多为名词，-ive 多为形容词。

## 联想或锚点设计
{chr(10).join(anchors)}

同根词族：
{families_text}

## 容易混淆点
- 同一词根下，优先比较前缀差异：pre- 是提前，re- 是再次，de- 常表示去掉或向下。
- 同一前缀下，优先比较词根差异：不要只凭开头记单词。
- 如果某个拆分不确定，把它标记为“形态联想”，不要当作严格词源。

## 3分钟速记步骤
1. 第 1 分钟：逐词划出可能的前缀、词根、后缀。
2. 第 2 分钟：给每个词根绑定一个固定画面。
3. 第 3 分钟：遮住中文，只看英文说出“构词逻辑 -> 词义”。

## 自测题
{questions}

## 复习安排
今天：先测词根词缀，再测词义。
明天：把同根词放在一起默写，专门比较前缀差别。
第 3 天：用每个词造一个短句。
第 7 天：随机抽词，说出拆分、词义、一个同根词。
"""


def build_number_strategy(material, options, material_profile):
    nums = re.findall(r"\d+(?:[.,:/-]\d+)*", material)
    grouped = []
    for num in nums[:16]:
        clean = re.sub(r"\D", "", num)
        chunks = "-".join(clean[i : i + 3] for i in range(0, len(clean), 3))
        grouped.append(f"- {num}：先分组为 {chunks or num}，再给每组绑定一个画面。")
    if not grouped:
        grouped.append("- 未检测到明确数字，请输入需要记忆的数字、日期或编号。")

    return f"""## 材料识别与策略选择
识别结果：{material_profile["type"]}。
识别理由：{material_profile["reason"]}
优先策略：数字分组 + 形象钩子 + 故事链 + 校验回忆。数字材料的第一目标是准确，不是故事好听。

## 一句话抓核心
把长数字切成小段，每段变成画面，再用故事固定顺序，最后用校验回忆防止串位。

## 记忆结构
{chr(10).join(grouped)}

## 专属记忆方法
1. 2-3 位一组，过长数字不要整串硬背。
2. 每组配一个固定画面，例如 12=钟表，30=三十分钟，520=我爱你这类熟悉钩子。
3. 多组数字用故事链串起来，但复述时必须回到原数字校验。

## 联想或锚点设计
- 先写出所有数字组。
- 每组旁边画一个很简单的图像词。
- 把图像按原顺序连成一句荒诞故事。

## 容易混淆点
- 日期和普通编号分开记，日期优先绑定历史/个人时间线。
- 小数点、斜杠、冒号不能省略，要把它们当作“门槛”“路口”“时钟冒号”这类符号画面。

## 3分钟速记步骤
1. 第 1 分钟：完成数字分组。
2. 第 2 分钟：给每组写一个画面词。
3. 第 3 分钟：遮住原文，按故事复述，再逐位核对。

## 自测题
1. 每个数字被分成了哪几组？答：按 2-3 位复述。
2. 哪些符号不能漏？答：小数点、斜杠、冒号、连字符。
3. 能否倒背关键数字？答：倒背能检查是否只是顺口溜。

## 复习安排
今天：5 分钟后正背一次，30 分钟后倒背一次。
明天：只看画面词还原数字。
第 3 天：随机抽一组，说出前一组和后一组。
"""


def build_recitation_strategy(material, options, material_profile):
    sentences = split_points(material, limit=16)
    anchors = []
    initials = []
    for sentence in sentences[:10]:
        compact = re.sub(r"\s+", "", sentence)
        initials.append(compact[:1])
        anchors.append(f"- {short_answer(sentence)}：先说白话意思，再抓 1 个画面词和 1 个首字提示“{compact[:1]}”。")

    return f"""## 材料识别与策略选择
识别结果：{material_profile["type"]}。
识别理由：{material_profile["reason"]}
优先策略：句意画面 + 关键词锚点 + 首字提示 + 节奏朗读 + 遮挡回忆。背诵材料不能只总结，要能逐句还原。

## 一句话抓核心
先理解每句在说什么，再用首字和关键词搭桥，最后通过遮挡回忆把原句拉回来。

## 记忆结构
{chr(10).join(f"{idx + 1}. {sentence}" for idx, sentence in enumerate(sentences[:10]))}

## 专属记忆方法
1. 每句先翻成自己的白话意思。
2. 每句选一个关键词做画面锚点。
3. 把每句首字连成提示串：{" ".join(initials)}
4. 用“看首字 -> 说关键词 -> 还原原句”的顺序练。

## 联想或锚点设计
{chr(10).join(anchors)}

## 容易混淆点
- 相邻句如果意思接近，先说它们的功能差别：起因、动作、转折、结果。
- 虚词不要单独死背，要跟前后句节奏一起读。

## 3分钟速记步骤
1. 第 1 分钟：逐句写首字。
2. 第 2 分钟：给每句补一个关键词画面。
3. 第 3 分钟：遮住原文，只看首字串复述。

## 自测题
1. 每句的首字提示是什么？答：{" ".join(initials)}
2. 每句的关键词画面是什么？答：按锚点逐句说。
3. 哪一句最容易漏？答：遮挡回忆时卡住的那一句。

## 复习安排
今天：朗读 3 遍，遮挡回忆 2 遍。
明天：只看首字串背诵。
第 3 天：从中间任一句开始背，检查是否过度依赖开头。
第 7 天：录音背诵，对照原文修正漏字。
"""


def short_answer(text):
    text = re.sub(r"\s+", "", text)
    return text[:18] + ("..." if len(text) > 18 else "")


def make_image(text):
    key = short_answer(text)
    return f"想象一个巨大的发光标签写着“{key}”，它突然跳到你面前，并用夸张动作提醒你这一点。"


def build_confusion_notes(points):
    if len(points) < 2:
        return "材料点较少，重点检查定义、例子和适用条件是否能分开说清。"

    notes = []
    for idx in range(min(len(points) - 1, 4)):
        left = short_answer(points[idx])
        right = short_answer(points[idx + 1])
        notes.append(f"- 区分“{left}”和“{right}”：给它们设计不同颜色或不同动作，回忆时先说差别再说内容。")
    return "\n".join(notes)


def sanitize_history_title(title):
    cleaned = re.sub(r"[\r\n\t]+", " ", str(title or "")).strip()
    cleaned = re.sub(r"^(标题|历史标题|记录标题)\s*[:：]\s*", "", cleaned, flags=re.I).strip()
    cleaned = cleaned.strip(" #*`\"'“”‘’《》[]【】()（）")
    cleaned = re.sub(r"\s+", " ", cleaned)
    cleaned = re.sub(r"[。；;，,、：:]+$", "", cleaned).strip()
    banned = {"学习材料", "记忆方案", "知识点", "材料记忆", "复习材料"}
    if not cleaned or cleaned in banned:
        return ""
    if len(cleaned) > 18:
        cleaned = cleaned[:18].rstrip() + "..."
    return cleaned


def make_title(material, result=None, options=None):
    result = result or {}
    material_type = str(result.get("material_type", ""))
    text = re.sub(r"\s+", " ", str(material or "")).strip()
    if not text:
        return "未命名材料"

    profile = {"type": material_type} if material_type else classify_material(material, {})
    material_type = profile.get("type", material_type)

    if material_type == "化学元素/周期表":
        scope = infer_periodic_scope(material, options or {})
        if scope == "full":
            return "元素周期表分层"
        if scope == "first36":
            return "前36元素口诀"
        return "前20元素口诀"

    if material_type == "英语词汇/外语词汇":
        words = extract_english_words(material)
        if len(words) == 1:
            return sanitize_history_title(f"{words[0]}词根记忆") or "英语词根记忆"
        if words:
            root = analyze_word_parts(words[0])[1]
            return sanitize_history_title(f"{root}词族记忆" if root else "英语词群记忆") or "英语词群记忆"

    if material_type == "古文/课文背诵":
        first_line = next((line.strip() for line in str(material).splitlines() if line.strip()), "")
        known_titles = ["出师表", "岳阳楼记", "醉翁亭记", "桃花源记", "小石潭记", "陋室铭", "爱莲说", "论语"]
        for title in known_titles:
            if title in first_line or title in text:
                return title
        first_phrase = re.split(r"[。！？!?；;，,、\s]", first_line)[0]
        return sanitize_history_title(f"{first_phrase}背诵") or "课文逐句背诵"

    if re.search(r"(人体)?八大系统|人体.*系统", text):
        return "人体八大系统"

    points = split_points(material, limit=4)
    generic_point = re.compile(r"^(小学|初中|高中|初一|初二|初三|高一|高二|高三|.*学的|.*要背的)$")
    short_points = [
        short_answer(point).strip("，,。；;：:")
        for point in points
        if short_answer(point) and not generic_point.match(short_answer(point).strip())
    ]
    if len(short_points) >= 2:
        if material_type in {"理论概念/论文笔记", "综合学习材料"}:
            title = f"{short_points[0][:8]}关系链"
        else:
            title = f"{short_points[0][:8]}等{len(short_points)}项"
        return sanitize_history_title(title) or "要点关系记忆"
    if short_points:
        return sanitize_history_title(f"{short_points[0]}记忆") or "知识记忆"

    first_line = next((line.strip() for line in str(material).splitlines() if line.strip()), text)
    return sanitize_history_title(first_line) or "知识记忆"


def generate_history_title(material, result, options=None):
    fallback = make_title(material, result, options)
    if result.get("source") != "deepseek":
        return fallback

    try:
        config = load_config()
    except Exception:
        return fallback

    if not str(config.get("api_key", "")).strip():
        return fallback

    material_excerpt = str(material or "").strip()
    if len(material_excerpt) > 1200:
        material_excerpt = material_excerpt[:1200] + "\n..."
    content_excerpt = str(result.get("content", "")).strip()
    if len(content_excerpt) > 600:
        content_excerpt = content_excerpt[:600] + "\n..."

    try:
        raw_title = invoke_chat_model(
            config,
            [
                {"role": "system", "content": TITLE_PROMPT},
                {
                    "role": "user",
                    "content": f"""材料类型：{result.get("material_type", "")}
学科：{result.get("subject", "")}
学习者设置：{build_learning_context(options or {})}

原始材料：
{material_excerpt}

已生成方案摘要：
{content_excerpt}
""",
                },
            ],
            max_tokens=40,
            temperature=0.1,
        )
    except Exception:
        return fallback

    return sanitize_history_title(raw_title) or fallback


def parse_iso_datetime(value):
    if not value:
        return None
    try:
        return datetime.fromisoformat(str(value))
    except ValueError:
        return None


def review_label(stage):
    if stage >= len(REVIEW_INTERVALS):
        return "长期保持"
    return REVIEW_INTERVALS[stage][0]


def next_review_time(base_time, stage):
    if stage >= len(REVIEW_INTERVALS):
        return None
    return base_time + REVIEW_INTERVALS[stage][1]


def ensure_review_fields(item):
    created = parse_iso_datetime(item.get("created_at")) or datetime.now()
    stage = int(item.get("review_stage", 0) or 0)
    if stage < 0:
        stage = 0
    item["review_stage"] = stage
    item.setdefault("review_count", 0)
    item.setdefault("last_reviewed_at", "")
    if stage >= len(REVIEW_INTERVALS):
        item["next_review_at"] = ""
        item["next_review_label"] = "已完成主要复习"
        item["review_due"] = False
        return item
    if not item.get("next_review_at"):
        item["next_review_at"] = next_review_time(created, stage).isoformat(timespec="seconds")
    due_time = parse_iso_datetime(item.get("next_review_at"))
    item["next_review_label"] = review_label(stage)
    item["review_due"] = bool(due_time and due_time <= datetime.now())
    return item


def read_history():
    if not HISTORY_PATH.exists():
        return []
    try:
        with HISTORY_PATH.open("r", encoding="utf-8") as f:
            data = json.load(f)
    except (json.JSONDecodeError, OSError):
        return []
    if not isinstance(data, list):
        return []
    normalized = []
    for item in data[:HISTORY_LIMIT]:
        if not isinstance(item, dict):
            continue
        material = str(item.get("material", ""))
        material_type = item.get("material_type", "综合学习材料")
        if not item.get("subject"):
            subject_info = classify_subject_info(material, {"type": material_type})
            item["subject"] = subject_info["subject"]
            item["subject_confidence"] = subject_info["confidence"]
            item["subject_reason"] = subject_info["reason"]
        else:
            item.setdefault("subject_confidence", "")
            item.setdefault("subject_reason", "")
        ensure_review_fields(item)
        normalized.append(item)
    return normalized


def write_history(items):
    HISTORY_PATH.write_text(
        json.dumps(items[:HISTORY_LIMIT], ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def save_history(material, result, options=None):
    now = datetime.now().isoformat(timespec="seconds")
    first_review_at = (datetime.now() + REVIEW_INTERVALS[0][1]).isoformat(timespec="seconds")
    subject_info = classify_subject_info(material, {"type": result.get("material_type", "")})
    item = {
        "id": re.sub(r"[^0-9]", "", now) + "-" + str(abs(hash(material)))[:8],
        "created_at": now,
        "title": generate_history_title(material, result, options),
        "subject": result.get("subject") or subject_info["subject"],
        "subject_confidence": result.get("subject_confidence", subject_info["confidence"]),
        "subject_reason": result.get("subject_reason", subject_info["reason"]),
        "material_type": result.get("material_type", "综合学习材料"),
        "source": result.get("source", ""),
        "material": material,
        "content": result.get("content", ""),
        "review_stage": 0,
        "review_count": 0,
        "last_reviewed_at": "",
        "next_review_at": first_review_at,
        "next_review_label": REVIEW_INTERVALS[0][0],
        "review_due": False,
    }
    items = [old for old in read_history() if old.get("material") != material]
    items.insert(0, item)
    write_history(items)
    return item


def mark_history_reviewed(item_id):
    items = read_history()
    now = datetime.now()
    updated_item = None
    for item in items:
        if item.get("id") != item_id:
            continue
        stage = int(item.get("review_stage", 0) or 0)
        next_stage = min(stage + 1, len(REVIEW_INTERVALS))
        item["review_stage"] = next_stage
        item["review_count"] = int(item.get("review_count", 0) or 0) + 1
        item["last_reviewed_at"] = now.isoformat(timespec="seconds")
        if next_stage >= len(REVIEW_INTERVALS):
            item["next_review_at"] = ""
            item["next_review_label"] = "已完成主要复习"
            item["review_due"] = False
        else:
            item["next_review_at"] = next_review_time(now, next_stage).isoformat(timespec="seconds")
            item["next_review_label"] = review_label(next_stage)
            item["review_due"] = False
        updated_item = item
        break
    if not updated_item:
        return None
    write_history(items)
    return updated_item


def delete_history_items(item_ids):
    ids = {str(item_id) for item_id in item_ids if str(item_id).strip()}
    if not ids:
        return 0, read_history()
    items = read_history()
    remaining = [item for item in items if str(item.get("id", "")) not in ids]
    deleted_count = len(items) - len(remaining)
    write_history(remaining)
    return deleted_count, remaining


GRADE_ORDER = {
    "primary_1": 1,
    "primary_2": 2,
    "primary_3": 3,
    "primary_4": 4,
    "primary_5": 5,
    "primary_6": 6,
    "junior_1": 7,
    "junior_2": 8,
    "junior_3": 9,
    "senior_1": 10,
    "senior_2": 11,
    "senior_3": 12,
    "general": 99,
}


def knowledge_grade_rank(item):
    grade = str(item.get("grade", "")).strip()
    if grade in GRADE_ORDER:
        return GRADE_ORDER[grade]
    suffix_match = re.match(r"^(primary|junior|senior)_(\d+)[a-z0-9_]*$", grade)
    if suffix_match:
        base = f"{suffix_match.group(1)}_{suffix_match.group(2)}"
        if base in GRADE_ORDER:
            return GRADE_ORDER[base]
    label = str(item.get("grade_label", "")).strip()
    for key, rank in GRADE_ORDER.items():
        if key == "general":
            continue
        if grade_label_from_options({"grade": key}) == label:
            return rank
    if "小学" in label:
        return 1
    if "初" in label:
        return 7
    if "高" in label:
        return 10
    return GRADE_ORDER["general"]


def as_text_list(value):
    if isinstance(value, list):
        return [str(item).strip() for item in value if str(item).strip()]
    if isinstance(value, str):
        return [item.strip() for item in re.split(r"[>/｜|,，;；]", value) if item.strip()]
    return []


def normalize_knowledge_item(raw, index):
    if not isinstance(raw, dict):
        return None
    grade = str(raw.get("grade", "")).strip() or "general"
    grade_label = str(raw.get("grade_label", "")).strip() or grade_label_from_options({"grade": grade}) or "通用"
    subject = str(raw.get("subject", "")).strip() or "综合"
    theme_path = as_text_list(raw.get("theme_path")) or ["综合知识"]
    title = str(raw.get("title", "")).strip() or f"{subject}知识点{index + 1}"
    content = str(raw.get("content", "")).strip()
    if not content:
        content = title
    item_id = str(raw.get("id", "")).strip() or re.sub(r"[^a-zA-Z0-9_-]+", "-", f"{grade}-{subject}-{index + 1}").strip("-")
    return {
        "id": item_id,
        "grade": grade,
        "grade_label": grade_label,
        "subject": subject,
        "theme_path": theme_path,
        "title": title,
        "summary": str(raw.get("summary", "")).strip(),
        "content": content,
        "keywords": as_text_list(raw.get("keywords")),
        "related": as_text_list(raw.get("related")),
    }


def read_knowledge_index_items():
    if not KNOWLEDGE_INDEX_PATH.exists():
        return []
    try:
        with KNOWLEDGE_INDEX_PATH.open("r", encoding="utf-8") as f:
            data = json.load(f)
    except (json.JSONDecodeError, OSError):
        return []
    raw_items = data.get("items", data) if isinstance(data, dict) else data
    if not isinstance(raw_items, list):
        return []
    items = []
    seen = set()
    for index, raw in enumerate(raw_items):
        item = normalize_knowledge_item(raw, index)
        if not item:
            continue
        base_id = item["id"]
        suffix = 2
        while item["id"] in seen:
            item["id"] = f"{base_id}-{suffix}"
            suffix += 1
        seen.add(item["id"])
        items.append(item)
    return sorted(items, key=lambda item: (knowledge_grade_rank(item), item["subject"], " / ".join(item["theme_path"]), item["title"]))


def build_knowledge_tree(items):
    grade_map = {}
    for item in items:
        grade_key = item["grade"] or item["grade_label"]
        grade_entry = grade_map.setdefault(
            grade_key,
            {
                "key": grade_key,
                "label": item["grade_label"],
                "rank": knowledge_grade_rank(item),
                "subjects": {},
            },
        )
        subject_entry = grade_entry["subjects"].setdefault(item["subject"], {})
        theme_key = " / ".join(item["theme_path"])
        subject_entry.setdefault(theme_key, {"path": item["theme_path"], "label": theme_key, "items": []})
        subject_entry[theme_key]["items"].append(item)

    tree = []
    for grade_entry in sorted(grade_map.values(), key=lambda entry: (entry["rank"], entry["label"])):
        subjects = []
        for subject, themes in sorted(grade_entry["subjects"].items(), key=lambda pair: pair[0]):
            subjects.append(
                {
                    "label": subject,
                    "themes": sorted(themes.values(), key=lambda theme: theme["label"]),
                }
            )
        tree.append(
            {
                "key": grade_entry["key"],
                "label": grade_entry["label"],
                "subjects": subjects,
            }
        )
    return tree


def build_knowledge_graph(items):
    nodes = {}
    edges = []

    def add_node(node_id, label, node_type, **extra):
        nodes.setdefault(node_id, {"id": node_id, "label": label, "type": node_type, **extra})

    def add_edge(source, target, relation):
        if source != target:
            edges.append({"source": source, "target": target, "relation": relation})

    item_ids = {item["id"] for item in items}
    for item in items:
        grade_id = f"grade:{item['grade']}"
        subject_id = f"subject:{item['grade']}:{item['subject']}"
        theme_id = f"theme:{item['grade']}:{item['subject']}:{' / '.join(item['theme_path'])}"
        item_id = f"item:{item['id']}"
        add_node(grade_id, item["grade_label"], "grade", grade=item["grade"])
        add_node(subject_id, item["subject"], "subject", grade=item["grade"])
        add_node(theme_id, " / ".join(item["theme_path"]), "theme", grade=item["grade"], subject=item["subject"])
        add_node(item_id, item["title"], "item", item_ref=item["id"], grade=item["grade"], subject=item["subject"])
        add_edge(grade_id, subject_id, "包含学科")
        add_edge(subject_id, theme_id, "包含主题")
        add_edge(theme_id, item_id, "包含知识点")
        for related in item["related"]:
            if related in item_ids:
                add_edge(item_id, f"item:{related}", "关联")

    return {"nodes": list(nodes.values()), "edges": edges}


def read_knowledge_index_payload():
    items = read_knowledge_index_items()
    return {
        "source": str(KNOWLEDGE_INDEX_PATH),
        "count": len(items),
        "items": items,
        "tree": build_knowledge_tree(items),
        "graph": build_knowledge_graph(items),
    }


def concise_review_line():
    return "复习：5分钟后遮住原文回忆一次；明天只看提示复述；第7天随机抽查。"


def build_association_story(points, limit=7, keep_full=False):
    keys = []
    for point in points[:limit]:
        normalized = re.sub(r"\s+", " ", str(point)).strip()
        key = normalized if keep_full else short_answer(normalized)
        if key and key not in keys:
            keys.append(key)

    if not keys:
        return "先把材料拆成关键词，再按原顺序放进同一个场景。"
    if len(keys) == 1:
        return f"把“{keys[0]}”想成一张醒目的提示牌，先看牌面，再说出它对应的完整内容。"

    places = ["门口", "客厅", "书桌", "窗边", "电梯", "操场", "黑板"]
    actions = ["递出", "推开", "点亮", "拉住", "盖上", "翻开", "指向"]
    pieces = [f"你先站在{places[0]}，看见“{keys[0]}”写在一张很大的提示牌上"]
    for idx, key in enumerate(keys[1:], 1):
        prev = keys[idx - 1]
        place = places[idx % len(places)]
        action = actions[(idx - 1) % len(actions)]
        pieces.append(f"“{prev}”立刻{action}通往{place}的门，门后出现“{key}”")
    pieces.append("你沿着这条路线从头走到尾，每看到一个词就说出对应内容")
    return "；".join(pieces) + "。"


def build_story_route(points, limit=7, keep_full=False):
    keys = []
    for point in points[:limit]:
        normalized = re.sub(r"\s+", " ", str(point)).strip()
        key = normalized if keep_full else short_answer(normalized)
        if key:
            keys.append(key)
    return " -> ".join(keys)


def demote_markdown_headings(markdown):
    def replace(match):
        level = min(6, len(match.group(1)) + 1)
        return "#" * level + " " + match.group(2)

    return re.sub(r"^(#{1,6})\s+(.+)$", replace, markdown.strip(), flags=re.M)


def describe_material_structure(material, material_profile):
    material_type = material_profile.get("type", "综合学习材料")
    points = split_points(material, limit=8)
    if material_type == "英语词汇/外语词汇":
        return "词表/词群结构", "难点是词义、拼写、词根词缀和易混词之间的区分。"
    if material_type == "化学元素/周期表":
        return "有固定顺序和符号对应的化学清单", "难点是范围控制、中文名-符号-序号互相转换。"
    if material_type == "数字/日期/编号":
        return "精确数字串或编号序列", "难点是顺序、分隔符和逐位准确性，不能为了好记改数字。"
    if material_type == "古文/课文背诵":
        return "连续文本/逐句背诵材料", "难点是句间衔接、首字提示、关键词和原句准确还原。"
    if len(points) >= 3:
        return "并列知识点或顺序清单", "难点是项目之间的顺序、关系和易混点。"
    return "概念或短文本材料", "难点是把抽象内容压缩成关键词，并能主动复述。"


def build_local_self_tests(material, material_profile):
    material_type = material_profile.get("type", "综合学习材料")
    if material_type == "英语词汇/外语词汇":
        return [
            "遮住解释，说出每个词的词根/前缀/后缀和词义。",
            "任选一个词根，说出至少 2 个同源词。",
            "不用看原文，用其中 2 个词各造一个贴近生活的句子。",
            "说出最容易混的两个词差在哪里。",
        ]
    if material_type == "化学元素/周期表":
        return [
            "遮住答案，按顺序默写前20号元素中文名。",
            "随机抽 5 个元素，完成“中文名 -> 符号 -> 原子序数”。",
            "按4组复述顺口溜，并指出每组开头和结尾元素。",
        ]
    if material_type == "数字/日期/编号":
        return [
            "遮住原数字，只看故事路线写出完整数字。",
            "逐段读出分组，再逐位核对有没有漏位或错位。",
            "倒着说一遍分组，检查是否只会顺背。",
        ]
    if material_type == "古文/课文背诵":
        return [
            "只看首字串，背出每一句原文。",
            "随机抽一句，说出它的关键词、画面锚点和下一句首字。",
            "从任意一段中间开始背，检查是否只会从头顺背。",
        ]

    points = split_points(material, limit=4)
    tests = ["遮住原文，只按回忆路线复述全部关键词。"]
    if points:
        tests.append(f"解释“{short_answer(points[0])}”和后一个要点之间的关系。")
    tests.append("把完整记忆故事倒推回原材料，检查是否漏项。")
    return tests


def build_review_schedule():
    return [
        "第1天：遮住原文主动回忆一遍，只回看卡住的点。",
        "第2天：只看关键词/首字串复述，不顺的地方重建画面。",
        "第4天：打乱顺序抽查，重点查易混点和符号/数字。",
        "第7天：完整默写或讲给别人听，再核对原文。",
        "第15天：做一次快速抽测，留下仍错的点进入下一轮复习。",
    ]


VOCAB_EXAMPLES = {
    "spectator": "The spectators cheered loudly.（观众们大声欢呼。）",
    "inspect": "I inspect my bag before school.（上学前我检查书包。）",
    "respect": "We respect people who help others.（我们尊重帮助别人的人。）",
    "prospect": "The team has a good prospect this year.（这支队今年前景不错。）",
    "suspect": "I suspect the answer is wrong.（我怀疑这个答案错了。）",
    "predict": "We can predict tomorrow's weather.（我们可以预测明天的天气。）",
    "construct": "Students construct a model bridge.（学生们搭建一座模型桥。）",
    "structure": "The structure of the story is clear.（这个故事结构很清楚。）",
    "transport": "Buses transport students to school.（公交车送学生上学。）",
    "portable": "A portable charger is useful.（便携充电宝很有用。）",
}


def vocab_example_sentence(word):
    key = word.lower()
    return VOCAB_EXAMPLES.get(key, f'I wrote "{word}" on a study card.（我把 {word} 写在学习卡片上。）')


def format_local_memory_output(material, material_profile, methods, plan_markdown, options=None):
    if plan_markdown.startswith("请先输入"):
        return plan_markdown

    methods = [method for method in methods if method]
    subject_info = classify_subject_info(material, material_profile)
    structure, difficulty = describe_material_structure(material, material_profile)
    material_type = material_profile.get("type", "综合学习材料")
    reason = material_profile.get("reason", "根据材料性质选择记忆策略。")
    main_method = methods[0] if methods else "理解 + 联想"
    auxiliary = "、".join(methods[1:]) if len(methods) > 1 else "按需使用主动回忆"
    grade_label = grade_label_from_options(options)
    grade_note = grade_learning_note(options)
    grade_line = f"- 年级：{grade_label}\n" if grade_label else ""
    grade_reason = f"\n- 年级适配：{grade_note}" if grade_note else ""
    tests = "\n".join(f"{idx + 1}. {test}" for idx, test in enumerate(build_local_self_tests(material, material_profile)))
    review = "\n".join(f"- {item}" for item in build_review_schedule())

    return f"""## 材料识别
- 学科：{subject_info["subject"]}
- 类型：{material_type}
{grade_line}- 结构特征：{structure}
- 难点：{difficulty}

## 选用方法
- 主方法：{main_method}
- 辅助方法：{auxiliary}
- 为什么：{reason}{grade_reason}

## 记忆方案
{demote_markdown_headings(plan_markdown)}

## 自测检验
{tests}

## 复习建议
{review}
"""


ELEMENTS_20 = [
    (1, "氢", "H"), (2, "氦", "He"), (3, "锂", "Li"), (4, "铍", "Be"), (5, "硼", "B"),
    (6, "碳", "C"), (7, "氮", "N"), (8, "氧", "O"), (9, "氟", "F"), (10, "氖", "Ne"),
    (11, "钠", "Na"), (12, "镁", "Mg"), (13, "铝", "Al"), (14, "硅", "Si"), (15, "磷", "P"),
    (16, "硫", "S"), (17, "氯", "Cl"), (18, "氩", "Ar"), (19, "钾", "K"), (20, "钙", "Ca"),
]


ELEMENTS_21_36 = [
    (21, "钪", "Sc"), (22, "钛", "Ti"), (23, "钒", "V"), (24, "铬", "Cr"),
    (25, "锰", "Mn"), (26, "铁", "Fe"), (27, "钴", "Co"), (28, "镍", "Ni"),
    (29, "铜", "Cu"), (30, "锌", "Zn"), (31, "镓", "Ga"), (32, "锗", "Ge"),
    (33, "砷", "As"), (34, "硒", "Se"), (35, "溴", "Br"), (36, "氪", "Kr"),
]


def infer_periodic_scope(material, options=None):
    text = material.lower()
    if re.search(r"(全部|全表|完整|118|一百一十八|竞赛|大学|专业)", material):
        return "full"
    if re.search(r"(前\s*36|1\s*[-到至]\s*36|三十六)", material):
        return "first36"
    if grade_stage_from_options(options) == "senior":
        return "first36"
    return "first20"


def format_element_rows(elements, group_size=5):
    rows = []
    for idx in range(0, len(elements), group_size):
        chunk = elements[idx : idx + group_size]
        rows.append(" / ".join(f"{num}{name}{symbol}" for num, name, symbol in chunk))
    return "\n".join(f"- {row}" for row in rows)


def build_periodic_table_strategy(material, options, material_profile):
    scope = infer_periodic_scope(material, options)
    rhyme_20 = "氢氦锂铍硼，碳氮氧氟氖；钠镁铝硅磷，硫氯氩钾钙。"
    rows_20 = format_element_rows(ELEMENTS_20)

    if scope == "full":
        rows_21_36 = format_element_rows(ELEMENTS_21_36, group_size=4)
        return f"""## 怎么记
1. 先定范围：如果是中小学考试，优先前20；如果明确要全表，不要118个逐个联想，要分层背。
2. 第一层先背前20顺口溜：{rhyme_20}
{rows_20}
3. 第二层再加21-36，按4个一组：
{rows_21_36}
4. 第三层按族记：碱金属、碱土金属、卤素、稀有气体先成组，再处理过渡金属。

## 拓展
- 全表记忆顺序：前20 -> 21-36 -> 主族 -> 过渡金属 -> 镧系/锕系。
- 每次默写都按“中文名 -> 符号 -> 原子序数”三列核对，不能只会顺口溜。
"""

    if scope == "first36":
        rows_21_36 = format_element_rows(ELEMENTS_21_36, group_size=4)
        return f"""## 怎么记
1. 范围定为前36：先前20，再21-36，不要直接跳全表。
2. 前20顺口溜：{rhyme_20}
{rows_20}
3. 21-36按4个一组补充：
{rows_21_36}

## 拓展
- 先默写中文顺序，再补元素符号，最后补序号。
- 前20每天30秒顺背，21-36隔天补背，避免混成一串。
"""

    return f"""## 怎么记
1. 先定范围：中小学通常先记前20号元素，不需要把整张周期表逐个联想。
2. 直接背这句顺口溜：{rhyme_20}
3. 分成4组核对：
{rows_20}
4. 练习顺序：先顺口溜 -> 写中文名 -> 补元素符号 -> 补原子序数。

## 拓展
- 三个常见小组：1族里的 H/Li/Na/K，稀有气体 He/Ne/Ar，常见非金属 C/N/O/F/P/S/Cl。
- 只要老师没要求全表，先把前20做到“中文名、符号、序号”互相转换。
"""


def build_local_strategy(material, options, material_profile=None):
    material_profile = material_profile or classify_material(material, options)
    material_type = material_profile["type"]
    if material_type == "英语词汇/外语词汇":
        plan = build_english_vocab_strategy(material, options, material_profile)
        return format_local_memory_output(
            material,
            material_profile,
            ["词根词缀法", "同源词群拓展", "生活例句", "联想/故事串联"],
            plan,
            options,
        )
    if material_type == "化学元素/周期表":
        plan = build_periodic_table_strategy(material, options, material_profile)
        return format_local_memory_output(
            material,
            material_profile,
            ["范围限定", "韵律口诀", "分组核对", "结构化拓展"],
            plan,
            options,
        )
    if material_type == "数字/日期/编号":
        plan = build_number_strategy(material, options, material_profile)
        return format_local_memory_output(
            material,
            material_profile,
            ["数字分组", "故事串联法", "逐位校验"],
            plan,
            options,
        )
    if material_type == "古文/课文背诵":
        plan = build_recitation_strategy(material, options, material_profile)
        return format_local_memory_output(
            material,
            material_profile,
            ["逐句理解", "首字串", "画面锚点", "故事串联"],
            plan,
            options,
        )

    points = split_points(material, limit=7)
    if not points:
        return "请先输入学习材料。"
    triggers = " -> ".join(short_answer(point) for point in points[:6])
    anchors = "\n".join(f"- {short_answer(point)}：{make_image(point)}" for point in points[:5])
    story = build_association_story(points, limit=6)
    route = build_story_route(points, limit=6)

    plan = f"""## 怎么记
1. 先只记这条关键词链：{triggers}
2. 每个关键词配一个画面：
{anchors}
3. 如果这些点需要按顺序连起来，直接背这段：
完整记忆故事：{story}
回忆路线：{route}
4. 遮住原文，只按故事路线复述关键词，再补细节。

## 拓展
- 容易混的点先说差别，再说定义。
- {concise_review_line()}
"""
    return format_local_memory_output(
        material,
        material_profile,
        ["理解压缩", "关键词链", "故事串联法", "主动回忆"],
        plan,
        options,
    )


def build_english_vocab_strategy(material, options, material_profile):
    words = extract_english_words(material)
    if not words:
        return "请先输入英语单词或词组。"

    rows = []
    families = []
    for word in words[:10]:
        prefix, root, suffix = analyze_word_parts(word)
        parts = []
        if prefix:
            parts.append(f"{prefix}={PREFIXES[prefix]}")
        if root:
            parts.append(f"{root}={COMMON_ROOTS[root]}")
            families.append(f"- {root}：{word_family(root, words)}")
        if suffix:
            parts.append(f"{suffix}={SUFFIXES[suffix]}")
        if not parts:
            parts.append("形态/发音联想，不当作严格词源")
        rows.append(f"- **{word}**：{'；'.join(parts)}")

    family_text = "\n".join(dict.fromkeys(families[:5])) or "- 未识别到稳定同根词；先按发音和形态做临时联想。"
    topic_text, stage_text = build_vocab_expansions(words)
    example_text = "\n".join(f"- **{word}**：{vocab_example_sentence(word)}" for word in words[:8])
    story = build_association_story(words, limit=6) if len(words) > 1 else ""
    route = build_story_route(words, limit=6) if len(words) > 1 else ""
    return f"""## 怎么记
1. 不要逐个硬背，先拆“前缀-词根-后缀”：
{chr(10).join(rows)}
2. 词根做画面，词缀记规则。例如 spect=看，就想成“望远镜”；re=再次，-tion=名词结果。
3. 如果这批词要一起记，用这段故事把词和词连起来：
{f"完整记忆故事：{story}" if story else "单个词优先用词根词缀，不额外编故事。"}
{f"回忆路线：{route}" if route else ""}
4. 遮住中文，只说：拆分 -> 词义 -> 一个同根词 -> 一个同类词。

## 拓展
同根词：
{family_text}

同主题/同类词：
{topic_text}

同学段/同难度词：
{stage_text}

例句：
{example_text}

- 复习时按三条线扩展：同根词看构词，同类词看语义场，同学段词看考试/教材常见搭配。
"""


def build_number_strategy(material, options, material_profile):
    nums = re.findall(r"\d+(?:[.,:/-]\d+)*", material)
    grouped = []
    for num in nums[:10]:
        clean = re.sub(r"\D", "", num)
        chunks = "-".join(clean[i : i + 3] for i in range(0, len(clean), 3))
        grouped.append(f"- {num} -> {chunks or num}")
    if not grouped:
        grouped.append("- 未检测到明确数字。")
    story_items = [item.lstrip("- ").replace(" -> ", "分成") for item in grouped]
    story = build_association_story(story_items, limit=7, keep_full=True)
    route = build_story_route(story_items, limit=7, keep_full=True)

    return f"""## 怎么记
1. 先分组，不整串硬背：
{chr(10).join(grouped)}
2. 直接用这段完整故事串起来：
完整记忆故事：{story}
回忆路线：{route}
3. 小数点、斜杠、冒号、连字符单独当作“门槛/路口/时钟”记，不能省略。

## 拓展
- 最后必须逐位核对；能倒背一遍，才算记牢。
- {concise_review_line()}
"""


def split_recitation_paragraphs(text):
    paragraphs = []
    for block in re.split(r"\n\s*\n|\r\n\s*\r\n", text.strip()):
        block = re.sub(r"\s+", "", block)
        if block:
            paragraphs.append(block)
    if not paragraphs:
        compact = re.sub(r"\s+", "", text.strip())
        if compact:
            paragraphs = [compact]
    return paragraphs


def split_recitation_sentences(paragraph):
    parts = re.split(r"([。！？!?；;])", paragraph)
    sentences = []
    for idx in range(0, len(parts), 2):
        sentence = parts[idx].strip()
        punct = parts[idx + 1] if idx + 1 < len(parts) else ""
        if sentence:
            sentences.append(sentence + punct)
    return sentences or ([paragraph] if paragraph else [])


def recitation_keyword(sentence):
    compact = re.sub(r"\s+", "", sentence).strip("。！？!?；;，,")
    if len(compact) <= 6:
        return compact
    return compact[:2] + "..." + compact[-2:]


def recitation_role(index, total):
    if total <= 1:
        return "完整句"
    if index == 0:
        return "开头"
    if index == total - 1:
        return "收束"
    if index == total // 2:
        return "转折/推进"
    return "承接"


RECITATION_LOCI = ["门口", "客厅", "书桌", "窗边", "厨房", "卧室", "阳台", "楼梯", "电梯", "小区门口"]


def build_recitation_strategy(material, options, material_profile):
    paragraphs = split_recitation_paragraphs(material)
    all_sentences = [sentence for paragraph in paragraphs for sentence in split_recitation_sentences(paragraph)]

    if len(all_sentences) <= 3 and sum(len(item) for item in all_sentences) < 120:
        initials = []
        anchors = []
        sentence_keys = []
        for sentence in all_sentences:
            compact = re.sub(r"\s+", "", sentence)
            if not compact:
                continue
            initials.append(compact[:1])
            keyword = recitation_keyword(sentence)
            sentence_keys.append(keyword)
            anchors.append(f"- {compact[:1]}：{keyword}；画面：{make_image(keyword)}")
        story = build_association_story(sentence_keys, limit=6)
        route = build_story_route(sentence_keys, limit=6)

        return f"""## 怎么记
1. 先写首字串：{" ".join(initials)}
2. 每句抓一个画面锚点：
{chr(10).join(anchors)}
3. 用这段故事把句和句连起来：
完整记忆故事：{story}
回忆路线：{route}
4. 练习顺序：看首字 -> 说画面 -> 还原原句。

## 拓展
- 相邻句容易混时，先标“起因/动作/转折/结果”。
- 今天朗读3遍、遮挡背2遍；明天只看首字串背。
"""

    paragraph_blocks = []
    global_initials = []
    for paragraph_index, paragraph in enumerate(paragraphs[:12], 1):
        sentences = split_recitation_sentences(paragraph)
        sentence_lines = []
        paragraph_initials = []
        paragraph_keys = []
        for sentence_index, sentence in enumerate(sentences[:18], 1):
            compact = re.sub(r"\s+", "", sentence)
            if not compact:
                continue
            first = compact[:1]
            keyword = recitation_keyword(compact)
            paragraph_keys.append(keyword)
            role = recitation_role(sentence_index - 1, len(sentences))
            locus = RECITATION_LOCI[(sentence_index - 1) % len(RECITATION_LOCI)]
            next_first = ""
            if sentence_index < len(sentences):
                next_compact = re.sub(r"\s+", "", sentences[sentence_index])
                next_first = next_compact[:1]
            paragraph_initials.append(first)
            global_initials.append(first)
            next_hint = f"下一句首字“{next_first}”" if next_first else "收束本段"
            sentence_lines.append(
                f"{sentence_index}. **{short_answer(compact)}**：首字“{first}”；关键词“{keyword}”；"
                f"位置“{locus}”；画面：{make_image(keyword)}；功能：{role}；衔接：{next_hint}。"
            )

        paragraph_story = build_association_story(paragraph_keys, limit=9)
        paragraph_route = build_story_route(paragraph_keys, limit=9)
        paragraph_blocks.append(
            f"### 第{paragraph_index}段\n"
            f"段落首字串：{' '.join(paragraph_initials)}\n"
            f"{chr(10).join(sentence_lines)}\n"
            f"本段完整记忆故事：{paragraph_story}\n"
            f"本段回忆路线：{paragraph_route}"
        )

    return f"""## 怎么记
先背总首字串：{" ".join(global_initials)}

{chr(10).join(paragraph_blocks)}

## 拓展
- 每段练习顺序固定为：段落首字串 -> 每句关键词 -> 原句复述。
- 卡住某句时，不回看全文，只看该句首字和关键词，逼自己补出原句。
- 今天按段背，明天从任意段任意句开始背，检查是否只会从头顺背。
"""


def read_json_body(handler):
    length = int(handler.headers.get("Content-Length", "0"))
    raw = handler.rfile.read(length).decode("utf-8")
    if not raw:
        return {}
    return json.loads(raw)


def json_response(handler, status, payload):
    body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    handler.send_response(status)
    handler.send_header("Content-Type", "application/json; charset=utf-8")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


def file_response(handler, path):
    if not path.exists() or not path.is_file():
        handler.send_error(404)
        return

    suffix = path.suffix.lower()
    content_type = {
        ".html": "text/html; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".js": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
    }.get(suffix, "application/octet-stream")

    body = path.read_bytes()
    handler.send_response(200)
    handler.send_header("Content-Type", content_type)
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


class MemoryCoachHandler(BaseHTTPRequestHandler):
    server_version = "MemoryCoach/1.0"

    def log_message(self, fmt, *args):
        print("%s - %s" % (self.address_string(), fmt % args))

    def do_GET(self):
        if self.path in ("/", "/index.html"):
            file_response(self, STATIC_DIR / "index.html")
            return
        if self.path == "/api/history":
            json_response(self, 200, {"items": read_history()})
            return
        if self.path == "/api/knowledge-index":
            json_response(self, 200, read_knowledge_index_payload())
            return
        if self.path == "/api/config-status":
            try:
                config = load_config()
                json_response(
                    self,
                    200,
                    {
                        "configured": bool(str(config.get("api_key", "")).strip()),
                        "model": config.get("model", "deepseek-chat"),
                        "agent_mode": config.get("agent_mode", "pipeline"),
                        "config_path": str(CONFIG_PATH),
                    },
                )
            except Exception as exc:
                json_response(self, 500, {"error": str(exc)})
            return
        self.send_error(404)

    def do_POST(self):
        if self.path == "/api/history/delete":
            try:
                body = read_json_body(self)
                ids = body.get("ids") or []
                if not isinstance(ids, list):
                    json_response(self, 400, {"error": "ids 必须是列表。"})
                    return
                deleted_count, items = delete_history_items(ids)
                json_response(self, 200, {"deleted": deleted_count, "items": items})
            except json.JSONDecodeError:
                json_response(self, 400, {"error": "请求 JSON 格式错误。"})
            except Exception as exc:
                json_response(self, 500, {"error": str(exc)})
            return

        if self.path == "/api/review":
            try:
                body = read_json_body(self)
                item_id = str(body.get("id", "")).strip()
                if not item_id:
                    json_response(self, 400, {"error": "缺少历史记录 id。"})
                    return
                item = mark_history_reviewed(item_id)
                if not item:
                    json_response(self, 404, {"error": "没有找到这条历史记录。"})
                    return
                json_response(self, 200, {"item": item, "items": read_history()})
            except json.JSONDecodeError:
                json_response(self, 400, {"error": "请求 JSON 格式错误。"})
            except Exception as exc:
                json_response(self, 500, {"error": str(exc)})
            return

        if self.path != "/api/analyze":
            self.send_error(404)
            return

        try:
            body = read_json_body(self)
            material = str(body.get("material", "")).strip()
            options = body.get("options") or {}
            if not isinstance(options, dict):
                options = {}
            if len(material) < 2:
                json_response(self, 400, {"error": "请输入学习材料。"})
                return
            if len(material) > 20000:
                json_response(self, 400, {"error": "材料过长，请先控制在 20000 字以内。"})
                return

            result = call_deepseek(material, options)
            result["history_item"] = save_history(material, result, options)
            json_response(self, 200, result)
        except json.JSONDecodeError:
            json_response(self, 400, {"error": "请求 JSON 格式错误。"})
        except Exception as exc:
            json_response(self, 500, {"error": str(exc)})


def ensure_config_example():
    if not CONFIG_EXAMPLE_PATH.exists():
        CONFIG_EXAMPLE_PATH.write_text(
            json.dumps(DEFAULT_CONFIG, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )


def main():
    ensure_config_example()
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 8765
    host = os.environ.get("MEMORY_SYSTEM_HOST", "127.0.0.1")
    server = ThreadingHTTPServer((host, port), MemoryCoachHandler)
    display_host = "127.0.0.1" if host in ("0.0.0.0", "::", "") else host
    print(f"记忆教练已启动：http://{display_host}:{port}")
    print(f"配置文件位置：{CONFIG_PATH}")
    print("按 Ctrl+C 停止服务。")
    server.serve_forever()


if __name__ == "__main__":
    main()
