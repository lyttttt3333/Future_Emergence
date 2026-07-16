"use client";

import type { CSSProperties } from "react";
import { useEffect, useRef, useState } from "react";

type ReagentId = "hcl" | "naoh" | "na2co3" | "cuso4" | "phenolphthalein" | "bacl2";
type Reaction = { name: string; equation: string; observation: string; type: string; color: string; bubbles?: boolean; precipitate?: boolean; warm?: boolean };

const reagents: { id: ReagentId; label: string; formula: string; color: string; tag: string }[] = [
  { id: "hcl", label: "稀盐酸", formula: "HCl", color: "#dff6ff", tag: "酸" },
  { id: "naoh", label: "氢氧化钠", formula: "NaOH", color: "#eef8ff", tag: "碱" },
  { id: "na2co3", label: "碳酸钠", formula: "Na₂CO₃", color: "#e8f8f4", tag: "盐" },
  { id: "cuso4", label: "硫酸铜", formula: "CuSO₄", color: "#47a8e5", tag: "蓝色溶液" },
  { id: "phenolphthalein", label: "酚酞", formula: "In", color: "#fff5fb", tag: "指示剂" },
  { id: "bacl2", label: "氯化钡", formula: "BaCl₂", color: "#f3f7ff", tag: "盐" },
];

const reactions: Record<string, Reaction> = {
  "hcl+na2co3": { name: "酸与碳酸盐反应", equation: "2HCl + Na₂CO₃ → 2NaCl + H₂O + CO₂↑", observation: "溶液中快速产生大量无色气泡。", type: "产生气体", color: "#dff5f8", bubbles: true },
  "hcl+naoh": { name: "酸碱中和", equation: "HCl + NaOH → NaCl + H₂O", observation: "没有明显颜色变化，但溶液温度略微升高。", type: "中和反应", color: "#e9f7f5", warm: true },
  "naoh+phenolphthalein": { name: "碱使酚酞变色", equation: "In + OH⁻ → In²⁻（粉红色）", observation: "无色酚酞遇到碱性溶液，迅速变成粉红色。", type: "指示剂变色", color: "#f45f9d" },
  "cuso4+naoh": { name: "生成氢氧化铜", equation: "CuSO₄ + 2NaOH → Cu(OH)₂↓ + Na₂SO₄", observation: "烧杯底部出现蓝色絮状沉淀。", type: "沉淀反应", color: "#8bd2f2", precipitate: true },
  "bacl2+cuso4": { name: "生成硫酸钡", equation: "BaCl₂ + CuSO₄ → BaSO₄↓ + CuCl₂", observation: "蓝色溶液变浑浊，出现白色沉淀。", type: "沉淀反应", color: "#8ec9dd", precipitate: true },
  "cuso4+na2co3": { name: "生成碱式碳酸铜", equation: "Cu²⁺ + CO₃²⁻ → CuCO₃↓（简化）", observation: "出现蓝绿色沉淀，溶液逐渐浑浊。", type: "沉淀反应", color: "#6fc8bd", precipitate: true },
};

function reactionKey(first: ReagentId, second: ReagentId) {
  return [first, second].sort().join("+");
}

export default function ChemistryMixDemo() {
  const [firstId, setFirstId] = useState<ReagentId>("cuso4");
  const [secondId, setSecondId] = useState<ReagentId>("naoh");
  const [reaction, setReaction] = useState<Reaction | null>(null);
  const [mixing, setMixing] = useState(false);
  const timersRef = useRef<number[]>([]);
  const first = reagents.find((item) => item.id === firstId) ?? reagents[0];
  const second = reagents.find((item) => item.id === secondId) ?? reagents[1];
  const previewReaction = reactions[reactionKey(firstId, secondId)] ?? { name: "混合与稀释", equation: "未检测到典型反应方程式", observation: "两种溶液混合，目前没有明显的气泡、沉淀或颜色突变。", type: "无明显现象", color: "#dff2f4" };

  useEffect(() => () => timersRef.current.forEach((timer) => window.clearTimeout(timer)), []);

  function resetReaction(nextFirst: ReagentId, nextSecond: ReagentId) {
    setFirstId(nextFirst);
    setSecondId(nextSecond);
    setReaction(null);
    setMixing(false);
  }

  function pourReagents() {
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
    setReaction(null);
    setMixing(true);
    timersRef.current = [
      window.setTimeout(() => setReaction(previewReaction), 620),
      window.setTimeout(() => setMixing(false), 1500),
    ];
  }

  const liquidColor = reaction?.color ?? "#dff2f4";

  return (
    <section className="demo chemistry-demo">
      <div className="demo-title-row chemistry-title">
        <div><span className="eyebrow chemistry-eyebrow">CHEMISTRY · REACTION OBSERVER</span><h2>试剂混合台</h2><p>选择两种试剂并“倒入”烧杯，从现象反推发生了什么变化。</p></div>
        <div className="safety-badge"><span>!</span><p><strong>仅为概念模拟</strong><small>真实试剂必须在老师指导下操作</small></p></div>
      </div>

      <div className="chemistry-layout">
        <div className="reagent-workbench">
          <div className="reagent-selector-row">
            <label><span>试剂 A</span><select value={firstId} onChange={(event) => resetReaction(event.target.value as ReagentId, secondId)}>{reagents.map((item) => <option value={item.id} key={item.id}>{item.label} · {item.formula}</option>)}</select></label>
            <button className="swap-reagents" onClick={() => resetReaction(secondId, firstId)}>⇄<small>交换</small></button>
            <label><span>试剂 B</span><select value={secondId} onChange={(event) => resetReaction(firstId, event.target.value as ReagentId)}>{reagents.map((item) => <option value={item.id} key={item.id}>{item.label} · {item.formula}</option>)}</select></label>
          </div>

          <div className={`mixing-stage ${mixing ? "is-mixing" : ""}`}>
            <div className="lab-shelf-line" />
            <div className="pouring-flask flask-a" style={{ "--reagent-color": first.color } as CSSProperties}><div className="flask-neck" /><div className="flask-body"><strong>{first.formula}</strong><small>{first.label}</small></div><i /><i /><i /></div>
            <div className="pouring-flask flask-b" style={{ "--reagent-color": second.color } as CSSProperties}><div className="flask-neck" /><div className="flask-body"><strong>{second.formula}</strong><small>{second.label}</small></div><i /><i /><i /></div>
            <div className="reaction-beaker">
              <div className="beaker-marks"><i /><i /><i /><i /></div>
              <div className={`beaker-liquid ${reaction?.bubbles ? "has-bubbles" : ""} ${reaction?.precipitate ? "has-precipitate" : ""}`} style={{ "--reaction-color": liquidColor } as CSSProperties}>
                {reaction?.bubbles ? <span className="reaction-bubbles"><i /><i /><i /><i /><i /><i /></span> : null}
                {reaction?.precipitate ? <span className="reaction-precipitate"><i /><i /><i /><i /></span> : null}
              </div>
              {reaction?.warm ? <div className="heat-waves"><i /><i /><i /></div> : null}
              <span className="beaker-label">反应烧杯</span>
            </div>
            <button className="pour-button" onClick={pourReagents} disabled={mixing}>{mixing ? "正在倒入…" : "倒入烧杯"}<span>⌄</span></button>
          </div>
        </div>

        <aside className="reaction-console">
          <div className="selected-reagents"><span>本次组合</span><div><b style={{ background: first.color }}>{first.formula}</b><i>＋</i><b style={{ background: second.color }}>{second.formula}</b></div><p>{first.tag} × {second.tag}</p></div>
          <div className={`observation-card ${reaction ? "revealed" : ""}`}><span>实验现象</span>{reaction ? <><strong>{reaction.observation}</strong><em>{reaction.type}</em></> : <p>点击“倒入烧杯”，观察颜色、气泡、沉淀或温度变化。</p>}</div>
          <div className="reaction-equation"><span>反应解释</span><h3>{reaction?.name ?? "等待混合"}</h3><code>{reaction?.equation ?? "? + ? → ?"}</code>{reaction ? <p>现象是判断反应的重要证据，但完整结论还需要结合反应物和生成物。</p> : null}</div>
          <div className="chemistry-legend"><span><i className="legend-bubble" />气体生成</span><span><i className="legend-solid" />沉淀生成</span><span><i className="legend-color" />指示剂变色</span><span><i className="legend-heat" />热量变化</span></div>
        </aside>
      </div>
    </section>
  );
}
