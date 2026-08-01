const params = new URLSearchParams(location.search);
const isTwin = params.get('twin') === '1';
document.getElementById('roleLabel').textContent = isTwin ? 'Окно B' : 'Окно A';

const myId = Math.random().toString(36).slice(2);
const myColor = isTwin ? { r: 255, g: 79, b: 170 } : { r: 79, g: 216, b: 255 };
const coreColor = { r: 255, g: 245, b: 200 }; // warm bright core, like in the reference video

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');

function resize() { canvas.width = window.innerWidth; canvas.height = window.innerHeight; }
window.addEventListener('resize', resize);
resize();

let peers = {};

let bc = null;
try { bc = new BroadcastChannel('window-orbs-lightning-demo'); }
catch (e) { document.getElementById('warn').style.display = 'block'; }

if (bc) {
  bc.onmessage = (e) => {
    const d = e.data;
    if (!d || d.id === myId) return;
    peers[d.id] = { cx: d.cx, cy: d.cy, color: d.color, last: performance.now() };
  };
}

function getInnerGlobalTopLeft() {
  const chromeY = Math.max(window.outerHeight - window.innerHeight, 0);
  const chromeX = Math.max(window.outerWidth - window.innerWidth, 0);
  return { x: window.screenX + chromeX / 2, y: window.screenY + chromeY };
}

let lastBroadcast = 0;
function broadcastPos(now) {
  if (!bc) return;
  if (now - lastBroadcast < 33) return;
  lastBroadcast = now;
  const top = getInnerGlobalTopLeft();
  bc.postMessage({
    id: myId,
    cx: top.x + canvas.width / 2,
    cy: top.y + canvas.height / 2,
    color: myColor
  });
}

// ---------------- Audio ----------------

let audioCtx = null;
let masterGain = null;
let humOsc = null, humGain = null;
let buzzOsc = null, buzzGain = null;
let noiseBuffer = null;
let soundOn = false;
let lastZap = 0;

function buildNoiseBuffer(ctx) {
  const size = ctx.sampleRate * 0.3;
  const buffer = ctx.createBuffer(1, size, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < size; i++) data[i] = Math.random() * 2 - 1;
  return buffer;
}

function initAudio() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = 0.5;
  masterGain.connect(audioCtx.destination);

  noiseBuffer = buildNoiseBuffer(audioCtx);

  humOsc = audioCtx.createOscillator();
  humOsc.type = 'sine';
  humOsc.frequency.value = 70;
  humGain = audioCtx.createGain();
  humGain.gain.value = 0.0001;
  humOsc.connect(humGain).connect(masterGain);
  humOsc.start();

  buzzOsc = audioCtx.createOscillator();
  buzzOsc.type = 'sawtooth';
  buzzOsc.frequency.value = 220;
  buzzGain = audioCtx.createGain();
  buzzGain.gain.value = 0.0001;
  const buzzFilter = audioCtx.createBiquadFilter();
  buzzFilter.type = 'lowpass';
  buzzFilter.frequency.value = 900;
  buzzOsc.connect(buzzFilter).connect(buzzGain).connect(masterGain);
  buzzOsc.start();
}

function setAmbientLevel(proximity) {
  if (!audioCtx || !soundOn) return;
  const now = audioCtx.currentTime;
  humGain.gain.linearRampToValueAtTime(0.02 + proximity * 0.10, now + 0.05);
  buzzGain.gain.linearRampToValueAtTime(0.0001 + proximity * 0.05, now + 0.05);
  humOsc.frequency.linearRampToValueAtTime(60 + proximity * 40, now + 0.05);
}

function playZap(strength) {
  if (!audioCtx || !soundOn) return;
  const now = audioCtx.currentTime;

  const noise = audioCtx.createBufferSource();
  noise.buffer = noiseBuffer;
  const bp = audioCtx.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = 700 + Math.random() * 3000;
  bp.Q.value = 3 + Math.random() * 8;
  const ng = audioCtx.createGain();
  ng.gain.setValueAtTime(0.0001, now);
  ng.gain.exponentialRampToValueAtTime(0.18 + strength * 0.45, now + 0.004);
  ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.09 + strength * 0.12);
  noise.connect(bp).connect(ng).connect(masterGain);
  noise.start(now);
  noise.stop(now + 0.3);

  const osc = audioCtx.createOscillator();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(1000 + Math.random() * 900, now);
  osc.frequency.exponentialRampToValueAtTime(110, now + 0.11);
  const og = audioCtx.createGain();
  og.gain.setValueAtTime(0.05 + strength * 0.14, now);
  og.gain.exponentialRampToValueAtTime(0.0001, now + 0.14);
  osc.connect(og).connect(masterGain);
  osc.start(now);
  osc.stop(now + 0.16);
}

const soundBtn = document.getElementById('soundToggle');
soundBtn.addEventListener('click', () => {
  initAudio();
  if (audioCtx.state === 'suspended') audioCtx.resume();
  soundOn = !soundOn;
  soundBtn.textContent = soundOn ? '🔊 Звук вкл' : '🔇 Звук выкл';
  soundBtn.classList.toggle('on', soundOn);
  if (!soundOn && humGain && buzzGain) {
    humGain.gain.value = 0.0001;
    buzzGain.gain.value = 0.0001;
  }
});

// ---------------- Plasma mesh sphere ----------------

function fibonacciSphere(samples) {
  const points = [];
  const phi = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < samples; i++) {
    const y = 1 - (i / (samples - 1)) * 2;
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = phi * i;
    points.push({ x: Math.cos(theta) * rad, y: y, z: Math.sin(theta) * rad });
  }
  return points;
}

const SPHERE_N = 64;
const spherePoints = fibonacciSphere(SPHERE_N);

const CONNECT_DIST = 0.62;
const connections = [];
for (let i = 0; i < SPHERE_N; i++) {
  for (let j = i + 1; j < SPHERE_N; j++) {
    const a = spherePoints[i], b = spherePoints[j];
    const d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    if (d < CONNECT_DIST) connections.push([i, j, d]);
  }
}

function rotateY(p, a) {
  const cos = Math.cos(a), sin = Math.sin(a);
  return { x: p.x * cos + p.z * sin, y: p.y, z: -p.x * sin + p.z * cos };
}
function rotateX(p, a) {
  const cos = Math.cos(a), sin = Math.sin(a);
  return { x: p.x, y: p.y * cos - p.z * sin, z: p.y * sin + p.z * cos };
}

function mix(c1, c2, t) {
  return {
    r: c1.r + (c2.r - c1.r) * t,
    g: c1.g + (c2.g - c1.g) * t,
    b: c1.b + (c2.b - c1.b) * t
  };
}

function drawOrb(cx, cy, R, rot, wobble, glowStrength) {
  const focal = R * 2.6;
  const projected = new Array(SPHERE_N);

  for (let i = 0; i < SPHERE_N; i++) {
    let p = spherePoints[i];
    const jitter = 0.03 * Math.sin(rot * 3 + i * 1.7);
    p = { x: p.x * (1 + jitter), y: p.y * (1 + jitter), z: p.z * (1 + jitter) };
    p = rotateY(p, rot);
    p = rotateX(p, wobble);
    const f = focal / (focal + p.z * R);
    projected[i] = { x: cx + p.x * R * f, y: cy + p.y * R * f, z: p.z, f };
  }

  const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, R * 1.9);
  grad.addColorStop(0, `rgba(${myColor.r},${myColor.g},${myColor.b},0.55)`);
  grad.addColorStop(0.55, `rgba(${myColor.r},${myColor.g},${myColor.b},0.16)`);
  grad.addColorStop(1, `rgba(${myColor.r},${myColor.g},${myColor.b},0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.9, 0, Math.PI * 2);
  ctx.fill();

  const edges = connections.map(([i, j, d]) => {
    const a = projected[i], b = projected[j];
    return { a, b, z: (a.z + b.z) / 2, d };
  });
  edges.sort((e1, e2) => e1.z - e2.z);

  for (const e of edges) {
    const depth = (e.z + 1) / 2;
    const col = mix(myColor, coreColor, Math.pow(depth, 2.2));
    const alpha = 0.15 + depth * 0.65 + glowStrength * 0.15;
    ctx.save();
    ctx.strokeStyle = `rgba(${col.r | 0},${col.g | 0},${col.b | 0},${Math.min(alpha, 1)})`;
    ctx.lineWidth = 0.6 + depth * 1.1;
    ctx.shadowColor = `rgba(${col.r | 0},${col.g | 0},${col.b | 0},0.9)`;
    ctx.shadowBlur = 4 + depth * 8 + glowStrength * 6;
    ctx.beginPath();
    ctx.moveTo(e.a.x, e.a.y);
    ctx.lineTo(e.b.x, e.b.y);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  const coreR = R * (0.22 + glowStrength * 0.06);
  const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR * 2.2);
  coreGrad.addColorStop(0, `rgba(${coreColor.r},${coreColor.g},${coreColor.b},0.95)`);
  coreGrad.addColorStop(0.5, `rgba(${myColor.r},${myColor.g},${myColor.b},0.5)`);
  coreGrad.addColorStop(1, `rgba(${myColor.r},${myColor.g},${myColor.b},0)`);
  ctx.fillStyle = coreGrad;
  ctx.shadowColor = `rgba(${coreColor.r},${coreColor.g},${coreColor.b},0.9)`;
  ctx.shadowBlur = 20 + glowStrength * 20;
  ctx.beginPath();
  ctx.arc(cx, cy, coreR * 2.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  for (let i = 0; i < SPHERE_N; i += 5) {
    const p = projected[i];
    const depth = (p.z + 1) / 2;
    if (depth < 0.6) continue;
    const tw = 0.4 + 0.6 * Math.abs(Math.sin(rot * 6 + i));
    ctx.save();
    ctx.fillStyle = `rgba(${coreColor.r},${coreColor.g},${coreColor.b},${0.25 * tw * depth})`;
    ctx.shadowColor = `rgba(${coreColor.r},${coreColor.g},${coreColor.b},0.9)`;
    ctx.shadowBlur = 6;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.1 + depth, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

// ---------------- Lightning ----------------

function buildLightningPoints(x1, y1, x2, y2, displace) {
  const points = [{ x: x1, y: y1 }];
  (function subdivide(x1, y1, x2, y2, displace) {
    if (displace < 4) { points.push({ x: x2, y: y2 }); return; }
    const midX = (x1 + x2) / 2 + (Math.random() - 0.5) * displace;
    const midY = (y1 + y2) / 2 + (Math.random() - 0.5) * displace;
    subdivide(x1, y1, midX, midY, displace / 2);
    subdivide(midX, midY, x2, y2, displace / 2);
  })(x1, y1, x2, y2, displace);
  return points;
}

function strokePoints(points, alpha, width, glow) {
  ctx.save();
  ctx.strokeStyle = `rgba(230,247,255,${alpha})`;
  ctx.lineWidth = width;
  ctx.shadowColor = 'rgba(150,220,255,0.95)';
  ctx.shadowBlur = glow;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.stroke();
  ctx.restore();
}

function drawBolt(x1, y1, x2, y2, alpha, strength) {
  const dist = Math.hypot(x2 - x1, y2 - y1) || 1;
  const points = buildLightningPoints(x1, y1, x2, y2, dist * 0.4);

  strokePoints(points, alpha * 0.5, 4 + strength * 5, 22 + strength * 18);
  strokePoints(points, Math.min(alpha * 1.4, 1), 1.3 + strength * 1.8, 10 + strength * 10);

  const branchCount = Math.floor(1 + strength * 5);
  for (let b = 0; b < branchCount; b++) {
    if (points.length < 6) break;
    const idx = 2 + Math.floor(Math.random() * (points.length - 4));
    const bp = points[idx];
    const mainAngle = Math.atan2(y2 - y1, x2 - x1);
    const angle = mainAngle + (Math.random() - 0.5) * 1.8;
    const len = dist * (0.12 + Math.random() * 0.28);
    const bx = bp.x + Math.cos(angle) * len;
    const by = bp.y + Math.sin(angle) * len;
    const branchPoints = buildLightningPoints(bp.x, bp.y, bx, by, len * 0.45);
    strokePoints(branchPoints, alpha * 0.55, 1 + strength * 1.4, 10 + strength * 8);
  }
}

// ---------------- Main loop ----------------

const APPEAR_DIST = 750;
const SPARK_DIST = 220;
let rotAngle = 0;

function frame(now) {
  broadcastPos(now);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  for (const id in peers) {
    if (now - peers[id].last > 1500) delete peers[id];
  }

  const top = getInnerGlobalTopLeft();
  const myCx = canvas.width / 2, myCy = canvas.height / 2;
  const myGx = top.x + myCx, myGy = top.y + myCy;

  let maxProx = 0;
  const targets = [];

  for (const id in peers) {
    const p = peers[id];
    const dist = Math.hypot(p.cx - myGx, p.cy - myGy);
    if (dist < APPEAR_DIST) {
      const localX = myCx + (p.cx - myGx);
      const localY = myCy + (p.cy - myGy);
      const proximity = 1 - Math.min(dist / APPEAR_DIST, 1);
      maxProx = Math.max(maxProx, proximity);
      targets.push({ localX, localY, proximity, dist });
    }
  }

  setAmbientLevel(maxProx);

  const pulseFreq = 260 - maxProx * 190;
  const pulseAmp = 3 + maxProx * 22;
  const baseR = 80 + maxProx * 35;
  const pulse = Math.sin(now / pulseFreq * (Math.PI * 2 / 6)) * pulseAmp;
  const R = baseR + pulse;

  rotAngle += 0.004 + maxProx * 0.01;
  const wobble = Math.sin(now / 4000) * 0.35;

  drawOrb(myCx, myCy, R, rotAngle, wobble, maxProx);

  for (const t of targets) {
    const alpha = 0.2 + t.proximity * 0.8;
    const strands = 1 + Math.floor(t.proximity * 4);
    for (let s = 0; s < strands; s++) {
      const dx = t.localX - myCx, dy = t.localY - myCy;
      const distLocal = Math.hypot(dx, dy) || 1;
      const reach = Math.min(distLocal, Math.max(canvas.width, canvas.height));
      const ex = myCx + dx / distLocal * reach;
      const ey = myCy + dy / distLocal * reach;
      drawBolt(myCx, myCy, ex, ey, alpha * (0.6 + Math.random() * 0.4), t.proximity);
    }

    if (now - lastZap > (280 - t.proximity * 220) && Math.random() < 0.15 + t.proximity * 0.6) {
      lastZap = now;
      playZap(t.proximity);
    }
  }

  if (targets.some(t => t.dist < SPARK_DIST)) {
    ctx.fillStyle = `rgba(255,255,255,${0.04 + Math.random() * 0.08})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

document.getElementById('openTwin').addEventListener('click', () => {
  const url = location.pathname + '?twin=' + (isTwin ? '0' : '1');
  window.open(url, '_blank', 'width=520,height=650,left=200,top=200');
});
