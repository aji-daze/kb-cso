// Grau procedural 3D model + expression/animation controller.
// Rendered inside the Android app's WebView. Control API: window.grau.*
// or postMessage JSON {type:"emotion"|"action", value:"..."}.
import * as THREE from 'three';

const COL = {
  bg: 0x1c2230, body: 0xb9bdca, lid: '#26324a', irisTop: '#cfe6f2', irisBot: '#5e93b4',
  irisLine: '#2f4b66', star: '#e8f2fb', blush: 'rgba(240,120,140,0.55)',
};

// ---------- renderer / scene ----------
const params = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(COL.bg);
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 50);
// keep body + arms + floating symbol in frame for any aspect ratio
function fitCamera() {
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const d = Math.max(1.45 / t, 1.75 / (t * camera.aspect));
  camera.position.set(0, 0.45, d); camera.lookAt(0, 0.2, 0);
}
fitCamera();

scene.add(new THREE.HemisphereLight(0xeef2ff, 0x3a4055, 1.6));
const key = new THREE.DirectionalLight(0xffffff, 1.8);
key.position.set(2, 3, 4); scene.add(key);
const rim = new THREE.DirectionalLight(0xbcd4ff, 1.0);
rim.position.set(-3, 2, -3); scene.add(rim);

// fake soft contact shadow
function radialTex(inner, outer) {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer); g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 1.6),
  new THREE.MeshBasicMaterial({ map: radialTex('rgba(0,0,0,0.45)', 'rgba(0,0,0,0)'), transparent: true, depthWrite: false }));
shadow.rotation.x = -Math.PI / 2; shadow.position.y = -1.0; scene.add(shadow);

// ---------- character ----------
const mat = new THREE.MeshStandardMaterial({ color: COL.body, roughness: 0.75, metalness: 0 });
const root = new THREE.Group(); scene.add(root);      // position / hops
const squash = new THREE.Group(); root.add(squash);   // breathing / squash
const turn = new THREE.Group(); squash.add(turn);     // yaw / tilt

const R = 1;
const body = new THREE.Mesh(new THREE.SphereGeometry(R, 64, 48), mat);
body.scale.set(1.0, 0.96, 0.98);
turn.add(body);

function blob(sx, sy, sz) { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), mat); m.scale.set(sx, sy, sz); return m; }
// side flaps (teardrop, hanging)
const arms = [-1, 1].map(s => {
  const pivot = new THREE.Group(); pivot.position.set(s * 0.97, -0.08, 0.28);
  const a = blob(0.19, 0.36, 0.22); a.position.set(s * 0.04, -0.12, 0); a.rotation.z = s * 0.15;
  pivot.add(a); turn.add(pivot);
  pivot.userData = { s, base: pivot.position.clone(), hold: new THREE.Vector3(s * 0.56, -0.3, 0.72) };
  return pivot;
});
// feet + tail
const feet = [-1, 1].map(s => { const f = blob(0.24, 0.16, 0.26); f.position.set(s * 0.36, -0.86, 0.34); turn.add(f); return f; });
const tail = blob(0.2, 0.18, 0.18); tail.position.set(0, -0.72, -0.9); turn.add(tail);

// face: a sphere patch hugging the body, carrying a canvas texture
const FW = 1024, FH = 848; // aspect = PHI_W : TH_L so circles stay round
const faceCanvas = document.createElement('canvas'); faceCanvas.width = FW; faceCanvas.height = FH;
const fctx = faceCanvas.getContext('2d');
const faceTex = new THREE.CanvasTexture(faceCanvas); faceTex.colorSpace = THREE.SRGBColorSpace; faceTex.anisotropy = 8;
const PHI_W = 1.9, TH0 = 0.18 * Math.PI, TH_L = 0.5 * Math.PI;
const face = new THREE.Mesh(
  new THREE.SphereGeometry(R * 1.004, 64, 32, Math.PI / 2 - PHI_W / 2, PHI_W, TH0, TH_L),
  new THREE.MeshStandardMaterial({ map: faceTex, transparent: true, roughness: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
body.add(face);

// ---------- props ----------
function makeBook() {
  const g = new THREE.Group();
  const cover = new THREE.MeshStandardMaterial({ color: 0x33475f, roughness: 0.8 });
  const paper = new THREE.MeshStandardMaterial({ color: 0xeef0f4, roughness: 0.9 });
  [-1, 1].forEach(s => {
    const half = new THREE.Group(); half.rotation.y = s * 0.35;
    const c = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.56, 0.03), cover); c.position.x = s * 0.21;
    const p = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.52, 0.04), paper); p.position.set(s * 0.2, 0, -0.03);
    half.add(c, p); g.add(half);
  });
  g.rotation.x = 0.25; g.position.set(0, -0.4, 1.0); g.scale.setScalar(1.25);
  return g;
}
const book = makeBook(); book.visible = false; turn.add(book);

// floating symbols (billboard sprites)
function symbolTex(kind) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  g.lineJoin = 'round'; g.lineCap = 'round';
  const outlined = (draw) => { g.strokeStyle = '#ffffff'; g.lineWidth = 22; draw(true); g.lineWidth = 0; draw(false); };
  const text = (t, x, y, size, color) => {
    g.font = `900 ${size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.strokeStyle = '#fff'; g.lineWidth = 18; g.strokeText(t, x, y); g.fillStyle = color; g.fillText(t, x, y);
  };
  const heart = (x, y, s, color) => {
    g.save(); g.translate(x, y); g.scale(s, s); g.beginPath();
    g.moveTo(0, 30); g.bezierCurveTo(-60, -10, -30, -60, 0, -30); g.bezierCurveTo(30, -60, 60, -10, 0, 30);
    g.closePath(); g.strokeStyle = '#fff'; g.lineWidth = 12; g.stroke(); g.fillStyle = color; g.fill(); g.restore();
  };
  switch (kind) {
    case 'zzz': text('z', 70, 170, 70, '#5d7894'); text('z', 125, 130, 85, '#5d7894'); text('Z', 190, 80, 105, '#5d7894'); break;
    case '!!': text('!!', 128, 128, 200, '#4a6582'); break;
    case '?': text('?', 128, 128, 200, '#4a6582'); break;
    case '...': text('…', 128, 128, 170, '#4a6582'); break;
    case 'anger': {
      g.save(); g.translate(128, 128);
      for (let i = 0; i < 4; i++) { g.rotate(Math.PI / 2); g.beginPath(); g.moveTo(-18, -70); g.quadraticCurveTo(0, -25, 18, -70); g.strokeStyle = '#fff'; g.lineWidth = 34; g.stroke(); g.strokeStyle = '#2f3d52'; g.lineWidth = 16; g.stroke(); }
      g.restore(); break;
    }
    case 'heart': heart(95, 105, 1.6, '#e0566a'); heart(175, 170, 1.1, '#9a86e0'); break;
    case 'gloom':
      g.strokeStyle = '#4a5a72'; g.lineWidth = 9;
      for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(50 + i * 30, 30 + (i % 2) * 15); g.lineTo(50 + i * 30, 230 - (i % 3) * 20); g.stroke(); }
      break;
    case 'sparkle': {
      const star = (x, y, s) => { g.beginPath(); g.moveTo(x, y - s); g.quadraticCurveTo(x, y, x + s, y); g.quadraticCurveTo(x, y, x, y + s); g.quadraticCurveTo(x, y, x - s, y); g.quadraticCurveTo(x, y, x, y - s); g.fillStyle = '#e9cf6a'; g.fill(); };
      star(80, 90, 55); star(180, 160, 40); star(170, 60, 25); break;
    }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const symCache = {};
const symbol = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
symbol.scale.setScalar(0.55); symbol.visible = false; scene.add(symbol);

// ---------- face drawing ----------
// expression = lid params per eye. lidY: 0 (fully open) .. 1 (closed); tilt: + = inner corner down (angry)
const EXPR = {
  normal:    { lid: 0.36, tilt: 0,     mode: 'eye' },
  sleepy:    { lid: 1,    tilt: 0,     mode: 'line' },
  surprised: { lid: 0.18, tilt: 0,     mode: 'eye', irisScale: 0.85 },
  angry:     { lid: 0.42, tilt: 0.22,  mode: 'eye' },
  happy:     { lid: 1,    tilt: 0,     mode: 'arc' },
  sad:       { lid: 0.48, tilt: -0.2,  mode: 'eye', look: 0.15 },
  shy:       { lid: 0.42,  tilt: 0,     mode: 'eye', look: -0.35, blush: true },
  doubt:     { lid: 0.52, tilt: 0.05,  mode: 'eye', look: 0.4 },
};
let blink = 0, lookX = 0, lookY = 0;

function drawFace(ex) {
  const g = fctx; g.clearRect(0, 0, FW, FH);
  g.save(); g.translate(FW / 2, FH * 0.58); g.scale(1.75, 1.75);
  // forehead star (u = 0.5, near top of patch)
  const sx = 0, sy = -105, s = 22;
  g.beginPath(); g.moveTo(sx, sy - s * 1.4); g.quadraticCurveTo(sx, sy, sx + s * 0.8, sy);
  g.quadraticCurveTo(sx, sy, sx, sy + s * 1.4); g.quadraticCurveTo(sx, sy, sx - s * 0.8, sy);
  g.quadraticCurveTo(sx, sy, sx, sy - s * 1.4); g.fillStyle = COL.star; g.fill();

  const lid = Math.min(1, ex.lid + blink * (1 - ex.lid));
  [-1, 1].forEach(side => {
    const cx = side * 118, cy = 8, rw = 72, rh = 68;
    if (ex.mode === 'line' || (ex.mode === 'eye' && lid > 0.95)) {
      g.strokeStyle = COL.lid; g.lineWidth = 16; g.lineCap = 'round';
      g.beginPath(); g.moveTo(cx - 62, cy + 18); g.lineTo(cx + 62, cy + 18); g.stroke(); return;
    }
    if (ex.mode === 'arc') {
      g.strokeStyle = COL.lid; g.lineWidth = 16; g.lineCap = 'round';
      g.beginPath(); g.arc(cx, cy + 50, 70, Math.PI * 1.2, Math.PI * 1.8); g.stroke(); return;
    }
    // eye white + iris, clipped by the upper lid (a tilted line)
    const topY = cy - rh + lid * rh * 2;
    const tiltDy = ex.tilt * 90 * side * -1; // inner corner side = toward center
    g.save();
    g.beginPath(); g.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2); g.clip();
    g.beginPath();
    g.moveTo(cx - rw - 10, topY - tiltDy); g.lineTo(cx + rw + 10, topY + tiltDy);
    g.lineTo(cx + rw + 10, cy + rh + 10); g.lineTo(cx - rw - 10, cy + rh + 10); g.closePath(); g.clip();
    g.fillStyle = '#f4f7fb'; g.fillRect(cx - rw, cy - rh, rw * 2, rh * 2);
    const look = (ex.look || 0) + lookX;
    const ix = cx + look * 30, iy = cy + 6 + lookY * 15, ir = 62 * (ex.irisScale || 1);
    const gr = g.createLinearGradient(0, iy - ir, 0, iy + ir);
    gr.addColorStop(0, COL.irisBot); gr.addColorStop(0.55, '#8dbfd8'); gr.addColorStop(1, COL.irisTop);
    g.beginPath(); g.arc(ix, iy, ir, 0, Math.PI * 2); g.fillStyle = gr; g.fill();
    g.lineWidth = 6; g.strokeStyle = COL.irisLine; g.stroke();
    g.beginPath(); g.arc(ix, iy + 6, ir * 0.42, 0, Math.PI * 2); g.fillStyle = 'rgba(40,80,110,0.55)'; g.fill();
    g.beginPath(); g.arc(ix - ir * 0.35, iy - ir * 0.05, 13, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
    g.beginPath(); g.arc(ix + ir * 0.35, iy + ir * 0.35, 6, 0, Math.PI * 2); g.fill();
    g.restore();
    // eyelid bar
    g.strokeStyle = COL.lid; g.lineWidth = 17; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx - rw - 4, topY - tiltDy); g.lineTo(cx + rw + 4, topY + tiltDy); g.stroke();
    // lower rim
    g.lineWidth = 5; g.beginPath(); g.ellipse(cx, cy, rw, rh, 0, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
  });
  if (ex.blush) {
    g.fillStyle = COL.blush;
    [-1, 1].forEach(side => { for (let i = 0; i < 3; i++) { g.save(); g.translate(side * 150 - 18 + i * 16, 92); g.rotate(-0.35); g.fillRect(-4, -14, 8, 28); g.restore(); } });
  }
  g.restore();
  faceTex.needsUpdate = true;
}

// ---------- state machine ----------
// 20 sticker states -> {face, symbol, motion, prop}
const STATES = {
  idle:      { face: 'normal' },
  question:  { face: 'normal', sym: '?', motion: 'tilt' },
  thinking:  { face: 'normal', sym: null, prop: 'book', motion: 'read' },
  bored:     { face: 'doubt', sym: '...', motion: 'melt' },
  alert:     { face: 'surprised', sym: '!!', motion: 'hop' },
  sleepy:    { face: 'sleepy', sym: 'zzz', motion: 'sleep' },
  peek:      { face: 'normal', motion: 'peek' },
  hide:      { face: 'doubt', motion: 'melt' },
  sigh:      { face: 'doubt', sym: '...', motion: 'sigh' },
  shy:       { face: 'shy', sym: 'heart', motion: 'sway' },
  relax:     { face: 'normal', motion: 'sway' },
  doubt:     { face: 'doubt', motion: 'tilt' },
  surprised: { face: 'surprised', sym: '!!', motion: 'hop' },
  annoyed:   { face: 'angry', sym: 'anger', motion: 'shake' },
  proud:     { face: 'happy', sym: 'sparkle', motion: 'bounce' },
  faceaway:  { face: 'normal', motion: 'faceaway' },
  sulk:      { face: 'sleepy', sym: 'heart', motion: 'melt' },
  fond:      { face: 'happy', sym: 'heart', motion: 'bounce' },
  gloom:     { face: 'sad', sym: 'gloom', motion: 'droop' },
  sparkle:   { face: 'normal', sym: 'sparkle', motion: 'bounce' },
  // aliases matching the reference sheet labels
  normal: { face: 'normal' }, angry: { face: 'angry', sym: 'anger', motion: 'shake' },
  happy: { face: 'happy', sym: 'heart', motion: 'bounce' }, sad: { face: 'sad', sym: 'gloom', motion: 'droop' },
};
const yawOverride = params.has('yaw') ? parseFloat(params.get('yaw')) : null;
let state = STATES.idle, stateName = 'idle', stateT = 0;

function setEmotion(name) {
  const s = STATES[name]; if (!s) return false;
  state = s; stateName = name; stateT = 0;
  book.visible = s.prop === 'book';
  if (s.sym) { symCache[s.sym] ||= symbolTex(s.sym); symbol.material.map = symCache[s.sym]; symbol.material.needsUpdate = true; symbol.visible = true; }
  else symbol.visible = false;
  mat.color.set(s.face === 'sad' ? 0x8e94a6 : COL.body);
  drawFace(EXPR[s.face]);
  post({ type: 'state', value: name });
  return true;
}

// idle autonomy: when nobody talks, pick behaviours by time of day
let lastInput = performance.now(), autoNext = 8000;
function autonomy(now) {
  if (params.has('noauto')) return;
  if (now - lastInput < autoNext) return;
  lastInput = now; autoNext = 9000 + Math.random() * 12000;
  const h = new Date().getHours(), night = h >= 1 && h < 6;
  const table = night ? [['sleepy', 7], ['thinking', 2], ['idle', 1]]
                      : [['thinking', 4], ['idle', 2], ['relax', 2], ['bored', 1], ['peek', 1]];
  let r = Math.random() * table.reduce((a, b) => a + b[1], 0);
  for (const [n, w] of table) { if ((r -= w) < 0) { setEmotion(n); break; } }
}

// ---------- animation loop ----------
const clock = new THREE.Clock(); let nextBlink = 2;
function tick() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime; stateT += dt;
  // blink
  if (state.face !== 'sleepy' && state.face !== 'happy') {
    if (t > nextBlink) { blink = Math.min(1, blink + dt * 14); if (blink >= 1) nextBlink = t + 2.5 + Math.random() * 3.5; }
    else if (blink > 0) blink = Math.max(0, blink - dt * 10);
    if (blink > 0) drawFace(EXPR[state.face]);
  }
  // base breathing
  let sy = 1 + Math.sin(t * 2.0) * 0.015, sxz = 1 - Math.sin(t * 2.0) * 0.008;
  let y = 0, yaw = 0, roll = 0, pitch = 0, armSwing = Math.sin(t * 2) * 0.05;
  const m = state.motion, k = stateT;
  switch (m) {
    case 'tilt': roll = 0.18 * Math.min(1, k * 4); break;
    case 'read': pitch = 0.18; armSwing = 0; yaw = Math.sin(t * 0.4) * 0.05; break;
    case 'melt': sy *= 0.8; sxz *= 1.08; y = -0.15; pitch = 0.1; break;
    case 'sleep': sy *= 0.86 + Math.sin(t * 1.1) * 0.03; sxz *= 1.08; y = -0.15; pitch = 0.12; break;
    case 'hop': y = Math.max(0, Math.sin(Math.min(k, 0.5) * Math.PI * 2)) * 0.35; break;
    case 'bounce': y = Math.abs(Math.sin(t * 5)) * 0.12; armSwing = 0.4 + Math.sin(t * 10) * 0.2; break;
    case 'shake': roll = Math.sin(t * 40) * 0.04 * Math.max(0, 1 - k); pitch = 0.08; break;
    case 'sway': roll = Math.sin(t * 1.6) * 0.08; break;
    case 'sigh': sy *= 1 - Math.max(0, Math.sin(Math.min(k, 1.5) * Math.PI / 1.5)) * 0.08; break;
    case 'droop': y = -0.06; pitch = 0.22; sy *= 0.95; break;
    case 'peek': yaw = -0.5 + Math.sin(t * 0.8) * 0.1; roll = 0.12; break;
    case 'faceaway': yaw = Math.PI * Math.min(1, k * 2); break;
  }
  root.position.y += (y - root.position.y) * Math.min(1, dt * 12);
  squish = Math.max(0, squish - dt * 4); sy *= 1 - squish * 0.12; sxz *= 1 + squish * 0.07;
  squash.scale.set(sxz, sy, sxz); squash.position.y = -(1 - sy) * 0.9;
  if (yawOverride !== null) yaw = yawOverride;
  turn.rotation.y += (yaw + lookX * 0.25 - turn.rotation.y) * Math.min(1, dt * 6);
  turn.rotation.z += (roll - turn.rotation.z) * Math.min(1, dt * 6);
  turn.rotation.x += (pitch - lookY * 0.12 - turn.rotation.x) * Math.min(1, dt * 6);
  arms.forEach((a, i) => {
    const reading = m === 'read', u = a.userData, f = Math.min(1, dt * 8);
    a.position.lerp(reading ? u.hold : u.base, f);
    a.rotation.x += ((reading ? -0.95 : 0) - a.rotation.x) * f;
    a.rotation.z += ((reading ? u.s * 0.25 : (i ? -1 : 1) * armSwing) - a.rotation.z) * f;
  });
  feet.forEach(f => { f.position.y = -0.86; });
  if (symbol.visible) { symbol.position.set(0.95, 1.25 + root.position.y + Math.sin(t * 2.5) * 0.05, 0.3); symbol.material.opacity = Math.min(1, stateT * 4); }
  shadow.scale.setScalar(1 - root.position.y * 0.6);
  autonomy(performance.now());
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}

// ---------- input / bridge ----------
// Touch gestures on the character: poke (short tap), pet (stroke across the body), hold (long press).
// Sent to the parent page as {type:'touch', kind, part, count}.
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
const partOf = new Map();
partOf.set(body, 'body'); partOf.set(face, 'body'); arms.forEach(a => a.children.forEach(c => partOf.set(c, 'arm')));
feet.forEach(f => partOf.set(f, 'foot')); partOf.set(tail, 'tail');
function hitPart(x, y) {
  ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera);
  const h = ray.intersectObjects([body, ...arms.flatMap(a => a.children), ...feet, tail], false)[0];
  if (!h) return null;
  let part = partOf.get(h.object) || 'body';
  if (part === 'body') {
    const p = body.worldToLocal(h.point.clone());
    part = p.z < -0.2 ? 'back' : p.y > 0.45 ? 'head' : p.y < -0.35 ? 'belly' : 'face';
  }
  return part;
}
let squish = 0, gesture = null, pokes = [], petTotal = 0, petStart = 0, petFace = false;
function emit(kind, part, count) { post({ type: 'touch', kind, part, count }); }
addEventListener('pointerdown', e => {
  lastInput = performance.now();
  const part = hitPart(e.clientX, e.clientY);
  if (!part) return;
  gesture = { part, x: e.clientX, y: e.clientY, t: performance.now(), dist: 0, petting: false, held: false };
  gesture.holdTimer = setTimeout(() => {
    if (gesture && !gesture.petting && gesture.dist < 14) { gesture.held = true; setEmotion('shy'); emit('hold', gesture.part, 1); }
  }, 650);
});
addEventListener('pointermove', e => {
  lookX = (e.clientX / innerWidth - 0.5) * 1.2; lookY = (e.clientY / innerHeight - 0.5) * 1.2; lastInput = performance.now();
  if (!gesture) return;
  const d = Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y);
  gesture.x = e.clientX; gesture.y = e.clientY; gesture.dist += d;
  if (gesture.dist > 40 && hitPart(e.clientX, e.clientY)) {
    if (!gesture.petting) {
      gesture.petting = true; clearTimeout(gesture.holdTimer);
      if (performance.now() - petStart > 4000) { petTotal = 0; petStart = performance.now(); }
      if (!petFace) { petFace = true; setEmotion('fond'); }
    }
    petTotal += d;
    // one 'pet' event per ~350px of stroking; after ~4 strokes it counts as long petting
    const n = Math.floor(petTotal / 350);
    if (n > (gesture.petCount || 0)) { gesture.petCount = n; emit(n >= 4 ? 'pet_long' : 'pet', gesture.part, n); if (n >= 4) setEmotion('sulk'); }
  }
});
function endGesture() {
  if (!gesture) return;
  clearTimeout(gesture.holdTimer);
  const g = gesture; gesture = null;
  if (g.petting) { setTimeout(() => { petFace = false; }, 1500); return; }
  if (g.held || g.dist > 14 || performance.now() - g.t > 600) return;
  const now = performance.now(); pokes = pokes.filter(x => now - x < 2500); pokes.push(now);
  const n = pokes.length; squish = 1;
  const kind = n >= 5 ? 'poke_many' : n >= 2 ? 'poke_repeat' : 'poke';
  setEmotion(n >= 5 ? 'annoyed' : n >= 3 ? 'doubt' : g.part === 'belly' ? 'surprised' : g.part === 'head' ? 'question' : 'alert');
  emit(kind, g.part, n);
}
addEventListener('pointerup', endGesture); addEventListener('pointercancel', endGesture);
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); fitCamera(); renderer.setSize(innerWidth, innerHeight); });

function post(msg) {
  const j = JSON.stringify(msg);
  if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(j);
  if (window.parent && window.parent !== window) window.parent.postMessage(j, '*');
}
function onMessage(e) {
  try { const m = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
    if (m.type === 'emotion') { setEmotion(m.value); lastInput = performance.now(); }
  } catch {}
}
addEventListener('message', onMessage); document.addEventListener('message', onMessage);

window.grau = { setEmotion, states: Object.keys(STATES) };

setEmotion(params.get('emotion') || 'idle');
tick();
