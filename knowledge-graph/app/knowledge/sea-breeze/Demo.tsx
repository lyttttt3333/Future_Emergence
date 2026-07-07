"use client";

import type { CSSProperties } from "react";
import { useState } from "react";

function temperatureAt(hour: number) {
  const land = 22 + 10 * Math.sin(((hour - 8) / 24) * Math.PI * 2);
  const sea = 22 + 3 * Math.sin(((hour - 11) / 24) * Math.PI * 2);
  return { land, sea };
}

export default function SeaBreezeDemo() {
  const [hour, setHour] = useState(14);
  const { land, sea } = temperatureAt(hour);
  const seaBreeze = land >= sea;
  const isDay = hour >= 6 && hour < 18;
  const difference = Math.abs(land - sea);
  const strength = difference > 7 ? "明显" : difference > 3 ? "中等" : "微弱";
  const celestialProgress = isDay ? (hour - 6) / 12 : hour >= 18 ? (hour - 18) / 12 : (hour + 6) / 12;
  const celestialLeft = 8 + celestialProgress * 78;
  const celestialTop = 20 + Math.abs(celestialProgress - 0.5) * 90;

  return (
    <section className={`demo sea-breeze-demo ${isDay ? "is-day" : "is-night"}`}>
      <div className="demo-title-row geography-title">
        <div><span className="eyebrow geography-eyebrow">GEOGRAPHY · THERMAL CIRCULATION</span><h2>海陆风模型</h2><p>拖动时间，观察海洋和陆地升温、降温速度不同带来的热力环流。</p></div>
        <div className="breeze-status"><span>{seaBreeze ? "海 → 陆" : "陆 → 海"}</span><strong>{seaBreeze ? "海风" : "陆风"}</strong><small>环流强度：{strength}</small></div>
      </div>

      <div className="geography-layout">
        <div className="coast-model-card">
          <div className="time-controller">
            <button onClick={() => setHour(14)}>☀ 午后海风</button>
            <div><span>{String(hour).padStart(2,"0")}:00</span><input aria-label="一天中的时间" type="range" min="0" max="23" value={hour} onChange={(event) => setHour(Number(event.target.value))} /><small><b>00:00</b><b>06:00</b><b>12:00</b><b>18:00</b><b>23:00</b></small></div>
            <button onClick={() => setHour(2)}>☾ 深夜陆风</button>
          </div>

          <div className="coast-scene">
            <div className="celestial-body" style={{ left: `${celestialLeft}%`, top: `${celestialTop}px` } as CSSProperties}>{isDay ? "☀" : "☾"}</div>
            <div className="geo-cloud cloud-one">☁</div><div className="geo-cloud cloud-two">☁</div>
            <div className="sea-zone"><span>海洋</span><small>比热容大 · 升降温慢</small><i /><i /><i /></div>
            <div className="land-zone"><span>陆地</span><small>比热容小 · 升降温快</small><div className="hills">▲ ▲</div></div>
            <svg className="wind-circulation" viewBox="0 0 800 380" preserveAspectRatio="none" aria-label={seaBreeze ? "白天海风热力环流" : "夜间陆风热力环流"}>
              <defs><marker id="windArrow" markerWidth="8" markerHeight="8" refX="5" refY="3" orient="auto"><path d="M0,0 L0,6 L6,3 z" fill="currentColor" /></marker></defs>
              {seaBreeze ? (
                <>
                  <path className="surface-wind" d="M 185 300 C 300 315, 420 315, 585 295" markerEnd="url(#windArrow)" />
                  <path className="return-wind" d="M 585 110 C 450 70, 315 75, 190 125" markerEnd="url(#windArrow)" />
                  <path className="vertical-wind warm" d="M 610 275 C 620 225, 620 175, 590 120" markerEnd="url(#windArrow)" />
                  <path className="vertical-wind cool" d="M 175 130 C 145 180, 145 235, 170 282" markerEnd="url(#windArrow)" />
                </>
              ) : (
                <>
                  <path className="surface-wind" d="M 600 300 C 480 315, 350 315, 190 295" markerEnd="url(#windArrow)" />
                  <path className="return-wind" d="M 190 110 C 330 70, 470 75, 600 125" markerEnd="url(#windArrow)" />
                  <path className="vertical-wind warm" d="M 175 275 C 160 225, 165 170, 195 120" markerEnd="url(#windArrow)" />
                  <path className="vertical-wind cool" d="M 605 130 C 630 185, 625 235, 600 282" markerEnd="url(#windArrow)" />
                </>
              )}
            </svg>
            <div className={`pressure-label sea-pressure ${seaBreeze ? "high" : "low"}`}><small>{sea.toFixed(1)}°C</small><strong>{seaBreeze ? "高压" : "低压"}</strong></div>
            <div className={`pressure-label land-pressure ${seaBreeze ? "low" : "high"}`}><small>{land.toFixed(1)}°C</small><strong>{seaBreeze ? "低压" : "高压"}</strong></div>
            <div className="surface-wind-label">近地面：{seaBreeze ? "海洋 → 陆地" : "陆地 → 海洋"}</div>
          </div>
        </div>

        <aside className="geography-explainer">
          <div className="temperature-compare"><span>温差 ΔT</span><strong>{difference.toFixed(1)}°C</strong><small>温差越大，环流通常越明显</small></div>
          <div className="cause-chain">
            <span>形成过程</span>
            <div><b>01</b><p><strong>{seaBreeze ? "陆地升温更快" : "陆地降温更快"}</strong><small>{seaBreeze ? `陆地 ${land.toFixed(1)}°C，比海面更热` : `陆地 ${land.toFixed(1)}°C，比海面更冷`}</small></p></div>
            <i>↓</i>
            <div><b>02</b><p><strong>{seaBreeze ? "陆地空气受热上升" : "海面空气较暖上升"}</strong><small>暖空气密度较小，近地面形成低压</small></p></div>
            <i>↓</i>
            <div><b>03</b><p><strong>空气从高压流向低压</strong><small>近地面形成{seaBreeze ? "海风" : "陆风"}，高空反向补偿</small></p></div>
          </div>
          <div className="geo-equation"><span>核心判断</span><code>温度高 → 空气上升 → 近地面低压</code><code>温度低 → 空气下沉 → 近地面高压</code><strong>{seaBreeze ? "今天此刻：海洋（高压）→ 陆地（低压）" : "今天此刻：陆地（高压）→ 海洋（低压）"}</strong></div>
        </aside>
      </div>
    </section>
  );
}
