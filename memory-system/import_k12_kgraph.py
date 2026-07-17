import json
import re
from pathlib import Path


SOURCE_DIR = Path("knowledge_source/k12_kgraph")
OUT = Path("knowledge_index.json")
SUBJECT_FILES = {
    "math": ("数学", SOURCE_DIR / "K12-KGraph_subject_specific_KG_math.json"),
    "physics": ("物理", SOURCE_DIR / "K12-KGraph_subject_specific_KG_physics.json"),
    "chemistry": ("化学", SOURCE_DIR / "K12-KGraph_subject_specific_KG_chemistry.json"),
    "biology": ("生物", SOURCE_DIR / "K12-KGraph_subject_specific_KG_biology.json"),
}
INCLUDED_LABELS = {"Concept", "Skill", "Experiment"}
EDGE_TYPES = {"is_a", "is_part_of", "relates_to", "prerequisites_for", "leads_to", "verifies"}
LABEL_ZH = {"Concept": "概念", "Skill": "技能", "Experiment": "实验"}
NUM_CN = {
    "1": "一",
    "2": "二",
    "3": "三",
    "4": "四",
    "5": "五",
    "6": "六",
    "7": "七",
    "8": "八",
    "9": "九",
}


def grade_from_volume(volume):
    match = re.match(r"([1-9])([ab]?)$", volume)
    if match:
        num, term = match.groups()
        number = int(num)
        term_label = {"a": "上册", "b": "下册", "": "全一册"}[term]
        if number <= 6:
            return f"primary_{number}{term}", f"小学{NUM_CN[num]}年级{term_label}"
        if number == 7:
            return f"junior_1{term}", f"初一{term_label}"
        if number == 8:
            return f"junior_2{term}", f"初二{term_label}"
        if number == 9:
            return f"junior_3{term}", f"初三{term_label}"

    required = re.match(r"bx([1-9])$", volume)
    if required:
        idx = required.group(1)
        code = "senior_1" if idx in {"1", "2"} else "senior_2"
        return f"{code}_bx{idx}", f"高中必修{NUM_CN.get(idx, idx)}"

    optional = re.match(r"xzxbx([1-9])$", volume)
    if optional:
        idx = optional.group(1)
        return f"senior_2_xzxbx{idx}", f"高中选择性必修{NUM_CN.get(idx, idx)}"

    return "general", volume or "通用"


def compact_text(value, limit=180):
    if value is None:
        return ""
    if isinstance(value, list):
        text = "、".join(str(item) for item in value if str(item).strip())
    elif isinstance(value, dict):
        text = "；".join(f"{key}：{compact_text(item, 80)}" for key, item in value.items())
    else:
        text = str(value)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > limit:
        text = text[:limit].rstrip() + "..."
    return text


def property_lines(props):
    labels = {
        "definition": "定义",
        "description": "说明",
        "importance": "重要程度",
        "aliases": "别名",
        "examples": "例子",
        "formula": "公式",
        "unit": "单位",
        "instrument": "器材",
        "process": "过程",
        "phenomena": "现象",
        "conclusion": "结论",
        "pages": "教材位置",
    }
    lines = []
    for key in [
        "definition",
        "description",
        "importance",
        "aliases",
        "formula",
        "unit",
        "examples",
        "instrument",
        "process",
        "phenomena",
        "conclusion",
        "pages",
    ]:
        if key in props and compact_text(props[key]):
            lines.append(f"{labels[key]}：{compact_text(props[key], 260)}")
    return lines


def parse_volume(node_id):
    parts = node_id.split("_")
    return parts[1] if len(parts) > 1 else ""


def theme_path_for(node_id, appears_in, parent, nodes):
    target = appears_in.get(node_id)
    if not target:
        volume = parse_volume(node_id)
        _, grade_label = grade_from_volume(volume)
        return [grade_label]

    chain = []
    seen = set()
    current = target
    while current and current not in seen:
        seen.add(current)
        node = nodes.get(current, {})
        name = node.get("name") or current
        if name not in chain:
            chain.append(name)
        current = parent.get(current)
    chain.reverse()
    return chain or ["综合主题"]


def clean_keywords(values):
    result = []
    for value in values:
        iterable = value if isinstance(value, list) else [value]
        for item in iterable:
            text = compact_text(item, 24)
            if text and text not in result:
                result.append(text)
    return result[:8]


def build_index():
    items = []
    source_stats = {}
    for _subject_key, (subject_name, path) in SUBJECT_FILES.items():
        data = json.loads(path.read_text(encoding="utf-8"))
        nodes = {node["id"]: node for node in data.get("nodes", [])}
        included_ids = {node_id for node_id, node in nodes.items() if node.get("label") in INCLUDED_LABELS}
        appears_in = {}
        parent = {}
        related = {node_id: [] for node_id in included_ids}
        relation_names = {node_id: [] for node_id in included_ids}

        for edge in data.get("edges", []):
            source = edge.get("source")
            target = edge.get("target")
            edge_type = edge.get("type")
            if edge_type == "appears_in" and source and target:
                appears_in.setdefault(source, target)
            elif edge_type == "is_part_of" and source and target:
                parent[source] = target
            if edge_type in EDGE_TYPES and source in included_ids and target in included_ids:
                if target not in related[source]:
                    related[source].append(target)
                if source not in related[target]:
                    related[target].append(source)
                source_name = edge.get("source_name") or nodes.get(source, {}).get("name") or source
                target_name = edge.get("target_name") or nodes.get(target, {}).get("name") or target
                for node_id, other_name in ((source, target_name), (target, source_name)):
                    if other_name not in relation_names[node_id]:
                        relation_names[node_id].append(other_name)

        count = 0
        for node_id in sorted(included_ids):
            node = nodes[node_id]
            name = compact_text(node.get("name") or node_id, 80)
            label = node.get("label") or "Concept"
            props = node.get("properties") or {}
            volume = parse_volume(node_id)
            grade, grade_label = grade_from_volume(volume)
            theme_path = theme_path_for(node_id, appears_in, parent, nodes)
            lines = [
                f"学科：{subject_name}",
                f"年级/教材：{grade_label}",
                f"主题路径：{' > '.join(theme_path)}",
                f"知识点：{name}",
                f"节点类型：{LABEL_ZH.get(label, label)}",
            ]
            lines.extend(property_lines(props))
            related_names = relation_names.get(node_id, [])[:8]
            if related_names:
                lines.append("关联知识：" + "、".join(related_names))
            lines.append("记忆任务：请根据该年级水平，生成这个知识点的理解框架、记忆钩子、易混点区分和主动回忆自测。")
            summary = compact_text(
                props.get("definition")
                or props.get("description")
                or props.get("conclusion")
                or props.get("process")
                or name,
                120,
            )
            keywords = clean_keywords(
                [name, props.get("aliases"), props.get("examples"), props.get("formula"), props.get("unit")]
            )
            items.append(
                {
                    "id": node_id,
                    "grade": grade,
                    "grade_label": grade_label,
                    "subject": subject_name,
                    "theme_path": theme_path,
                    "title": name,
                    "summary": summary,
                    "content": "\n".join(lines),
                    "keywords": keywords,
                    "related": related.get(node_id, [])[:12],
                }
            )
            count += 1
        source_stats[subject_name] = count

    return {
        "version": 2,
        "source": "lhpku20010120/K12-KGraph",
        "source_url": "https://huggingface.co/datasets/lhpku20010120/K12-KGraph",
        "description": "由 HuggingFace K12-KGraph 数据集转换生成。收录 Concept、Skill、Experiment 节点，过滤练习题节点。",
        "stats": {
            "total_items": len(items),
            "by_subject": source_stats,
        },
        "items": items,
    }


def main():
    missing = [str(path) for _subject, path in SUBJECT_FILES.values() if not path.exists()]
    if missing:
        raise SystemExit("缺少 K12-KGraph 源文件：\n" + "\n".join(missing))
    payload = build_index()
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"wrote {OUT} items={payload['stats']['total_items']} by_subject={payload['stats']['by_subject']}")


if __name__ == "__main__":
    main()
