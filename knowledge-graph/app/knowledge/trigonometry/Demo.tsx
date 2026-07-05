"use client";

import { useState } from "react";

type Ratio = "sin" | "cos" | "tan";
type Side = "opposite" | "adjacent" | "hypotenuse";

const anglePresets = [30, 45, 60];
const ratioDefinition: Record<Ratio, { label: string; chinese: string; numerator: Side; denominator: Side }> = {
  sin: { label: "sin θ", chinese: "正弦", numerator: "opposite", denominator: "hypotenuse" },
  cos: { label: "cos θ", chinese: "余弦", numerator: "adjacent", denominator: "hypotenuse" },
  tan: { label: "tan θ", chinese: "正切", numerator: "opposite", denominator: "adjacent" },
};
const sideLabel: Record<Side, string> = { opposite: "对边", adjacent: "邻边", hypotenuse: "斜边" };

export default function TrigonometryDemo() {
  const [angle, setAngle] = useState(35);
  const [hypotenuse, setHypotenuse] = useState(10);
  const [activeRatio, setActiveRatio] = useState<Ratio>("sin");
  const radians = (angle * Math.PI) / 180;
  const adjacent = hypotenuse * Math.cos(radians);
  const opposite = hypotenuse * Math.sin(radians);
  const values: Record<Ratio, number> = { sin: Math.sin(radians), cos: Math.cos(radians), tan: Math.tan(radians) };
  const sideValues: Record<Side, number> = { opposite, adjacent, hypotenuse };
  const active = ratioDefinition[activeRatio];
  const originX = 72;
  const baseY = 300;
  const scale = 20;
  const endX = originX + adjacent * scale;
  const endY = baseY - opposite * scale;
  const arcRadius = 54;
  const arcEndX = originX + arcRadius * Math.cos(radians);
  const arcEndY = baseY - arcRadius * Math.sin(radians);

  function sideState(side: Side) {
    return active.numerator === side || active.denominator === side ? "ratio-side-active" : "ratio-side-muted";
  }

  return (
    <section className="demo trig-demo">
      <div className="demo-title-row">
        <div><span className="eyebrow trig-eyebrow">MATHEMATICS · RIGHT TRIANGLE</span><h2>三角函数操场</h2><p>拖动角度；悬停或点击 sin、cos、tan，看公式对应到哪两条边。</p></div>
        <div className="angle-badge"><span>θ</span><strong>{angle}°</strong><small>{radians.toFixed(3)} rad</small></div>
      </div>

      <div className="trig-layout enhanced-trig-layout">
        <div className="triangle-studio">
          <div className="coordinate-label"><span>可视化直角三角形</span><small><i className="legend-adjacent" />邻边 <i className="legend-opposite" />对边 <i className="legend-hypotenuse" />斜边</small></div>
          <svg className="triangle-svg" viewBox="0 0 560 330" role="img" aria-label={`${angle} 度直角三角形，正在显示 ${active.label}`}>
            <defs>
              <pattern id="smallGrid" width="20" height="20" patternUnits="userSpaceOnUse"><path d="M 20 0 L 0 0 0 20" fill="none" stroke="#eadfd8" strokeWidth="1" /></pattern>
              <linearGradient id="triangleFill" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#fff0e7" /><stop offset="1" stopColor="#ffd9c2" /></linearGradient>
            </defs>
            <rect width="560" height="330" fill="url(#smallGrid)" />
            <line x1="40" y1={baseY} x2="530" y2={baseY} stroke="#d5cbc5" strokeWidth="2" />
            <polygon points={`${originX},${baseY} ${endX},${baseY} ${endX},${endY}`} fill="url(#triangleFill)" opacity=".66" />
            <line className={`triangle-side side-adjacent ${sideState("adjacent")}`} x1={originX} y1={baseY} x2={endX} y2={baseY} />
            <line className={`triangle-side side-opposite ${sideState("opposite")}`} x1={endX} y1={baseY} x2={endX} y2={endY} />
            <line className={`triangle-side side-hypotenuse ${sideState("hypotenuse")}`} x1={originX} y1={baseY} x2={endX} y2={endY} />
            <path d={`M ${originX + arcRadius} ${baseY} A ${arcRadius} ${arcRadius} 0 0 0 ${arcEndX} ${arcEndY}`} fill="none" stroke="#8d5f49" strokeWidth="2" />
            <rect x={endX - 19} y={baseY - 19} width="19" height="19" fill="none" stroke="#765f54" strokeWidth="2" />
            <circle cx={originX} cy={baseY} r="7" fill="#d96f3c" />
            <circle cx={endX} cy={endY} r="9" fill="#fff" stroke="#d96f3c" strokeWidth="4" />
            <text x={originX + 58} y={baseY - 12} fill="#8c563d" fontSize="15" fontWeight="700">θ = {angle}°</text>
            <text className={sideState("adjacent")} x={(originX + endX) / 2 - 28} y={baseY + 25} fill="#24865f" fontSize="13" fontWeight="700">邻边 {adjacent.toFixed(2)}</text>
            <text className={sideState("opposite")} x={endX + 12} y={(baseY + endY) / 2} fill="#456eb4" fontSize="13" fontWeight="700">对边 {opposite.toFixed(2)}</text>
            <text className={sideState("hypotenuse")} x={(originX + endX) / 2 - 18} y={(baseY + endY) / 2 - 14} fill="#bd5d32" fontSize="13" fontWeight="800">斜边 {hypotenuse.toFixed(1)}</text>
          </svg>
          <div className="drag-panel">
            <div className="drag-copy"><span>拖动角度 θ</span><strong>{angle}°</strong></div>
            <input aria-label="三角形角度" type="range" min="10" max="80" value={angle} onChange={(event) => setAngle(Number(event.target.value))} />
            <div className="angle-presets">{anglePresets.map((value) => <button className={angle === value ? "active" : ""} key={value} onClick={() => setAngle(value)}>{value}°</button>)}</div>
          </div>
        </div>

        <div className={`ratio-formula-bridge formula-${activeRatio}`}>
          <span>当前查看</span><strong>{active.chinese} {active.label}</strong>
          <div className="colored-fraction"><b className={`side-token token-${active.numerator}`}>{sideLabel[active.numerator]}</b><i /><b className={`side-token token-${active.denominator}`}>{sideLabel[active.denominator]}</b></div>
          <code>{active.label} = {sideLabel[active.numerator]} ÷ {sideLabel[active.denominator]}</code>
          <div className="number-fraction"><span>{sideValues[active.numerator].toFixed(3)}</span><i /><span>{sideValues[active.denominator].toFixed(3)}</span></div>
          <em>= {values[activeRatio].toFixed(4)}</em>
          <p>右侧悬停其它函数，图中不参与计算的边会自动变淡。</p>
        </div>

        <aside className="math-console enhanced-math-console">
          <div className="ratio-grid interactive-ratios">
            {(Object.keys(ratioDefinition) as Ratio[]).map((ratio) => (
              <button
                className={`${ratio === activeRatio ? "active" : ""} ratio-${ratio}`}
                key={ratio}
                onMouseEnter={() => setActiveRatio(ratio)}
                onFocus={() => setActiveRatio(ratio)}
                onClick={() => setActiveRatio(ratio)}
              >
                <span>{ratioDefinition[ratio].label}</span><strong>{values[ratio].toFixed(4)}</strong><small>{sideLabel[ratioDefinition[ratio].numerator]} ÷ {sideLabel[ratioDefinition[ratio].denominator]}</small>
              </button>
            ))}
          </div>
          <div className="length-control"><div><span>斜边长度</span><strong>{hypotenuse.toFixed(1)}</strong></div><input aria-label="斜边长度" type="range" min="6" max="14" step="0.5" value={hypotenuse} onChange={(event) => setHypotenuse(Number(event.target.value))} /></div>
          <div className="calculation-paper dynamic-calculation"><span>{active.chinese}计算过程</span><p><b>{active.label}</b> = {sideLabel[active.numerator]} ÷ {sideLabel[active.denominator]}</p><code>= {sideValues[active.numerator].toFixed(3)} ÷ {sideValues[active.denominator].toFixed(3)}</code><strong>= {values[activeRatio].toFixed(4)}</strong><i /><p><b>勾股检查</b>：对边² + 邻边²</p><code>{opposite.toFixed(2)}² + {adjacent.toFixed(2)}² ≈ {hypotenuse.toFixed(1)}²</code></div>
          <div className="math-insight"><span>∴</span><p><strong>你发现了吗？</strong><small>只改变斜边长度，sin、cos、tan 的值不会变；它们只由角度决定。</small></p></div>
        </aside>
      </div>
    </section>
  );
}
