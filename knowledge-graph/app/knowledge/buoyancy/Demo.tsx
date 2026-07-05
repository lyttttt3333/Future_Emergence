"use client";

import type { PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

type MaterialId = "foam" | "wood" | "ice" | "iron" | "gold";

type Material = {
  id: MaterialId;
  label: string;
  symbol: string;
  density: number;
  texture: string;
  note: string;
};

const materials: Material[] = [
  { id: "foam", label: "塑料泡沫", symbol: "EPS", density: 50, texture: "颗粒发泡", note: "非常轻，只需排开少量水就能平衡重力。" },
  { id: "wood", label: "松木", symbol: "WOOD", density: 520, texture: "天然木纹", note: "完全按入水中时，浮力会明显大于重力。" },
  { id: "ice", label: "冰块", symbol: "ICE", density: 917, texture: "半透明冰晶", note: "约九成体积浸在水中，这正是冰山露出一小部分的原因。" },
  { id: "iron", label: "铁块", symbol: "Fe", density: 7870, texture: "深灰金属", note: "即使完全浸没，浮力仍远小于重力，最终沉底。" },
  { id: "gold", label: "金块", symbol: "Au", density: 19320, texture: "金色金属", note: "相同体积下质量最大，会快速沉到底部。" },
];

const WATER_DENSITY = 1000;
const GRAVITY = 9.8;
const OBJECT_VOLUME = 0.001;
const FALLBACK_TANK_HEIGHT = 420;
const FALLBACK_OBJECT_HEIGHT = 78;
const PIXELS_PER_METER = 68;

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, value));
}

export default function BuoyancyDemo() {
  const [materialId, setMaterialId] = useState<MaterialId>("wood");
  const [position, setPosition] = useState(28);
  const [velocity, setVelocity] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [motionVersion, setMotionVersion] = useState(0);
  const [simulationSize, setSimulationSize] = useState({ tankHeight: FALLBACK_TANK_HEIGHT, objectHeight: FALLBACK_OBJECT_HEIGHT });
  const tankRef = useRef<HTMLDivElement>(null);
  const objectRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef(position);
  const velocityRef = useRef(velocity);
  const draggingRef = useRef(false);
  const dragOffsetRef = useRef(0);

  const material = materials.find((item) => item.id === materialId) ?? materials[1];
  const mass = material.density * OBJECT_VOLUME;
  const weight = mass * GRAVITY;

  const simulationGeometry = useMemo(() => ({
    ...simulationSize,
    waterline: simulationSize.tankHeight * 0.235,
    bottomTop: simulationSize.tankHeight - simulationSize.objectHeight - 13,
  }), [simulationSize]);

  const forcesAt = useCallback((top: number, isHeld: boolean) => {
    const { objectHeight, waterline, bottomTop } = simulationGeometry;
    const immersion = clamp((top + objectHeight - waterline) / objectHeight, 0, 1);
    const displacedVolume = OBJECT_VOLUME * immersion;
    const buoyancy = WATER_DENSITY * GRAVITY * displacedVolume;
    const atBottom = top >= bottomTop - 0.75;
    const support = atBottom && weight > buoyancy ? weight - buoyancy : 0;
    const netUp = buoyancy + support - weight;
    const handForceUp = isHeld ? weight - buoyancy - support : 0;
    return { immersion, displacedVolume, buoyancy, support, netUp, handForceUp, atBottom, bottomTop };
  }, [simulationGeometry, weight]);

  function updatePosition(next: number) {
    positionRef.current = next;
    setPosition(next);
  }

  function updateVelocity(next: number) {
    velocityRef.current = next;
    setVelocity(next);
  }

  function chooseMaterial(nextId: MaterialId) {
    setMaterialId(nextId);
    draggingRef.current = false;
    setDragging(false);
    updatePosition(18);
    updateVelocity(0);
    setMotionVersion((version) => version + 1);
  }

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    const objectBox = objectRef.current?.getBoundingClientRect();
    if (!objectBox) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragOffsetRef.current = event.clientY - objectBox.top;
    draggingRef.current = true;
    setDragging(true);
    updateVelocity(0);
  }

  function handlePointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!draggingRef.current || !tankRef.current) return;
    const tankBox = tankRef.current.getBoundingClientRect();
    updatePosition(clamp(event.clientY - tankBox.top - dragOffsetRef.current, 0, simulationGeometry.bottomTop));
  }

  function releasePointer(event: ReactPointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);
    draggingRef.current = false;
    setDragging(false);
    setMotionVersion((version) => version + 1);
  }

  useEffect(() => {
    const tank = tankRef.current;
    const object = objectRef.current;
    if (!tank || !object) return;
    const observer = new ResizeObserver(() => {
      const next = {
        tankHeight: tank.getBoundingClientRect().height,
        objectHeight: object.getBoundingClientRect().height,
      };
      setSimulationSize((current) => (
        Math.abs(current.tankHeight - next.tankHeight) < 0.5 && Math.abs(current.objectHeight - next.objectHeight) < 0.5
          ? current
          : next
      ));
    });
    observer.observe(tank);
    observer.observe(object);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (dragging) return;
    let animationFrame = 0;
    let lastTime: number | null = null;
    let restingFrames = 0;

    const animate = (now: number) => {
      const deltaTime = lastTime === null ? 0.016 : Math.min(0.032, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const currentPosition = positionRef.current;
      const currentForces = forcesAt(currentPosition, false);
      let nextVelocity = velocityRef.current;
      let nextPosition = currentPosition;

      if (currentForces.atBottom && weight > currentForces.buoyancy) {
        nextPosition = currentForces.bottomTop;
        nextVelocity = 0;
        restingFrames += 1;
      } else {
        const accelerationDown = (weight - currentForces.buoyancy) / mass;
        nextVelocity += accelerationDown * deltaTime;
        const damping = 0.75 + currentForces.immersion * 5.4;
        nextVelocity *= Math.exp(-damping * deltaTime);
        nextVelocity = clamp(nextVelocity, -3.2, 3.2);
        nextPosition += nextVelocity * PIXELS_PER_METER * deltaTime;
        const { bottomTop } = simulationGeometry;
        if (nextPosition >= bottomTop) {
          nextPosition = bottomTop;
          nextVelocity = 0;
        } else if (nextPosition <= 0) {
          nextPosition = 0;
          nextVelocity = Math.max(0, nextVelocity);
        }
        const nextForces = forcesAt(nextPosition, false);
        if (Math.abs(nextVelocity) < 0.012 && Math.abs(nextForces.netUp) < 0.015) restingFrames += 1;
        else restingFrames = 0;
      }

      positionRef.current = nextPosition;
      velocityRef.current = nextVelocity;
      setPosition(nextPosition);
      setVelocity(nextVelocity);
      if (restingFrames < 10 && !draggingRef.current) animationFrame = requestAnimationFrame(animate);
    };

    animationFrame = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animationFrame);
  }, [dragging, forcesAt, mass, materialId, motionVersion, simulationGeometry, weight]);

  const metrics = forcesAt(position, dragging);
  const fullBuoyancy = WATER_DENSITY * GRAVITY * OBJECT_VOLUME;
  const maxForce = Math.max(weight, fullBuoyancy, metrics.support, 0.1);
  const forceScale = (value: number) => `${Math.max(2, (value / maxForce) * 100)}%`;
  const status = useMemo(() => {
    if (dragging) {
      if (metrics.handForceUp > 0.05) return "手指向上拉住";
      if (metrics.handForceUp < -0.05) return "手指向下按住";
      return "手指保持平衡";
    }
    if (metrics.atBottom && metrics.support > 0.05) return "沉底，支持力平衡";
    if (velocity < -0.025) return "正在上浮";
    if (velocity > 0.025) return "正在下沉";
    if (metrics.immersion > 0 && metrics.immersion < 1) return "漂浮平衡";
    return "受力接近平衡";
  }, [dragging, metrics.atBottom, metrics.handForceUp, metrics.immersion, metrics.support, velocity]);
  const comparison = metrics.buoyancy > weight + 0.03 ? "F浮 > G" : metrics.buoyancy < weight - 0.03 ? "F浮 < G" : "F浮 = G";
  const observation = dragging
    ? metrics.handForceUp < -0.05
      ? `你正向下按住${material.label}。${comparison}，松手后它会向上运动。`
      : metrics.handForceUp > 0.05
        ? `你正向上拉住${material.label}。${comparison}，松手后它会继续下沉。`
        : "手指外力接近 0，此处浮力与重力几乎平衡。"
    : metrics.atBottom && metrics.support > 0.05
      ? `${material.label}已经沉底：水的浮力和底部支持力共同平衡重力。`
      : `${material.label}${status}；当前浸没比例为 ${(metrics.immersion * 100).toFixed(0)}%。`;

  return (
    <section className="demo buoyancy-demo advanced-buoyancy">
      <div className="demo-title-row">
        <div><span className="eyebrow">PHYSICS ENGINE · ARCHIMEDES</span><h2>浮力实验室</h2><p>抓住物体上下拖动，再松手，观察它如何根据实时受力运动。</p></div>
        <div className={`result-pill ${dragging ? "state-neutral" : metrics.atBottom ? "state-sink" : "state-float"}`}><i /> <strong>{status}</strong></div>
      </div>

      <div className="material-shelf" aria-label="选择实验材料">
        {materials.map((item) => (
          <button className={`material-card material-${item.id} ${item.id === materialId ? "active" : ""}`} key={item.id} onClick={() => chooseMaterial(item.id)}>
            <span className="material-swatch"><b>{item.symbol}</b></span>
            <span><strong>{item.label}</strong><small>ρ = {item.density.toLocaleString()} kg/m³</small></span>
            <i>{item.texture}</i>
          </button>
        ))}
      </div>

      <div className="physics-lab-layout">
        <div className="physics-tank-card">
          <div className="tank-toolbar"><span>水面以上：F浮 = 0</span><strong>清水 ρ水 = 1,000 kg/m³</strong><small>手指拖动物体 ↕</small></div>
          <div className="physics-tank" ref={tankRef}>
            <div className="physics-air"><span>AIR</span></div>
            <div className="physics-water"><span>WATER</span><i /><i /><i /></div>
            <div className="depth-ruler"><span>0%</span><span>50%</span><span>100%</span></div>
            <div
              ref={objectRef}
              className={`physical-object material-${material.id} ${dragging ? "is-held" : ""}`}
              style={{ top: `${position}px` }}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={releasePointer}
              onPointerCancel={releasePointer}
              role="slider"
              aria-label={`拖动${material.label}改变浸水深度`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(metrics.immersion * 100)}
              tabIndex={0}
            >
              <span>{material.symbol}</span><strong>{material.label}</strong><small>{material.density.toLocaleString()}</small>
            </div>
            <div className="live-force force-buoyancy" style={{ top: `${position + 4}px`, opacity: metrics.buoyancy > 0.02 ? 1 : 0 }}><b>↑</b><span>F浮 {metrics.buoyancy.toFixed(2)} N</span></div>
            <div className="live-force force-weight" style={{ top: `${position + 49}px` }}><b>↓</b><span>G {weight.toFixed(2)} N</span></div>
            {metrics.support > 0.03 ? <div className="support-force"><b>↑</b><span>N {metrics.support.toFixed(2)} N</span></div> : null}
            <div className="tank-floor"><span>容器底部</span></div>
          </div>
          <div className="physics-observation"><span>{dragging ? "☝" : metrics.atBottom ? "▰" : velocity < 0 ? "↑" : "↓"}</span><p><small>实时判断 · {comparison}</small><strong>{observation}</strong></p></div>
        </div>

        <aside className="force-console">
          <div className="material-readout"><span className={`mini-material material-${material.id}`}>{material.symbol}</span><p><small>当前材料</small><strong>{material.label}</strong><em>{material.note}</em></p></div>
          <div className="constant-card"><span>固定条件</span><div><small>重力加速度 g</small><strong>9.8 N/kg</strong></div><div><small>物体体积 V物</small><strong>1.000 L</strong></div><p>选定材料后，质量和重力 G 固定；拖动只改变排水体积与浮力。</p></div>
          <div className="force-meter-card">
            <span>实时受力</span>
            <div className="force-meter weight"><p><small>重力 G（固定）</small><strong>{weight.toFixed(2)} N</strong></p><i><b style={{ width: forceScale(weight) }} /></i></div>
            <div className="force-meter buoyancy"><p><small>浮力 F浮（变化）</small><strong>{metrics.buoyancy.toFixed(2)} N</strong></p><i><b style={{ width: forceScale(metrics.buoyancy) }} /></i></div>
            <div className="force-meter support"><p><small>支持力 N（触底才有）</small><strong>{metrics.support.toFixed(2)} N</strong></p><i><b style={{ width: forceScale(metrics.support) }} /></i></div>
            {dragging ? <div className="hand-force-readout"><span>手指外力</span><strong>{Math.abs(metrics.handForceUp).toFixed(2)} N · {metrics.handForceUp > 0.03 ? "向上" : metrics.handForceUp < -0.03 ? "向下" : "≈ 0"}</strong></div> : null}
          </div>
          <div className="live-formula-card">
            <span>这一刻的公式</span>
            <code>V排 = 1.000 L × {(metrics.immersion * 100).toFixed(0)}%</code>
            <code>= {(metrics.displacedVolume * 1000).toFixed(3)} L</code>
            <code>F浮 = ρ水 × g × V排</code>
            <code>= 1000 × 9.8 × {metrics.displacedVolume.toFixed(6)}</code>
            <strong>F浮 = {metrics.buoyancy.toFixed(2)} N</strong>
            <div><small>向上合力 F合 = F浮 + N − G</small><b>{metrics.netUp > 0 ? "+" : ""}{metrics.netUp.toFixed(2)} N</b></div>
          </div>
        </aside>
      </div>
    </section>
  );
}
