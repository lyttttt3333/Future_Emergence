const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d");

const W = 960;
const H = 540;
const PLAYER_X = 230;
const ASSET_ROOT = "../Ski_Adventure_Assets";

const assetPaths = {
  skierIdle: `${ASSET_ROOT}/characters/skier_idle.svg`,
  skierJump: `${ASSET_ROOT}/characters/skier_jump.svg`,
  skierCrouch: `${ASSET_ROOT}/characters/skier_crouch.svg`,
  skierTumble: `${ASSET_ROOT}/characters/skier_tumble.svg`,
  penguin: `${ASSET_ROOT}/helpers/penguin_slide.svg`,
  yeti: `${ASSET_ROOT}/helpers/yeti_runner.svg`,
  eagle: `${ASSET_ROOT}/helpers/eagle_glider.svg`,
  snowmobile: `${ASSET_ROOT}/helpers/snowmobile.svg`,
  rock: `${ASSET_ROOT}/obstacles/rock.svg`,
  stump: `${ASSET_ROOT}/obstacles/stump.svg`,
  iceSpike: `${ASSET_ROOT}/obstacles/ice_spike.svg`,
  star: `${ASSET_ROOT}/items/star_coin.svg`,
  cocoa: `${ASSET_ROOT}/items/hot_cocoa.svg`,
  flag: `${ASSET_ROOT}/items/boost_flag.svg`,
  cabin: `${ASSET_ROOT}/scenery/cabin.svg`,
  pine: `${ASSET_ROOT}/scenery/pine_tree.svg`,
  mountain: `${ASSET_ROOT}/scenery/mountain_back.svg`,
  avalanche: `${ASSET_ROOT}/scenery/avalanche_wall.svg`,
  cloud: `${ASSET_ROOT}/scenery/cloud.svg`,
};

const images = {};
const loadImage = (key, src) =>
  new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
    images[key] = img;
  });

const rand = (min, max) => min + Math.random() * (max - min);
const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
const rectsOverlap = (a, b) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

let dpr = 1;
function resizeCanvas() {
  dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
resizeCanvas();
window.addEventListener("resize", resizeCanvas);

const input = {
  holding: false,
  jumpQueued: false,
};

function queueJump() {
  if (state && !state.started) {
    state.started = true;
  }
  input.jumpQueued = true;
  input.holding = true;
}

window.addEventListener("keydown", (event) => {
  if (["Space", "ArrowUp", "KeyW"].includes(event.code)) {
    event.preventDefault();
    queueJump();
  }
  if (event.code === "KeyR") {
    reset();
  }
});

window.addEventListener("keyup", (event) => {
  if (["Space", "ArrowUp", "KeyW"].includes(event.code)) {
    input.holding = false;
  }
});

canvas.addEventListener("pointerdown", (event) => {
  event.preventDefault();
  canvas.setPointerCapture(event.pointerId);
  queueJump();
});

canvas.addEventListener("pointerup", () => {
  input.holding = false;
});

canvas.addEventListener("pointercancel", () => {
  input.holding = false;
});

let state;

function reset() {
  state = {
    running: true,
    started: false,
    time: 0,
    world: 0,
    speed: 268,
    score: 0,
    stars: 0,
    distance: 0,
    combo: 1,
    avalancheGap: 210,
    nextSpawn: 500,
    entities: [],
    particles: [],
    toast: "点击 / 空格开始滑行",
    toastTimer: 2.6,
    screenShake: 0,
    player: {
      y: 300,
      vy: 0,
      grounded: false,
      rotation: 0,
      lastFlip: 0,
      mount: null,
      mountTimer: 0,
      boostTimer: 0,
      hurtTimer: 0,
    },
  };
}

function terrain(worldX) {
  return (
    385 +
    Math.sin(worldX * 0.004) * 42 +
    Math.sin(worldX * 0.010 + 1.7) * 20 +
    Math.sin(worldX * 0.0018 + 4) * 28
  );
}

function terrainAngle(worldX) {
  const left = terrain(worldX - 6);
  const right = terrain(worldX + 6);
  return Math.atan2(right - left, 12);
}

function spawnEntity() {
  const roll = Math.random();
  const x = state.world + W + rand(80, 300);
  const ground = terrain(x);
  let entity;

  if (roll < 0.38) {
    const options = [
      ["rock", 54, 46],
      ["stump", 48, 48],
      ["iceSpike", 54, 52],
    ];
    const [kind, w, h] = options[Math.floor(Math.random() * options.length)];
    entity = { kind, group: "obstacle", x, y: ground - h + 8, w, h, used: false };
  } else if (roll < 0.68) {
    const kind = Math.random() < 0.78 ? "star" : "cocoa";
    entity = {
      kind,
      group: "item",
      x,
      y: ground - rand(110, 180),
      w: kind === "star" ? 38 : 42,
      h: kind === "star" ? 38 : 42,
      used: false,
    };
  } else {
    const options = [
      ["penguin", 76, 60],
      ["yeti", 80, 78],
      ["eagle", 92, 58],
      ["snowmobile", 96, 60],
    ];
    const [kind, w, h] = options[Math.floor(Math.random() * options.length)];
    entity = { kind, group: "helper", x, y: ground - h + 10, w, h, used: false };
  }

  state.entities.push(entity);
  state.nextSpawn = x + rand(190, 360);
}

function update(dt) {
  state.time += dt;
  state.toastTimer = Math.max(0, state.toastTimer - dt);
  state.screenShake = Math.max(0, state.screenShake - dt * 10);
  updateParticles(dt);
  if (!state.started) return;
  if (!state.running) return;

  const p = state.player;
  const mountBoost = {
    penguin: 38,
    yeti: 22,
    eagle: 52,
    snowmobile: 82,
  }[p.mount] ?? 0;
  const cocoaBoost = p.boostTimer > 0 ? 70 : 0;
  const slope = terrainAngle(state.world + PLAYER_X);

  state.speed += (Math.sin(slope) * 90 + mountBoost + cocoaBoost - 12) * dt;
  state.speed = clamp(state.speed, 220, 650);
  state.world += state.speed * dt;
  state.distance = Math.floor(state.world / 10);
  state.score += dt * (12 + state.speed / 26) * state.combo;

  p.mountTimer -= dt;
  p.boostTimer -= dt;
  p.hurtTimer -= dt;
  if (p.mountTimer <= 0) p.mount = null;

  const ground = terrain(state.world + PLAYER_X);
  if (input.jumpQueued && p.grounded) {
    p.vy = p.mount === "eagle" ? -650 : -500;
    p.grounded = false;
    p.lastFlip = Math.floor(Math.abs(p.rotation) / (Math.PI * 2));
  }
  input.jumpQueued = false;

  if (!p.grounded && input.holding) {
    p.rotation += (p.mount === "snowmobile" ? 4.1 : 6.3) * dt;
  }

  if (!p.grounded) {
    p.vy += 1050 * dt;
    p.y += p.vy * dt;
    if (p.y >= ground - 62) {
      p.y = ground - 62;
      p.vy = 0;
      p.grounded = true;
      const flips = Math.floor(Math.abs(p.rotation) / (Math.PI * 2)) - p.lastFlip;
      const landing = Math.abs((p.rotation % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2));
      if (flips > 0 && (landing < 0.82 || landing > Math.PI * 2 - 0.82)) {
        state.score += flips * 180 * state.combo;
        state.combo = clamp(state.combo + flips, 1, 8);
        state.speed += flips * 22;
      } else if (flips > 0) {
        stumble(30);
      }
      p.rotation = slope;
    }
  } else {
    p.y = ground - 62;
    p.rotation += (slope - p.rotation) * clamp(dt * 12, 0, 1);
  }

  while (state.nextSpawn < state.world + W + 320) spawnEntity();
  for (const entity of state.entities) {
    const screenX = entity.x - state.world;
    if (screenX < -180) entity.used = true;
    if (entity.used) continue;

    const playerBox = {
      x: PLAYER_X - 34,
      y: p.y - 10,
      w: 66,
      h: p.mount ? 76 : 60,
    };
    const box = { x: screenX, y: entity.y, w: entity.w, h: entity.h };
    if (rectsOverlap(playerBox, box)) handleCollision(entity);
  }
  state.entities = state.entities.filter((entity) => !entity.used);

  state.avalancheGap += (p.grounded ? 8 : 3) * dt;
  state.avalancheGap -= Math.max(0, state.speed - 500) * 0.02 * dt;
  state.avalancheGap = clamp(state.avalancheGap, -18, 240);
  if (state.avalancheGap <= 0) {
    state.running = false;
  }

  if (p.grounded && Math.random() < 0.72) {
    state.particles.push({
      x: PLAYER_X - 34 + rand(-8, 6),
      y: p.y + 44 + rand(-4, 5),
      vx: rand(-95, -35),
      vy: rand(-28, 12),
      r: rand(2, 5),
      life: rand(0.35, 0.75),
      color: "rgba(255,255,255,0.92)",
    });
  }
}

function handleCollision(entity) {
  entity.used = true;
  const p = state.player;
  if (entity.group === "item") {
    if (entity.kind === "star") {
      state.stars += 1;
      state.score += 100 * state.combo;
      state.combo = clamp(state.combo + 0.25, 1, 8);
      popToast("+ 星星金币");
      burst(entity.x - state.world + entity.w / 2, entity.y + entity.h / 2, "#ffd354", 14);
    } else {
      p.boostTimer = 5.5;
      state.score += 80;
      popToast("热可可加速！");
      burst(entity.x - state.world + entity.w / 2, entity.y + entity.h / 2, "#ff6b6b", 12);
    }
    return;
  }

  if (entity.group === "helper") {
    p.mount = entity.kind;
    p.mountTimer = entity.kind === "snowmobile" ? 8 : 6.5;
    state.score += 160;
    state.speed += entity.kind === "snowmobile" ? 85 : 42;
    popToast(`${entity.kind.toUpperCase()} 助力上车`);
    burst(entity.x - state.world + entity.w / 2, entity.y + entity.h / 2, "#7ee0ff", 18);
    return;
  }

  if (entity.group === "obstacle") {
    const canBreak = p.mount === "yeti" || p.mount === "snowmobile";
    if (canBreak) {
      state.score += 140 * state.combo;
      state.speed += 18;
      popToast("撞碎障碍！");
      burst(entity.x - state.world + entity.w / 2, entity.y + entity.h / 2, "#ffffff", 16);
      return;
    }
    stumble(44);
  }
}

function stumble(amount) {
  const p = state.player;
  p.hurtTimer = 0.65;
  p.vy = -280;
  p.grounded = false;
  p.rotation += 0.8;
  state.combo = 1;
  state.speed = Math.max(210, state.speed - 80);
  state.avalancheGap -= amount;
  state.screenShake = 1;
  popToast("小心障碍！");
  burst(PLAYER_X, p.y + 36, "#ff6b6b", 18);
}

function popToast(text) {
  state.toast = text;
  state.toastTimer = 1.15;
}

function burst(x, y, color, count) {
  for (let i = 0; i < count; i += 1) {
    state.particles.push({
      x,
      y,
      vx: rand(-110, 110),
      vy: rand(-130, 35),
      r: rand(2, 6),
      life: rand(0.35, 0.85),
      color,
    });
  }
}

function updateParticles(dt) {
  if (!state?.particles) return;
  for (const p of state.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 160 * dt;
    p.life -= dt;
    p.r *= 0.992;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
}

function drawImage(key, x, y, w, h, rotation = 0, alpha = 1) {
  const img = images[key];
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate(rotation);
  if (img?.complete && img.naturalWidth !== 0) {
    ctx.drawImage(img, -w / 2, -h / 2, w, h);
  } else {
    ctx.fillStyle = "#ff6b6b";
    ctx.fillRect(-w / 2, -h / 2, w, h);
  }
  ctx.restore();
}

function draw() {
  ctx.clearRect(0, 0, W, H);
  ctx.save();
  if (state.screenShake > 0) {
    ctx.translate(rand(-5, 5) * state.screenShake, rand(-4, 4) * state.screenShake);
  }
  drawSky();
  drawTerrain();
  drawEntities();
  drawAvalanche();
  drawPlayer();
  drawParticles();
  drawForeground();
  drawHud();
  drawVignette();
  if (!state.started && state.running) drawStartOverlay();
  if (!state.running) drawGameOver();
  ctx.restore();
}

function drawSky() {
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, "#55c9ff");
  sky.addColorStop(0.42, "#bcefff");
  sky.addColorStop(0.72, "#f2fbff");
  sky.addColorStop(1, "#fff5de");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  const sun = ctx.createRadialGradient(790, 76, 8, 790, 76, 92);
  sun.addColorStop(0, "rgba(255,246,174,0.95)");
  sun.addColorStop(0.42, "rgba(255,211,84,0.36)");
  sun.addColorStop(1, "rgba(255,211,84,0)");
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(790, 76, 92, 0, Math.PI * 2);
  ctx.fill();

  for (let i = 0; i < 7; i += 1) {
    const x = ((i * 260 - state.world * 0.12) % 1160) - 120;
    const y = 46 + Math.sin(i * 1.7) * 22;
    drawImage("cloud", x, y, 142 + (i % 2) * 34, 78 + (i % 2) * 12, 0, 0.68);
  }

  for (let i = 0; i < 4; i += 1) {
    const x = ((i * 360 - state.world * 0.2) % 1260) - 220;
    drawImage("mountain", x, 178 + (i % 2) * 18, 380, 188, 0, 0.64);
  }

  for (let i = 0; i < 6; i += 1) {
    const x = ((i * 310 - state.world * 0.36) % 1240) - 120;
    drawImage(i % 4 === 0 ? "cabin" : "pine", x, 290 + (i % 2) * 18, i % 4 === 0 ? 132 : 82, i % 4 === 0 ? 106 : 126, 0, 0.8);
  }

  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 16; i += 1) {
    const x = ((i * 91 - state.world * 1.25) % 1050) - 80;
    const y = 95 + ((i * 37 + state.world * 0.03) % 220);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 42, y + 10);
    ctx.stroke();
  }
}

function drawTerrain() {
  ctx.beginPath();
  ctx.moveTo(0, H);
  for (let x = 0; x <= W + 12; x += 12) {
    ctx.lineTo(x, terrain(state.world + x));
  }
  ctx.lineTo(W, H);
  ctx.closePath();
  const snow = ctx.createLinearGradient(0, 270, 0, H);
  snow.addColorStop(0, "#ffffff");
  snow.addColorStop(0.58, "#f5fcff");
  snow.addColorStop(1, "#c7edfb");
  ctx.fillStyle = snow;
  ctx.fill();

  ctx.beginPath();
  for (let x = 0; x <= W + 12; x += 12) {
    const y = terrain(state.world + x);
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.strokeStyle = "#16405d";
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.strokeStyle = "rgba(66, 183, 232, 0.28)";
  ctx.lineWidth = 3;
  for (let i = 0; i < 9; i += 1) {
    const x = ((i * 160 - state.world * 0.8) % 1120) - 80;
    const y = terrain(state.world + x) + 28 + (i % 3) * 14;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 42, y + 12, x + 98, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(255,255,255,0.72)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 14; i += 1) {
    const x = ((i * 118 - state.world * 1.35) % 1180) - 100;
    const y = terrain(state.world + x) + 52 + (i % 4) * 18;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 48, y + 8, x + 122, y - 2);
    ctx.stroke();
  }
}

function drawEntities() {
  for (const entity of state.entities) {
    const x = entity.x - state.world;
    const key = entity.kind === "iceSpike" ? "iceSpike" : entity.kind;
    const bob = entity.group === "item" ? Math.sin(state.time * 5 + entity.x) * 6 : 0;
    if (entity.group === "item") {
      const glow = ctx.createRadialGradient(x + entity.w / 2, entity.y + entity.h / 2 + bob, 4, x + entity.w / 2, entity.y + entity.h / 2 + bob, 42);
      glow.addColorStop(0, "rgba(255, 226, 94, 0.48)");
      glow.addColorStop(1, "rgba(255, 226, 94, 0)");
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x + entity.w / 2, entity.y + entity.h / 2 + bob, 42, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillStyle = "rgba(20, 61, 88, 0.16)";
      ctx.beginPath();
      ctx.ellipse(x + entity.w / 2, entity.y + entity.h - 4, entity.w * 0.45, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    drawImage(key, x, entity.y + bob, entity.w, entity.h);
  }
}

function drawAvalanche() {
  const x = PLAYER_X - state.avalancheGap - 122;
  drawImage("avalanche", x, 140, 132, 292, Math.sin(state.time * 2) * 0.04, 0.92);
  ctx.fillStyle = "rgba(236, 248, 255, 0.34)";
  for (let i = 0; i < 12; i += 1) {
    const px = x + 82 + Math.sin(state.time * 4 + i) * 28 + i * 9;
    const py = 180 + ((state.time * 90 + i * 37) % 220);
    ctx.beginPath();
    ctx.arc(px, py, 4 + (i % 4), 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPlayer() {
  const p = state.player;
  const hurtShake = p.hurtTimer > 0 ? Math.sin(state.time * 42) * 4 : 0;
  const x = PLAYER_X + hurtShake;
  const y = p.y;

  if (p.mount) {
    const mountSize = {
      penguin: [82, 72, 15],
      yeti: [88, 90, 5],
      eagle: [118, 82, -18],
      snowmobile: [112, 74, 12],
    }[p.mount];
    drawImage(p.mount, x - mountSize[0] / 2 + 8, y + mountSize[2], mountSize[0], mountSize[1], p.grounded ? terrainAngle(state.world + PLAYER_X) * 0.4 : 0);
  }

  const skierKey = p.hurtTimer > 0 ? "skierTumble" : !p.grounded ? "skierJump" : input.holding ? "skierCrouch" : "skierIdle";
  ctx.fillStyle = "rgba(16, 54, 82, 0.18)";
  ctx.beginPath();
  ctx.ellipse(x - 2, y + 51, 62, 13, -0.08, 0, Math.PI * 2);
  ctx.fill();
  drawImage(skierKey, x - 50, y - 48, 96, 96, p.rotation);

  if (p.boostTimer > 0) {
    ctx.fillStyle = "rgba(255, 211, 84, 0.5)";
    ctx.beginPath();
    ctx.ellipse(x - 26, y + 45, 46, 12, -0.15, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawParticles() {
  for (const p of state.particles) {
    ctx.globalAlpha = clamp(p.life * 1.8, 0, 1);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function drawForeground() {
  const grad = ctx.createLinearGradient(0, H - 96, 0, H);
  grad.addColorStop(0, "rgba(255,255,255,0)");
  grad.addColorStop(1, "rgba(202,238,250,0.68)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, H - 110, W, 110);
}

function drawHud() {
  ctx.save();
  ctx.font = "800 22px Inter, system-ui, sans-serif";
  ctx.fillStyle = "rgba(12, 42, 68, 0.34)";
  roundRect(18, 16, 286, 90, 24);
  ctx.fill();
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  roundRect(22, 20, 276, 78, 20);
  ctx.fill();
  ctx.fillStyle = "#16304d";
  ctx.fillText(`距离 ${state.distance} m`, 42, 52);
  ctx.fillText(`星星 ${state.stars}   x${state.combo.toFixed(1)}`, 42, 82);

  ctx.fillStyle = "rgba(12, 42, 68, 0.34)";
  roundRect(W - 263, 16, 242, 90, 24);
  ctx.fill();
  ctx.fillStyle = "rgba(255, 255, 255, 0.9)";
  roundRect(W - 255, 20, 232, 78, 20);
  ctx.fill();
  ctx.fillStyle = "#16304d";
  ctx.fillText(`分数 ${Math.floor(state.score)}`, W - 232, 52);
  ctx.fillText(`速度 ${Math.floor(state.speed)}`, W - 232, 82);

  if (state.player.mount) {
    ctx.fillStyle = "rgba(12, 42, 68, 0.30)";
    roundRect(329, 17, 306, 54, 20);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 211, 84, 0.92)";
    roundRect(334, 22, 296, 44, 18);
    ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,0.45)";
    roundRect(348, 54, 248 * clamp(state.player.mountTimer / 8, 0, 1), 5, 999);
    ctx.fill();
    ctx.fillStyle = "#16304d";
    ctx.fillText(`${state.player.mount.toUpperCase()} 助力 ${state.player.mountTimer.toFixed(1)}s`, 352, 51);
  }

  if (state.toastTimer > 0 && state.toast) {
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(17, 49, 75, 0.62)";
    roundRect(W / 2 - 160, 112, 320, 44, 18);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(state.toast, W / 2, 142);
  }
  ctx.restore();
}

function drawVignette() {
  const vignette = ctx.createRadialGradient(W / 2, H / 2, 180, W / 2, H / 2, 620);
  vignette.addColorStop(0, "rgba(255,255,255,0)");
  vignette.addColorStop(1, "rgba(8, 32, 54, 0.28)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);
}

function drawStartOverlay() {
  ctx.save();
  ctx.fillStyle = "rgba(13, 42, 66, 0.14)";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  roundRect(W / 2 - 208, 26, 416, 112, 24);
  ctx.fill();
  ctx.fillStyle = "#12314e";
  ctx.font = "900 30px Inter, system-ui, sans-serif";
  ctx.fillText("Ski Adventure", W / 2, 70);
  ctx.font = "800 16px Inter, system-ui, sans-serif";
  ctx.fillText("点击 / 空格跳跃，长按翻转", W / 2, 100);
  ctx.fillStyle = "#ff7b2f";
  roundRect(W / 2 - 72, 112, 144, 34, 999);
  ctx.fill();
  ctx.fillStyle = "white";
  ctx.fillText("开始", W / 2, 135);
  ctx.restore();
}

function drawGameOver() {
  ctx.save();
  ctx.fillStyle = "rgba(12, 31, 52, 0.62)";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "white";
  ctx.textAlign = "center";
  ctx.font = "900 58px Inter, system-ui, sans-serif";
  ctx.fillText("被雪崩追上啦！", W / 2, H / 2 - 24);
  ctx.font = "800 24px Inter, system-ui, sans-serif";
  ctx.fillText(`距离 ${state.distance} m · 分数 ${Math.floor(state.score)} · 星星 ${state.stars}`, W / 2, H / 2 + 24);
  ctx.fillText("按 R 或点击重新开始", W / 2, H / 2 + 66);
  ctx.restore();
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  update(dt);
  draw();
  requestAnimationFrame(frame);
}

canvas.addEventListener("click", () => {
  if (!state.running) reset();
});

Promise.all(Object.entries(assetPaths).map(([key, src]) => loadImage(key, src))).then(() => {
  reset();
  requestAnimationFrame(frame);
});
