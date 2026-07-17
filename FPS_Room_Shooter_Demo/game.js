const canvas = document.querySelector("#game");
const ctx = canvas.getContext("2d");

const W = 960;
const H = 540;
const FOV = Math.PI / 2.55;
const TWO_PI = Math.PI * 2;
const TILE = 1;
const WALL_STEP = 3;

const map = [
  "111111111111",
  "100000000001",
  "102000020001",
  "100000000001",
  "100011000001",
  "100011000001",
  "100000000001",
  "100020000201",
  "100000000001",
  "111111111111",
];

const keys = new Set();
const pointer = { locked: false };
let dpr = 1;
let state;

function resizeCanvas() {
  dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

window.addEventListener("resize", resizeCanvas);
resizeCanvas();

function reset() {
  state = {
    running: true,
    win: false,
    time: 0,
    score: 0,
    wave: 1,
    flash: 0,
    recoil: 0,
    hitMarker: 0,
    hitFlash: 0,
    reload: 0,
    message: "点击画面开始训练",
    messageTimer: 2.5,
    player: {
      x: 2.2,
      y: 2.2,
      a: 0.18,
      hp: 100,
      ammo: 18,
      maxAmmo: 18,
      sprint: 1,
    },
    enemies: [
      makeEnemy(8.7, 2.0, "scout"),
      makeEnemy(9.0, 7.2, "guard"),
      makeEnemy(2.2, 7.5, "scout"),
      makeEnemy(6.3, 7.2, "heavy"),
      makeEnemy(5.7, 2.1, "guard"),
    ],
    sparks: [],
    tracers: [],
  };
}

function makeEnemy(x, y, type) {
  const stats = {
    scout: { hp: 2, speed: 0.82, color: "#7ee0ff", size: 0.42 },
    guard: { hp: 3, speed: 0.56, color: "#ffcf5a", size: 0.5 },
    heavy: { hp: 5, speed: 0.38, color: "#ff6b6b", size: 0.62 },
  }[type];
  return {
    x,
    y,
    type,
    hp: stats.hp,
    maxHp: stats.hp,
    speed: stats.speed,
    color: stats.color,
    size: stats.size,
    cooldown: Math.random() * 1.4,
    hurt: 0,
    alive: true,
  };
}

function cellAt(x, y) {
  const mx = Math.floor(x);
  const my = Math.floor(y);
  if (my < 0 || my >= map.length || mx < 0 || mx >= map[0].length) return "1";
  return map[my][mx];
}

function isWall(x, y) {
  return cellAt(x, y) !== "0";
}

function normalizeAngle(a) {
  while (a < -Math.PI) a += TWO_PI;
  while (a > Math.PI) a -= TWO_PI;
  return a;
}

function castRay(angle) {
  const px = state.player.x;
  const py = state.player.y;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  let dist = 0;
  let hit = "1";
  let side = 0;
  let hx = px;
  let hy = py;

  while (dist < 18) {
    dist += 0.018;
    hx = px + cos * dist;
    hy = py + sin * dist;
    hit = cellAt(hx, hy);
    if (hit !== "0") {
      const fx = hx - Math.floor(hx);
      const fy = hy - Math.floor(hy);
      side = Math.min(fx, 1 - fx) < Math.min(fy, 1 - fy) ? 1 : 0;
      break;
    }
  }
  return { dist, hit, side, x: hx, y: hy };
}

function canSee(x, y) {
  const dx = x - state.player.x;
  const dy = y - state.player.y;
  const dist = Math.hypot(dx, dy);
  const hit = castRay(Math.atan2(dy, dx));
  return hit.dist > dist - 0.12;
}

function tryMove(dx, dy) {
  const p = state.player;
  const radius = 0.22;
  if (!isWall(p.x + dx + Math.sign(dx) * radius, p.y)) p.x += dx;
  if (!isWall(p.x, p.y + dy + Math.sign(dy) * radius)) p.y += dy;
}

function shoot() {
  if (!state.running) {
    reset();
    return;
  }
  if (state.reload > 0 || state.player.ammo <= 0) {
    if (state.player.ammo <= 0) {
      state.reload = 1.15;
      state.message = "换弹中";
      state.messageTimer = 0.8;
    }
    return;
  }

  state.player.ammo -= 1;
  state.flash = 0.12;
  state.recoil = 1;
  state.message = "";
  state.messageTimer = 0;

  const candidates = visibleEnemies()
    .filter((enemy) => Math.abs(enemy.screenX - W / 2) < enemy.screenSize * 0.36 && Math.abs(enemy.screenY - H / 2) < enemy.screenSize * 0.46)
    .sort((a, b) => a.dist - b.dist);

  if (candidates[0]) {
    const enemy = candidates[0];
    enemy.hp -= 1;
    enemy.hurt = 0.18;
    state.hitMarker = 0.22;
    state.score += 120;
    for (let i = 0; i < 10; i += 1) {
      state.sparks.push({
        x: enemy.x,
        y: enemy.y,
        z: 0.8 + Math.random() * 0.4,
        vx: (Math.random() - 0.5) * 1.6,
        vy: (Math.random() - 0.5) * 1.6,
        life: 0.4 + Math.random() * 0.25,
        color: enemy.color,
      });
    }
    state.tracers.push({ life: 0.08, hitX: enemy.screenX, hitY: enemy.screenY });
    if (enemy.hp <= 0) {
      enemy.alive = false;
      state.score += 420;
      state.message = `${enemy.type.toUpperCase()} 靶机已击倒`;
      state.messageTimer = 1.1;
    }
  } else {
    state.sparks.push({
      x: state.player.x + Math.cos(state.player.a) * 5,
      y: state.player.y + Math.sin(state.player.a) * 5,
      z: 0.8,
      vx: 0,
      vy: 0,
      life: 0.18,
      color: "#ffffff",
    });
  }
}

function update(dt) {
  state.time += dt;
  state.flash = Math.max(0, state.flash - dt);
  state.recoil = Math.max(0, state.recoil - dt * 6);
  state.hitMarker = Math.max(0, state.hitMarker - dt);
  state.hitFlash = Math.max(0, state.hitFlash - dt);
  state.reload = Math.max(0, state.reload - dt);
  state.messageTimer = Math.max(0, state.messageTimer - dt);

  if (state.reload === 0 && state.player.ammo === 0) {
    state.player.ammo = state.player.maxAmmo;
    state.message = "弹药已补充";
    state.messageTimer = 0.7;
  }

  if (state.running) {
    const p = state.player;
    const sprint = keys.has("ShiftLeft") || keys.has("ShiftRight");
    const moveSpeed = (sprint ? 3.2 : 2.15) * dt;
    const strafeSpeed = (sprint ? 2.75 : 1.9) * dt;
    let forward = 0;
    let strafe = 0;
    if (keys.has("KeyW") || keys.has("ArrowUp")) forward += 1;
    if (keys.has("KeyS") || keys.has("ArrowDown")) forward -= 1;
    if (keys.has("KeyA") || keys.has("ArrowLeft")) strafe -= 1;
    if (keys.has("KeyD") || keys.has("ArrowRight")) strafe += 1;
    if (!pointer.locked) {
      if (keys.has("KeyQ")) p.a -= 1.8 * dt;
      if (keys.has("KeyE")) p.a += 1.8 * dt;
    }
    const dx = Math.cos(p.a) * forward * moveSpeed + Math.cos(p.a + Math.PI / 2) * strafe * strafeSpeed;
    const dy = Math.sin(p.a) * forward * moveSpeed + Math.sin(p.a + Math.PI / 2) * strafe * strafeSpeed;
    tryMove(dx, dy);
  }

  for (const enemy of state.enemies) {
    if (!enemy.alive) continue;
    enemy.hurt = Math.max(0, enemy.hurt - dt);
    const p = state.player;
    const dx = p.x - enemy.x;
    const dy = p.y - enemy.y;
    const dist = Math.hypot(dx, dy);
    const visible = canSee(enemy.x, enemy.y);

    if (visible && dist > 1.45) {
      const speed = enemy.speed * dt;
      const nx = enemy.x + (dx / dist) * speed;
      const ny = enemy.y + (dy / dist) * speed;
      if (!isWall(nx, enemy.y)) enemy.x = nx;
      if (!isWall(enemy.x, ny)) enemy.y = ny;
    } else {
      enemy.x += Math.cos(state.time * 0.7 + enemy.maxHp) * 0.15 * dt;
      enemy.y += Math.sin(state.time * 0.8 + enemy.maxHp) * 0.15 * dt;
    }

    enemy.cooldown -= dt;
    if (visible && dist < 5.8 && enemy.cooldown <= 0) {
      enemy.cooldown = 1.2 + Math.random() * 1.1 + dist * 0.1;
      p.hp -= enemy.type === "heavy" ? 13 : 8;
      state.hitFlash = 0.16;
      state.message = "被训练机器人命中";
      state.messageTimer = 0.55;
      if (p.hp <= 0) {
        p.hp = 0;
        state.running = false;
        state.win = false;
        state.message = "训练失败，按 R 重新开始";
        state.messageTimer = 99;
      }
    }
  }

  for (const spark of state.sparks) {
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    spark.life -= dt;
  }
  state.sparks = state.sparks.filter((spark) => spark.life > 0);
  for (const tracer of state.tracers) tracer.life -= dt;
  state.tracers = state.tracers.filter((tracer) => tracer.life > 0);

  if (state.running && state.enemies.every((enemy) => !enemy.alive)) {
    state.running = false;
    state.win = true;
    state.score += Math.floor(state.player.hp * 12 + state.player.ammo * 18);
    state.message = "训练完成！按 R 再来一局";
    state.messageTimer = 99;
  }
}

function render() {
  drawBackground();
  drawWalls();
  drawSparks();
  drawEnemies();
  drawTracers();
  drawWeapon();
  drawHud();
  drawPostFX();
  if (!pointer.locked) drawPointerPrompt();
  if (!state.running) drawEndScreen();
}

function drawBackground() {
  const ceiling = ctx.createLinearGradient(0, 0, 0, H / 2);
  ceiling.addColorStop(0, "#050913");
  ceiling.addColorStop(0.58, "#10233a");
  ceiling.addColorStop(1, "#1b3852");
  ctx.fillStyle = ceiling;
  ctx.fillRect(0, 0, W, H / 2);

  const floor = ctx.createLinearGradient(0, H / 2, 0, H);
  floor.addColorStop(0, "#2b4360");
  floor.addColorStop(0.5, "#182841");
  floor.addColorStop(1, "#070b13");
  ctx.fillStyle = floor;
  ctx.fillRect(0, H / 2, W, H / 2);

  ctx.fillStyle = "rgba(126, 224, 255, 0.10)";
  for (let i = 0; i < 6; i += 1) {
    const x = 90 + i * 154 + Math.sin(state.time * 0.8 + i) * 8;
    ctx.fillRect(x, 58, 74, 8);
    ctx.fillRect(x - 8, 60, 90, 2);
  }

  ctx.strokeStyle = "rgba(126, 224, 255, 0.12)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 16; i += 1) {
    const y = H / 2 + Math.pow(i / 16, 1.8) * H / 2;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(W, y);
    ctx.stroke();
  }

  ctx.strokeStyle = "rgba(126, 224, 255, 0.12)";
  for (let i = -8; i <= 8; i += 1) {
    const x = W / 2 + i * 60;
    ctx.beginPath();
    ctx.moveTo(x, H / 2);
    ctx.lineTo(W / 2 + i * 180, H);
    ctx.stroke();
  }
}

function drawWalls() {
  for (let x = 0; x < W; x += WALL_STEP) {
    const rayAngle = state.player.a - FOV / 2 + (x / W) * FOV;
    const hit = castRay(rayAngle);
    const corrected = Math.max(0.001, hit.dist * Math.cos(rayAngle - state.player.a));
    const wallH = Math.min(H * 2, H / corrected);
    const y = H / 2 - wallH / 2;
    const shade = clamp(1 - corrected / 10, 0.2, 1);
    const pillar = hit.hit === "2";
    const hue = pillar ? 34 : 205;
    const sat = pillar ? 82 : 48;
    const lightPulse = 1 + Math.sin(state.time * 1.8 + x * 0.015) * 0.08;
    const light = ((pillar ? 50 : 39) * shade + 10) * lightPulse;
    ctx.fillStyle = `hsl(${hue} ${sat}% ${light}%)`;
    ctx.fillRect(x, y, WALL_STEP + 1, wallH);

    ctx.fillStyle = hit.side ? "rgba(0,0,0,0.22)" : "rgba(255,255,255,0.04)";
    ctx.fillRect(x, y, WALL_STEP + 1, wallH);

    if (x % 21 === 0) {
      ctx.fillStyle = pillar ? "rgba(255,202,65,0.18)" : "rgba(126,224,255,0.12)";
      ctx.fillRect(x, y + wallH * 0.12, 2, wallH * 0.74);
    }
    if (x % 96 === 0) {
      ctx.fillStyle = pillar ? "rgba(255,230,132,0.24)" : "rgba(126,224,255,0.22)";
      ctx.fillRect(x, y + wallH * 0.08, WALL_STEP + 2, Math.max(8, wallH * 0.04));
    }
  }
}

function visibleEnemies() {
  return state.enemies
    .filter((enemy) => enemy.alive)
    .map((enemy) => {
      const dx = enemy.x - state.player.x;
      const dy = enemy.y - state.player.y;
      const dist = Math.hypot(dx, dy);
      const angle = normalizeAngle(Math.atan2(dy, dx) - state.player.a);
      const screenX = W / 2 + (angle / (FOV / 2)) * (W / 2);
      const screenSize = Math.min(260, (H / dist) * enemy.size);
      const screenY = H / 2 - screenSize * 0.24;
      const occluded = Math.abs(angle) > FOV * 0.58 || castRay(Math.atan2(dy, dx)).dist < dist - 0.16;
      return Object.assign(enemy, { dist, angle, screenX, screenY, screenSize, occluded });
    })
    .filter((enemy) => !enemy.occluded)
    .sort((a, b) => b.dist - a.dist);
}

function drawEnemies() {
  for (const enemy of visibleEnemies()) {
    const s = enemy.screenSize;
    const x = enemy.screenX;
    const y = enemy.screenY + Math.sin(state.time * 4 + enemy.maxHp) * 4;
    const hurt = enemy.hurt > 0;

    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = clamp(1.2 - enemy.dist / 12, 0.48, 1);

    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.beginPath();
    ctx.ellipse(0, s * 0.88, s * 0.34, s * 0.08, 0, 0, TWO_PI);
    ctx.fill();

    ctx.fillStyle = hurt ? "#ffffff" : enemy.color;
    ctx.strokeStyle = "#07101d";
    ctx.lineWidth = Math.max(3, s * 0.035);

    roundRectPath(-s * 0.28, -s * 0.18, s * 0.56, s * 0.58, s * 0.13);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = hurt ? "#ff6b6b" : "#16253a";
    roundRectPath(-s * 0.23, -s * 0.52, s * 0.46, s * 0.28, s * 0.08);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#7ee0ff";
    ctx.fillRect(-s * 0.15, -s * 0.42, s * 0.09, s * 0.06);
    ctx.fillRect(s * 0.06, -s * 0.42, s * 0.09, s * 0.06);

    ctx.strokeStyle = "#07101d";
    ctx.lineWidth = Math.max(3, s * 0.04);
    ctx.beginPath();
    ctx.moveTo(-s * 0.28, s * 0.02);
    ctx.lineTo(-s * 0.52, s * 0.18);
    ctx.moveTo(s * 0.28, s * 0.02);
    ctx.lineTo(s * 0.52, s * 0.18);
    ctx.moveTo(-s * 0.14, s * 0.4);
    ctx.lineTo(-s * 0.22, s * 0.68);
    ctx.moveTo(s * 0.14, s * 0.4);
    ctx.lineTo(s * 0.22, s * 0.68);
    ctx.stroke();

    const barW = s * 0.58;
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(-barW / 2, -s * 0.72, barW, 6);
    ctx.fillStyle = "#7dff9a";
    ctx.fillRect(-barW / 2, -s * 0.72, barW * (enemy.hp / enemy.maxHp), 6);
    ctx.restore();
  }
}

function drawSparks() {
  for (const spark of state.sparks) {
    const dx = spark.x - state.player.x;
    const dy = spark.y - state.player.y;
    const dist = Math.hypot(dx, dy);
    const angle = normalizeAngle(Math.atan2(dy, dx) - state.player.a);
    if (Math.abs(angle) > FOV * 0.6) continue;
    const x = W / 2 + (angle / (FOV / 2)) * (W / 2);
    const y = H / 2 - (spark.z * H) / Math.max(0.4, dist);
    const size = Math.max(2, 22 / Math.max(0.5, dist));
    ctx.globalAlpha = clamp(spark.life * 2.6, 0, 1);
    ctx.fillStyle = spark.color;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, TWO_PI);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
}

function drawTracers() {
  for (const tracer of state.tracers) {
    ctx.save();
    ctx.globalAlpha = clamp(tracer.life * 12, 0, 1);
    const grad = ctx.createLinearGradient(W / 2, H - 120, tracer.hitX, tracer.hitY);
    grad.addColorStop(0, "rgba(255, 236, 144, 0.9)");
    grad.addColorStop(1, "rgba(126, 224, 255, 0)");
    ctx.strokeStyle = grad;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(W / 2 + 112, H - 160);
    ctx.lineTo(tracer.hitX, tracer.hitY);
    ctx.stroke();
    ctx.restore();
  }
}

function drawWeapon() {
  const bob = Math.sin(state.time * 9) * (keys.size ? 5 : 2);
  const recoil = state.recoil * 22;
  ctx.save();
  ctx.translate(W / 2 + 190, H - 36 + bob + recoil);
  ctx.scale(0.82, 0.82);

  const gun = ctx.createLinearGradient(-80, -120, 100, 20);
  gun.addColorStop(0, "#506580");
  gun.addColorStop(0.32, "#253650");
  gun.addColorStop(0.68, "#101827");
  gun.addColorStop(1, "#050812");
  ctx.fillStyle = gun;
  ctx.strokeStyle = "#7ee0ff";
  ctx.lineWidth = 3;
  roundRectPath(-108, -76, 178, 64, 17);
  ctx.fill();
  ctx.stroke();
  roundRectPath(-34, -125, 132, 50, 14);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  roundRectPath(-88, -64, 118, 14, 999);
  ctx.fill();
  ctx.fillStyle = "#162338";
  roundRectPath(-18, -139, 72, 20, 9);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = "#7ee0ff";
  ctx.fillRect(32, -110, 48, 7);
  ctx.fillStyle = "rgba(126,224,255,0.26)";
  ctx.fillRect(-64, -38, 92, 8);
  ctx.fillStyle = "#ffcf5a";
  ctx.fillRect(-62, -59, 34, 13);

  if (state.flash > 0) {
    const muzzle = ctx.createRadialGradient(122, -86, 6, 122, -86, 70);
    muzzle.addColorStop(0, "rgba(255, 255, 255, 0.95)");
    muzzle.addColorStop(0.35, "rgba(255, 214, 91, 0.86)");
    muzzle.addColorStop(1, "rgba(255, 214, 91, 0)");
    ctx.fillStyle = muzzle;
    ctx.beginPath();
    ctx.arc(122, -86, 70, 0, TWO_PI);
    ctx.fill();
    ctx.fillStyle = "rgba(255, 238, 138, 0.92)";
    ctx.beginPath();
    ctx.moveTo(105, -104);
    ctx.lineTo(184, -83);
    ctx.lineTo(105, -68);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const crossSize = state.hitMarker > 0 ? 22 : 13;
  ctx.strokeStyle = state.hitMarker > 0 ? "rgba(125,255,154,0.98)" : "rgba(255,255,255,0.92)";
  ctx.lineWidth = state.hitMarker > 0 ? 3 : 2;
  ctx.beginPath();
  ctx.moveTo(W / 2 - crossSize, H / 2);
  ctx.lineTo(W / 2 - 4, H / 2);
  ctx.moveTo(W / 2 + 4, H / 2);
  ctx.lineTo(W / 2 + crossSize, H / 2);
  ctx.moveTo(W / 2, H / 2 - crossSize);
  ctx.lineTo(W / 2, H / 2 - 4);
  ctx.moveTo(W / 2, H / 2 + 4);
  ctx.lineTo(W / 2, H / 2 + crossSize);
  ctx.stroke();
}

function drawHud() {
  ctx.save();
  ctx.font = "800 17px Inter, system-ui, sans-serif";
  ctx.fillStyle = "rgba(4, 8, 15, 0.66)";
  roundRectPath(18, 18, 242, 78, 18);
  ctx.fill();
  ctx.strokeStyle = "rgba(126,224,255,0.24)";
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`生命 ${state.player.hp}`, 36, 48);
  ctx.fillText(`弹药 ${state.player.ammo}/${state.player.maxAmmo}`, 36, 77);
  drawBar(105, 35, 130, 11, state.player.hp / 100, "#7dff9a");
  drawBar(105, 64, 130, 11, state.player.ammo / state.player.maxAmmo, "#ffcf5a");

  ctx.fillStyle = "rgba(4, 8, 15, 0.66)";
  roundRectPath(W - 250, 18, 230, 78, 18);
  ctx.fill();
  ctx.strokeStyle = "rgba(126,224,255,0.24)";
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`分数 ${state.score}`, W - 228, 48);
  ctx.fillText(`剩余靶机 ${state.enemies.filter((e) => e.alive).length}`, W - 228, 77);

  drawMiniMap();

  if (state.message && state.messageTimer > 0) {
    ctx.textAlign = "center";
    ctx.fillStyle = "rgba(4, 8, 15, 0.58)";
    roundRectPath(W / 2 - 180, 30, 360, 46, 18);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.fillText(state.message, W / 2, 61);
  }

  if (state.hitFlash > 0) {
    ctx.fillStyle = `rgba(255, 70, 90, ${state.hitFlash * 1.8})`;
    ctx.fillRect(0, 0, W, H);
  }
  ctx.restore();
}

function drawBar(x, y, w, h, value, color) {
  ctx.fillStyle = "rgba(255,255,255,0.12)";
  roundRectPath(x, y, w, h, 999);
  ctx.fill();
  ctx.fillStyle = color;
  roundRectPath(x, y, w * clamp(value, 0, 1), h, 999);
  ctx.fill();
}

function drawMiniMap() {
  const scale = 8;
  const ox = 24;
  const oy = H - map.length * scale - 24;
  ctx.save();
  ctx.fillStyle = "rgba(4, 8, 15, 0.55)";
  roundRectPath(ox - 10, oy - 10, map[0].length * scale + 20, map.length * scale + 20, 14);
  ctx.fill();
  for (let y = 0; y < map.length; y += 1) {
    for (let x = 0; x < map[0].length; x += 1) {
      ctx.fillStyle = map[y][x] === "0" ? "rgba(126,224,255,0.09)" : map[y][x] === "2" ? "#b97935" : "#2b5879";
      ctx.fillRect(ox + x * scale, oy + y * scale, scale - 1, scale - 1);
    }
  }
  ctx.fillStyle = "#7dff9a";
  ctx.beginPath();
  ctx.arc(ox + state.player.x * scale, oy + state.player.y * scale, 4, 0, TWO_PI);
  ctx.fill();
  ctx.strokeStyle = "#7dff9a";
  ctx.beginPath();
  ctx.moveTo(ox + state.player.x * scale, oy + state.player.y * scale);
  ctx.lineTo(ox + (state.player.x + Math.cos(state.player.a) * 0.8) * scale, oy + (state.player.y + Math.sin(state.player.a) * 0.8) * scale);
  ctx.stroke();
  for (const enemy of state.enemies) {
    if (!enemy.alive) continue;
    ctx.fillStyle = enemy.color;
    ctx.fillRect(ox + enemy.x * scale - 3, oy + enemy.y * scale - 3, 6, 6);
  }
  ctx.restore();
}

function drawPointerPrompt() {
  ctx.save();
  ctx.fillStyle = "rgba(3, 8, 15, 0.36)";
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = "rgba(8, 16, 30, 0.72)";
  roundRectPath(W / 2 - 235, 26, 470, 100, 22);
  ctx.fill();
  ctx.strokeStyle = "rgba(126,224,255,0.35)";
  ctx.stroke();
  ctx.textAlign = "center";
  ctx.fillStyle = "#ffffff";
  ctx.font = "900 24px Inter, system-ui, sans-serif";
  ctx.fillText("点击进入鼠标控制", W / 2, 62);
  ctx.font = "800 16px Inter, system-ui, sans-serif";
  ctx.fillStyle = "rgba(255,255,255,0.86)";
  ctx.fillText("WASD 移动 · 左键射击 · R 重开", W / 2, 94);
  ctx.restore();
}

function drawEndScreen() {
  ctx.save();
  ctx.fillStyle = "rgba(3, 8, 15, 0.68)";
  ctx.fillRect(0, 0, W, H);
  ctx.textAlign = "center";
  ctx.fillStyle = state.win ? "#7dff9a" : "#ff6b6b";
  ctx.font = "900 58px Inter, system-ui, sans-serif";
  ctx.fillText(state.win ? "训练完成！" : "训练失败", W / 2, H / 2 - 34);
  ctx.fillStyle = "#ffffff";
  ctx.font = "800 24px Inter, system-ui, sans-serif";
  ctx.fillText(`分数 ${state.score} · 生命 ${state.player.hp} · 弹药 ${state.player.ammo}`, W / 2, H / 2 + 18);
  ctx.fillText("按 R 或点击画面重新开始", W / 2, H / 2 + 58);
  ctx.restore();
}

function drawPostFX() {
  const vignette = ctx.createRadialGradient(W / 2, H / 2, 190, W / 2, H / 2, 660);
  vignette.addColorStop(0, "rgba(0,0,0,0)");
  vignette.addColorStop(1, "rgba(0,0,0,0.28)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, W, H);

  ctx.fillStyle = "rgba(126,224,255,0.035)";
  for (let y = 0; y < H; y += 4) {
    ctx.fillRect(0, y, W, 1);
  }
}

function roundRectPath(x, y, w, h, r) {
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

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

window.addEventListener("keydown", (event) => {
  keys.add(event.code);
  if (event.code === "Space") {
    event.preventDefault();
    shoot();
  }
  if (event.code === "KeyR") reset();
});

window.addEventListener("keyup", (event) => {
  keys.delete(event.code);
});

canvas.addEventListener("click", () => {
  if (!pointer.locked) canvas.requestPointerLock?.();
  if (!state.running) reset();
});

canvas.addEventListener("mousedown", (event) => {
  if (event.button === 0 && pointer.locked) shoot();
});

document.addEventListener("pointerlockchange", () => {
  pointer.locked = document.pointerLockElement === canvas;
});

document.addEventListener("mousemove", (event) => {
  if (!pointer.locked || !state?.running) return;
  state.player.a = normalizeAngle(state.player.a + event.movementX * 0.0024);
});

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.033, (now - last) / 1000);
  last = now;
  update(dt);
  render();
  requestAnimationFrame(frame);
}

reset();
requestAnimationFrame(frame);
