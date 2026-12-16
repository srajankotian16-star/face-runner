'use strict';

/* ============================================================
   FACE RUNNER
   An endless runner starring the face.
   ============================================================ */

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d', { alpha: false });
const W = 960;
const H = 540;
const GROUND = 432;
const TAU = Math.PI * 2;

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[(Math.random() * arr.length) | 0];

const faceImg = new Image();
faceImg.src = 'face.webp';

function fitCanvas() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(W * dpr);
  canvas.height = Math.round(H * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
}
fitCanvas();
window.addEventListener('resize', fitCanvas);

/* ------------------------------ dom ------------------------------ */

const frameEl = document.getElementById('frame');
const startScreen = document.getElementById('startScreen');
const overScreen = document.getElementById('overScreen');
const startBtn = document.getElementById('startBtn');
const overBtn = document.getElementById('overBtn');
const muteBtn = document.getElementById('muteBtn');
const startBestEl = document.getElementById('startBest');
const overBestEl = document.getElementById('overBest');
const overScoreEl = document.getElementById('overScore');
const overDistanceEl = document.getElementById('overDistance');
const overStarsEl = document.getElementById('overStars');
const newBestEl = document.getElementById('newBest');

/* ---------------------------- storage ---------------------------- */

const bestStore = {
  get() {
    try {
      return parseInt(localStorage.getItem('faceRunnerBest') || '0', 10) || 0;
    } catch (err) {
      return 0;
    }
  },
  set(value) {
    try {
      localStorage.setItem('faceRunnerBest', String(value));
    } catch (err) {
      /* local file storage can be restricted; high score just won't persist */
    }
  }
};

let best = bestStore.get();

function updateBestLabels() {
  startBestEl.textContent = String(best);
  overBestEl.textContent = String(best);
}
updateBestLabels();

/* ----------------------------- audio ----------------------------- */

let audioCtx = null;
let muted = false;

function initAudio() {
  if (!audioCtx) {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return;
    try {
      audioCtx = new AudioCtor();
    } catch (err) {
      audioCtx = null;
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
}

function tone(freq, duration, type = 'sine', volume = 0.06, slideTo = 0) {
  if (!audioCtx || muted) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (slideTo) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(volume, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.03);
}

function sfx(name) {
  if (!audioCtx || muted) return;
  if (name === 'jump') {
    tone(380, 0.14, 'triangle', 0.075, 720);
  } else if (name === 'flip') {
    tone(620, 0.13, 'square', 0.04, 1180);
    setTimeout(() => tone(920, 0.1, 'triangle', 0.045, 1400), 70);
  } else if (name === 'star') {
    tone(1080, 0.075, 'sine', 0.06, 1420);
    setTimeout(() => tone(1580, 0.09, 'sine', 0.045, 1900), 55);
  } else if (name === 'hit') {
    tone(190, 0.42, 'sawtooth', 0.085, 55);
    tone(95, 0.5, 'square', 0.045, 40);
  } else if (name === 'land') {
    tone(150, 0.07, 'sine', 0.035, 95);
  } else if (name === 'start') {
    tone(440, 0.11, 'triangle', 0.05, 660);
    setTimeout(() => tone(660, 0.11, 'triangle', 0.05, 880), 95);
    setTimeout(() => tone(880, 0.16, 'triangle', 0.05, 1200), 190);
  }
}

function updateMuteButton() {
  muteBtn.textContent = muted ? '🔇' : '🔊';
  muteBtn.classList.toggle('muted', muted);
  muteBtn.setAttribute('aria-label', muted ? 'Unmute sound' : 'Mute sound');
}
updateMuteButton();

muteBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  initAudio();
  muted = !muted;
  updateMuteButton();
  muteBtn.blur();
  if (!muted) tone(880, 0.08, 'sine', 0.05, 1100);
});

/* ----------------------------- state ----------------------------- */

const player = {
  x: 182,
  feet: GROUND,
  vy: 0,
  jumps: 0,
  phase: 0,
  flip: 0,
  grounded: true
};

let state = 'menu';
let freeze = false;
let t = 0;
let last = performance.now();
let runStart = 0;
let overAt = 0;
let distance = 0;
let speed = 380;
let stars = 0;
let hint = 1;
let shake = 0;
let flash = 0;

let obstacles = [];
let starItems = [];
let particles = [];

let bgScroll = 0;
let treeScroll = 0;
let cloudScroll = 0;
let groundScroll = 0;
let spawnCountdown = 620;
let starCountdown = 1.4;
let dustClock = 0;

/* -------------------------- backgrounds -------------------------- */

const buildings = [];
(function buildSkyline() {
  let x = -180;
  while (x < 1780) {
    const w = rand(62, 128);
    const h = rand(70, 195);
    buildings.push({
      x,
      w,
      h,
      shade: Math.random(),
      seed: Math.random() * 1000
    });
    x += w + rand(8, 42);
  }
})();

const trees = [];
(function buildTreeLine() {
  let x = -100;
  while (x < 1840) {
    trees.push({
      x,
      s: rand(0.62, 1.25),
      kind: Math.random() < 0.58 ? 'tree' : 'bush',
      seed: Math.random() * 1000
    });
    x += rand(125, 245);
  }
})();

const hills = [
  { x: 60, rx: 330, ry: 118, color: '#9bdda1' },
  { x: 560, rx: 280, ry: 96, color: '#89d594' },
  { x: 1080, rx: 360, ry: 126, color: '#93da9b' }
];

const clouds = [];
for (let i = 0; i < 8; i++) {
  clouds.push({
    x: rand(0, 1500),
    y: rand(58, 240),
    s: rand(0.55, 1.35),
    a: rand(0.55, 0.9)
  });
}

/* --------------------------- game flow --------------------------- */

function startGame() {
  initAudio();
  state = 'running';
  distance = 0;
  speed = 380;
  stars = 0;
  obstacles = [];
  starItems = [];
  particles = [];
  player.feet = GROUND;
  player.vy = 0;
  player.jumps = 0;
  player.phase = 0.65;
  player.flip = 0;
  player.grounded = true;
  spawnCountdown = 620;
  starCountdown = 1.4;
  dustClock = 0;
  runStart = t;
  overAt = 0;
  hint = 1;
  shake = 0;
  flash = 0;
  startScreen.classList.add('hidden');
  overScreen.classList.add('hidden');
  newBestEl.classList.add('hidden');
  updateBestLabels();
  sfx('start');
}

function gameOver() {
  if (state !== 'running') return;
  state = 'over';
  overAt = t;
  shake = 16;
  flash = 1;

  burst(player.x, player.feet - 105, 30, ['#ffd166', '#ff8a5c', '#ffffff'], 300, 760, 0.75, 6);
  sfx('hit');

  const score = currentScore();
  const isBest = score > best;
  if (isBest) {
    best = score;
    bestStore.set(best);
  }

  overScoreEl.textContent = String(score);
  overDistanceEl.textContent = Math.floor(distance) + ' m';
  overStarsEl.textContent = String(stars);
  overBestEl.textContent = String(best);
  startBestEl.textContent = String(best);
  newBestEl.classList.toggle('hidden', !isBest);
  overScreen.classList.remove('hidden');
}

function primaryAction() {
  initAudio();
  if (state === 'menu') {
    startGame();
    return;
  }
  if (state === 'over') {
    if (t - overAt > 0.45) startGame();
    return;
  }
  if (state === 'running') jump();
}

function jump() {
  if (state !== 'running') return;
  if (player.grounded || player.jumps === 0) {
    player.vy = -720;
    player.jumps = 1;
    player.grounded = false;
    sfx('jump');
    spawnDust(8);
  } else if (player.jumps < 2) {
    player.vy = -660;
    player.jumps = 2;
    player.flip = 0.001;
    sfx('flip');
    burst(player.x, player.feet - 115, 12, ['#b8ff5c', '#ffffff', '#7de3ff'], 170, 120, 0.45, 4);
  }
}

/* ----------------------------- input ----------------------------- */

startBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  startBtn.blur();
  startGame();
});

overBtn.addEventListener('click', (event) => {
  event.stopPropagation();
  overBtn.blur();
  startGame();
});

window.addEventListener('keydown', (event) => {
  if (event.code === 'Space' || event.code === 'ArrowUp' || event.code === 'KeyW') {
    event.preventDefault();
    if (event.repeat) return;
    primaryAction();
  } else if (event.code === 'KeyM') {
    event.preventDefault();
    muteBtn.click();
  }
});

frameEl.addEventListener('pointerdown', (event) => {
  if (event.target.closest('button')) return;
  event.preventDefault();
  primaryAction();
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) last = performance.now();
});

/* --------------------------- mechanics --------------------------- */

function currentScore() {
  return Math.floor(distance) + stars * 10;
}

function playerBox() {
  const h = 188;
  return {
    x: player.x - 32,
    y: player.feet - h,
    w: 64,
    h
  };
}

function rectsOverlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function circleHitsBox(cx, cy, r, box) {
  const nx = clamp(cx, box.x, box.x + box.w);
  const ny = clamp(cy, box.y, box.y + box.h);
  const dx = cx - nx;
  const dy = cy - ny;
  return dx * dx + dy * dy <= r * r;
}

function spawnObstacle() {
  const roll = Math.random();
  let o;
  if (roll < 0.46) {
    o = { type: 'hurdle', w: 52, h: 60 };
  } else if (roll < 0.8) {
    o = { type: 'cone', w: 42, h: 52 };
  } else {
    o = { type: 'crate', w: 58, h: 66 };
  }
  o.x = W + 90;
  o.seed = Math.random() * 100;
  obstacles.push(o);
}

function spawnStars() {
  const count = 5;
  const startX = W + 90;
  const baseY = GROUND - rand(208, 248);
  const amp = rand(34, 72);
  for (let i = 0; i < count; i++) {
    const a = (i / (count - 1)) * Math.PI;
    const y = baseY - Math.sin(a) * amp;
    starItems.push({
      x: startX + i * 46,
      y,
      baseY: y,
      r: 12,
      phase: Math.random() * TAU,
      dead: false
    });
  }
}

function spawnDust(n) {
  const flow = state === 'running' ? speed : 150;
  for (let i = 0; i < n; i++) {
    const life = rand(0.28, 0.6);
    particles.push({
      x: player.x + rand(-26, 16),
      y: GROUND + rand(-2, 4),
      vx: rand(-170, -30) - flow * 0.06,
      vy: rand(-75, -5),
      g: 230,
      life,
      max: life,
      size: rand(2, 5.2),
      color: `rgba(255,255,255,${rand(0.28, 0.6).toFixed(2)})`,
      shape: 'circle'
    });
  }
}

function burst(x, y, n, colors, power, gravity, life, size) {
  for (let i = 0; i < n; i++) {
    const angle = rand(0, TAU);
    const velocity = rand(power * 0.28, power);
    const lf = rand(life * 0.55, life);
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity - rand(0, power * 0.3),
      g: gravity,
      life: lf,
      max: lf,
      size: rand(size * 0.45, size),
      color: pick(colors),
      shape: Math.random() < 0.3 ? 'square' : 'circle'
    });
  }
}

function updateParticles(dt) {
  for (const p of particles) {
    p.life -= dt;
    p.vy += p.g * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  particles = particles.filter((p) => p.life > 0);
  if (particles.length > 260) {
    particles.splice(0, particles.length - 260);
  }
}

function update(dt) {
  t += dt;

  const ambient = state === 'running' ? speed : state === 'menu' ? 70 : 0;
  bgScroll = (bgScroll + ambient * 0.1 * dt) % 1600;
  treeScroll = (treeScroll + ambient * 0.36 * dt) % 1800;
  cloudScroll = (cloudScroll + (14 + ambient * 0.035) * dt) % 1600;
  groundScroll = (groundScroll + ambient * dt) % 76;

  if (state === 'menu') {
    player.phase += dt * 8.4;
    player.feet = GROUND;
    player.vy = 0;
    player.grounded = true;
    dustClock -= dt;
    if (dustClock <= 0) {
      dustClock = 0.13;
      spawnDust(1);
    }
    updateParticles(dt);
    return;
  }

  if (state === 'over') {
    updateParticles(dt);
    shake = Math.max(0, shake - dt * 55);
    flash = Math.max(0, flash - dt * 2.6);
    return;
  }

  /* running */
  distance += (speed * dt) / 55;
  speed = Math.min(380 + distance * 1.75, 760);
  hint = clamp(1 - (t - runStart - 1.8) / 1.2, 0, 1);

  player.phase += dt * (7.4 + speed / 95) * (player.grounded ? 1 : 0.24);

  if (player.flip > 0) {
    player.flip += dt * 10.5;
    if (player.flip >= TAU) player.flip = 0;
  }

  const wasGrounded = player.grounded;
  player.vy += 2300 * dt;
  player.feet += player.vy * dt;

  if (player.feet >= GROUND) {
    if (!wasGrounded) {
      spawnDust(11);
      sfx('land');
    }
    player.feet = GROUND;
    player.vy = 0;
    player.jumps = 0;
    player.grounded = true;
  } else {
    player.grounded = false;
  }

  for (const o of obstacles) o.x -= speed * dt;
  obstacles = obstacles.filter((o) => o.x + o.w > -90);

  spawnCountdown -= speed * dt;
  if (spawnCountdown <= 0) {
    spawnObstacle();
    spawnCountdown = rand(510, 690) + Math.random() * speed * 0.18;
  }

  starCountdown -= dt;
  if (starCountdown <= 0) {
    spawnStars();
    starCountdown = rand(2.4, 4.1);
  }

  for (const s of starItems) {
    s.x -= speed * dt;
    s.phase += dt * 3.4;
    s.y = s.baseY + Math.sin(s.phase) * 4;
  }
  starItems = starItems.filter((s) => !s.dead && s.x > -70);

  const box = playerBox();

  for (const s of starItems) {
    if (!s.dead && circleHitsBox(s.x, s.y, s.r, box)) {
      s.dead = true;
      stars++;
      sfx('star');
      burst(s.x, s.y, 12, ['#ffd93d', '#fff3a6', '#ffffff'], 150, 90, 0.5, 4);
    }
  }

  for (const o of obstacles) {
    const hitbox = {
      x: o.x + 4,
      y: GROUND - o.h + 3,
      w: o.w - 8,
      h: o.h - 3
    };
    if (rectsOverlap(box, hitbox)) {
      gameOver();
      break;
    }
  }

  if (player.grounded) {
    dustClock -= dt;
    if (dustClock <= 0) {
      dustClock = 0.075;
      spawnDust(1);
    }
  } else {
    dustClock = 0.035;
  }

  updateParticles(dt);
  shake = Math.max(0, shake - dt * 55);
  flash = Math.max(0, flash - dt * 2.6);
}

/* ---------------------------- drawing ---------------------------- */

function rr(x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawCloud(x, y, scale, alpha) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = 'rgba(185,225,242,.45)';
  ctx.beginPath();
  ctx.ellipse(4, 14, 48, 18, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-26, 4, 21, 0, TAU);
  ctx.arc(0, -7, 27, 0, TAU);
  ctx.arc(28, 3, 20, 0, TAU);
  ctx.arc(8, 12, 22, 0, TAU);
  ctx.fill();
  ctx.restore();
}

function drawBuilding(b) {
  const x = b.x;
  const y = GROUND - b.h;
  const tint = b.shade < 0.34 ? '#b9ddec' : b.shade < 0.67 ? '#a9d2e2' : '#c5e7f1';
  ctx.fillStyle = tint;
  ctx.fillRect(x, y, b.w, b.h);

  ctx.fillStyle = 'rgba(255,255,255,.42)';
  ctx.fillRect(x, y, b.w, 3);

  ctx.fillStyle = 'rgba(90,145,175,.22)';
  ctx.fillRect(x + b.w - 4, y, 4, b.h);

  const cols = Math.max(2, Math.floor(b.w / 21));
  const rows = Math.max(2, Math.floor(b.h / 27));
  const cw = (b.w - 16) / cols;
  const rh = (b.h - 18) / rows;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if ((r * 7 + c * 13 + Math.floor(b.seed)) % 5 === 0) continue;
      ctx.fillStyle = 'rgba(255,255,255,.34)';
      ctx.fillRect(x + 8 + c * cw, y + 9 + r * rh, Math.max(4, cw * 0.48), Math.max(5, rh * 0.44));
    }
  }

  if (Math.floor(b.seed) % 4 === 0) {
    ctx.strokeStyle = 'rgba(94,137,160,.5)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + b.w * 0.5, y);
    ctx.lineTo(x + b.w * 0.5, y - 16);
    ctx.stroke();
  }
}

function drawSkyline() {
  for (const b of buildings) {
    for (const shift of [-1600, 0, 1600]) {
      const x = b.x - bgScroll + shift;
      if (x > -b.w - 20 && x < W + 20) {
        drawBuilding({ ...b, x });
      }
    }
  }
}

function drawHills() {
  for (const hill of hills) {
    for (const shift of [-1800, 0, 1800]) {
      const x = hill.x - bgScroll * 0.34 + shift;
      if (x < -hill.rx - 100 || x > W + hill.rx + 100) continue;
      ctx.fillStyle = hill.color;
      ctx.beginPath();
      ctx.ellipse(x, GROUND + 50, hill.rx, hill.ry, 0, Math.PI, TAU);
      ctx.fill();
    }
  }
}

function drawTree(t) {
  const x = t.x;
  const s = t.s;
  ctx.save();
  ctx.translate(x, GROUND + 5);
  ctx.scale(s, s);

  if (t.kind === 'tree') {
    ctx.fillStyle = '#8a5b3d';
    ctx.beginPath();
    ctx.roundRect(-5, -52, 10, 54, 4);
    ctx.fill();
    ctx.fillStyle = '#75492f';
    ctx.fillRect(-5, -22, 4, 24);

    const tone = Math.floor(t.seed) % 3;
    const main = tone === 0 ? '#56b86b' : tone === 1 ? '#60c476' : '#4eae63';
    const light = tone === 0 ? '#79d189' : tone === 1 ? '#82d891' : '#6fca80';
    ctx.fillStyle = main;
    ctx.beginPath();
    ctx.arc(-20, -64, 22, 0, TAU);
    ctx.arc(17, -65, 24, 0, TAU);
    ctx.arc(0, -84, 28, 0, TAU);
    ctx.fill();
    ctx.fillStyle = light;
    ctx.beginPath();
    ctx.arc(-8, -91, 15, 0, TAU);
    ctx.arc(20, -75, 11, 0, TAU);
    ctx.fill();
  } else {
    const tone = Math.floor(t.seed) % 2;
    ctx.fillStyle = tone ? '#5bbb70' : '#50ae65';
    ctx.beginPath();
    ctx.arc(-22, -16, 19, 0, TAU);
    ctx.arc(0, -23, 24, 0, TAU);
    ctx.arc(24, -15, 18, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,.16)';
    ctx.beginPath();
    ctx.arc(-4, -31, 12, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

function drawTrees() {
  for (const t of trees) {
    for (const shift of [-1800, 0, 1800]) {
      const x = t.x - treeScroll + shift;
      if (x > -80 && x < W + 80) {
        drawTree({ ...t, x });
      }
    }
  }
}

function drawGround() {
  const grass = ctx.createLinearGradient(0, GROUND, 0, GROUND + 26);
  grass.addColorStop(0, '#6cc97a');
  grass.addColorStop(1, '#49a65e');
  ctx.fillStyle = grass;
  ctx.fillRect(0, GROUND, W, 26);

  ctx.fillStyle = 'rgba(32,102,62,.55)';
  ctx.fillRect(0, GROUND, W, 2.5);

  const path = ctx.createLinearGradient(0, GROUND + 26, 0, H);
  path.addColorStop(0, '#f0d8a9');
  path.addColorStop(0.62, '#e7c98f');
  path.addColorStop(1, '#d9b77c');
  ctx.fillStyle = path;
  ctx.fillRect(0, GROUND + 26, W, H - GROUND - 26);

  ctx.fillStyle = 'rgba(255,255,255,.28)';
  ctx.fillRect(0, GROUND + 26, W, 2);

  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,.52)';
  ctx.lineWidth = 3.5;
  ctx.setLineDash([30, 44]);
  ctx.lineDashOffset = -groundScroll;
  ctx.beginPath();
  ctx.moveTo(-60, GROUND + 103);
  ctx.lineTo(W + 60, GROUND + 103);
  ctx.stroke();
  ctx.restore();

  ctx.strokeStyle = 'rgba(127,89,44,.20)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 12; i++) {
    const x = ((i * 137 - groundScroll * 1.35) % (W + 90) + (W + 90)) % (W + 90) - 45;
    const y = GROUND + 50 + ((i * 47) % 54);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 16, y);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(48,130,74,.55)';
  for (let i = 0; i < 34; i++) {
    const x = ((i * 61 - groundScroll * 1.5) % (W + 40) + (W + 40)) % (W + 40) - 20;
    const y = GROUND + 1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - 2, y - 6);
    ctx.lineTo(x + 2, y - 3);
    ctx.lineTo(x + 4, y - 8);
    ctx.lineTo(x + 6, y - 2);
    ctx.closePath();
    ctx.fill();
  }

  const vignette = ctx.createLinearGradient(0, H - 42, 0, H);
  vignette.addColorStop(0, 'rgba(120,78,28,0)');
  vignette.addColorStop(1, 'rgba(120,78,28,.14)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, H - 42, W, 42);
}

function stripedBar(x, y, w, h) {
  const segments = 6;
  for (let i = 0; i < segments; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ef4f3d' : '#fff7ef';
    ctx.fillRect(x + (w / segments) * i, y, w / segments + 0.6, h);
  }
  ctx.strokeStyle = 'rgba(34,20,18,.65)';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

function drawObstacle(o) {
  const x = o.x;
  const y = GROUND - o.h;
  const w = o.w;
  const h = o.h;

  ctx.save();
  ctx.fillStyle = 'rgba(45,74,40,.20)';
  ctx.beginPath();
  ctx.ellipse(x + w / 2, GROUND + 6, w * 0.62, 7.5, 0, 0, TAU);
  ctx.fill();

  if (o.type === 'hurdle') {
    ctx.fillStyle = '#f4f0e8';
    ctx.strokeStyle = 'rgba(36,28,26,.7)';
    ctx.lineWidth = 1.4;
    for (const px of [x + 6, x + w - 11]) {
      ctx.beginPath();
      ctx.roundRect(px, y + 8, 5, h - 6, 2);
      ctx.fill();
      ctx.stroke();
    }
    stripedBar(x, y + 2, w, 10);
    stripedBar(x + 2, y + 32, w - 4, 9);
    ctx.fillStyle = '#d7d0c4';
    ctx.fillRect(x + 2, GROUND - 4, 9, 4);
    ctx.fillRect(x + w - 11, GROUND - 4, 9, 4);
  } else if (o.type === 'cone') {
    const grad = ctx.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, '#ff8b32');
    grad.addColorStop(0.5, '#fb6a1d');
    grad.addColorStop(1, '#dc4d0b');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(x + w / 2, y);
    ctx.lineTo(x + w - 3, GROUND - 5);
    ctx.quadraticCurveTo(x + w / 2, GROUND + 3, x + 3, GROUND - 5);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = 'rgba(92,39,10,.55)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.fillStyle = '#fff4e8';
    ctx.beginPath();
    ctx.moveTo(x + w * 0.31, y + h * 0.48);
    ctx.lineTo(x + w * 0.69, y + h * 0.48);
    ctx.lineTo(x + w * 0.77, y + h * 0.66);
    ctx.lineTo(x + w * 0.23, y + h * 0.66);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#b9430c';
    ctx.beginPath();
    ctx.roundRect(x, GROUND - 7, w, 8, 2);
    ctx.fill();
  } else {
    const grad = ctx.createLinearGradient(x, y, x + w, y + h);
    grad.addColorStop(0, '#c88b4b');
    grad.addColorStop(1, '#9b6430');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 3);
    ctx.fill();
    ctx.strokeStyle = 'rgba(70,42,18,.72)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(73,45,20,.5)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(x + 4, y + 4);
    ctx.lineTo(x + w - 4, y + h - 4);
    ctx.moveTo(x + w - 4, y + 4);
    ctx.lineTo(x + 4, y + h - 4);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,230,185,.38)';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 5.5, y + 5.5, w - 11, h - 11);
    ctx.fillStyle = 'rgba(60,36,15,.7)';
    for (const [nx, ny] of [[7, 7], [w - 7, 7], [7, h - 7], [w - 7, h - 7]]) {
      ctx.beginPath();
      ctx.arc(x + nx, y + ny, 1.7, 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

function drawObstacles() {
  for (const o of obstacles) drawObstacle(o);
}

function starPath(cx, cy, r, points = 5) {
  const inner = r * 0.44;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const radius = i % 2 === 0 ? r : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / points;
    const px = cx + Math.cos(angle) * radius;
    const py = cy + Math.sin(angle) * radius;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawStarItem(s) {
  ctx.save();
  ctx.globalAlpha = 0.22;
  ctx.fillStyle = '#ffe26b';
  ctx.beginPath();
  ctx.arc(s.x, s.y, 24 + Math.sin(s.phase * 2) * 3, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(s.x, s.y);
  ctx.rotate(s.phase * 0.8);
  ctx.shadowColor = 'rgba(255,204,51,.75)';
  ctx.shadowBlur = 12;
  starPath(0, 0, s.r);
  ctx.fillStyle = '#ffd93d';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#e9a500';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(-s.r * 0.28, -s.r * 0.32, s.r * 0.17, 0, TAU);
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  ctx.fill();
  ctx.restore();
}

function drawStars() {
  for (const s of starItems) drawStarItem(s);
}

function drawParticles() {
  for (const p of particles) {
    const a = clamp(p.life / p.max, 0, 1);
    ctx.globalAlpha = a;
    ctx.fillStyle = p.color;
    if (p.shape === 'square') {
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size / 2, 0, TAU);
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

/* --------------------------- character --------------------------- */

function drawPlayerLegs() {
  for (const side of [-1, 1]) {
    const off = side < 0 ? 0 : Math.PI;
    const sw = Math.sin(player.phase + off);
    const lift = Math.max(0, Math.cos(player.phase + off));
    let knee;
    let foot;
    const hip = { x: side * 12, y: -63 };

    if (!player.grounded) {
      if (side < 0) {
        knee = { x: -23, y: -52 };
        foot = { x: -31, y: -33 };
      } else {
        knee = { x: 18, y: -38 };
        foot = { x: 28, y: -12 };
      }
    } else {
      knee = { x: side * 12 + sw * 19 + side * 2, y: -34 - lift * 9 };
      foot = { x: side * 12 + sw * 36, y: -3 - lift * 12 };
    }

    ctx.strokeStyle = side < 0 ? '#272e3d' : '#323a4b';
    ctx.lineWidth = 18;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(hip.x, hip.y);
    ctx.lineTo(knee.x, knee.y);
    ctx.lineTo(foot.x, foot.y);
    ctx.stroke();

    ctx.save();
    ctx.translate(foot.x, foot.y);
    ctx.rotate(sw * 0.16);
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.ellipse(0, 0, 15, 7.5, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#232b38';
    ctx.beginPath();
    ctx.ellipse(0, 3.8, 15, 4.2, 0, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = 'rgba(20,30,44,.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(0, -0.5, 15, 7.5, 0, 0, TAU);
    ctx.stroke();
    ctx.restore();
  }
}

function drawPlayerArms(bob) {
  for (const side of [-1, 1]) {
    const off = side < 0 ? 0 : Math.PI;
    const sw = Math.sin(player.phase + off);
    const shoulder = { x: side * 25, y: -127 + bob };
    let elbow;
    let hand;

    if (!player.grounded) {
      elbow = { x: side * 49, y: -146 };
      hand = { x: side * 61, y: -165 };
    } else {
      elbow = { x: side * (46 + sw * 4), y: -108 + bob - sw * 8 };
      hand = { x: side * (43 + sw * 6), y: -96 + bob - sw * 26 };
    }

    ctx.strokeStyle = '#a988b9';
    ctx.lineWidth = 15;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(shoulder.x, shoulder.y);
    ctx.lineTo(elbow.x, elbow.y);
    ctx.stroke();

    ctx.strokeStyle = '#cf9e76';
    ctx.lineWidth = 12;
    ctx.beginPath();
    ctx.moveTo(elbow.x, elbow.y);
    ctx.lineTo(hand.x, hand.y);
    ctx.stroke();

    ctx.fillStyle = '#d7a780';
    ctx.beginPath();
    ctx.arc(hand.x, hand.y, 7, 0, TAU);
    ctx.fill();
  }
}

function drawPlayerTorso(bob) {
  const y = -143 + bob;
  const shirt = ctx.createLinearGradient(-30, y, 30, y + 86);
  shirt.addColorStop(0, '#c9aed5');
  shirt.addColorStop(0.5, '#b396c3');
  shirt.addColorStop(1, '#8d6d9e');

  ctx.fillStyle = shirt;
  rr(-29, y, 58, 86, 17);
  ctx.fill();

  ctx.fillStyle = '#7c5a89';
  rr(-27, y + 72, 54, 11, 5);
  ctx.fill();

  ctx.fillStyle = '#f9f4fb';
  ctx.beginPath();
  ctx.moveTo(-13, y + 1);
  ctx.lineTo(13, y + 1);
  ctx.lineTo(0, y + 21);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = 'rgba(255,255,255,.24)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(0, y + 21);
  ctx.lineTo(0, y + 70);
  ctx.stroke();
}

function drawPlayerHead(bob) {
  const y = -172 + bob + (player.grounded ? Math.sin(player.phase * 2) * 1.4 : 0);
  const tilt = player.grounded ? Math.sin(player.phase) * 0.04 : -0.065;

  ctx.save();
  ctx.translate(0, y);
  ctx.rotate(tilt);

  ctx.fillStyle = 'rgba(10,20,32,.2)';
  ctx.beginPath();
  ctx.arc(3, 6, 52, 0, TAU);
  ctx.fill();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, 52, 0, TAU);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, 0, 47.5, 0, TAU);
  ctx.clip();
  if (faceImg.complete && faceImg.naturalWidth) {
    ctx.drawImage(faceImg, -47.5, -47.5, 95, 95);
  } else {
    ctx.fillStyle = '#ead9c8';
    ctx.fillRect(-48, -48, 96, 96);
  }
  ctx.restore();

  ctx.strokeStyle = '#1e2a38';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, 52, 0, TAU);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(255,255,255,.72)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, 47.5, 0, TAU);
  ctx.stroke();

  ctx.restore();
}

function drawPlayer() {
  const air = Math.max(0, GROUND - player.feet);

  ctx.save();
  ctx.globalAlpha = 0.22 * clamp(1 - air / 520, 0.15, 1);
  ctx.fillStyle = '#153b27';
  ctx.beginPath();
  ctx.ellipse(
    player.x,
    GROUND + 8,
    43 * clamp(1 - air / 860, 0.55, 1),
    9 * clamp(1 - air / 1000, 0.5, 1),
    0,
    0,
    TAU
  );
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(player.x, player.feet);
  if (player.flip > 0) {
    ctx.translate(0, -112);
    ctx.rotate(player.flip);
    ctx.translate(0, 112);
  }

  const bob = player.grounded ? Math.sin(player.phase * 2) * 2.4 : 0;
  drawPlayerLegs();
  drawPlayerTorso(bob);
  drawPlayerArms(bob);
  drawPlayerHead(bob);
  ctx.restore();
}

/* ------------------------------ hud ------------------------------ */

function drawPanel(x, y, w, h, radius = 18) {
  ctx.fillStyle = 'rgba(6,18,32,.44)';
  rr(x, y, w, h, radius);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.13)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawHUD() {
  const score = currentScore();

  drawPanel(22, 18, 252, 74, 18);
  ctx.fillStyle = '#8fe3ff';
  ctx.font = '800 10px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillText('SCORE', 42, 40);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 30px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(String(score).padStart(5, '0'), 42, 71);

  ctx.strokeStyle = 'rgba(255,255,255,.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(176, 31);
  ctx.lineTo(176, 79);
  ctx.stroke();

  ctx.fillStyle = '#8fa8bf';
  ctx.font = '800 9px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('BEST', 193, 40);

  ctx.fillStyle = '#e8f2ff';
  ctx.font = '800 19px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(String(best), 193, 67);

  const px = W - 22 - 152;
  drawPanel(px, 18, 152, 74, 18);
  ctx.save();
  ctx.translate(px + 32, 55);
  ctx.rotate(-0.08);
  ctx.shadowColor = 'rgba(255,204,51,.7)';
  ctx.shadowBlur = 10;
  starPath(0, 0, 17);
  ctx.fillStyle = '#ffd93d';
  ctx.fill();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = '#e9a500';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#8fa8bf';
  ctx.font = '800 9px "Segoe UI", system-ui, sans-serif';
  ctx.fillText('STARS', px + 58, 39);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 28px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(String(stars), px + 58, 69);
}

function drawHint() {
  if (hint <= 0.01) return;
  const text = 'SPACE / TAP = JUMP      •      DOUBLE JUMP = FLIP';
  ctx.save();
  ctx.globalAlpha = hint;
  ctx.font = '800 12px "Segoe UI", system-ui, sans-serif';
  const tw = ctx.measureText(text).width;
  const w = tw + 42;
  const x = (W - w) / 2;
  const y = H - 62;
  ctx.fillStyle = 'rgba(6,18,32,.42)';
  rr(x, y, w, 34, 17);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.14)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,.9)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, y + 17);
  ctx.restore();
}

/* --------------------------- background -------------------------- */

function drawSun() {
  const sx = 790;
  const sy = 108;
  const glow = ctx.createRadialGradient(sx, sy, 8, sx, sy, 165);
  glow.addColorStop(0, 'rgba(255,250,190,.9)');
  glow.addColorStop(0.35, 'rgba(255,238,150,.42)');
  glow.addColorStop(1, 'rgba(255,236,150,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sx - 170, sy - 170, 340, 340);

  ctx.fillStyle = 'rgba(255,246,176,.95)';
  ctx.beginPath();
  ctx.arc(sx, sy, 42, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,225,.6)';
  ctx.beginPath();
  ctx.arc(sx - 10, sy - 12, 22, 0, TAU);
  ctx.fill();
}

function drawBackground() {
  const sky = ctx.createLinearGradient(0, 0, 0, GROUND);
  sky.addColorStop(0, '#4bbdfa');
  sky.addColorStop(0.56, '#97e1ff');
  sky.addColorStop(1, '#e9faff');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, GROUND);

  drawSun();

  for (const c of clouds) {
    let x = (((c.x - cloudScroll) % 1600) + 1600) % 1600 - 180;
    for (const shift of [-1600, 0, 1600]) {
      const xx = x + shift;
      if (xx > -230 && xx < W + 230) drawCloud(xx, c.y, c.s, c.a);
    }
  }

  drawSkyline();
  drawHills();
  drawTrees();
  drawGround();
}

/* ----------------------------- render ---------------------------- */

function render() {
  drawBackground();

  ctx.save();
  if (shake > 0) {
    ctx.translate(rand(-shake, shake), rand(-shake, shake));
  }
  drawStars();
  drawObstacles();
  drawParticles();
  drawPlayer();
  ctx.restore();

  const vg = ctx.createRadialGradient(W / 2, H * 0.46, 210, W / 2, H * 0.52, 720);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(4,16,26,.22)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, W, H);

  if (state === 'running') {
    drawHUD();
    drawHint();
  }

  if (flash > 0) {
    ctx.fillStyle = `rgba(255,255,255,${flash * 0.55})`;
    ctx.fillRect(0, 0, W, H);
  }
}

/* ------------------------------ loop ----------------------------- */

function loop(now) {
  const dt = Math.min(Math.max((now - last) / 1000, 0), 1 / 30);
  last = now;
  if (!freeze) update(dt);
  render();
  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);

/* handy previews: ?demo=2.2 freezes a simulated run; #play skips the menu */
const previewParams = new URLSearchParams(location.search);
if (previewParams.has('demo')) {
  startGame();
  const seconds = clamp(parseFloat(previewParams.get('demo')) || 2, 0, 30);
  for (let i = 0; i < Math.round(seconds * 60); i++) update(1 / 60);
  freeze = true;
} else if (location.hash === '#play') {
  setTimeout(startGame, 200);
}