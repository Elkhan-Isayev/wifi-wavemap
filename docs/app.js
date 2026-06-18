'use strict';
/* WiFi WaveMap — physics-based 2.4/5 GHz indoor propagation visualizer.
 *
 * Model (honest, well-known):
 *   RSSI(p) = Ptx − [FSPL(1m) + 10·n·log10(d)] − Σ wall_attenuation(ray AP→p)
 *   FSPL(1m,f) = 20·log10(f_MHz) − 27.55      (dB)
 * Walls are line segments; a ray from the AP to each map point accumulates
 * the dB loss of every wall it crosses → that is what produces the shadows
 * behind obstacles. The only REAL input is the live RSSI from /api/wifi,
 * used to calibrate Ptx at the "You" marker.
 */

const cv = document.getElementById('map');
const ctx = cv.getContext('2d');

// Material attenuation at 2.4 GHz (dB). 5 GHz scaled by FREQ_FACTOR.
const MATERIALS = {
  drywall:  { name: 'Drywall',           dB: 3,  color: '#c9b18a' },
  wood:     { name: 'Wood / door',       dB: 4,  color: '#8a5a2b' },
  glass:    { name: 'Glass',             dB: 6,  color: '#7fd4e6' },
  brick:    { name: 'Brick',             dB: 10, color: '#b5532f' },
  concrete: { name: 'Concrete',          dB: 15, color: '#8a8f98' },
  rebar:    { name: 'Reinforced concr.', dB: 25, color: '#565c66' },
  metal:    { name: 'Metal',             dB: 30, color: '#cfd6dd' },
};

const state = {
  ap: { x: 200, y: 320 },
  you: { x: 760, y: 360 },
  walls: [],
  ptx: 20,           // dBm
  freqMHz: 5220,
  nexp: 2.4,
  pxPerM: 28,
  tool: 'ap',
  material: 'concrete',
  mode: 'heatmap',
  measuredRSSI: null,
  demo: false,
};
let pollTimer = null;

// ---------- propagation core ----------
const GW = 240, GH = 160;                 // coarse compute grid
const grid = new Float32Array(GW * GH);   // RSSI dBm per cell
const distM = new Float32Array(GW * GH);  // distance (m) per cell
const RSSI_MAX = -30, RSSI_MIN = -95;

function fspl1m(freqMHz) { return 20 * Math.log10(freqMHz) - 27.55; }
function freqFactor() { return state.freqMHz > 3000 ? 1.6 : 1.0; }

// segment intersection: does AP→P cross wall (a→b)?
function crosses(ax, ay, px, py, x1, y1, x2, y2) {
  const d1x = px - ax, d1y = py - ay, d2x = x2 - x1, d2y = y2 - y1;
  const den = d1x * d2y - d1y * d2x;
  if (Math.abs(den) < 1e-9) return false;
  const t = ((x1 - ax) * d2y - (y1 - ay) * d2x) / den;
  const u = ((x1 - ax) * d1y - (y1 - ay) * d1x) / den;
  return t > 0.001 && t < 0.999 && u >= 0 && u <= 1;
}

function wallLossTo(px, py) {
  let loss = 0;
  const f = freqFactor();
  for (const w of state.walls) {
    if (crosses(state.ap.x, state.ap.y, px, py, w.x1, w.y1, w.x2, w.y2)) {
      loss += MATERIALS[w.material].dB * f;
    }
  }
  return loss;
}

// modeled RSSI at a map point (used to fabricate a demo "measurement"
// when no live router backend is available, e.g. on GitHub Pages)
function modelRSSIat(px, py) {
  let d = Math.hypot(px - state.ap.x, py - state.ap.y) / state.pxPerM;
  if (d < 0.5) d = 0.5;
  return state.ptx - (fspl1m(state.freqMHz) + 10 * state.nexp * Math.log10(d)) - wallLossTo(px, py);
}

function recompute() {
  const fs1 = fspl1m(state.freqMHz);
  for (let gy = 0; gy < GH; gy++) {
    for (let gx = 0; gx < GW; gx++) {
      const i = gy * GW + gx;
      const px = (gx + 0.5) * cv.width / GW;
      const py = (gy + 0.5) * cv.height / GH;
      let d = Math.hypot(px - state.ap.x, py - state.ap.y) / state.pxPerM;
      if (d < 0.5) d = 0.5;
      distM[i] = d;
      const pl = fs1 + 10 * state.nexp * Math.log10(d);
      grid[i] = state.ptx - pl - wallLossTo(px, py);
    }
  }
  updateCase();
  updateTxSummary();
}

let lastCase = null;
// Real case: compare EMITTED power (Tx) with the RECEIVED power (real RSSI) and
// derive how much obstruction sits between the router and You, vs the walls
// actually drawn on the map.
function updateCase() {
  const el = document.getElementById('caseInfo');
  if (!el) return;
  if (state.measuredRSSI == null || !state.you) {
    lastCase = null;
    el.classList.add('muted');
    el.innerHTML = 'Read the router, then place 📍 You to compare emitted vs received power.';
    return;
  }
  const emitted = state.ptx;                 // dBm (assumed/настраиваемая)
  const recv = state.measuredRSSI;           // dBm (real)
  const d = Math.max(0.5, Math.hypot(state.you.x - state.ap.x, state.you.y - state.ap.y) / state.pxPerM);
  const fs = fspl1m(state.freqMHz) + 10 * state.nexp * Math.log10(d);
  const totalLoss = emitted - recv;
  const obstruction = Math.max(0, totalLoss - fs);
  const perWall = 10 * freqFactor();
  const walls = Math.round(obstruction / perWall);
  const drawn = wallLossTo(state.you.x, state.you.y);
  lastCase = { obstruction, walls, totalLoss, fs, drawn, d };

  const diff = obstruction - drawn;
  let verdict;
  if (Math.abs(diff) < 4) verdict = '✓ drawn walls match the signal';
  else if (diff > 0) verdict = `signal sees ≈${Math.max(1, Math.round(diff / perWall))} more wall(s) than drawn`;
  else verdict = 'drawn walls block more than measured';

  el.classList.remove('muted');
  el.innerHTML =
    `<b>Emitted (Tx):</b> ${emitted} dBm <i>(assumed)</i>\n` +
    `<b>Received:</b> ${recv} dBm <i>(${state.demo ? 'demo / approx' : 'real'})</i>\n` +
    `<b>Total loss:</b> ${totalLoss.toFixed(0)} dB over ${d.toFixed(1)} m\n` +
    `<b>Free-space part:</b> ${fs.toFixed(0)} dB\n` +
    `<b>Obstruction:</b> ${obstruction.toFixed(0)} dB ≈ <b>${walls}</b> wall(s)\n` +
    `<b>Drawn walls between:</b> ${drawn.toFixed(0)} dB\n` +
    `<i>${verdict}</i>`;
}

// Collapsed Transmitter summary — defaults to the computer's current router.
function updateTxSummary() {
  const el = document.getElementById('txSummary');
  if (!el) return;
  const band = state.freqMHz > 3000 ? '5 GHz' : '2.4 GHz';
  const src = state.routerTag ? `From router (${state.routerTag})` : 'Manual settings';
  el.innerHTML = `<b>${band}</b> · ${state.freqMHz} MHz · Tx ${state.ptx} dBm · n ${state.nexp.toFixed(1)}\n` +
    `<i>${src} — click to customize</i>`;
}

// turbo-ish green→red→black colormap for an RSSI value
function rssiColor(rssi) {
  let t = (rssi - RSSI_MIN) / (RSSI_MAX - RSSI_MIN);  // 0 weak .. 1 strong
  t = Math.max(0, Math.min(1, t));
  const stops = [
    [0.00, 26, 12, 12], [0.18, 0x8b, 0x18, 0x18], [0.38, 0xd7, 0x30, 0x27],
    [0.55, 0xfd, 0xae, 0x61], [0.72, 0xfe, 0xe0, 0x8b],
    [0.87, 0xa6, 0xd9, 0x6a], [1.00, 0x1a, 0x98, 0x50],
  ];
  for (let k = 1; k < stops.length; k++) {
    if (t <= stops[k][0]) {
      const a = stops[k - 1], b = stops[k];
      const f = (t - a[0]) / (b[0] - a[0]);
      return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, a[3] + (b[3] - a[3]) * f];
    }
  }
  return [26, 152, 80];
}

// ---------- rendering ----------
const buf = document.createElement('canvas');
buf.width = GW; buf.height = GH;
const bctx = buf.getContext('2d');
const img = bctx.createImageData(GW, GH);

function paintField(phase) {
  const data = img.data;
  const waves = state.mode === 'waves';
  for (let i = 0; i < GW * GH; i++) {
    let rssi = grid[i];
    const [r, g, b] = rssiColor(rssi);
    let m = 1;
    if (waves) {
      // moving wavefronts: brightness ripples outward, scaled by coverage
      const strength = Math.max(0, Math.min(1, (rssi - RSSI_MIN) / (RSSI_MAX - RSSI_MIN)));
      const ripple = 0.5 + 0.5 * Math.sin(distM[i] * 3.6 - phase);
      m = 0.25 + 0.75 * ripple * strength;
    }
    const j = i * 4;
    data[j] = r * m; data[j + 1] = g * m; data[j + 2] = b * m; data[j + 3] = 255;
  }
  bctx.putImageData(img, 0, 0);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(buf, 0, 0, cv.width, cv.height);
}

function drawGrid() {
  ctx.strokeStyle = 'rgba(255,255,255,0.05)';
  ctx.lineWidth = 1;
  const step = state.pxPerM;
  for (let x = 0; x < cv.width; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, cv.height); ctx.stroke(); }
  for (let y = 0; y < cv.height; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(cv.width, y); ctx.stroke(); }
}

function drawWalls() {
  ctx.lineCap = 'round';
  for (const w of state.walls) {
    ctx.strokeStyle = MATERIALS[w.material].color;
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(w.x1, w.y1); ctx.lineTo(w.x2, w.y2); ctx.stroke();
  }
}

function drawIcon(p, label, color) {
  ctx.beginPath(); ctx.arc(p.x, p.y, 11, 0, 7); ctx.fillStyle = color; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.fillStyle = '#fff'; ctx.font = 'bold 12px sans-serif';
  ctx.textAlign = 'center'; ctx.fillText(label, p.x, p.y + 4);
}

// dashed Router→You link annotated with the measured obstruction
function drawCaseLink() {
  if (state.measuredRSSI == null || !state.you) return;
  const a = state.ap, b = state.you;
  ctx.save();
  ctx.setLineDash([8, 6]); ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.restore();
  const c = lastCase;
  if (!c) return;
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const txt = `${c.obstruction.toFixed(0)} dB · ≈${c.walls} wall(s)`;
  ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center';
  const w = ctx.measureText(txt).width + 16;
  ctx.fillStyle = 'rgba(13,17,23,0.9)';
  ctx.fillRect(mx - w / 2, my - 26, w, 22);
  ctx.fillStyle = '#ffd36b'; ctx.fillText(txt, mx, my - 11);
}

// value tooltip following the cursor
function drawHoverTip() {
  if (!hover.inside) return;
  const txt = `${hover.rssi.toFixed(1)} dBm`;
  const sub = `${hover.dist.toFixed(1)} m`;
  ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'left';
  const w = Math.max(ctx.measureText(txt).width, 60) + 18;
  let x = hover.x + 14, y = hover.y - 38;
  if (x + w > cv.width) x = hover.x - w - 14;
  if (y < 0) y = hover.y + 14;
  ctx.fillStyle = 'rgba(13,17,23,0.92)'; ctx.strokeStyle = '#2f81f7'; ctx.lineWidth = 1.5;
  ctx.fillRect(x, y, w, 38); ctx.strokeRect(x, y, w, 38);
  const [r, g, b] = rssiColor(hover.rssi);
  ctx.fillStyle = `rgb(${r|0},${g|0},${b|0})`; ctx.fillText(txt, x + 9, y + 17);
  ctx.fillStyle = '#8b949e'; ctx.font = '11px sans-serif'; ctx.fillText(sub + ' from router', x + 9, y + 31);
  // pointer dot
  ctx.beginPath(); ctx.arc(hover.x, hover.y, 3, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
}

let phase = 0;
function frame() {
  paintField(phase);
  drawGrid();
  drawWalls();
  drawCaseLink();
  drawIcon(state.ap, '📶', '#2f81f7');
  if (state.you) drawIcon(state.you, 'You', '#3fb950');
  drawHoverTip();
  if (state.mode === 'waves') phase += 0.12;
  requestAnimationFrame(frame);
}

// ---------- interaction ----------
function evtPos(e) {
  const r = cv.getBoundingClientRect();
  return { x: (e.clientX - r.left) * cv.width / r.width, y: (e.clientY - r.top) * cv.height / r.height };
}
let dragStart = null;
let hover = { inside: false, x: 0, y: 0, rssi: 0, dist: 0 };

cv.addEventListener('mousedown', (e) => {
  const p = evtPos(e);
  if (state.tool === 'ap') { state.ap = p; recompute(); }
  else if (state.tool === 'you') { state.you = p; updateCase(); }
  else if (state.tool === 'wall') { dragStart = p; }
  else if (state.tool === 'erase') {
    let best = -1, bd = 12;
    state.walls.forEach((w, i) => {
      const d = distToSeg(p, w);
      if (d < bd) { bd = d; best = i; }
    });
    if (best >= 0) { state.walls.splice(best, 1); recompute(); }
  }
});
cv.addEventListener('mouseup', (e) => {
  if (state.tool === 'wall' && dragStart) {
    const p = evtPos(e);
    if (Math.hypot(p.x - dragStart.x, p.y - dragStart.y) > 6) {
      state.walls.push({ x1: dragStart.x, y1: dragStart.y, x2: p.x, y2: p.y, material: state.material });
      recompute();
    }
    dragStart = null;
  }
});
cv.addEventListener('mousemove', (e) => {
  const p = evtPos(e);
  const gx = Math.floor(p.x / cv.width * GW), gy = Math.floor(p.y / cv.height * GH);
  const i = Math.max(0, Math.min(GW * GH - 1, gy * GW + gx));
  const rssi = grid[i];
  let q = 'no signal'; if (rssi > -67) q = 'excellent'; else if (rssi > -75) q = 'good'; else if (rssi > -85) q = 'weak';
  readout.innerHTML = `<b>${rssi.toFixed(1)} dBm</b> · ${distM[i].toFixed(1)} m from router · ${q}`;
  hover = { inside: true, x: p.x, y: p.y, rssi, dist: distM[i] };
});
cv.addEventListener('mouseleave', () => { hover.inside = false; });

function distToSeg(p, w) {
  const vx = w.x2 - w.x1, vy = w.y2 - w.y1;
  const t = Math.max(0, Math.min(1, ((p.x - w.x1) * vx + (p.y - w.y1) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(p.x - (w.x1 + t * vx), p.y - (w.y1 + t * vy));
}

// ---------- UI wiring ----------
const $ = (id) => document.getElementById(id);
const readout = $('readout');

const matSel = $('material');
for (const [k, m] of Object.entries(MATERIALS)) {
  const o = document.createElement('option');
  o.value = k; o.textContent = `${m.name} (${m.dB} dB)`;
  matSel.appendChild(o);
}
matSel.value = state.material;
matSel.onchange = () => state.material = matSel.value;

document.querySelectorAll('.tool').forEach((b) => b.onclick = () => {
  document.querySelectorAll('.tool').forEach((x) => x.classList.remove('active'));
  b.classList.add('active'); state.tool = b.dataset.tool;
});
document.querySelectorAll('.mode').forEach((b) => b.onclick = () => {
  document.querySelectorAll('.mode').forEach((x) => x.classList.remove('active'));
  b.classList.add('active'); state.mode = b.dataset.mode;
});

function bindRange(id, outId, key, fmt, after) {
  const el = $(id), out = $(outId);
  const upd = () => { state[key] = +el.value; out.textContent = fmt ? fmt(+el.value) : el.value; if (after) after(); };
  el.oninput = upd; upd();
}
bindRange('ptx', 'ptxOut', 'ptx', null, recompute);
bindRange('nexp', 'nOut', 'nexp', (v) => v.toFixed(1), recompute);
bindRange('scale', 'scaleOut', 'pxPerM', null, recompute);
$('band').onchange = (e) => { state.freqMHz = +e.target.value; recompute(); };

$('clearWalls').onclick = () => { state.walls = []; recompute(); };
$('resetRoom').onclick = defaultRoom;

// ---------- real router ----------
async function readWifi() {
  $('wifiInfo').textContent = 'reading…';
  try {
    const d = await (await fetch('/api/wifi')).json();
    if (!d.ok) { $('wifiInfo').textContent = '⚠ ' + (d.reason || 'no data'); firstLoad = false; return; }
    state.demo = false;
    state.measuredRSSI = d.rssi;
    if (d.freqMHz) {
      state.freqMHz = d.freqMHz;
      $('band').value = d.freqMHz > 3000 ? '5220' : '2412';
      recompute();
    }
    state.routerTag = `ch ${d.channel}`;
    state.freqMHz = d.freqMHz || state.freqMHz;
    updateTxSummary();
    $('router').textContent = `📶 ${d.ssid || 'network'} · ${d.rssi} dBm · ch ${d.channel}`;
    $('router').classList.add('live');
    $('wifiInfo').innerHTML =
      `<b>RSSI:</b> ${d.rssi} dBm   <b>SNR:</b> ${d.snr} dB\n` +
      `<b>Channel:</b> ${d.channel} (${d.band})  ${d.widthMHz || ''}MHz\n` +
      `<b>Frequency:</b> ${d.freqMHz} MHz\n` +
      `<b>PHY:</b> ${d.phyMode}   <b>Tx:</b> ${d.txRateMbps} Mbps\n` +
      `<b>Neighbor networks:</b> ${d.neighborCount}\n` +
      `<i>↻ auto-refresh 10s · ${new Date().toLocaleTimeString()}</i>`;
    $('calibrate').disabled = false;
    updateCase();
  } catch (e) {
    enterDemo();   // no live backend (e.g. GitHub Pages) → approximate demo mode
  }
  firstLoad = false;
}
let firstLoad = true;

// Static hosting (GitHub Pages) has no /api/wifi backend. Fall back to an
// honest demo: keep the visualizer fully usable, fabricate a "measurement"
// from the model itself (clearly labeled approximate), and stop polling.
function enterDemo() {
  if (state.demo) return;
  state.demo = true;
  if (pollTimer) clearInterval(pollTimer);
  if (firstLoad) defaultRoom();
  state.measuredRSSI = Math.round(modelRSSIat(state.you.x, state.you.y));
  state.routerTag = 'demo';
  $('router').textContent = '🧪 Demo mode — no live router';
  $('router').classList.remove('live');
  $('wifiInfo').innerHTML =
    `<b>Demo mode.</b> No live router here — GitHub Pages serves static files\n` +
    `only, so there is no backend to read your WiFi.\n` +
    `<i>The whole map is an approximate estimate from the propagation model.</i>\n` +
    `Run it locally (node server.js) to read your real router.`;
  $('calibrate').disabled = false;
  updateTxSummary();
  recompute();
}
$('readWifi').onclick = readWifi;

// Transmitter section: collapsed by default; click the header to customize.
$('txToggle').onclick = () => {
  const opening = $('txBody').hidden;
  $('txBody').hidden = !opening;
  $('txSummary').hidden = opening;
  $('txToggle').classList.toggle('open', opening);
};

// dB / dBm help: collapsed by default; click the header to expand.
$('helpToggle').onclick = () => {
  const opening = $('helpBody').hidden;
  $('helpBody').hidden = !opening;
  $('helpToggle').classList.toggle('open', opening);
};

/* ---------------------------------------------------------------------------
 * DISABLED: Auto-scene — build a whole scene from the measured signal alone,
 * with no drawing. Honest estimate only: from RSSI we infer a straight-line
 * distance and the obstruction (excess loss over free space) → N generic walls
 * between you and the router. Direction and exact layout are unknowable from a
 * single number, so this was removed from the UI. Kept here for reference.
 *
 * function autoScene(d) {
 *   if (!d || !d.ok || d.rssi == null) return;
 *   const PTX = 20;                       // assumed home-router EIRP (dBm)
 *   const fs1 = fspl1m(state.freqMHz);
 *   const L = PTX - d.rssi;               // total path loss budget (dB)
 *   let dist = Math.pow(10, (L - fs1) / 20);          // free-space distance (m)
 *   dist = Math.max(2, Math.min(15, dist));           // clamp to room/flat scale
 *   const plFs = fs1 + 20 * Math.log10(dist);
 *   const excess = Math.max(0, L - plFs);             // obstruction (dB)
 *   const perWall = 10 * freqFactor();                // ~1 brick-ish wall
 *   const N = Math.max(0, Math.min(5, Math.round(excess / perWall)));
 *
 *   // fit the run across the canvas
 *   const x0 = 150, x1 = 810, y = cv.height / 2;
 *   state.pxPerM = Math.max(12, Math.min(60, (x1 - x0) / dist));
 *   $('scale').value = Math.round(state.pxPerM);
 *   $('scaleOut').textContent = Math.round(state.pxPerM);
 *   state.ap = { x: x0, y };
 *   state.you = { x: x0 + dist * state.pxPerM, y };
 *   state.walls = [];
 *   for (let k = 1; k <= N; k++) {
 *     const wx = x0 + (x1 - x0) * k / (N + 1);
 *     state.walls.push({ x1: wx, y1: y - 170, x2: wx, y2: y + 170, material: 'brick' });
 *   }
 *
 *   // make it self-consistent: set Ptx so modeled RSSI at "You" = measured
 *   state.ptx = PTX; recompute();
 *   const dd = Math.max(0.5, dist);
 *   const pl = fs1 + 10 * state.nexp * Math.log10(dd) + wallLossTo(state.you.x, state.you.y);
 *   state.ptx = Math.round(d.rssi + pl);
 *   $('ptx').value = Math.max(0, Math.min(30, state.ptx));
 *   $('ptxOut').textContent = $('ptx').value;
 *   recompute();
 *
 *   $('wifiInfo').innerHTML +=
 *     `\n<b>— Auto-estimate —</b>\n` +
 *     `<b>Distance ≈</b> ${dist.toFixed(1)} m${dist >= 15 ? '+' : ''}\n` +
 *     `<b>Obstruction ≈</b> ${excess.toFixed(0)} dB ≈ <b>${N}</b> wall(s)\n` +
 *     `<i>estimate from RSSI · direction unknown</i>`;
 * }
 * $('autoScene').onclick = () => { readWifi(); };
 * ------------------------------------------------------------------------- */

// Set Ptx so the modeled RSSI at "You" equals the measured RSSI.
$('calibrate').onclick = () => {
  if (state.measuredRSSI == null || !state.you) return;
  const d = Math.max(0.5, Math.hypot(state.you.x - state.ap.x, state.you.y - state.ap.y) / state.pxPerM);
  const pl = fspl1m(state.freqMHz) + 10 * state.nexp * Math.log10(d) + wallLossTo(state.you.x, state.you.y);
  state.ptx = Math.round(state.measuredRSSI + pl);
  $('ptx').value = Math.max(0, Math.min(30, state.ptx));
  $('ptxOut').textContent = $('ptx').value;
  recompute();
  $('wifiInfo').innerHTML += `\n<b>✓ Calibrated:</b> Ptx≈${state.ptx} dBm`;
};

function defaultRoom() {
  const W = cv.width, H = cv.height, m = 30;
  state.walls = [
    // outer walls (concrete)
    { x1: m, y1: m, x2: W - m, y2: m, material: 'concrete' },
    { x1: W - m, y1: m, x2: W - m, y2: H - m, material: 'concrete' },
    { x1: W - m, y1: H - m, x2: m, y2: H - m, material: 'concrete' },
    { x1: m, y1: H - m, x2: m, y2: m, material: 'concrete' },
    // interior partitions
    { x1: 380, y1: m, x2: 380, y2: 250, material: 'brick' },
    { x1: 380, y1: 360, x2: 380, y2: H - m, material: 'brick' },
    { x1: 380, y1: 360, x2: 640, y2: 360, material: 'drywall' },
    { x1: 640, y1: m, x2: 640, y2: 360, material: 'glass' },
    { x1: 620, y1: 470, x2: 760, y2: 470, material: 'metal' },
  ];
  state.ap = { x: 200, y: 320 };
  state.you = { x: 780, y: 200 };
  recompute();
}

defaultRoom();
frame();
// auto-read the real router on load, then re-read + recompute every 5 s
readWifi();
pollTimer = setInterval(readWifi, 10000);
