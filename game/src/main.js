// Senja Grand Prix — an original kart racer around a volcanic lake at dusk.
// Pseudo-3D road renderer on plain canvas: a full circuit with curves and hills,
// eight karts on the grid, item lanterns to pick up, drift boosts, three laps,
// live positions and a finish you can cross first. No assets, no network.
const cv = document.getElementById('game');
const ctx = cv.getContext('2d');
const W = 1280, H = 720;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const overlap = (x1, w1, x2, w2, p = 1) => { const h1 = w1 * p / 2, h2 = w2 * p / 2; return x1 + h1 > x2 - h2 && x1 - h1 < x2 + h2; };
const fmt = t => { if (!isFinite(t)) return '--:--.-'; const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
// deterministic rng so screenshot scenes and item rolls are stable per seed
let seed = Number(new URLSearchParams(location.search).get('seed') || 7);
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
const pick = a => a[Math.floor(rnd() * a.length)];

// ---------- track ----------
const SEG = 200, RUMBLE = 3, ROAD_W = 2100, LANES = 3;
const CAM_H = 1150, CAM_DEPTH = 0.84, DRAW = 160, FOG_D = 5;
const MAX_SPEED = SEG * 62, CENTRIFUGAL = 0.31;
let segments = [], trackLength = 0;
const lastY = () => segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y;
function addSegment(curve, y) {
  const n = segments.length;
  segments.push({
    index: n, curve, sprites: [], karts: [], items: [],
    p1: { world: { y: lastY(), z: n * SEG }, camera: {}, screen: {} },
    p2: { world: { y, z: (n + 1) * SEG }, camera: {}, screen: {} },
    color: Math.floor(n / RUMBLE) % 2 ? 'dark' : 'light', fog: 0, clip: 0, looped: false
  });
}
function addRoad(enter, hold, leave, curve, dy) {
  const startY = lastY(), endY = startY + dy * SEG, total = enter + hold + leave;
  for (let n = 0; n < enter; n++) addSegment(curve * (n / enter), lerp(startY, endY, n / total));
  for (let n = 0; n < hold; n++) addSegment(curve, lerp(startY, endY, (enter + n) / total));
  for (let n = 0; n < leave; n++) addSegment(curve * (1 - n / leave), lerp(startY, endY, (enter + hold + n) / total));
}
const LEN = { short: 25, med: 50, long: 80 };
function buildTrack() {
  segments = [];
  addRoad(LEN.med, LEN.med, LEN.med, 0, 0);            // start straight past the lantern arch
  addRoad(LEN.med, LEN.med, LEN.med, 1.6, 12);         // climbing right, lake on the left
  addRoad(LEN.short, LEN.short, LEN.short, -2.2, -8);  // S-bend through the palms
  addRoad(LEN.long, LEN.long, LEN.long, 2.8, 18);      // long sweep up the crater rim
  addRoad(LEN.med, LEN.med, LEN.med, 0, -22);          // downhill straight, boost pads
  addRoad(LEN.med, LEN.long, LEN.med, -3.4, 6);        // tight left hairpin
  addRoad(LEN.short, LEN.med, LEN.short, 2.0, -14);    // dip and flick right
  addRoad(LEN.long, LEN.med, LEN.long, -1.4, 10);      // sunset straight
  addRoad(LEN.med, LEN.med, LEN.med, 3.6, -4);         // last corner onto the grid
  addRoad(LEN.short, LEN.short, LEN.short, 0, -2);
  // close the loop smoothly back to y=0
  const dy = -lastY() / SEG;
  addRoad(LEN.short, LEN.short, LEN.short, -0.6, dy);
  trackLength = segments.length * SEG;
  // roadside dressing + item lanterns + boost pads, placed by segment
  for (let n = 10; n < segments.length; n += 4) {
    const s = segments[n];
    if (n % 12 === 0) s.sprites.push({ kind: 'lantern', offset: -1.55 });
    if (n % 12 === 6) s.sprites.push({ kind: 'lantern', offset: 1.55 });
    if (n % 20 === 0) s.sprites.push({ kind: 'palm', offset: n % 40 === 0 ? -2.6 : 2.6 });
    if (n % 36 === 0) s.sprites.push({ kind: 'rock', offset: n % 72 === 0 ? 2.2 : -2.2 });
    if (n % 52 === 0) s.sprites.push({ kind: 'banner', offset: n % 104 === 0 ? -1.9 : 1.9 });
  }
  for (let n = 70; n < segments.length; n += 95) { // item rows of three lanterns
    for (const off of [-0.55, 0, 0.55]) segments[n].items.push({ kind: 'item', offset: off, taken: false, bob: rnd() * 6 });
  }
  for (let n = 230; n < segments.length; n += 170) segments[n].items.push({ kind: 'pad', offset: 0, taken: false, bob: 0 });
  for (let n = 40; n < segments.length; n += 130) segments[n].items.push({ kind: 'coin', offset: (rnd() * 1.2 - 0.6), taken: false, bob: rnd() * 6 });
  segments[findSegment(0).index + 2].color = 'start';
  for (let n = 0; n < RUMBLE; n++) segments[n].color = 'start';
}
function findSegment(z) { return segments[Math.floor(z / SEG) % segments.length]; }
const wrapZ = z => ((z % trackLength) + trackLength) % trackLength;

// ---------- racers ----------
const RIVALS = [
  { name: 'Sinta', body: '#ff5d8f', suit: '#ffd166' }, { name: 'Bimo', body: '#4cc9f0', suit: '#f1fa8c' },
  { name: 'Ayu', body: '#80ed99', suit: '#ff9770' }, { name: 'Raka', body: '#b388ff', suit: '#a7f3d0' },
  { name: 'Dewi', body: '#ffb703', suit: '#4361ee' }, { name: 'Galih', body: '#06d6a0', suit: '#ef476f' },
  { name: 'Nara', body: '#f15bb5', suit: '#00f5d4' }
];
const ITEMS = [
  { id: 'chili', label: 'Chili Boost', icon: '🌶', blurb: 'a fiery burst of speed' },
  { id: 'bubble', label: 'Bubble Shield', icon: '🫧', blurb: 'one bump, shrugged off' },
  { id: 'peel', label: 'Papaya Peel', icon: '🍈', blurb: 'drop it behind you' },
  { id: 'lantern', label: 'Star Lantern', icon: '🏮', blurb: 'glow, grip and go' }
];
let state, player, karts, peels, particles, keys = {}, shot = new URLSearchParams(location.search).get('shot');
function resetRace() {
  buildTrack();
  player = {
    x: 0.35, z: SEG * 3, speed: 0, lap: 1, total: SEG * 3, item: null, roulette: 0, boost: 0, shield: 0,
    star: 0, spin: 0, drift: 0, driftCharge: 0, coins: 0, lapStart: 0, bestLap: Infinity, lastLap: 0,
    finished: false, finishTime: 0, offroad: false, steerVis: 0
  };
  karts = RIVALS.map((r, i) => ({
    ...r, offset: (i % 2 ? 0.42 : -0.42), z: SEG * (10 + Math.floor(i / 2) * 5), speed: 0,
    total: SEG * (10 + Math.floor(i / 2) * 5), lap: 1, skill: 0.90 + rnd() * 0.09,
    wobble: rnd() * 6.28, spin: 0, finished: false, finishTime: 0, hue: i
  }));
  peels = []; particles = [];
  state = { mode: 'title', t: 0, raceT: 0, count: 3.6, msg: '', msgT: 0, pos: 8, sky: 0, shake: 0, paused: false };
}
function say(m) { state.msg = m; state.msgT = 2.4; }

// ---------- sound (procedural, starts on first key/click) ----------
let AC = null, muted = false, musicT = 0, noteI = 0;
function audio() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { /* silent */ } } if (AC && AC.state === 'suspended') AC.resume(); }
function tone(f, d = 0.12, type = 'square', v = 0.05, slide = 0) {
  if (!AC || muted) return; const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
  o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f + slide), t + d);
  g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d);
}
const sfx = {
  count: last => tone(last ? 880 : 440, last ? 0.4 : 0.15, 'square', 0.07),
  pickup: () => { tone(660, .09); setTimeout(() => tone(990, .12), 70); },
  use: () => tone(520, .25, 'sawtooth', .05, 700),
  bump: () => tone(120, .18, 'triangle', .09, -60),
  spin: () => tone(700, .45, 'sawtooth', .05, -560),
  lap: () => [523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, .16), i * 110)),
  win: () => [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => tone(f, .3), i * 150))
};
const MELODY = [392, 440, 523, 587, 523, 440, 392, 330, 392, 440, 523, 659, 587, 523, 440, 392];
function music(dt) {
  if (!AC || muted || state.mode !== 'race') return; musicT -= dt;
  if (musicT <= 0) { musicT = 0.24; tone(MELODY[noteI++ % MELODY.length], 0.22, 'triangle', 0.028); if (noteI % 4 === 0) tone(196, 0.4, 'sine', 0.04); }
}

// ---------- input ----------
addEventListener('keydown', e => {
  audio();
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
  keys[e.code] = true;
  if (e.repeat) return;
  if (e.code === 'KeyM') { muted = !muted; say(muted ? 'Sound off' : 'Sound on'); }
  if (e.code === 'KeyP' && (state.mode === 'race' || state.mode === 'count')) state.paused = !state.paused;
  if (state.mode === 'title' && (e.code === 'Enter' || e.code === 'Space')) startCountdown();
  else if (state.mode === 'finish' && e.code === 'Enter') { resetRace(); startCountdown(); }
  else if (state.mode === 'race' && e.code === 'Space') useItem();
  if (e.code === 'KeyR' && state.mode !== 'title') { resetRace(); startCountdown(); }
});
addEventListener('keyup', e => keys[e.code] = false);
cv.addEventListener('pointerdown', () => { audio(); if (state.mode === 'title') startCountdown(); else if (state.mode === 'finish') { resetRace(); startCountdown(); } });
function startCountdown() { state.mode = 'count'; state.count = 3.6; state.lastCount = 4; }
function useItem() {
  if (!player.item || player.roulette > 0 || player.finished) return;
  const it = player.item; player.item = null; sfx.use();
  if (it.id === 'chili') { player.boost = Math.max(player.boost, 1.6); say('Chili Boost!'); }
  if (it.id === 'bubble') { player.shield = 9; say('Bubble Shield up'); }
  if (it.id === 'lantern') { player.star = 6; player.boost = Math.max(player.boost, 2.2); say('Star Lantern — glow and go!'); }
  if (it.id === 'peel') { peels.push({ z: wrapZ(player.z - SEG * 2), offset: player.x, total: player.total - SEG * 2, life: 25 }); say('Papaya peel dropped'); }
  burst(640, 560, '#ffd166', 16);
}
function burst(x, y, color, n) { for (let i = 0; i < n; i++) particles.push({ x, y, vx: (rnd() - .5) * 420, vy: -rnd() * 320, life: .5 + rnd() * .5, color, r: 2 + rnd() * 4 }); }

// ---------- simulation ----------
function positionOf() {
  const all = [{ total: player.total, me: true }, ...karts.map(k => ({ total: k.total }))].sort((a, b) => b.total - a.total);
  return all.findIndex(a => a.me) + 1;
}
function update(dt) {
  state.t += dt; if (state.msgT > 0) state.msgT -= dt;
  particles = particles.filter(p => (p.life -= dt) > 0).map(p => (p.x += p.vx * dt, p.y += p.vy * dt, p.vy += 700 * dt, p));
  if (state.paused) return;
  if (state.mode === 'count') {
    state.count -= dt; const c = Math.ceil(state.count);
    if (c !== state.lastCount && c >= 0) { state.lastCount = c; sfx.count(c === 0); }
    if (state.count <= 0) { state.mode = 'race'; say('GO!'); }
    return;
  }
  if (state.mode !== 'race') return;
  state.raceT += dt; music(dt);
  const seg = findSegment(player.z), speedPct = player.speed / MAX_SPEED;
  const dx = dt * 2.1 * (0.35 + speedPct);
  const left = keys.ArrowLeft || keys.KeyA, right = keys.ArrowRight || keys.KeyD;
  const up = keys.ArrowUp || keys.KeyW, down = keys.ArrowDown || keys.KeyS;
  player.steerVis = lerp(player.steerVis, (right ? 1 : 0) - (left ? 1 : 0), dt * 10);
  if (player.spin > 0) { player.spin -= dt; player.speed = Math.max(0, player.speed - MAX_SPEED * dt * 1.4); }
  else {
    if (left) player.x -= dx; if (right) player.x += dx;
    // drift: hold Shift while steering at speed, release for a boost
    const wantDrift = (keys.ShiftLeft || keys.ShiftRight) && (left || right) && speedPct > 0.45;
    if (wantDrift) { player.drift = (right ? 1 : -1); player.driftCharge = Math.min(1.6, player.driftCharge + dt); player.x += player.drift * dx * 0.55; }
    else if (player.drift !== 0) {
      if (player.driftCharge > 0.45) { player.boost = Math.max(player.boost, 0.7 + player.driftCharge * 0.8); say('Drift boost!'); sfx.use(); }
      player.drift = 0; player.driftCharge = 0;
    }
  }
  player.x -= dx * speedPct * seg.curve * CENTRIFUGAL * (player.star > 0 ? 0.45 : 1);
  player.offroad = Math.abs(player.x) > 1.02;
  const cap = MAX_SPEED * (player.boost > 0 || player.star > 0 ? 1.32 : 1) * (player.offroad ? 0.42 : 1) * (1 + player.coins * 0.004);
  if (up && !player.finished) player.speed += MAX_SPEED * dt * (player.boost > 0 ? 0.85 : 0.5);
  else if (down) player.speed -= MAX_SPEED * dt * 1.15;
  else player.speed -= MAX_SPEED * dt * 0.22;
  if (player.offroad && player.speed > cap) player.speed -= MAX_SPEED * dt * 1.1;
  player.speed = clamp(player.speed, 0, Math.max(cap, player.speed - MAX_SPEED * dt * 0.7));
  player.x = clamp(player.x, -2.4, 2.4);
  for (const k of ['boost', 'shield', 'star']) if (player[k] > 0) player[k] -= dt;
  if (player.roulette > 0) { player.roulette -= dt; if (player.roulette <= 0) { say(player.item.label + ' — Space to use'); } }
  const prevTotal = player.total;
  player.z = wrapZ(player.z + player.speed * dt); player.total += player.speed * dt;
  state.sky += seg.curve * speedPct * dt * 22;
  // lap crossing
  if (Math.floor(prevTotal / trackLength) < Math.floor(player.total / trackLength) && player.total > SEG * 4) {
    const lapTime = state.raceT - player.lapStart; player.lastLap = lapTime; player.bestLap = Math.min(player.bestLap, lapTime); player.lapStart = state.raceT;
    player.lap++;
    if (player.lap > 3 && !player.finished) finishRace();
    else { say(player.lap === 3 ? 'Final lap!' : 'Lap ' + player.lap + ' — ' + fmt(lapTime)); sfx.lap(); }
  }
  // items, pads, coins on the player's segment
  for (const it of seg.items) {
    if (it.taken || !overlap(player.x, 0.55, it.offset, 0.5)) continue;
    if (it.kind === 'item' && !player.item) { it.taken = true; setTimeout(() => it.taken = false, 9000); player.item = pick(ITEMS); player.roulette = 0.9; sfx.pickup(); burst(640, 540, '#ffe66d', 14); }
    if (it.kind === 'pad') { player.boost = Math.max(player.boost, 1.1); }
    if (it.kind === 'coin') { it.taken = true; player.coins = Math.min(10, player.coins + 1); tone(1180, .08, 'square', .04); say('Sun coin ' + player.coins + '/10 — top speed up'); }
  }
  // rivals
  for (const k of karts) {
    if (k.spin > 0) { k.spin -= dt; k.speed = Math.max(0, k.speed - MAX_SPEED * dt); }
    else {
      const rubber = clamp(1 + (player.total - k.total) / (trackLength * 0.55), 0.9, 1.1);
      const target = MAX_SPEED * k.skill * rubber * (k.finished ? 0.7 : 1);
      k.speed += clamp(target - k.speed, -MAX_SPEED * dt, MAX_SPEED * dt * 0.42);
    }
    k.wobble += dt * 0.7;
    const kseg = findSegment(k.z);
    k.offset = clamp(k.offset + Math.sin(k.wobble) * dt * 0.25 - kseg.curve * dt * 0.05, -0.78, 0.78);
    k.z = wrapZ(k.z + k.speed * dt); k.total += k.speed * dt;
    k.lap = Math.min(4, 1 + Math.floor(k.total / trackLength));
    if (!k.finished && k.total >= trackLength * 3) { k.finished = true; k.finishTime = state.raceT; }
    // peel traps
    for (const p of peels) if (Math.abs(k.total - p.total) < SEG * 0.7 && overlap(k.offset, 0.5, p.offset, 0.45) && k.spin <= 0) { k.spin = 1.6; p.life = 0; say(k.name + ' slipped on your peel!'); }
    // bump with the player
    if (Math.abs(k.total - player.total) < SEG * 0.85 && overlap(player.x, 0.55, k.offset, 0.55, 0.9)) {
      if (player.star > 0) { if (k.spin <= 0) { k.spin = 1.8; say('Star Lantern sends ' + k.name + ' spinning!'); sfx.spin(); } }
      else if (player.shield > 0) { player.shield = 0; k.spin = 1.2; say('Bubble Shield pops — ' + k.name + ' spins!'); sfx.bump(); }
      else if (player.spin <= 0 && player.speed > k.speed * 0.6) {
        player.spin = 0.9; player.speed *= 0.35; state.shake = 0.35; sfx.spin(); say('Bumped ' + k.name + '!');
      }
      player.x += (player.x < k.offset ? -1 : 1) * dt * 1.6;
    }
  }
  peels = peels.filter(p => (p.life -= dt) > 0);
  state.pos = positionOf();
  if (state.shake > 0) state.shake -= dt;
}
function finishRace() {
  player.finished = true; player.finishTime = state.raceT; state.mode = 'finish'; state.pos = positionOf();
  if (state.pos === 1) sfx.win(); else sfx.lap();
}

// ---------- drawing helpers ----------
function poly(x1, y1, x2, y2, x3, y3, x4, y4, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4); ctx.closePath(); ctx.fill(); }
function rr(x, y, w, h, r, color) { ctx.fillStyle = color; ctx.beginPath(); ctx.roundRect(x, y, w, h, r); ctx.fill(); }
function text(str, x, y, size, color = '#fff', align = 'center', weight = 'bold') {
  ctx.font = weight + ' ' + size + 'px Verdana, sans-serif'; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(20,6,40,.55)'; ctx.fillText(str, x + 2, y + 3); ctx.fillStyle = color; ctx.fillText(str, x, y);
}
const PAL = {
  light: { road: '#4a4368', grass: '#1c7564', rumble: '#ff6b6b', lane: '#ffe9c9' },
  dark: { road: '#443d61', grass: '#1a6f60', rumble: '#f7f3e8', lane: null },
  start: { road: '#55506e', grass: '#1c7564', rumble: '#22223a', lane: '#fff' }
};
function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  g.addColorStop(0, '#2b1055'); g.addColorStop(0.45, '#7b2d8b'); g.addColorStop(0.78, '#e85d75'); g.addColorStop(1, '#ffb56b');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // stars up top
  ctx.fillStyle = 'rgba(255,255,255,.8)';
  for (let i = 0; i < 70; i++) { const x = (i * 173 + 41) % W, y = (i * 67) % 190; ctx.globalAlpha = 0.25 + ((i * 13) % 10) / 14; ctx.fillRect(x, y, 2, 2); }
  ctx.globalAlpha = 1;
  // sun with bands, drifting against the curves
  const sunX = W * 0.68 - (state.sky % 900) * 0.25, sunY = 318;
  const sg = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 150);
  sg.addColorStop(0, 'rgba(255,230,160,.95)'); sg.addColorStop(0.35, 'rgba(255,170,90,.75)'); sg.addColorStop(1, 'rgba(255,120,90,0)');
  ctx.fillStyle = sg; ctx.beginPath(); ctx.arc(sunX, sunY, 150, 0, 7); ctx.fill();
  ctx.fillStyle = '#ffe3a3'; ctx.beginPath(); ctx.arc(sunX, sunY, 62, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(232,93,117,.55)';
  for (let i = 0; i < 4; i++) ctx.fillRect(sunX - 64, sunY + 8 + i * 15, 128, 4 + i * 2);
  // volcano + ridges (parallax)
  const par = (state.sky % 1400);
  ctx.fillStyle = '#4a2160';
  ctx.beginPath(); ctx.moveTo(-80 - par * 0.12, 400); ctx.lineTo(210 - par * 0.12, 215); ctx.lineTo(300 - par * 0.12, 255); ctx.lineTo(520 - par * 0.12, 400); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ff8c69'; ctx.beginPath(); ctx.ellipse(222 - par * 0.12, 232, 30, 7, 0, 0, 7); ctx.fill(); // crater glow
  ctx.fillStyle = '#5d2a72';
  ctx.beginPath(); ctx.moveTo(760 - par * 0.2, 400); ctx.lineTo(1010 - par * 0.2, 270); ctx.lineTo(1240 - par * 0.2, 400); ctx.lineTo(1420 - par * 0.2, 300); ctx.lineTo(1560 - par * 0.2, 400); ctx.closePath(); ctx.fill();
  // lake shimmer strip
  ctx.fillStyle = '#8e4a9e'; ctx.fillRect(0, 392, W, 26);
  ctx.fillStyle = 'rgba(255,200,140,.5)';
  for (let i = 0; i < 26; i++) ctx.fillRect((i * 211 + Math.floor(state.t * 30)) % W, 398 + (i % 4) * 5, 34, 2);
  // clouds
  ctx.fillStyle = 'rgba(255,190,200,.35)';
  for (let i = 0; i < 6; i++) { const cx = ((i * 337 + 90 - state.sky * 0.35) % 1500 + 1500) % 1500 - 110, cy = 70 + (i % 3) * 52; ctx.beginPath(); ctx.ellipse(cx, cy, 95, 17, 0, 0, 7); ctx.ellipse(cx + 55, cy + 8, 70, 13, 0, 0, 7); ctx.fill(); }
}
function project(p, camX, camY, camZ) {
  p.camera.x = (p.world.x || 0) - camX; p.camera.y = p.world.y - camY; p.camera.z = p.world.z - camZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(W / 2 + p.screen.scale * p.camera.x * W / 2);
  p.screen.y = Math.round(H / 2 - p.screen.scale * p.camera.y * H / 2);
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
function drawSegment(x1, y1, w1, x2, y2, w2, color) {
  const c = PAL[color];
  ctx.fillStyle = c.grass; ctx.fillRect(0, y2, W, y1 - y2);
  const r1 = w1 / 7, r2 = w2 / 7;
  poly(x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, c.rumble);
  poly(x1 + w1 + r1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 + r2, y2, c.rumble);
  poly(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, c.road);
  if (color === 'start') { // chequered start line
    for (let i = 0; i < 10; i++) { const a = x1 - w1 + (2 * w1 * i / 10), b = x2 - w2 + (2 * w2 * i / 10); poly(a, y1, a + 2 * w1 / 10, y1, b + 2 * w2 / 10, y2, b, y2, i % 2 ? '#f7f3e8' : '#22223a'); }
  } else if (c.lane) {
    const lw1 = w1 * 0.018, lw2 = w2 * 0.018;
    for (const lane of [-1 / 3, 1 / 3]) poly(x1 + w1 * lane - lw1, y1, x1 + w1 * lane + lw1, y1, x2 + w2 * lane + lw2, y2, x2 + w2 * lane - lw2, y2, c.lane);
  }
}

// roadside sprites, drawn as little vector scenes scaled by projection
function drawSprite(kind, x, y, screenW) {
  const s = screenW * (kind === 'palm' ? 0.42 : 0.3); // sprite unit, sized off the road width here
  if (s < 2) return;
  ctx.save(); ctx.translate(x, y);
  if (kind === 'lantern') {
    ctx.fillStyle = '#3a2b4f'; ctx.fillRect(-s * 0.05, -s * 1.5, s * 0.1, s * 1.5);
    const glow = ctx.createRadialGradient(0, -s * 1.62, 1, 0, -s * 1.62, s * 0.55);
    glow.addColorStop(0, 'rgba(255,214,120,.9)'); glow.addColorStop(1, 'rgba(255,150,80,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, -s * 1.62, s * 0.55, 0, 7); ctx.fill();
    rr(-s * 0.17, -s * 1.86, s * 0.34, s * 0.46, s * 0.12, '#ffb56b');
    ctx.strokeStyle = '#c65d3b'; ctx.lineWidth = Math.max(1, s * 0.03);
    for (const f of [-0.1, 0, 0.1]) { ctx.beginPath(); ctx.moveTo(s * f, -s * 1.86); ctx.lineTo(s * f, -s * 1.4); ctx.stroke(); }
    ctx.fillStyle = '#c65d3b'; ctx.fillRect(-s * 0.2, -s * 1.92, s * 0.4, s * 0.07);
  } else if (kind === 'palm') {
    ctx.strokeStyle = '#5b3a29'; ctx.lineWidth = Math.max(1.5, s * 0.14); ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(s * 0.18, -s * 1.1, s * 0.42, -s * 1.9); ctx.stroke();
    ctx.strokeStyle = '#1f9d74'; ctx.lineWidth = Math.max(1.5, s * 0.1);
    for (let i = 0; i < 6; i++) { const a = -0.3 - i * 0.5; ctx.beginPath(); ctx.moveTo(s * 0.42, -s * 1.9); ctx.quadraticCurveTo(s * 0.42 + Math.cos(a) * s * 0.8, -s * 1.9 + Math.sin(a) * s * 0.55, s * 0.42 + Math.cos(a) * s * 1.25, -s * 1.55 + Math.sin(a) * s * 0.4); ctx.stroke(); }
    ctx.fillStyle = '#8a5a33'; ctx.beginPath(); ctx.arc(s * 0.34, -s * 1.78, s * 0.13, 0, 7); ctx.arc(s * 0.52, -s * 1.8, s * 0.11, 0, 7); ctx.fill();
  } else if (kind === 'rock') {
    ctx.fillStyle = '#6d6390'; ctx.beginPath(); ctx.moveTo(-s * 0.7, 0); ctx.lineTo(-s * 0.35, -s * 0.62); ctx.lineTo(s * 0.15, -s * 0.85); ctx.lineTo(s * 0.68, -s * 0.3); ctx.lineTo(s * 0.75, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8d82b5'; ctx.beginPath(); ctx.moveTo(-s * 0.35, -s * 0.62); ctx.lineTo(s * 0.15, -s * 0.85); ctx.lineTo(s * 0.3, -s * 0.35); ctx.lineTo(-s * 0.1, -s * 0.3); ctx.closePath(); ctx.fill();
  } else if (kind === 'banner') {
    ctx.fillStyle = '#3a2b4f'; ctx.fillRect(-s * 0.05, -s * 2.1, s * 0.1, s * 2.1);
    ctx.fillStyle = '#ff6b6b'; ctx.beginPath(); ctx.moveTo(0, -s * 2.1); ctx.lineTo(s * 1.15, -s * 1.88); ctx.lineTo(0, -s * 1.62); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffe9c9'; ctx.beginPath(); ctx.arc(s * 0.3, -s * 1.86, s * 0.11, 0, 7); ctx.fill();
  }
  ctx.restore();
}
function drawItemBox(x, y, screenW, bob, kind) {
  const s = screenW * 0.2;
  if (s < 3) return;
  const yy = y - s * (0.75 + Math.sin(state.t * 3.2 + bob) * 0.1);
  ctx.save(); ctx.translate(x, yy);
  if (kind === 'coin') {
    ctx.fillStyle = '#ffd166'; ctx.beginPath(); ctx.ellipse(0, 0, s * 0.3 * Math.abs(Math.cos(state.t * 3 + bob)) + s * 0.05, s * 0.34, 0, 0, 7); ctx.fill();
    ctx.fillStyle = '#f4a259'; ctx.beginPath(); ctx.arc(0, 0, s * 0.13, 0, 7); ctx.fill();
  } else { // floating item lantern: glowing rounded cube with a ? star
    const glow = ctx.createRadialGradient(0, 0, 1, 0, 0, s * 0.85);
    glow.addColorStop(0, 'rgba(255,230,150,.85)'); glow.addColorStop(1, 'rgba(255,170,80,0)');
    ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, s * 0.85, 0, 7); ctx.fill();
    ctx.rotate(Math.sin(state.t * 2 + bob) * 0.14);
    rr(-s * 0.36, -s * 0.36, s * 0.72, s * 0.72, s * 0.16, 'rgba(255,183,107,.92)');
    ctx.strokeStyle = '#fff3d6'; ctx.lineWidth = Math.max(1.5, s * 0.06); ctx.beginPath(); ctx.roundRect(-s * 0.36, -s * 0.36, s * 0.72, s * 0.72, s * 0.16); ctx.stroke();
    text('?', 0, s * 0.02, Math.max(10, s * 0.52), '#7b2d8b');
  }
  ctx.restore();
}
// a kart from behind: wheels, body, seat, helmet, scarf, exhausts
function drawKart(x, y, w, body, suit, opts = {}) { // w = kart half-width in px at this depth
  if (w < 3) return;
  const h = w * 0.92, tilt = (opts.tilt || 0) * 0.16, bounce = Math.sin(state.t * 26 + (opts.phase || 0)) * w * 0.012 * (opts.speedPct || 0);
  ctx.save(); ctx.translate(x, y + bounce); ctx.rotate(tilt + (opts.spin ? Math.sin(state.t * 18) * 0.5 : 0));
  ctx.fillStyle = 'rgba(15,5,35,.4)'; ctx.beginPath(); ctx.ellipse(0, h * 0.06, w * 1.08, h * 0.16, 0, 0, 7); ctx.fill();
  if (opts.boost) for (const ex of [-0.42, 0.42]) {
    const fl = h * (0.55 + Math.sin(state.t * 40 + ex * 9) * 0.18);
    const fg = ctx.createLinearGradient(0, 0, 0, fl); fg.addColorStop(0, '#fff3b0'); fg.addColorStop(0.4, '#ff9e4f'); fg.addColorStop(1, 'rgba(255,80,80,0)');
    ctx.fillStyle = fg; ctx.beginPath(); ctx.moveTo(w * ex - w * 0.13, -h * 0.08); ctx.lineTo(w * ex + w * 0.13, -h * 0.08); ctx.lineTo(w * ex, fl); ctx.closePath(); ctx.fill();
  }
  for (const side of [-1, 1]) { // rear wheels
    rr(side * w - w * 0.2, -h * 0.46, w * 0.4, h * 0.46, w * 0.1, '#1d1b2e');
    ctx.fillStyle = '#3d3a55'; ctx.beginPath(); ctx.arc(side * w, -h * 0.23, w * 0.12, 0, 7); ctx.fill();
    ctx.fillStyle = '#cfd2e8'; ctx.beginPath(); ctx.arc(side * w, -h * 0.23, w * 0.05, 0, 7); ctx.fill();
  }
  rr(-w * 0.82, -h * 0.56, w * 1.64, h * 0.44, w * 0.18, body);                 // body shell
  rr(-w * 0.82, -h * 0.56, w * 1.64, h * 0.14, w * 0.07, 'rgba(255,255,255,.35)');
  rr(-w * 0.62, -h * 0.86, w * 1.24, h * 0.13, w * 0.05, body);                 // rear spoiler
  ctx.fillStyle = '#2b2d42'; ctx.fillRect(-w * 0.5, -h * 0.74, w * 0.09, h * 0.2); ctx.fillRect(w * 0.41, -h * 0.74, w * 0.09, h * 0.2);
  rr(-w * 0.3, -h * 0.34, w * 0.6, h * 0.2, w * 0.06, '#22223a');              // rear plate
  text(opts.num || '', 0, -h * 0.24, Math.max(8, w * 0.24), '#ffe9c9');
  for (const ex of [-0.42, 0.42]) { ctx.fillStyle = '#8d99ae'; ctx.beginPath(); ctx.arc(w * ex, -h * 0.1, w * 0.11, 0, 7); ctx.fill(); ctx.fillStyle = '#2b2d42'; ctx.beginPath(); ctx.arc(w * ex, -h * 0.1, w * 0.065, 0, 7); ctx.fill(); }
  rr(-w * 0.34, -h * 0.98, w * 0.68, h * 0.46, w * 0.14, '#2b2d42');           // seat back
  rr(-w * 0.25, -h * 0.92, w * 0.5, h * 0.36, w * 0.1, suit);                 // driver suit
  // scarf streaming
  ctx.strokeStyle = '#ffe66d'; ctx.lineWidth = Math.max(1.5, w * 0.055); ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(w * 0.12, -h * 1.06);
  ctx.quadraticCurveTo(w * (0.42 + Math.sin(state.t * 9 + (opts.phase || 0)) * 0.1), -h * 1.0, w * 0.62, -h * (0.86 + Math.cos(state.t * 11) * 0.05)); ctx.stroke();
  // helmet
  ctx.fillStyle = suit; ctx.beginPath(); ctx.arc(0, -h * 1.12, w * 0.26, 0, 7); ctx.fill();
  ctx.fillStyle = body; ctx.beginPath(); ctx.arc(0, -h * 1.12, w * 0.26, Math.PI * 1.05, Math.PI * 1.95); ctx.lineTo(0, -h * 1.12); ctx.fill();
  rr(-w * 0.055, -h * 1.38, w * 0.11, h * 0.24, w * 0.04, '#ffe9c9');             // helmet stripe
  if (opts.shield) { ctx.strokeStyle = 'rgba(160,230,255,.85)'; ctx.lineWidth = Math.max(2, w * 0.05); ctx.beginPath(); ctx.arc(0, -h * 0.72, w * 1.28, 0, 7); ctx.stroke(); ctx.fillStyle = 'rgba(160,230,255,.13)'; ctx.fill(); }
  if (opts.star) { ctx.fillStyle = 'rgba(255,230,120,.35)'; ctx.beginPath(); ctx.arc(0, -h * 0.72, w * 1.34 + Math.sin(state.t * 8) * w * 0.06, 0, 7); ctx.fill(); }
  ctx.restore();
  if (opts.name && w > 26) text(opts.name, x, y - h * 1.62, clamp(w * 0.3, 11, 19), '#fff');
}

function render() {
  ctx.save();
  if (state.shake > 0) ctx.translate((rnd() - .5) * 14 * state.shake, (rnd() - .5) * 10 * state.shake);
  drawBackground();
  const base = findSegment(player.z), basePct = (player.z % SEG) / SEG;
  const playerY = lerp(base.p1.world.y, base.p2.world.y, basePct);
  const maxY = H;
  let x = 0, dx = -(base.curve * basePct);
  // assign rivals + peels to segments for this frame
  for (const s of segments) s.karts.length = 0;
  for (const k of karts) findSegment(k.z).karts.push(k);
  const camZ = player.z - CAM_DEPTH * CAM_H; // camera sits behind the player kart
  for (let n = 0; n < DRAW; n++) {
    const seg = segments[(base.index + n) % segments.length];
    seg.looped = seg.index < base.index;
    seg.fog = Math.exp(-(n / DRAW) * FOG_D * 0.55);
    seg.clip = maxY;
    const camWorldZ = camZ - (seg.looped ? trackLength : 0);
    project(seg.p1, player.x * ROAD_W - x, playerY + CAM_H, camWorldZ);
    project(seg.p2, player.x * ROAD_W - x - dx, playerY + CAM_H, camWorldZ);
    x += dx; dx += seg.curve;
    seg.p1.world.x = 0; seg.p2.world.x = 0;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY) { seg.hidden = true; continue; }
    seg.hidden = false;
    drawSegment(seg.p1.screen.x, seg.p1.screen.y, seg.p1.screen.w, seg.p2.screen.x, seg.p2.screen.y, seg.p2.screen.w, seg.color);
    if (seg.fog < 0.92) { ctx.fillStyle = 'rgba(240,150,150,' + (1 - seg.fog) * 0.45 + ')'; ctx.fillRect(0, seg.p2.screen.y, W, seg.p1.screen.y - seg.p2.screen.y); }
  }
  // sprites, items, rival karts back-to-front
  for (let n = DRAW - 1; n > 0; n--) {
    const seg = segments[(base.index + n) % segments.length];
    if (seg.hidden) continue;
    for (const sp of seg.sprites) {
      const scale = seg.p1.screen.scale;
      const sx = seg.p1.screen.x + scale * sp.offset * ROAD_W * W / 2;
      drawSprite(sp.kind, sx, seg.p1.screen.y, seg.p1.screen.w);
    }
    for (const it of seg.items) {
      if (it.taken) continue;
      const scale = seg.p1.screen.scale;
      const sx = seg.p1.screen.x + scale * it.offset * ROAD_W * W / 2;
      if (it.kind === 'pad') { // glowing boost chevrons painted on the road
        const w = seg.p1.screen.w * 0.42, y = seg.p1.screen.y, hh = Math.max(3, seg.p1.screen.w * 0.07);
        ctx.fillStyle = 'rgba(80,230,255,.8)';
        for (let c = 0; c < 2; c++) poly(sx - w, y - c * hh * 1.5, sx, y - hh - c * hh * 1.5, sx + w, y - c * hh * 1.5, sx, y + hh * 0.4 - c * hh * 1.5, 'rgba(80,230,255,.75)');
      } else drawItemBox(sx, seg.p1.screen.y, seg.p1.screen.w, it.bob, it.kind);
    }
    for (const p of peels) if (findSegment(p.z) === seg) {
      const scale = seg.p1.screen.scale, sx = seg.p1.screen.x + scale * p.offset * ROAD_W * W / 2, s = seg.p1.screen.w * 0.5;
      if (s > 3) { ctx.fillStyle = '#f7b731'; ctx.beginPath(); ctx.ellipse(sx, seg.p1.screen.y - s * 0.1, s * 0.32, s * 0.16, 0, 0, 7); ctx.fill(); ctx.fillStyle = '#7bc950'; ctx.fillRect(sx - s * 0.04, seg.p1.screen.y - s * 0.42, s * 0.08, s * 0.22); }
    }
    for (const k of seg.karts) {
      const scale = seg.p1.screen.scale;
      const sx = seg.p1.screen.x + scale * k.offset * ROAD_W * W / 2;
      drawKart(sx, seg.p1.screen.y, seg.p1.screen.w * 0.24, k.body, k.suit, { name: k.name, num: String(k.hue + 2), spin: k.spin > 0, phase: k.hue * 2, speedPct: k.speed / MAX_SPEED });
    }
  }
  // player kart, big at the bottom
  const speedPct = player.speed / MAX_SPEED;
  const px = W / 2 + player.steerVis * 26, py = H - 58 + Math.sin(state.t * 30) * 2 * speedPct;
  if (player.drift !== 0) { // drift sparks
    ctx.fillStyle = player.driftCharge > 0.9 ? '#6ee7ff' : player.driftCharge > 0.45 ? '#ffd166' : '#fff';
    for (let i = 0; i < 8; i++) ctx.fillRect(px - player.drift * 95 + (rnd() - .5) * 50, py - 6 - rnd() * 22, 4, 4);
  }
  drawKart(px, py, 148, '#ff7847', '#2ec4b6', {
    num: '1', tilt: player.steerVis + player.drift * 0.7, spin: player.spin > 0,
    boost: player.boost > 0 || player.star > 0, shield: player.shield > 0, star: player.star > 0, speedPct
  });
  for (const p of particles) { ctx.globalAlpha = clamp(p.life, 0, 1); ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fill(); }
  ctx.globalAlpha = 1;
  if (player.boost > 0 || player.star > 0) { // speed lines
    ctx.strokeStyle = 'rgba(255,255,255,.35)'; ctx.lineWidth = 3;
    for (let i = 0; i < 10; i++) { const y = (i * 149 + Math.floor(state.t * 900)) % H, side = i % 2 ? 0 : W; ctx.beginPath(); ctx.moveTo(side, y); ctx.lineTo(side + (i % 2 ? 130 : -130), y + 26); ctx.stroke(); }
  }
  ctx.restore();
  drawHUD();
  if (state.mode === 'title') drawTitle();
  if (state.mode === 'count') drawCount();
  if (state.mode === 'finish') drawFinish();
  if (state.paused) { ctx.fillStyle = 'rgba(16,6,38,.55)'; ctx.fillRect(0, 0, W, H); text('PAUSED — P to resume', W / 2, H / 2, 44, '#ffe9c9'); }
}
function drawHUD() {
  if (state.mode === 'title') return;
  // position + lap, top left
  rr(22, 18, 196, 104, 16, 'rgba(24,10,48,.62)');
  text(state.pos + ordinal(state.pos), 74, 62, 52, state.pos === 1 ? '#ffd166' : '#fff');
  text('of 8', 138, 72, 20, '#cfd2e8', 'left');
  text('LAP ' + Math.min(3, player.lap) + '/3', 120, 104, 21, '#ffe9c9');
  // times, top centre
  rr(492, 18, 296, 74, 16, 'rgba(24,10,48,.55)');
  text(fmt(state.raceT), 640, 44, 30, '#fff');
  text('best ' + fmt(player.bestLap) + (player.lastLap ? '   last ' + fmt(player.lastLap) : ''), 640, 74, 16, '#cfd2e8');
  // item slot, top right
  rr(1086, 18, 172, 104, 16, 'rgba(24,10,48,.62)');
  if (player.item) {
    const shown = player.roulette > 0 ? ITEMS[Math.floor(state.t * 14) % ITEMS.length] : player.item;
    text(shown.icon, 1172, 58, 46);
    text(player.roulette > 0 ? '…' : shown.label, 1172, 102, 15, '#ffe9c9');
  } else { text('?', 1172, 58, 40, 'rgba(255,255,255,.35)'); text('grab a lantern', 1172, 102, 14, '#cfd2e8'); }
  // speed + coins, bottom right
  const kmh = Math.round(player.speed / MAX_SPEED * 168);
  text(kmh + '', 1196, 646, 52, '#fff', 'right'); text('km/h', 1252, 660, 17, '#cfd2e8', 'right');
  text('☀ ' + player.coins + '/10', 1252, 600, 20, '#ffd166', 'right');
  if (player.driftCharge > 0.1) { rr(500, 668, 280, 16, 8, 'rgba(24,10,48,.6)'); rr(504, 672, 272 * clamp(player.driftCharge / 1.6, 0, 1), 8, 4, player.driftCharge > 0.45 ? '#6ee7ff' : '#ffd166'); text('DRIFT', 640, 650, 15, '#ffe9c9'); }
  // race progress rail, left edge: every kart as a dot over 3 laps
  rr(30, 210, 16, 330, 8, 'rgba(24,10,48,.55)');
  const dot = (total, color, big) => { const y = 532 - clamp(total / (trackLength * 3), 0, 1) * 314; ctx.fillStyle = color; ctx.beginPath(); ctx.arc(38, y, big ? 9 : 6, 0, 7); ctx.fill(); ctx.strokeStyle = '#fff'; ctx.lineWidth = big ? 3 : 1.5; ctx.stroke(); };
  for (const k of karts) dot(k.total, k.body, false);
  dot(player.total, '#ff7847', true);
  text('🏁', 38, 192, 20);
  if (state.msgT > 0 && state.msg) { rr(390, 128, 500, 52, 26, 'rgba(24,10,48,.68)'); text(state.msg, 640, 155, 25, '#ffe9c9'); }
  text('↑ drive · ←→ steer · Shift drift · Space item · P pause · M sound', 26, 702, 14, 'rgba(255,255,255,.8)', 'left');
}
const ordinal = n => n === 1 ? 'st' : n === 2 ? 'nd' : n === 3 ? 'rd' : 'th';

function drawTitle() {
  ctx.fillStyle = 'rgba(18,6,42,.34)'; ctx.fillRect(0, 0, W, H);
  text('SENJA', 640, 128, 96, '#ffd166');
  text('GRAND PRIX', 640, 214, 74, '#fff');
  text('Kart racing around the crater lake at dusk — 3 laps, 8 karts, one sunset.', 640, 272, 22, '#ffe9c9');
  rr(340, 312, 600, 168, 20, 'rgba(24,10,48,.72)');
  const lines = [
    '↑ / W  drive        ↓ / S  brake        ← →  steer',
    'Shift + steer  drift — release for a boost',
    'Drive through a glowing lantern to win an item, Space to use it',
    'Chili Boost · Bubble Shield · Papaya Peel · Star Lantern',
    'Sun coins raise your top speed. First across the line wins.'
  ];
  lines.forEach((l, i) => text(l, 640, 344 + i * 30, 19, i === 0 ? '#fff' : '#e6ddff'));
  const pulse = 1 + Math.sin(state.t * 4) * 0.03;
  ctx.save(); ctx.translate(640, 552); ctx.scale(pulse, pulse); rr(-190, -34, 380, 68, 34, '#ff6b6b'); text('PRESS ENTER TO RACE', 0, 2, 27, '#fff'); ctx.restore();
  text('Rivals: ' + RIVALS.map(r => r.name).join(' · ') + ' — and you, kart No. 1', 640, 626, 18, '#cfd2e8');
}
function drawCount() {
  const c = Math.ceil(state.count);
  ctx.fillStyle = 'rgba(18,6,42,.25)'; ctx.fillRect(0, 0, W, H);
  // starting lights
  for (let i = 0; i < 3; i++) { ctx.fillStyle = c <= 3 - i ? '#ff4757' : 'rgba(255,255,255,.25)'; ctx.beginPath(); ctx.arc(580 + i * 60, 150, 24, 0, 7); ctx.fill(); ctx.strokeStyle = '#22223a'; ctx.lineWidth = 5; ctx.stroke(); }
  if (c > 0) text(String(c), 640, 330, 170, '#ffd166');
  text('On the grid — hold ↑ and go on green!', 640, 470, 26, '#fff');
}
function drawFinish() {
  ctx.fillStyle = 'rgba(18,6,42,.58)'; ctx.fillRect(0, 0, W, H);
  const place = state.pos;
  text(place === 1 ? '🏆 YOU WIN THE SENJA GRAND PRIX!' : 'FINISH — ' + place + ordinal(place) + ' place', 640, 108, 46, place === 1 ? '#ffd166' : '#fff');
  text('Your time ' + fmt(player.finishTime) + ' · best lap ' + fmt(player.bestLap) + ' · sun coins ' + player.coins + '/10', 640, 158, 22, '#ffe9c9');
  const rows = [{ name: 'You', body: '#ff7847', total: player.total, time: player.finishTime, me: true },
    ...karts.map(k => ({ name: k.name, body: k.body, total: k.total, time: k.finished ? k.finishTime : 0 }))]
    .sort((a, b) => (b.time && a.time ? a.time - b.time : b.total - a.total));
  rr(400, 196, 480, 8 * 46 + 26, 20, 'rgba(24,10,48,.85)');
  rows.forEach((r, i) => {
    const y = 232 + i * 46;
    if (r.me) rr(420, y - 20, 440, 40, 12, 'rgba(255,120,71,.35)');
    text((i + 1) + ordinal(i + 1), 462, y, 22, i === 0 ? '#ffd166' : '#fff');
    ctx.fillStyle = r.body; ctx.beginPath(); ctx.arc(528, y, 13, 0, 7); ctx.fill();
    text(r.name, 560, y, 23, '#fff', 'left');
    text(r.time ? fmt(r.time) : 'lap ' + Math.min(3, 1 + Math.floor(r.total / trackLength)), 848, y, 20, '#cfd2e8', 'right');
  });
  text('Press Enter to race again', 640, 640, 26, '#ffd166');
}
// ---------- screenshot scenes (deterministic, real game state) ----------
function setupShot(name) {
  resetRace();
  if (name === 'grid') { state.mode = 'title'; state.t = 1.2; }
  if (name === 'race') {
    state.mode = 'race'; state.raceT = 74.4; player.z = SEG * 118; player.total = trackLength + SEG * 118; player.lap = 2;
    player.x = -0.18; player.speed = MAX_SPEED * 0.86; player.item = ITEMS[0]; player.coins = 6; player.bestLap = 58.2; player.lapStart = 16;
    karts.forEach((k, i) => { k.total = player.total + SEG * [30, 23, 16, 9, -18, -28, -38][i]; k.z = wrapZ(k.total); k.offset = [-0.5, 0.35, -0.05, 0.28, -0.65, 0.15, 0.5][i]; k.speed = MAX_SPEED * 0.85; });
    state.pos = positionOf(); say('Lap 2 — item lanterns ahead!');
  }
  if (name === 'drift') {
    state.mode = 'race'; state.raceT = 132.8; player.z = SEG * 402; player.total = trackLength * 2 + SEG * 402; player.lap = 3;
    player.x = 0.3; player.speed = MAX_SPEED * 1.05; player.boost = 1.2; player.drift = 1; player.driftCharge = 1.25;
    player.steerVis = 0.8; player.item = ITEMS[3]; player.coins = 9; player.bestLap = 56.7; player.lapStart = 76;
    karts.forEach((k, i) => { k.total = player.total + SEG * [32, 24, 16, 9, -20, -30, -40][i]; k.z = wrapZ(k.total); k.offset = [0.45, -0.4, 0.05, -0.25, 0.65, -0.2, 0.3][i]; k.speed = MAX_SPEED * 0.9; });
    state.pos = positionOf(); say('Final lap — drift boost ready!');
  }
  if (name === 'finish') {
    state.mode = 'race'; state.raceT = 171.3; player.total = trackLength * 3; player.z = 0; player.lap = 3; player.coins = 8; player.bestLap = 55.9;
    karts.forEach((k, i) => { k.total = trackLength * 3 - SEG * (30 + i * 55); k.z = wrapZ(k.total); k.finished = i < 2; k.finishTime = 174 + i * 3.4; });
    finishRace();
  }
}
// ---------- main loop ----------
resetRace();
if (shot) setupShot(shot);
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!shot) update(dt); else { state.t += dt * 0.25; }
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
