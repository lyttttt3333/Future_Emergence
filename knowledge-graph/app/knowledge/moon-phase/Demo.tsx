"use client";

import { useMemo, useState } from "react";

const lunarDayLabels = ["初一","初二","初三","初四","初五","初六","初七","初八","初九","初十","十一","十二","十三","十四","十五","十六","十七","十八","十九","二十","廿一","廿二","廿三","廿四","廿五","廿六","廿七","廿八","廿九","三十"];

function phaseInfo(day: number) {
  if (day <= 2 || day >= 29) return { name: "新月", note: "月球大致位于太阳和地球之间，亮面背向地球。" };
  if (day < 7) return { name: "蛾眉月", note: "日落后西方天空能看到一弯逐渐变宽的月牙。" };
  if (day < 10) return { name: "上弦月", note: "从地球看，月面右半边明亮，约在傍晚升到高空。" };
  if (day < 14) return { name: "盈凸月", note: "亮面超过一半，正一步步接近满月。" };
  if (day < 17) return { name: "满月", note: "地球大致位于太阳和月球之间，月球亮面朝向地球。" };
  if (day < 22) return { name: "亏凸月", note: "满月之后亮面开始减少，通常在夜晚较晚时升起。" };
  if (day < 25) return { name: "下弦月", note: "从地球看，月面左半边明亮，常在后半夜出现。" };
  return { name: "残月", note: "日出前东方天空能看到逐渐变窄的月牙。" };
}

function illuminatedPath(angle: number) {
  const cx = 100;
  const cy = 100;
  const radius = 78;
  const points = 40;
  const limb: [number, number][] = [];
  const terminator: [number, number][] = [];
  const waxing = angle <= Math.PI;
  for (let index = 0; index <= points; index += 1) {
    const y = -radius + (index / points) * radius * 2;
    const edge = Math.sqrt(Math.max(0, radius * radius - y * y));
    limb.push([cx + (waxing ? edge : -edge), cy + y]);
    const terminatorX = waxing ? Math.cos(angle) * edge : -Math.cos(angle) * edge;
    terminator.push([cx + terminatorX, cy + y]);
  }
  return `M ${limb.map(([x,y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(" L ")} L ${terminator.reverse().map(([x,y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(" L ")} Z`;
}

export default function MoonPhaseDemo() {
  const [day, setDay] = useState(8);
  const cycleAngle = ((day - 1) / 29.5) * Math.PI * 2;
  const illumination = ((1 - Math.cos(cycleAngle)) / 2) * 100;
  const orbitAngle = Math.PI + cycleAngle;
  const moonX = 250 + Math.cos(orbitAngle) * 170;
  const moonY = 245 + Math.sin(orbitAngle) * 170;
  const phase = phaseInfo(day);
  const phasePath = useMemo(() => illuminatedPath(cycleAngle), [cycleAngle]);

  return (
    <section className="demo moon-demo">
      <div className="demo-title-row moon-title">
        <div><span className="eyebrow moon-eyebrow">ASTRONOMY · LUNAR CYCLE</span><h2>月相观测器</h2><p>拖动农历日期，把月球公转位置和我们看到的亮面连起来。</p></div>
        <div className="moon-day-badge"><span>农历</span><strong>{lunarDayLabels[day - 1]}</strong><small>约第 {day} 天</small></div>
      </div>

      <div className="moon-layout">
        <div className="orbit-card">
          <div className="orbit-toolbar"><span>太阳光从左侧射来</span><strong>拖动日期观察月球位置</strong></div>
          <svg className="orbit-svg" viewBox="0 0 500 490" role="img" aria-label={`农历第 ${day} 天月球相对地球的位置`}>
            <defs><radialGradient id="earthGlow"><stop offset="0" stopColor="#5dc2df" /><stop offset="1" stopColor="#1b588a" /></radialGradient><radialGradient id="sunGlow"><stop offset="0" stopColor="#fff5a8" /><stop offset=".65" stopColor="#ffbd45" /><stop offset="1" stopColor="#eb7f24" /></radialGradient></defs>
            <rect width="500" height="490" fill="#0d1533" />
            {Array.from({ length: 36 }).map((_, index) => <circle key={index} cx={(index * 83) % 490 + 5} cy={(index * 47) % 470 + 7} r={index % 4 === 0 ? 1.5 : .8} fill="#fff" opacity={.35 + (index % 5) * .12} />)}
            <circle cx="250" cy="245" r="170" fill="none" stroke="#7180ad" strokeWidth="2" strokeDasharray="7 7" opacity=".62" />
            <g className="sun-rays"><line x1="16" y1="177" x2="175" y2="177" /><line x1="16" y1="245" x2="175" y2="245" /><line x1="16" y1="313" x2="175" y2="313" /></g>
            <circle cx="18" cy="245" r="68" fill="url(#sunGlow)" /><text x="13" y="250" fill="#7a430d" fontSize="13" fontWeight="800">太阳</text>
            <circle cx="250" cy="245" r="48" fill="url(#earthGlow)" stroke="#81d2e8" strokeWidth="3" /><path d="M225 220 C235 205 250 215 260 207 C268 216 261 227 272 235 C260 243 247 236 239 248 C229 240 232 229 225 220Z" fill="#62aa6c" opacity=".85" /><text x="235" y="306" fill="#b9d7f1" fontSize="12">地球</text>
            <g className="orbit-moon" transform={`translate(${moonX} ${moonY})`}><circle r="25" fill="#d9d9d4" stroke="#fff" strokeWidth="3" /><circle cx="-7" cy="-5" r="4" fill="#a9aaa6" /><circle cx="8" cy="7" r="5" fill="#b4b5b1" /><circle cx="9" cy="-10" r="3" fill="#a3a4a1" /></g>
            <line x1="250" y1="245" x2={moonX} y2={moonY} stroke="#94a1c8" strokeWidth="2" opacity=".55" />
            <text x={moonX + 31} y={moonY + 4} fill="#eef1ff" fontSize="11">第 {day} 天</text>
          </svg>
          <div className="moon-date-control"><div><span>农历日期</span><strong>第 {day} 天</strong></div><input aria-label="农历日期" type="range" min="1" max="30" value={day} onChange={(event) => setDay(Number(event.target.value))} /><div className="phase-presets">{[1,8,15,23,29].map((value) => <button className={day === value ? "active" : ""} key={value} onClick={() => setDay(value)}>第 {value} 天</button>)}</div></div>
        </div>

        <aside className="moon-observer">
          <span className="observer-kicker">FROM EARTH · 从地球看</span>
          <div className="phase-window"><svg viewBox="0 0 200 200" aria-label={`${phase.name}，照亮 ${illumination.toFixed(0)}%`}><circle cx="100" cy="100" r="80" fill="#1a2038" stroke="#697497" strokeWidth="3" /><path d={phasePath} fill="#f4edcf" /><circle cx="72" cy="70" r="7" fill="#d9d0ae" opacity=".45" /><circle cx="125" cy="119" r="10" fill="#d4caac" opacity=".38" /></svg><i /></div>
          <h3>{phase.name}</h3><div className="illumination"><span>照亮比例</span><i><b style={{ width: `${illumination}%` }} /></i><strong>{illumination.toFixed(0)}%</strong></div>
          <p className="phase-note">{phase.note}</p>
          <div className="moon-reason"><span>为什么会变？</span><p>月球始终有一半被太阳照亮。随着月球绕地球公转，我们从地球看到的亮面比例发生变化，于是形成不同月相。</p></div>
          <div className="moon-sequence"><span>一个月相周期</span><div><b>新月</b><i>→</i><b>上弦</b><i>→</i><b>满月</b><i>→</i><b>下弦</b></div><small>约 29.5 天回到相近位置</small></div>
        </aside>
      </div>
    </section>
  );
}
