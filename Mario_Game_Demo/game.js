(() => {
  const canvas = document.getElementById("game");
  const ctx = canvas.getContext("2d");

  ctx.imageSmoothingEnabled = false;

  const W = canvas.width;
  const H = canvas.height;
  const TILE = 16;
  const GROUND_Y = 184;
  const WORLD_W = 2380;
  const ASSET = "assets";

  const hud = {
    score: document.getElementById("hud-score"),
    coins: document.getElementById("hud-coins"),
    lives: document.getElementById("hud-lives"),
    time: document.getElementById("hud-time"),
  };

  const overlay = document.getElementById("overlay");
  const overlayTitle = document.getElementById("overlay-title");
  const overlayCopy = document.getElementById("overlay-copy");
  const startButton = document.getElementById("start-button");

  const src = {
    smallIdle: `${ASSET}/characters/01_small_mario_idle.png`,
    smallWalk: `${ASSET}/characters/02_small_mario_walk.gif`,
    smallJump: `${ASSET}/characters/03_small_mario_jump.png`,
    smallDead: `${ASSET}/characters/04_small_mario_death.png`,
    superIdle: `${ASSET}/characters/05_super_mario_idle.png`,
    superJump: `${ASSET}/characters/06_super_mario_jump.png`,
    superDuck: `${ASSET}/characters/07_super_mario_duck.png`,
    fireIdle: `${ASSET}/characters/08_fire_mario_idle.png`,
    goomba: `${ASSET}/enemies/01_goomba_walk.gif`,
    koopa: `${ASSET}/enemies/02_koopa_troopa_walk.gif`,
    piranha: `${ASSET}/enemies/03_piranha_plant.gif`,
    bullet: `${ASSET}/enemies/04_bullet_bill.png`,
    bowser: `${ASSET}/enemies/05_bowser_walk.gif`,
    coin: `${ASSET}/items/01_coin.gif`,
    question: `${ASSET}/items/02_question_block.gif`,
    brick: `${ASSET}/items/03_brick_block.png`,
    hard: `${ASSET}/items/04_hard_block.png`,
    mushroom: `${ASSET}/items/05_super_mushroom.png`,
    flower: `${ASSET}/items/06_fire_flower.gif`,
    star: `${ASSET}/items/07_starman.gif`,
    oneUp: `${ASSET}/items/08_one_up_mushroom.png`,
    ground: `${ASSET}/tiles_and_scenery/01_ground_tile.png`,
    pipe: `${ASSET}/tiles_and_scenery/02_warp_pipe.png`,
    flag: `${ASSET}/tiles_and_scenery/03_goal_pole.png`,
    castle: `${ASSET}/tiles_and_scenery/04_castle.png`,
    peach: `${ASSET}/npc/01_princess_peach.png`,
    toad: `${ASSET}/npc/02_toad.png`,
  };

  const images = {};
  let assetsReady = false;

  function loadAssets() {
    const entries = Object.entries(src);
    return Promise.all(
      entries.map(([key, url]) => {
        const img = new Image();
        img.src = url;
        images[key] = img;
        return img.decode ? img.decode().catch(() => null) : new Promise((resolve) => {
          img.onload = resolve;
          img.onerror = resolve;
        });
      })
    ).then(() => {
      assetsReady = true;
    });
  }

  const keys = {
    left: false,
    right: false,
    jump: false,
    jumpPressed: false,
    down: false,
  };

  const state = {
    mode: "ready",
    score: 0,
    coins: 0,
    lives: 3,
    time: 300,
    ticks: 0,
    camera: 0,
    winShown: false,
  };

  const player = {
    x: 32,
    y: 120,
    prevX: 32,
    prevY: 120,
    w: 14,
    h: 16,
    vx: 0,
    vy: 0,
    dir: 1,
    onGround: false,
    form: "small",
    invincible: 0,
    deadTimer: 0,
  };

  let solids = [];
  let blocks = [];
  let coins = [];
  let enemies = [];
  let powerups = [];
  let particles = [];

  const basePlatforms = [
    { x: 0, y: GROUND_Y, w: 640, h: 32, kind: "ground" },
    { x: 720, y: GROUND_Y, w: 380, h: 32, kind: "ground" },
    { x: 1180, y: GROUND_Y, w: 500, h: 32, kind: "ground" },
    { x: 1760, y: GROUND_Y, w: 620, h: 32, kind: "ground" },
  ];

  const levelBlocks = [
    qBlock(176, 128, "coin"),
    brick(208, 128),
    qBlock(224, 128, "mushroom"),
    brick(240, 128),
    qBlock(304, 96, "coin"),
    brick(640, 120),
    brick(656, 120),
    qBlock(672, 120, "coin"),
    brick(688, 120),
    qBlock(848, 104, "coin"),
    brick(960, 128),
    brick(976, 128),
    qBlock(992, 128, "coin"),
    brick(1008, 128),
    qBlock(1264, 112, "mushroom"),
    brick(1328, 128),
    qBlock(1376, 96, "coin"),
    brick(1512, 128),
    brick(1528, 128),
    brick(1544, 128),
  ];

  const pipes = [
    { x: 368, y: GROUND_Y - 32, w: 32, h: 32, kind: "pipe" },
    { x: 496, y: GROUND_Y - 48, w: 32, h: 48, kind: "pipe" },
    { x: 1120, y: GROUND_Y - 32, w: 32, h: 32, kind: "pipe" },
    { x: 1650, y: GROUND_Y - 48, w: 32, h: 48, kind: "pipe", plant: true },
  ];

  const stairs = [];
  for (let i = 0; i < 5; i += 1) {
    for (let j = 0; j <= i; j += 1) {
      stairs.push({ x: 1880 + i * TILE, y: GROUND_Y - (j + 1) * TILE, w: TILE, h: TILE, kind: "hard" });
      stairs.push({ x: 2056 - i * TILE, y: GROUND_Y - (j + 1) * TILE, w: TILE, h: TILE, kind: "hard" });
    }
  }

  const flag = { x: 2160, y: 48, w: 24, h: 136 };
  const castle = { x: 2236, y: GROUND_Y - 96, w: 78, h: 96 };

  function qBlock(x, y, content) {
    return { x, y, w: TILE, h: TILE, kind: "question", used: false, content, bump: 0 };
  }

  function brick(x, y) {
    return { x, y, w: TILE, h: TILE, kind: "brick", used: false, bump: 0 };
  }

  function resetLevel(full = true) {
    blocks = levelBlocks.map((b) => ({ ...b }));
    solids = [
      ...basePlatforms.map((p) => ({ ...p })),
      ...blocks,
      ...pipes.map((p) => ({ ...p })),
      ...stairs.map((s) => ({ ...s })),
    ];
    coins = [
      coin(260, 96),
      coin(276, 96),
      coin(292, 96),
      coin(810, 96),
      coin(826, 96),
      coin(842, 96),
      coin(1392, 72),
      coin(1408, 72),
      coin(1424, 72),
      coin(1560, 96),
      coin(1576, 96),
      coin(1592, 96),
    ];
    enemies = [
      enemy("goomba", 586, GROUND_Y - 16),
      enemy("koopa", 820, GROUND_Y - 24),
      enemy("goomba", 1234, GROUND_Y - 16),
      enemy("goomba", 1306, GROUND_Y - 16),
      enemy("koopa", 1510, GROUND_Y - 24),
      enemy("bullet", 1810, GROUND_Y - 82, -1),
    ];
    powerups = [];
    particles = [];
    resetPlayer(full);
  }

  function coin(x, y) {
    return { x, y, w: 8, h: 14, taken: false, float: Math.random() * 60 };
  }

  function enemy(type, x, y, dir = -1) {
    const size = {
      goomba: [16, 16],
      koopa: [16, 24],
      bullet: [16, 14],
    }[type] || [16, 16];
    return { type, x, y, prevX: x, prevY: y, w: size[0], h: size[1], vx: dir * (type === "bullet" ? 1.15 : 0.35), vy: 0, dir, dead: 0 };
  }

  function resetPlayer(full) {
    const lives = state.lives;
    const score = state.score;
    const coinsCount = state.coins;
    player.x = 32;
    player.y = 120;
    player.prevX = 32;
    player.prevY = 120;
    player.vx = 0;
    player.vy = 0;
    player.dir = 1;
    player.form = "small";
    setPlayerSize();
    player.y = GROUND_Y - player.h;
    player.prevY = player.y;
    player.invincible = 80;
    player.deadTimer = 0;
    state.camera = 0;
    state.time = full ? 300 : state.time;
    state.ticks = 0;
    state.mode = "playing";
    if (!full) {
      state.lives = lives;
      state.score = score;
      state.coins = coinsCount;
    }
  }

  function setPlayerSize() {
    const bottom = player.y + player.h;
    if (player.form === "small") {
      player.w = 14;
      player.h = 16;
    } else {
      player.w = 16;
      player.h = 32;
    }
    player.y = bottom - player.h;
  }

  function startGame() {
    state.score = 0;
    state.coins = 0;
    state.lives = 3;
    state.winShown = false;
    overlay.hidden = true;
    resetLevel(true);
    canvas.focus();
  }

  function showOverlay(title, copy, buttonText = "再来") {
    overlayTitle.textContent = title;
    overlayCopy.textContent = copy;
    startButton.textContent = buttonText;
    overlay.hidden = false;
  }

  function addScore(value) {
    state.score += value;
  }

  function addCoin(value = 1) {
    state.coins += value;
    addScore(200);
    if (state.coins >= 100) {
      state.coins -= 100;
      state.lives += 1;
    }
  }

  function spawnParticle(x, y, type) {
    particles.push({ x, y, vy: -1.6, life: 42, type });
  }

  function spawnPowerup(block) {
    const type = block.content === "mushroom" ? "mushroom" : "coinPop";
    if (type === "coinPop") {
      addCoin();
      spawnParticle(block.x + 4, block.y - 8, "coin");
      return;
    }
    powerups.push({
      type: "mushroom",
      x: block.x,
      y: block.y - TILE,
      w: TILE,
      h: TILE,
      vx: 0.45,
      vy: -1.5,
    });
  }

  function hitBlock(block) {
    if (block.kind === "question" && !block.used) {
      block.used = true;
      block.bump = 8;
      spawnPowerup(block);
      addScore(100);
    } else if (block.kind === "brick") {
      block.bump = 7;
      addScore(10);
    }
  }

  function hurtPlayer() {
    if (player.invincible > 0 || state.mode !== "playing") return;
    if (player.form !== "small") {
      player.form = "small";
      setPlayerSize();
      player.invincible = 110;
      return;
    }
    state.lives -= 1;
    player.deadTimer = 70;
    state.mode = "dead";
    player.vx = 0;
    player.vy = -4.5;
  }

  function finishLevel() {
    if (state.mode !== "playing") return;
    state.mode = "won";
    addScore(state.time * 10);
    showOverlay("通关", "金币到手，旗杆也到手", "再玩一次");
    canvas.blur();
  }

  function rectsOverlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  function solidList() {
    return solids;
  }

  function update() {
    if (!assetsReady) return;
    state.ticks += 1;

    if (state.mode === "playing") {
      updateTimer();
      updatePlayer();
      updateEnemies();
      updatePowerups();
      updateCoins();
      updateBlocks();
      updateParticles();
      state.camera = Math.max(0, Math.min(WORLD_W - W, player.x - W * 0.42));
      if (player.x + player.w > flag.x + 2) finishLevel();
      if (player.y > H + 30) hurtPlayer();
    } else if (state.mode === "dead") {
      player.vy += 0.34;
      player.y += player.vy;
      updateParticles();
      if (player.deadTimer > 0) player.deadTimer -= 1;
      if (player.deadTimer <= 0 && player.y > H + 36) {
        if (state.lives > 0) {
          resetLevel(false);
        } else {
          state.mode = "gameover";
          showOverlay("结束", "这关差一点点", "重开");
        }
      }
    } else {
      updateParticles();
    }

    updateHud();
    render();
    keys.jumpPressed = false;
  }

  function updateTimer() {
    if (state.ticks % 60 === 0) {
      state.time = Math.max(0, state.time - 1);
      if (state.time === 0) hurtPlayer();
    }
  }

  function updatePlayer() {
    player.prevX = player.x;
    player.prevY = player.y;

    const accel = player.onGround ? 0.38 : 0.23;
    const max = keys.down && player.form !== "small" ? 1.25 : 2.2;

    if (keys.left) {
      player.vx -= accel;
      player.dir = -1;
    }
    if (keys.right) {
      player.vx += accel;
      player.dir = 1;
    }
    if (!keys.left && !keys.right) {
      player.vx *= player.onGround ? 0.78 : 0.94;
    }
    player.vx = Math.max(-max, Math.min(max, player.vx));

    if (keys.jumpPressed && player.onGround) {
      player.vy = -7.15;
      player.onGround = false;
    }
    if (!keys.jump && player.vy < -2.2) {
      player.vy *= 0.72;
    }

    player.vy = Math.min(7.2, player.vy + 0.34);
    moveActor(player, true);
    player.x = Math.max(0, Math.min(WORLD_W - player.w, player.x));
    if (player.invincible > 0) player.invincible -= 1;
  }

  function moveActor(actor, isPlayer = false) {
    actor.x += actor.vx;
    for (const solid of solidList()) {
      if (!rectsOverlap(actor, solid)) continue;
      if (actor.vx > 0) actor.x = solid.x - actor.w;
      if (actor.vx < 0) actor.x = solid.x + solid.w;
      if (!isPlayer) actor.vx *= -1;
      if (isPlayer) actor.vx = 0;
    }

    actor.y += actor.vy;
    actor.onGround = false;
    for (const solid of solidList()) {
      if (!rectsOverlap(actor, solid)) continue;
      if (actor.vy > 0) {
        actor.y = solid.y - actor.h;
        actor.vy = 0;
        actor.onGround = true;
      } else if (actor.vy < 0) {
        actor.y = solid.y + solid.h;
        actor.vy = 0;
        if (isPlayer) hitBlock(solid);
      }
    }
  }

  function updateEnemies() {
    for (const enemy of enemies) {
      if (enemy.dead > 0) {
        enemy.dead -= 1;
        continue;
      }
      enemy.prevX = enemy.x;
      enemy.prevY = enemy.y;
      if (enemy.type !== "bullet") enemy.vy = Math.min(6, enemy.vy + 0.28);
      moveActor(enemy);
      if (enemy.type === "bullet") {
        if (enemy.x < state.camera - 120) enemy.x = state.camera + W + 280;
      }
      if (enemy.x < -40 || enemy.y > H + 60) enemy.dead = 1;
      if (!rectsOverlap(player, enemy) || state.mode !== "playing") continue;

      const playerBottomBefore = player.prevY + player.h;
      const stomp = player.vy > 0 && playerBottomBefore <= enemy.y + 7;
      if (stomp && enemy.type !== "bullet") {
        enemy.dead = 28;
        player.vy = -5.4;
        player.onGround = false;
        addScore(enemy.type === "koopa" ? 200 : 100);
        spawnParticle(enemy.x + 3, enemy.y - 8, "score");
      } else {
        hurtPlayer();
      }
    }
    enemies = enemies.filter((enemy) => enemy.dead !== 1);
  }

  function updatePowerups() {
    for (const p of powerups) {
      p.vy = Math.min(5.5, p.vy + 0.28);
      moveActor(p);
      if (rectsOverlap(player, p)) {
        if (p.type === "mushroom") {
          if (player.form === "small") {
            player.form = "super";
            setPlayerSize();
            player.invincible = 80;
          }
          addScore(1000);
        }
        p.taken = true;
      }
    }
    powerups = powerups.filter((p) => !p.taken && p.y < H + 40);
  }

  function updateCoins() {
    for (const c of coins) {
      c.float += 0.06;
      if (!c.taken && rectsOverlap(player, c)) {
        c.taken = true;
        addCoin();
        spawnParticle(c.x, c.y - 8, "coin");
      }
    }
  }

  function updateBlocks() {
    for (const b of blocks) {
      if (b.bump > 0) b.bump -= 1;
    }
  }

  function updateParticles() {
    for (const p of particles) {
      p.life -= 1;
      p.y += p.vy;
      p.vy += 0.05;
    }
    particles = particles.filter((p) => p.life > 0);
  }

  function updateHud() {
    hud.score.textContent = String(state.score).padStart(6, "0");
    hud.coins.textContent = String(state.coins).padStart(2, "0");
    hud.lives.textContent = String(state.lives).padStart(2, "0");
    hud.time.textContent = String(state.time).padStart(3, "0");
  }

  function render() {
    ctx.clearRect(0, 0, W, H);
    drawSky();
    ctx.save();
    ctx.translate(Math.round(-state.camera), 0);
    drawScenery();
    drawSolids();
    drawCoins();
    drawPowerups();
    drawEnemies();
    drawParticles();
    drawPlayer();
    ctx.restore();
  }

  function drawSky() {
    ctx.fillStyle = "#5c94fc";
    ctx.fillRect(0, 0, W, H);
    for (let x = -((state.camera * 0.35) % 160); x < W + 180; x += 160) {
      drawCloud(x + 32, 42, 1);
      drawCloud(x + 108, 80, 0.75);
    }
  }

  function drawCloud(x, y, s) {
    ctx.fillStyle = "#fffdf2";
    pixelRect(x, y + 8 * s, 48 * s, 8 * s);
    pixelRect(x + 8 * s, y, 16 * s, 8 * s);
    pixelRect(x + 24 * s, y - 8 * s, 16 * s, 16 * s);
    pixelRect(x + 40 * s, y, 16 * s, 8 * s);
  }

  function drawScenery() {
    const hills = [
      [46, GROUND_Y - 24, 44, 24],
      [490, GROUND_Y - 28, 58, 28],
      [900, GROUND_Y - 22, 42, 22],
      [1450, GROUND_Y - 28, 58, 28],
      [2008, GROUND_Y - 24, 44, 24],
    ];
    for (const [x, y, w, h] of hills) {
      ctx.fillStyle = "#00a800";
      pixelRect(x, y + h / 2, w, h / 2);
      pixelRect(x + 8, y + h / 4, w - 16, h / 4);
      pixelRect(x + 16, y, w - 32, h / 4);
      ctx.fillStyle = "#007c00";
      pixelRect(x + w / 2 - 3, y + h / 3, 6, 6);
    }
    drawImage(images.flag, flag.x, flag.y, flag.w, flag.h);
    drawImage(images.castle, castle.x, castle.y, castle.w, castle.h);
    drawImage(images.peach, castle.x + 34, castle.y + 58, 16, 24);
  }

  function drawSolids() {
    for (const s of basePlatforms) {
      for (let x = s.x; x < s.x + s.w; x += TILE) {
        for (let y = s.y; y < s.y + s.h; y += TILE) {
          drawImage(images.ground, x, y, TILE, TILE);
        }
      }
    }
    for (const pipe of pipes) {
      drawImage(images.pipe, pipe.x, pipe.y, pipe.w, pipe.h);
      if (pipe.plant) {
        const bob = Math.sin(state.ticks / 28) * 4;
        drawImage(images.piranha, pipe.x + 7, pipe.y - 23 + bob, 18, 24);
      }
    }
    for (const step of stairs) {
      drawImage(images.hard, step.x, step.y, TILE, TILE);
    }
    for (const b of blocks) {
      const bump = b.bump > 0 ? Math.sin((b.bump / 8) * Math.PI) * 5 : 0;
      const img = b.kind === "question" && !b.used ? images.question : b.kind === "brick" ? images.brick : images.hard;
      drawImage(img, b.x, b.y - bump, TILE, TILE);
    }
  }

  function drawCoins() {
    for (const c of coins) {
      if (c.taken) continue;
      const y = c.y + Math.sin(c.float) * 2;
      drawImage(images.coin, c.x, y, c.w, c.h);
    }
  }

  function drawPowerups() {
    for (const p of powerups) {
      drawImage(images.mushroom, p.x, p.y, p.w, p.h);
    }
  }

  function drawEnemies() {
    for (const e of enemies) {
      if (e.dead > 0) {
        ctx.save();
        ctx.globalAlpha = Math.max(0.2, e.dead / 28);
        drawSquash(e);
        ctx.restore();
        continue;
      }
      const img = e.type === "goomba" ? images.goomba : e.type === "koopa" ? images.koopa : images.bullet;
      drawFacing(img, e.x, e.y, e.w, e.h, e.dir);
    }
  }

  function drawSquash(e) {
    ctx.fillStyle = e.type === "koopa" ? "#00a800" : "#8b4a14";
    pixelRect(e.x, e.y + e.h - 5, e.w, 5);
  }

  function drawParticles() {
    for (const p of particles) {
      if (p.type === "coin") {
        drawImage(images.coin, p.x, p.y, 8, 14);
      } else {
        ctx.fillStyle = "#fff7dc";
        pixelRect(p.x, p.y, 12, 4);
      }
    }
  }

  function drawPlayer() {
    let img = images.smallIdle;
    if (state.mode === "dead") {
      img = images.smallDead;
    } else if (player.form === "small") {
      img = !player.onGround ? images.smallJump : Math.abs(player.vx) > 0.25 ? images.smallWalk : images.smallIdle;
    } else if (keys.down && player.onGround) {
      img = images.superDuck;
    } else if (!player.onGround) {
      img = images.superJump;
    } else {
      img = player.form === "fire" ? images.fireIdle : images.superIdle;
    }

    if (player.invincible > 0 && Math.floor(player.invincible / 5) % 2 === 0) return;
    drawFacing(img, player.x, player.y, player.w, player.h, player.dir);
  }

  function drawFacing(img, x, y, w, h, dir) {
    if (dir >= 0) {
      drawImage(img, x, y, w, h);
      return;
    }
    ctx.save();
    ctx.translate(x + w, y);
    ctx.scale(-1, 1);
    drawImage(img, 0, 0, w, h);
    ctx.restore();
  }

  function drawImage(img, x, y, w, h) {
    if (!img || !img.complete) return;
    ctx.drawImage(img, Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function pixelRect(x, y, w, h) {
    ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
  }

  function setKey(name, value) {
    if (name === "jump" && value && !keys.jump) keys.jumpPressed = true;
    keys[name] = value;
  }

  function onKey(e, value) {
    const code = e.code;
    if (["ArrowLeft", "KeyA"].includes(code)) setKey("left", value);
    if (["ArrowRight", "KeyD"].includes(code)) setKey("right", value);
    if (["ArrowUp", "KeyW", "Space"].includes(code)) setKey("jump", value);
    if (["ArrowDown", "KeyS"].includes(code)) setKey("down", value);
    if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Space"].includes(code)) e.preventDefault();
  }

  function bindControls() {
    window.addEventListener("keydown", (e) => onKey(e, true));
    window.addEventListener("keyup", (e) => onKey(e, false));
    startButton.addEventListener("click", startGame);
    document.querySelectorAll("[data-action]").forEach((button) => {
      const action = button.dataset.action;
      const down = (e) => {
        e.preventDefault();
        setKey(action, true);
        canvas.focus();
      };
      const up = (e) => {
        e.preventDefault();
        setKey(action, false);
      };
      button.addEventListener("pointerdown", down);
      button.addEventListener("pointerup", up);
      button.addEventListener("pointercancel", up);
      button.addEventListener("pointerleave", up);
    });
  }

  function loop() {
    update();
    requestAnimationFrame(loop);
  }

  loadAssets().then(() => {
    resetLevel(true);
    state.mode = "ready";
    player.invincible = 0;
    showOverlay("超级玛丽", "像素关卡已准备好", "开始");
    bindControls();
    updateHud();
    loop();
  });

  window.__marioMiniGame = {
    snapshot: () => ({
      mode: state.mode,
      score: state.score,
      coins: state.coins,
      lives: state.lives,
      time: state.time,
      x: Math.round(player.x),
      y: Math.round(player.y),
      form: player.form,
      enemies: enemies.length,
      assetsReady,
    }),
    start: startGame,
    setKey,
  };
})();
