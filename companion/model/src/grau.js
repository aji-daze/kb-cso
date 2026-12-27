// Grau procedural 3D model + expression/animation controller.
// Rendered inside the Android app's WebView. Control API: window.grau.*
// or postMessage JSON {type:"emotion"|"action", value:"..."}.
import * as THREE from 'three';
import BODY_BIN from './grau_body.bin';
import PROPS_BIN from './grau_props.bin';
import PROPS2_BIN from './grau_props2.bin';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

const COL = {
  bg: 0x1c2230, body: 0xb0b5c4, lid: '#26324a', irisTop: '#cfe6f2', irisBot: '#5e93b4',
  irisLine: '#2f4b66', star: '#e8f2fb', blush: 'rgba(240,120,140,0.55)',
};

// ---------- renderer / scene ----------
const params = new URLSearchParams(location.search);
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(COL.bg);
// image-based light: soft studio reflections like a Blender HDRI
const roomEnv = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
scene.environment = roomEnv; scene.environmentIntensity = 0.14;
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.1, 50);
// keep body + arms + floating symbol in frame for any aspect ratio
let viewHalfW = 2, camBase = { shift: 0, d: 6, t: 0.3 }, composeK = 0, composeOn = false;
// compose mode (keyboard open on the parent page): slide the character up into the top part of the screen
let lastHeadTop = -1;
function applyCamera() {
  const { shift, d, t } = camBase;
  const sh = shift * (1 - composeK) + (-0.42 * d * t) * composeK;
  camera.position.set(0, 0.45 + sh, d); camera.lookAt(0, 0.2 + sh, 0);
  // tell the page where the top of Grau's head is, so the speech panel can stay above it
  camera.updateMatrixWorld();
  const v = new THREE.Vector3(0, 1.05, 0).project(camera);
  const headTop = Math.round((1 - v.y) / 2 * innerHeight);
  if (headTop !== lastHeadTop) { lastHeadTop = headTop; try { post({ type: 'layout', headTop, h: innerHeight }); } catch (e) {} }
}
function fitCamera() {
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  // character takes ~55% of the width on tall phone screens
  const d = Math.max(1.45 / t, 2.0 / (t * camera.aspect));
  // tall screens: keep the character in the lower part so the reply text above it does not cover it
  const shift = camera.aspect < 0.9 ? (0.9 - camera.aspect) * 0.9 * d * t : 0;
  camBase = { shift, d, t };
  applyCamera();
  viewHalfW = d * t * camera.aspect;
}
fitCamera();

scene.add(new THREE.HemisphereLight(0xeef2ff, 0x2a3045, 0.75));
const key = new THREE.DirectionalLight(0xffffff, 2.1);
key.position.set(2, 3, 4); scene.add(key);
key.castShadow = true; key.shadow.mapSize.set(1024, 1024); key.shadow.radius = 5; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.025;
Object.assign(key.shadow.camera, { left: -2.6, right: 2.6, top: 2.6, bottom: -2.6, near: 0.5, far: 12 }); key.shadow.camera.updateProjectionMatrix();
const rim = new THREE.DirectionalLight(0xbcd4ff, 1.5);
rim.position.set(-3, 2, -3); scene.add(rim);
const fill = new THREE.DirectionalLight(0xc6d6ff, 0.45); fill.position.set(-4, 0.5, 3); scene.add(fill);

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
const ground = new THREE.Mesh(new THREE.PlaneGeometry(8, 8), new THREE.ShadowMaterial({ opacity: 0.16 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.995; ground.receiveShadow = true; scene.add(ground);

// ---------- character ----------
// soft felt/vinyl skin: physical material with sheen (velvet edge glow)
const mat = new THREE.MeshPhysicalMaterial({ color: COL.body, roughness: 0.62, metalness: 0, sheen: 0.35, sheenRoughness: 0.55, sheenColor: new THREE.Color(0xc8d2e6), envMapIntensity: 0.6 });
const bodyMat = mat.clone(); bodyMat.vertexColors = true;
const root = new THREE.Group(); scene.add(root);      // position / hops
const squash = new THREE.Group(); root.add(squash);   // breathing / squash
const spinG = new THREE.Group(); squash.add(spinG);  // free turntable rotation from horizontal swipes, and rolls
const turn = new THREE.Group(); spinG.add(turn);     // yaw / tilt

const R = 1;
const body = new THREE.Mesh(new THREE.SphereGeometry(R, 96, 72), bodyMat);
body.scale.set(1.0, 0.96, 0.98);
turn.add(body);

function blob(sx, sy, sz) { const m = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), mat); m.scale.set(sx, sy, sz); return m; }
// side flaps (teardrop, hanging)
const arms = [-1, 1].map(s => {
  const pivot = new THREE.Group(); pivot.position.set(s * 0.84, -0.36, 0.38);
  // stubby round arm: a short rounded nub poking out sideways
  const a = blob(0.2, 0.15, 0.16); a.position.set(s * 0.08, -0.03, 0); a.rotation.z = s * -0.45;
  pivot.add(a); turn.add(pivot);
  pivot.userData = { s, base: pivot.position.clone(), nub: a, restScale: a.scale.clone(), restPos: a.position.clone(), restRot: a.rotation.z };
  return pivot;
});
// feet + tail
const feet = [-1, 1].map(s => { const f = blob(0.24, 0.16, 0.26); f.position.set(s * 0.36, -0.86, 0.34); turn.add(f); return f; });
const tail = blob(0.2, 0.18, 0.18); tail.position.set(0, -0.72, -0.9); turn.add(tail);
// baked ambient occlusion on the body: darker underneath and where arms / feet / tail tuck in
{ const g = body.geometry, P = g.attributes.position, col = new Float32Array(P.count * 3), v = new THREE.Vector3();
  const occ = [[-0.92, -0.39, 0.38, 0.18], [0.92, -0.39, 0.38, 0.18], [-0.36, -0.86, 0.34, 0.24], [0.36, -0.86, 0.34, 0.24], [0, -0.72, -0.9, 0.19]];
  // fillet: pull the body surface toward each attachment so the joints read as one soft shape
  const att = [[-0.9, -0.4, 0.36, 0.42, 0.16], [0.9, -0.4, 0.36, 0.42, 0.16], [-0.36, -0.88, 0.34, 0.5, 0.3], [0.36, -0.88, 0.34, 0.5, 0.3], [0, -0.74, -0.88, 0.45, 0.22]];
  const c = new THREE.Vector3();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).multiply(body.scale);
    for (const [x, y, z, rad, k] of att) { c.set(x, y, z); const d = v.distanceTo(c); if (d < rad) { const w = 1 - d / rad; v.lerp(c, k * w * w); } }
    v.divide(body.scale); P.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  for (let i = 0; i < P.count; i++) {
    v.fromBufferAttribute(P, i).multiply(body.scale);
    let ao = 1 - 0.5 * Math.pow(Math.max(0, -v.y - 0.35) / 0.65, 1.6);
    for (const [x, y, z, r] of occ) { const d = Math.max(0, Math.hypot(v.x - x, v.y - y, v.z - z) - r); ao *= 1 - 0.62 * Math.exp(-d / 0.1); }
    ao = Math.max(0.35, ao); col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = ao;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); }

// face: a sphere patch hugging the body, carrying a canvas texture
const FW = 1024, FH = 848; // aspect = PHI_W : TH_L so circles stay round
const faceCanvas = document.createElement('canvas'); faceCanvas.width = FW; faceCanvas.height = FH;
const fctx = faceCanvas.getContext('2d');
const faceTex = new THREE.CanvasTexture(faceCanvas); faceTex.colorSpace = THREE.SRGBColorSpace; faceTex.anisotropy = 8;
const PHI_W = 1.9, TH0 = 0.18 * Math.PI, TH_L = 0.5 * Math.PI;
const face = new THREE.Mesh(
  new THREE.SphereGeometry(R * 1.007, 64, 32, Math.PI / 2 - PHI_W / 2, PHI_W, TH0, TH_L),
  new THREE.MeshStandardMaterial({ map: faceTex, transparent: true, roughness: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
body.add(face);
// glossy 3D eye lenses: additive, black base -> only specular glints and env reflections show, so the drawn eye stays readable
const eyeEnv = roomEnv;
const lensMat = new THREE.MeshPhysicalMaterial({ color: 0x000000, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03,
  envMap: eyeEnv, envMapIntensity: 0.6, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
renderer.localClippingEnabled = true;
const faceDir = (X, Y) => { const ph = Math.PI / 2 - PHI_W / 2 + (X / FW) * PHI_W, th = TH0 + (Y / FH) * TH_L;
  return new THREE.Vector3(-Math.cos(ph) * Math.sin(th), Math.cos(th), Math.sin(ph) * Math.sin(th)); };
// 3D dome over the iris only (follows the iris; clipped by the eyelid line)
const Z1 = new THREE.Vector3(0, 0, 1);
const lenses = [-1, 1].map(() => {
  const lm = lensMat.clone(); lm.clippingPlanes = [new THREE.Plane()];
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), lm);
  m.userData = { local: new THREE.Plane() }; m.renderOrder = 3; body.add(m); return m;
});
function placeLens(L, ix, iy, ir) {
  const n = faceDir(FW / 2 + ix * 1.75, FH * 0.58 + iy * 1.75), a = ir * 1.75 / FW * PHI_W;
  L.position.copy(n).multiplyScalar(R * 0.99); L.quaternion.setFromUnitVectors(Z1, n); L.scale.set(a, a, a * 0.32);
}

// Blender-built body (body + feet + tail fused, filleted, AO baked by Cycles): see blender/grau_body.py
let fusedBody = false;
try {
  const b = BODY_BIN, dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'GRB1') throw new Error('bad body');
  const nV = dv.getUint32(4, true), nI = dv.getUint32(8, true); let o = 12;
  const pos = new Float32Array(nV * 3), nor = new Float32Array(nV * 3), col = new Float32Array(nV * 3), S = body.scale, n = new THREE.Vector3();
  for (let i = 0; i < nV; i++, o += 6) { pos[i * 3] = dv.getInt16(o, true) / 16000 / S.x; pos[i * 3 + 1] = dv.getInt16(o + 2, true) / 16000 / S.y; pos[i * 3 + 2] = dv.getInt16(o + 4, true) / 16000 / S.z; }
  for (let i = 0; i < nV; i++, o += 3) { n.set(dv.getInt8(o) * S.x, dv.getInt8(o + 1) * S.y, dv.getInt8(o + 2) * S.z).normalize(); nor.set([n.x, n.y, n.z], i * 3); }
  for (let i = 0; i < nV; i++, o++) { const a = b[o] / 255; col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = a; }
  o += o % 2; const idx = new Uint16Array(nI); for (let i = 0; i < nI; i++, o += 2) idx[i] = dv.getUint16(o, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setIndex(new THREE.BufferAttribute(idx, 1)); g.computeBoundingSphere();
  body.geometry.dispose(); body.geometry = g; fusedBody = true;
  feet.forEach(f => { f.visible = false; }); tail.visible = false;
} catch (e) { /* keep the procedural body */ }

// ---------- props ----------

function std(c, o = {}) { return new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, ...o }); }
// Blender-built props (scarf draped on the real body surface, cookie + bitten stages): see blender/grau_props.py
const BP = { at: new THREE.Vector3() };
for (const b of [PROPS2_BIN, PROPS_BIN]) { const dv = new DataView(b.buffer, b.byteOffset, b.byteLength); let o = 4;
  const count = dv.getUint32(o, true); if (b === PROPS_BIN) BP.at.set(dv.getFloat32(o + 4, true), dv.getFloat32(o + 8, true), dv.getFloat32(o + 12, true)); o += 16;
  for (let c = 0; c < count; c++) {
    const name = String.fromCharCode(...b.subarray(o, o + 8)).replace(/\0+$/, ''), nV = dv.getUint32(o + 8, true), nI = dv.getUint32(o + 12, true), hasUv = dv.getUint32(o + 16, true); o += 20;
    const pos = new Float32Array(nV * 3), nor = new Float32Array(nV * 3), col = new Float32Array(nV * 3), idx = new Uint16Array(nI);
    for (let i = 0; i < nV * 3; i++, o += 2) pos[i] = dv.getInt16(o, true) / 16000;
    for (let i = 0; i < nV * 3; i++, o++) nor[i] = dv.getInt8(o) / 127;
    for (let i = 0; i < nV * 3; i++, o++) col[i] = b[o] / 255;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    if (hasUv) { const uv = new Float32Array(nV * 2); for (let i = 0; i < nV * 2; i++, o += 4) uv[i] = dv.getFloat32(o, true); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); }
    for (let i = 0; i < nI; i++, o += 2) idx[i] = dv.getUint16(o, true);
    g.setIndex(new THREE.BufferAttribute(idx, 1)); BP[name] = g;
  } }
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function star4(g, x, y, s, color) {
  g.beginPath(); g.moveTo(x, y - s); g.quadraticCurveTo(x, y, x + s * 0.8, y); g.quadraticCurveTo(x, y, x, y + s);
  g.quadraticCurveTo(x, y, x - s * 0.8, y); g.quadraticCurveTo(x, y, x, y - s); g.fillStyle = color; g.fill();
}
function star5(g, x, y, r, color) {
  g.beginPath();
  for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr); }
  g.closePath(); g.fillStyle = color; g.fill();
}
// materials shared by all Blender-built props, chosen by the class letter at the end of each mesh name
const weave = canvasTex(64, 64, (c) => { c.fillStyle = '#777'; c.fillRect(0, 0, 64, 64); for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { c.fillStyle = (x + y) % 2 ? '#aaa' : '#555'; c.fillRect(x * 8 + 1, y * 8 + 1, (x + y) % 2 ? 7 : 5, (x + y) % 2 ? 5 : 7); } });
weave.wrapS = weave.wrapT = THREE.RepeatWrapping; weave.colorSpace = THREE.NoColorSpace; weave.anisotropy = 4;
const PM = {
  m: std(0xffffff, { vertexColors: true, roughness: 0.82 }),
  g: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.2, envMapIntensity: 2 }),
  c: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.95, bumpMap: weave, bumpScale: 1.2, sheen: 0.5, sheenRoughness: 0.6, sheenColor: new THREE.Color(0xb9c8dc), side: THREE.DoubleSide }),
  f: new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 1, sheen: 1, sheenRoughness: 0.7, sheenColor: new THREE.Color(0x8f8f94) }),
  M: std(0xffffff, { vertexColors: true, metalness: 0.85, roughness: 0.3, envMapIntensity: 5 }),
  e: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }),
};
function bp(name) { const g = new THREE.Group(); for (const k in PM) if (BP[name + '_' + k]) g.add(new THREE.Mesh(BP[name + '_' + k], PM[k])); return g; }
function makeBook() { const g = bp('book'); g.rotation.x = 0.25; g.position.set(0, -0.4, 1.0); g.scale.setScalar(1.25); return g; }
const book = makeBook(); book.visible = false; turn.add(book);
const PROPS = { book };

// cushion (sleepy) — sits on the floor
{ const m = bp('cush'); m.position.y = -0.98; scene.add(m); PROPS.cushion = m; }


// star blanket (hide) — hood + lower wrap leave only the eye band visible
{ const g = bp('blan'); body.add(g); PROPS.blanket = g; }

// mug (relax)
{ const g = bp('mug'); g.position.set(0, -0.5, 1.08); g.rotation.x = 0.15; turn.add(g); PROPS.mug = g; }

// crown (proud)
{ const g = bp('crwn'); g.position.set(0.36, 0.9, 0.05); g.rotation.z = -0.35; turn.add(g); PROPS.crown = g; }

// teddy bear (fond)
{ const g = bp('tedy'); g.position.set(0, -0.5, 1.12); turn.add(g); PROPS.teddy = g; }

// glasses (work)
{ const g = bp('glas');
  [-1, 1].forEach(sd => { const lens = new THREE.Mesh(new THREE.CircleGeometry(0.2, 40), new THREE.MeshPhysicalMaterial({ color: 0xcfe6f2, transparent: true, opacity: 0.14, roughness: 0.05, clearcoat: 1, envMapIntensity: 3, depthWrite: false }));
    lens.position.set(sd * 0.37, 0.05, 0.99); lens.rotation.y = sd * 0.38; g.add(lens); });
  turn.add(g); PROPS.glasses = g; }

// headphones (listen)
{ const g = bp('hphn'); turn.add(g); PROPS.headphones = g; }
// bubble wand (blow)
{ const g = bp('wand'); g.position.set(0.2, -0.5, 1.24); g.rotation.set(-0.1, 0, 0.12); turn.add(g); PROPS.wand = g; }
// soap bubbles: tap to pop
const bubbles = [];
{ const bm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,   // thin film: clear centre, rainbow rim, two highlights
    vertexShader: 'varying vec3 n; varying vec3 v; void main(){ n = normalize(normalMatrix * normal); vec4 p = modelViewMatrix * vec4(position, 1.); v = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
    fragmentShader: `varying vec3 n; varying vec3 v; void main(){ vec3 N = normalize(n); float f = 1. - max(0., dot(N, normalize(v)));
      vec3 c = .62 + .38 * cos(6.283 * (f * 1.3 + N.y * .35 + N.x * .2 + vec3(0., .33, .67)));
      float h = smoothstep(.965, .985, dot(N, normalize(vec3(-.5, .62, .6)))) + .5 * smoothstep(.985, .995, dot(N, normalize(vec3(.5, -.55, .68))));
      gl_FragColor = vec4(mix(c, vec3(1.), min(1., h)), min(1., .05 + .75 * pow(f, 2.2) + h * .9)); }` });
  const bg = new THREE.SphereGeometry(1, 28, 20);
  for (let i = 0; i < 22; i++) { const m = new THREE.Mesh(bg, bm); m.visible = false; m.renderOrder = 4; m.userData = { v: new THREE.Vector3(), r: 0.1, age: 0, life: 4, p: Math.random() * 6, pop: 0 }; scene.add(m); bubbles.push(m); } }
function blowBubble() { const m = bubbles.find(b => !b.visible); if (!m) return; const u = m.userData; PROPS.wand.localToWorld(m.position.set(0, 0.265, 0.05));
  u.r = 0.05 + Math.random() * 0.11; u.age = 0; u.pop = 0; u.life = 2.6 + Math.random() * 2.6; u.v.set((Math.random() - 0.35) * 0.9, 0.25 + Math.random() * 0.35, 0.25 + Math.random() * 0.25); m.scale.setScalar(0.01); m.visible = true; }
function tickBubbles(dt, t) { bubbles.forEach(m => { if (!m.visible) return; const u = m.userData; u.age += dt; if (u.age > u.life && !u.pop) u.pop = 0.001;
  u.v.x *= 1 - dt * 0.7; u.v.z *= 1 - dt * 1.4; m.position.addScaledVector(u.v, dt); m.position.x += Math.sin(t * 1.6 + u.p) * dt * 0.12;
  if (u.pop) { u.pop += dt; m.scale.setScalar(u.r * (1 + u.pop * 5)); if (u.pop > 0.09) m.visible = false; return; }
  const k = Math.min(1, u.age * 3), w = Math.sin(t * 7 + u.p) * 0.05 * Math.max(0, 1.3 - u.age); m.scale.set(u.r * k * (1 + w), u.r * k * (1 - w), u.r * k); }); }

// laptop (work) — on the floor in front; the camera sees the lid
{ const g = bp('lapt'); g.rotation.y = Math.PI; g.position.set(0, -0.95, 1.05); scene.add(g); PROPS.laptop = g;
  const glow = new THREE.PointLight(0x9fd0ff, 0, 2.5); glow.position.set(0, -0.4, 1.2); scene.add(glow); PROPS.laptop.userData.glow = glow; }

// ---- interaction props: cookie (snack), steam (tea), ball (play) ----
const crumbs = [];
{ const g = new THREE.Group(), dough = std(0xffffff, { vertexColors: true, roughness: 0.92 }), choc = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.34, clearcoat: 0.35, clearcoatRoughness: 0.3, envMapIntensity: 2 });
  g.userData.stages = [0, 1, 2].map(i => { const s = new THREE.Group(); s.add(new THREE.Mesh(BP['dough' + i], dough), new THREE.Mesh(BP['chips' + i], choc)); s.visible = !i; g.add(s); return s; });
  g.userData.stage = (n) => g.userData.stages.forEach((s, i) => { s.visible = i === n; });
  scene.add(g); g.visible = false; PROPS.cookie = g;
  const cm = std(0xb9793a, { roughness: 0.95 });
  for (let i = 0; i < 14; i++) { const m = new THREE.Mesh(new THREE.DodecahedronGeometry(0.012 + Math.random() * 0.014), cm); m.visible = false; m.userData.v = new THREE.Vector3(); scene.add(m); crumbs.push(m); } }
function dropCrumbs(p) { crumbs.forEach(m => { m.visible = true; m.position.set(p.x + (Math.random() - 0.3) * 0.2, p.y + 0.12 + Math.random() * 0.08, p.z + 0.03); m.userData.v.set((Math.random() - 0.5) * 0.9, 0.3 + Math.random() * 0.7, 0.1 + Math.random() * 0.4); }); }
function tickCrumbs(dt) { crumbs.forEach(m => { if (!m.visible) return; const v = m.userData.v; v.y -= dt * 4.5; m.position.addScaledVector(v, dt); m.rotation.x += dt * 7; m.rotation.z += dt * 5; if (m.position.y < -1) m.visible = false; }); }
const steam = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false, opacity: 0.7,
  map: canvasTex(128, 256, (g) => { g.strokeStyle = '#e6eef8'; g.lineWidth = 10; g.lineCap = 'round';
    [40, 88].forEach((x, i) => { g.beginPath(); g.moveTo(x, 240); g.bezierCurveTo(x - 30, 180, x + 30, 120, x, 20 + i * 30); g.stroke(); }); }) }));
steam.scale.set(0.25, 0.5, 1); scene.add(steam); PROPS.steam = steam;
{ const ball = bp('ball'); scene.add(ball); PROPS.ball = ball; }

// sigh puff
const puff = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false,
  map: canvasTex(256, 256, (g) => {
    g.fillStyle = '#ffffff'; g.strokeStyle = '#4a6582'; g.lineWidth = 8;
    [[150, 128, 60], [95, 110, 42], [200, 150, 40], [110, 160, 36]].forEach(([x, y, r]) => { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.stroke(); });
    [[150, 128, 60], [95, 110, 42], [200, 150, 40], [110, 160, 36]].forEach(([x, y, r]) => { g.beginPath(); g.arc(x, y, r - 4, 0, Math.PI * 2); g.fill(); });
    g.strokeStyle = '#4a6582'; g.lineWidth = 6; g.beginPath(); g.moveTo(10, 130); g.lineTo(60, 128); g.stroke();
  }) }));
puff.visible = false; scene.add(puff); PROPS.puff = puff;
Object.values(PROPS).forEach(o => { o.visible = false; });

// arm targets per held prop: position (x mirrored by side), rotation
const HOLD = {
  book:  { x: 0.56, y: -0.3,  z: 0.72, rx: -0.95, rz: 0.25 },
  mug:   { x: 0.42, y: -0.5,  z: 0.84, rx: -1.0,  rz: 0.45 },
  teddy: { x: 0.44, y: -0.48, z: 0.84, rx: -1.0,  rz: 0.45 },
  type:  { x: 0.42, y: -0.62, z: 0.8,  rx: -1.25, rz: 0.3 },
};
const _v = new THREE.Vector3(); let scarfOut = 0;

// floating symbols (billboard sprites)
// ---------- seasonal accessories (by date; ?season=xmas|winter|newyear|valentine|sakura|halloween|tsukimi to preview) ----------
const SEASON = {};
{ // santa hat
  const g = bp('hat'); g.position.set(0.12, 0.86, 0.04); g.rotation.z = -0.28; g.rotation.x = -0.08; g.visible = false; turn.add(g); SEASON.hat = g; }
{ // scarf: Blender mesh following the body surface; knit pattern as a tiling bump map; loose ends hang from the knot
  const knit = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.lineCap = 'round';
    const n = 4, s = w / n;                                  // 4x4 "V" stitches per tile
    for (let y = -1; y <= n; y++) for (let x = 0; x < n; x++) [-1, 1].forEach(d => [[0.40, '#555'], [0.28, '#999'], [0.13, '#eee']].forEach(([lw, col]) => {
      c.strokeStyle = col; c.lineWidth = s * lw; c.beginPath(); c.moveTo((y + 0.05) * s, (x + 0.5 + d * 0.33) * s); c.lineTo((y + 0.85) * s, (x + 0.5 + d * 0.12) * s); c.stroke(); })); });
  knit.wrapS = knit.wrapT = THREE.RepeatWrapping; knit.colorSpace = THREE.NoColorSpace; knit.anisotropy = 8;
  const wool = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.95, bumpMap: knit, bumpScale: 2.2, sheen: 0.5, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x9db8d6) });
  const g = new THREE.Group(), ends = new THREE.Mesh(BP.ends, wool); ends.position.copy(BP.at);
  g.add(new THREE.Mesh(BP.loop, wool), new THREE.Mesh(BP.knot, wool), ends); g.userData.ends = ends;
  g.visible = false; turn.add(g); SEASON.scarf = g; }
{ // kagami mochi (new year)
  const g = bp('moch'); g.position.set(-1.35, -0.98, 0.3); g.visible = false; root.add(g); SEASON.mochi = g; }
{ // chocolate box (valentine)
  const g = bp('chco'); g.scale.setScalar(0.85); g.position.set(1.3, -0.98, 0.45); g.rotation.y = -0.4; g.visible = false; root.add(g); SEASON.choco = g; }
{ // pumpkin (halloween)
  const g = bp('pump'); g.position.set(1.3, -0.98, 0.35); g.visible = false; root.add(g); SEASON.pumpkin = g; }
{ // tsukimi dango
  const g = bp('dang'); g.scale.setScalar(0.85); g.position.set(1.3, -0.98, 0.35); g.visible = false; root.add(g); SEASON.dango = g; }
// sakura petals
const petals = [];
{ const pm = new THREE.MeshStandardMaterial({ color: 0xf5c6d3, roughness: 0.8, side: THREE.DoubleSide });
  const geo = new THREE.CircleGeometry(0.05, 10);
  for (let i = 0; i < 28; i++) { const m = new THREE.Mesh(geo, pm); m.scale.set(1, 0.65, 1); m.visible = false; m.userData = { x: (Math.random() - 0.5) * 4, y: Math.random() * 4 - 1.2, z: (Math.random() - 0.5) * 1.5, s: 0.15 + Math.random() * 0.2, p: Math.random() * 6 }; scene.add(m); petals.push(m); } }
// weather particles (app sends {type:'weather', kind}; ?weather=雨|雪 to preview)
const wx = { kind: params.get('weather') || '', rain: [], snow: [] };
{ const rm = new THREE.MeshBasicMaterial({ color: 0x9fb4cc, transparent: true, opacity: 0.45 });
  const rg = new THREE.BoxGeometry(0.008, 0.16, 0.008);
  for (let i = 0; i < 60; i++) { const m = new THREE.Mesh(rg, rm); m.visible = false; m.userData = { x: (Math.random() - 0.5) * 4.4, y: Math.random() * 4.2 - 1.3, z: (Math.random() - 0.5) * 1.6 - 0.3, s: 3.2 + Math.random() * 1.2 }; scene.add(m); wx.rain.push(m); }
  const sm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
  const sg = new THREE.SphereGeometry(0.022, 8, 6);
  for (let i = 0; i < 40; i++) { const m = new THREE.Mesh(sg, sm); m.visible = false; m.userData = { x: (Math.random() - 0.5) * 4.4, y: Math.random() * 4.2 - 1.3, z: (Math.random() - 0.5) * 1.6 - 0.3, s: 0.22 + Math.random() * 0.18, p: Math.random() * 6 }; scene.add(m); wx.snow.push(m); } }
function setWeather(kind) { wx.kind = kind || ''; const r = /雨|雷/.test(wx.kind), sn = /雪/.test(wx.kind); wx.rain.forEach(m => { m.visible = r; }); wx.snow.forEach(m => { m.visible = sn; }); }
function tickWeather(dt, t) {
  if (wx.rain[0].visible) wx.rain.forEach(m => { const u = m.userData; u.y -= dt * u.s; if (u.y < -1.3) { u.y = 2.9; u.x = (Math.random() - 0.5) * 4.4; } m.position.set(u.x, u.y, u.z); });
  if (wx.snow[0].visible) wx.snow.forEach(m => { const u = m.userData; u.y -= dt * u.s; if (u.y < -1.3) { u.y = 2.9; u.x = (Math.random() - 0.5) * 4.4; } m.position.set(u.x + Math.sin(t * 0.7 + u.p) * 0.18, u.y, u.z); });
}
setWeather(wx.kind);
function seasonNow(d) {
  const ov = params.get('season'); if (ov) return { xmas: ov === 'xmas', winter: ov === 'winter' || ov === 'xmas', newyear: ov === 'newyear', valentine: ov === 'valentine', sakura: ov === 'sakura', halloween: ov === 'halloween', tsukimi: ov === 'tsukimi' };
  const m = d.getMonth() + 1, day = d.getDate(), md = m * 100 + day;
  return { xmas: md >= 1220 && md <= 1225, winter: m === 12 || m <= 2, newyear: md >= 101 && md <= 107, valentine: md >= 210 && md <= 214,
    sakura: md >= 325 && md <= 415, halloween: md >= 1025 && md <= 1031, tsukimi: md >= 910 && md <= 925 };
}
let season = seasonNow(new Date());
setInterval(() => { season = seasonNow(new Date()); seasonVis(); }, 10 * 60 * 1000);
function seasonVis() {
  const P = (k) => PROPS[k] && PROPS[k].visible;
  const wrapped = P('blanket'), headBusy = wrapped || P('crown') || P('headphones');
  SEASON.hat.visible = season.xmas && !headBusy;
  SEASON.scarf.visible = season.winter && !wrapped && stateName !== 'sleepy';
  SEASON.mochi.visible = season.newyear; SEASON.choco.visible = season.valentine; SEASON.pumpkin.visible = season.halloween; SEASON.dango.visible = season.tsukimi;
  petals.forEach(p => { p.visible = season.sakura; });
}
function tickSeason(dt, t) {
  if (!season.sakura) return;
  petals.forEach(p => { const u = p.userData; u.y -= dt * u.s; if (u.y < -1.3) { u.y = 2.8; u.x = (Math.random() - 0.5) * 4; }
    p.position.set(u.x + Math.sin(t * 0.8 + u.p) * 0.25, u.y, u.z); p.rotation.set(t * 0.9 + u.p, t * 0.6 + u.p, 0); });
}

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
    case 'note': text('♪', 128, 128, 190, '#4a6582'); break;
    case 'notes': text('♪', 80, 150, 150, '#4a6582'); text('♫', 180, 90, 130, '#6f88a8'); break;
    case 'sweat': {
      g.beginPath(); g.moveTo(128, 40); g.quadraticCurveTo(200, 150, 128, 200); g.quadraticCurveTo(56, 150, 128, 40);
      g.strokeStyle = '#fff'; g.lineWidth = 16; g.stroke(); g.fillStyle = '#8fc8ea'; g.fill(); break;
    }
    case 'swirl': {
      g.strokeStyle = '#fff'; g.lineWidth = 24; const sp = () => { g.beginPath(); for (let a = 0; a < Math.PI * 4; a += 0.12) { const r = 8 + a * 7.5; a ? g.lineTo(128 + Math.cos(a) * r, 128 + Math.sin(a) * r) : g.moveTo(128 + r, 128); } g.stroke(); };
      sp(); g.strokeStyle = '#6a7fa0'; g.lineWidth = 10; sp(); break;
    }
    case 'idea': {
      g.beginPath(); g.arc(128, 105, 62, 0, Math.PI * 2); g.strokeStyle = '#fff'; g.lineWidth = 18; g.stroke(); g.fillStyle = '#f2d76b'; g.fill();
      g.fillStyle = '#8b96a8'; g.fillRect(100, 170, 56, 34); g.strokeStyle = '#fff'; g.lineWidth = 6; g.strokeRect(100, 170, 56, 34); break;
    }
    case 'flower': {
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2; g.beginPath(); g.arc(128 + Math.cos(a) * 46, 128 + Math.sin(a) * 46, 36, 0, Math.PI * 2); g.fillStyle = '#f2b6c6'; g.fill(); }
      g.beginPath(); g.arc(128, 128, 30, 0, Math.PI * 2); g.fillStyle = '#f2d76b'; g.fill(); break;
    }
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
  smug:      { lid: 0.55, tilt: -0.12, mode: 'eye', look: 0.3 },
  wink:      { lid: 0.3,  tilt: 0,     mode: 'wink', look: 0.1 },
  teary:     { lid: 0.4,  tilt: -0.28, mode: 'eye', look: 0, tear: true, irisScale: 1.05 },
  dizzy:     { lid: 0,    tilt: 0,     mode: 'swirl' },
  starry:    { lid: 0.12, tilt: 0,     mode: 'eye', irisScale: 1.08, stars: true },
  glare:     { lid: 0.6,  tilt: 0.32,  mode: 'eye' },
  determined:{ lid: 0.34, tilt: 0.16,  mode: 'eye' },
  worried:   { lid: 0.38, tilt: -0.3,  mode: 'eye', look: -0.1 },
  blank:     { lid: 0,    tilt: 0,     mode: 'dot' },
  content:   { lid: 1,    tilt: 0,     mode: 'arc', blush: true },
  yawn:      { lid: 1,    tilt: 0,     mode: 'line', tear: true },
};
let blink = 0, blinkDrawn = false, lookX = 0, lookY = 0;

function drawFace(ex) {
  const g = fctx; g.clearRect(0, 0, FW, FH);
  g.save(); g.translate(FW / 2, FH * 0.58); g.scale(1.75, 1.75);
  // forehead star (u = 0.5, near top of patch)
  const sx = 0, sy = -105, s = 22;
  g.beginPath(); g.moveTo(sx, sy - s * 1.4); g.quadraticCurveTo(sx, sy, sx + s * 0.8, sy);
  g.quadraticCurveTo(sx, sy, sx, sy + s * 1.4); g.quadraticCurveTo(sx, sy, sx - s * 0.8, sy);
  g.quadraticCurveTo(sx, sy, sx, sy - s * 1.4); g.fillStyle = COL.star; g.fill();

  const lid = Math.min(1, ex.lid + blink * (1 - ex.lid));
  lenses.forEach((l, i) => { l.visible = (ex.mode === 'eye' || (ex.mode === 'wink' && i === 0)) && lid < 0.9; });
  [-1, 1].forEach(side => {
    const cx = side * 118, cy = 8, rw = 72, rh = 68;
    if (ex.mode === 'line' || (ex.mode === 'eye' && lid > 0.95)) {
      g.strokeStyle = COL.lid; g.lineWidth = 16; g.lineCap = 'round';
      g.beginPath(); g.moveTo(cx - 62, cy + 18); g.lineTo(cx + 62, cy + 18); g.stroke(); return;
    }
    if (ex.mode === 'wink' && side === 1) {
      g.strokeStyle = COL.lid; g.lineWidth = 16; g.lineCap = 'round';
      g.beginPath(); g.arc(cx, cy + 50, 70, Math.PI * 1.2, Math.PI * 1.8); g.stroke(); return;
    }
    if (ex.mode === 'swirl') {
      g.strokeStyle = COL.lid; g.lineWidth = 11; g.lineCap = 'round'; g.beginPath();
      for (let a = 0; a < Math.PI * 5; a += 0.15) { const r = 6 + a * 3.6, px = cx + Math.cos(a * side) * r, py = cy + 6 + Math.sin(a * side) * r; a ? g.lineTo(px, py) : g.moveTo(px, py); }
      g.stroke(); return;
    }
    if (ex.mode === 'dot') {
      g.fillStyle = COL.lid; g.beginPath(); g.arc(cx, cy + 10, 17, 0, Math.PI * 2); g.fill(); return;
    }
    if (ex.mode === 'arc') {
      g.strokeStyle = COL.lid; g.lineWidth = 16; g.lineCap = 'round';
      g.beginPath(); g.arc(cx, cy + 50, 70, Math.PI * 1.2, Math.PI * 1.8); g.stroke(); return;
    }
    // eye white + iris, clipped by the upper lid (a tilted line)
    const topY = cy - rh + lid * rh * 2;
    const tiltDy = ex.tilt * 90 * side * -1; // inner corner side = toward center
    { const L = lenses[side < 0 ? 0 : 1], toC = (x, y) => faceDir(FW / 2 + x * 1.75, FH * 0.58 + y * 1.75);
      const p1 = toC(cx - rw, topY - tiltDy), p2 = toC(cx + rw, topY + tiltDy), n = toC(cx, cy);
      const nrm = new THREE.Vector3().subVectors(p2, p1).cross(n).normalize();
      if (nrm.dot(toC(cx, cy + rh + 20).sub(p1)) < 0) nrm.negate();
      L.userData.local.setFromNormalAndCoplanarPoint(nrm, p1); }
    g.save();
    g.beginPath(); g.ellipse(cx, cy, rw, rh, 0, 0, Math.PI * 2); g.clip();
    g.beginPath();
    g.moveTo(cx - rw - 10, topY - tiltDy); g.lineTo(cx + rw + 10, topY + tiltDy);
    g.lineTo(cx + rw + 10, cy + rh + 10); g.lineTo(cx - rw - 10, cy + rh + 10); g.closePath(); g.clip();
    g.fillStyle = '#f4f7fb'; g.fillRect(cx - rw, cy - rh, rw * 2, rh * 2);
    const look = (ex.look || 0) + lookX;
    const ix = cx + look * 30, iy = cy + 6 + lookY * 15, ir = 62 * (ex.irisScale || 1);
    placeLens(lenses[side < 0 ? 0 : 1], ix, iy, ir);
    // iris: deep top, glowing bottom
    const gr = g.createRadialGradient(ix, iy + ir * 0.45, ir * 0.1, ix, iy, ir);
    gr.addColorStop(0, '#d9f3ff'); gr.addColorStop(0.35, '#8cc6e2'); gr.addColorStop(0.75, '#4b84aa'); gr.addColorStop(1, '#264a6a');
    g.beginPath(); g.arc(ix, iy, ir, 0, Math.PI * 2); g.fillStyle = gr; g.fill();
    const sh = g.createLinearGradient(0, iy - ir, 0, iy + ir * 0.1);
    sh.addColorStop(0, 'rgba(18,36,62,0.75)'); sh.addColorStop(1, 'rgba(18,36,62,0)');
    g.fillStyle = sh; g.fill();
    // fine radial fibres
    g.save(); g.beginPath(); g.arc(ix, iy, ir * 0.95, 0, Math.PI * 2); g.clip(); g.strokeStyle = 'rgba(220,245,255,0.22)'; g.lineWidth = 2.5;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 14) { g.beginPath(); g.moveTo(ix + Math.cos(a) * ir * 0.5, iy + Math.sin(a) * ir * 0.5); g.lineTo(ix + Math.cos(a) * ir * 0.92, iy + Math.sin(a) * ir * 0.92); g.stroke(); }
    g.restore();
    // pupil
    const pg = g.createRadialGradient(ix, iy + 2, 0, ix, iy + 6, ir * 0.44);
    pg.addColorStop(0, '#0f2236'); pg.addColorStop(1, 'rgba(24,52,82,0.85)');
    g.beginPath(); g.ellipse(ix, iy + 6, ir * 0.36, ir * 0.42, 0, 0, Math.PI * 2); g.fillStyle = pg; g.fill();
    // lower crescent glow
    g.beginPath(); g.arc(ix, iy + ir * 0.12, ir * 0.78, Math.PI * 0.2, Math.PI * 0.8); g.strokeStyle = 'rgba(205,240,255,0.55)'; g.lineWidth = 7; g.stroke();
    g.beginPath(); g.arc(ix, iy, ir, 0, Math.PI * 2); g.lineWidth = 6; g.strokeStyle = COL.irisLine; g.stroke();
    // highlights
    g.save(); g.shadowColor = 'rgba(255,255,255,0.9)'; g.shadowBlur = 10; g.fillStyle = '#fff';
    g.beginPath(); g.ellipse(ix - ir * 0.34, iy - ir * 0.3, 24, 18, -0.5, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(ix + ir * 0.38, iy + ir * 0.38, 8, 0, Math.PI * 2); g.fill();
    g.beginPath(); g.arc(ix - ir * 0.05, iy - ir * 0.52, 4.5, 0, Math.PI * 2); g.fill();
    g.restore();
    if (ex.stars) {
      const st = (x0, y0, r0) => { g.beginPath(); g.moveTo(x0, y0 - r0); g.quadraticCurveTo(x0, y0, x0 + r0 * 0.7, y0); g.quadraticCurveTo(x0, y0, x0, y0 + r0); g.quadraticCurveTo(x0, y0, x0 - r0 * 0.7, y0); g.quadraticCurveTo(x0, y0, x0, y0 - r0); g.fillStyle = '#fff'; g.fill(); };
      st(ix - ir * 0.26, iy - ir * 0.18, 36); st(ix + ir * 0.32, iy + ir * 0.28, 18);
    }
    g.restore();
    // eyelid bar
    g.strokeStyle = COL.lid; g.lineWidth = 17; g.lineCap = 'round';
    g.beginPath(); g.moveTo(cx - rw - 4, topY - tiltDy); g.lineTo(cx + rw + 4, topY + tiltDy); g.stroke();
    // lower rim
    g.lineWidth = 5; g.beginPath(); g.ellipse(cx, cy, rw, rh, 0, 0.15 * Math.PI, 0.85 * Math.PI); g.stroke();
  });
  if (ex.tear) {
    [-1, 1].forEach(side => {
      const x0 = side * 118 + side * 40, y0 = 70;
      g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo(x0 + 16, y0 + 30, x0, y0 + 40); g.quadraticCurveTo(x0 - 16, y0 + 30, x0, y0);
      g.fillStyle = '#9fd3ee'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke();
    });
  }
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
  thinking:  { face: 'normal', sym: null, prop: ['book'], hold: 'book', motion: 'read' },
  bored:     { face: 'doubt', sym: '...', motion: 'melt' },
  alert:     { face: 'surprised', sym: '!!', motion: 'hop' },
  sleepy:    { face: 'sleepy', sym: 'zzz', prop: ['cushion'], motion: 'sleep' },
  peek:      { face: 'normal', motion: 'peek' },   // peeks in from the left screen edge
  hide:      { face: 'doubt', prop: ['blanket'], motion: 'hide' },
  sigh:      { face: 'doubt', prop: ['puff'], motion: 'sigh' },
  shy:       { face: 'shy', sym: 'heart', motion: 'sway' },
  // tsundere reactions to petting: blushes and looks away instead of accepting it
  tsun:      { face: 'shy', motion: 'tsun' },
  tsun2:     { face: 'shy', sym: 'heart', motion: 'tsun2' },
  relax:     { face: 'normal', sym: 'note', prop: ['mug'], hold: 'mug', motion: 'sip' },
  tea:       { face: 'normal', sym: 'note', prop: ['mug'], hold: 'mug', motion: 'sip' },
  snackhold: { face: 'happy', hold: 'mug', motion: 'sway' },
  work:      { face: 'normal', prop: ['glasses', 'laptop'], hold: 'type', motion: 'type' },
  doubt:     { face: 'doubt', motion: 'tilt' },
  surprised: { face: 'surprised', sym: '!!', motion: 'hop' },
  annoyed:   { face: 'angry', sym: 'anger', motion: 'shake' },
  proud:     { face: 'happy', sym: 'sparkle', prop: ['crown'], motion: 'bounce' },
  faceaway:  { face: 'normal', motion: 'faceaway' },
  sulk:      { face: 'sleepy', sym: 'heart', motion: 'melt' },
  fond:      { face: 'happy', sym: 'heart', prop: ['teddy'], hold: 'teddy', motion: 'sway' },
  gloom:     { face: 'sad', sym: 'gloom', motion: 'droop' },
  sparkle:   { face: 'normal', sym: 'sparkle', motion: 'bounce' },
  // added expressions/motions
  nod:       { face: 'normal', motion: 'nod' },
  deny:      { face: 'doubt', motion: 'headshake' },
  smug:      { face: 'smug', sym: 'sparkle', motion: 'puffup' },
  wink:      { face: 'wink', sym: 'heart', motion: 'sway' },
  teary:     { face: 'teary', motion: 'droop' },
  dizzy:     { face: 'dizzy', sym: 'swirl', motion: 'wobble' },
  excited:   { face: 'starry', sym: 'sparkle', motion: 'jumpjoy' },
  cheer:     { face: 'happy', sym: 'notes', motion: 'cheer' },
  wave:      { face: 'normal', motion: 'wave' },
  stretch:   { face: 'content', motion: 'stretch' },
  shiver:    { face: 'worried', sym: 'sweat', motion: 'shiver' },
  pout:      { face: 'glare', sym: 'anger', motion: 'pout' },
  curious:   { face: 'normal', sym: '?', motion: 'lookaround' },
  spin:      { face: 'happy', sym: 'sparkle', motion: 'spin' },
  bow:       { face: 'content', motion: 'bow' },
  determined:{ face: 'determined', motion: 'pump' },
  worried:   { face: 'worried', sym: 'sweat', motion: 'fidget' },
  blank:     { face: 'blank', sym: '...', motion: 'freeze' },
  dance:     { face: 'content', sym: 'notes', motion: 'dance' },
  idea:      { face: 'starry', sym: 'idea', motion: 'hop' },
  content:   { face: 'content', sym: 'flower', motion: 'sway' },
  yawn:      { face: 'yawn', motion: 'yawn' },
  sneeze:    { face: 'teary', motion: 'sneeze' },
  clap:      { face: 'happy', sym: 'sparkle', motion: 'clap' },
  roll:      { face: 'happy', motion: 'roll' },
  doze:      { face: 'sleepy', sym: 'zzz', motion: 'doze' },
  peekaboo:  { face: 'surprised', motion: 'peekaboo' },
  listen:    { face: 'content', sym: 'notes', prop: ['headphones'], motion: 'listen' },
  salute:    { face: 'determined', motion: 'salute' },
  leap:      { face: 'starry', sym: 'sparkle', motion: 'leap' },
  shrug:     { face: 'doubt', sym: '...', motion: 'shrug' },
  blow:      { face: 'normal', prop: ['wand'], motion: 'blow' },
  // aliases matching the reference sheet labels
  normal: { face: 'normal' }, angry: { face: 'angry', sym: 'anger', motion: 'shake' },
  happy: { face: 'happy', sym: 'heart', motion: 'bounce' }, sad: { face: 'sad', sym: 'gloom', motion: 'droop' },
};
const yawOverride = params.has('yaw') ? parseFloat(params.get('yaw')) : null;
let state = STATES.idle, stateName = 'idle', stateT = 0;

function setEmotion(name) {
  const s = STATES[name]; if (!s) return false;
  state = s; stateName = name; stateT = 0;
  for (const [k, o] of Object.entries(PROPS)) { if (k === 'cookie' || k === 'ball' || k === 'steam') continue; o.visible = !!(s.prop && s.prop.includes(k)); }
  PROPS.laptop.userData.glow.intensity = s.prop && s.prop.includes('laptop') ? 2.2 : 0;
  const wrapped = !!(s.prop && s.prop.includes('blanket'));
  arms.forEach(a => { a.visible = !wrapped; }); feet.forEach(f => { f.visible = !wrapped && !fusedBody; }); tail.visible = !wrapped && !fusedBody;
  if (s.sym) { symCache[s.sym] ||= symbolTex(s.sym); symbol.material.map = symCache[s.sym]; symbol.material.needsUpdate = true; symbol.visible = true; }
  else symbol.visible = false;
  mat.color.set(s.face === 'sad' ? 0x8e94a6 : COL.body); bodyMat.color.copy(mat.color);
  drawFace(EXPR[s.face]);
  seasonVis();
  post({ type: 'state', value: name });
  return true;
}

// idle autonomy: when nobody talks, pick behaviours by time of day
let lastInput = performance.now(), autoNext = 8000;
function autonomy(now) {
  if (grab || dropping) { lastInput = now; return; }
  if (params.has('noauto')) return;
  if (now - lastInput < autoNext) return;
  lastInput = now; autoNext = 9000 + Math.random() * 12000;
  const h = new Date().getHours(), night = h >= 1 && h < 6;
  const table = night ? [['sleepy', 7], ['thinking', 1], ['work', 1], ['hide', 1]]
                      : [['thinking', 3], ['work', 3], ['relax', 2], ['idle', 2], ['bored', 1], ['peek', 1], ['stretch', 1], ['curious', 1], ['content', 0.6], ['dance', affection >= 2 ? 0.5 : 0], ['idea', 0.4], ['yawn', 0.7], ['sneeze', 0.3], ['doze', h >= 22 || h < 7 ? 1.5 : 0.4], ['listen', 0.8], ['shrug', 0.3], ['roll', affection >= 1 ? 0.5 : 0], ['peekaboo', affection >= 3 ? 0.5 : 0], ['leap', affection >= 2 ? 0.3 : 0], ['tsun', affection >= 2 ? 1 : 0], ['fond', affection >= 3 ? 2 : 0]];
  let r = Math.random() * table.reduce((a, b) => a + b[1], 0);
  for (const [n, w] of table) { if ((r -= w) < 0) { setEmotion(n); break; } }
}

// ---------- interactions (snack / tea / play) ----------
// started by the parent page with {type:'action', value}; each runs a short scripted sequence then reports done.
let action = null, affection = 0;
const ACTION_LEN = { snack: 5.5, tea: 6.5, play: 6.5, music: 7, bubble: 7, nap: 7 };
function startAction(name) {
  if (!ACTION_LEN[name]) return;
  action = { name, t: 0, bites: 0, hops: 0 };
  setEmotion({ tea: 'relax', snack: 'question', play: 'alert', music: 'listen', bubble: 'blow', nap: 'yawn' }[name]);
  if (name === 'snack') { PROPS.cookie.visible = true; PROPS.cookie.userData.stage(0); PROPS.cookie.position.set(2.2, 0.2, 1.2); }
  if (name === 'play') { PROPS.ball.visible = true; }
  lastInput = performance.now();
}
function endAction() {
  const n = action.name; action = null;
  PROPS.cookie.visible = false; PROPS.ball.visible = false; PROPS.steam.visible = false;
  setEmotion(n === 'play' ? 'proud' : n === 'music' ? 'content' : n === 'bubble' ? 'clap' : n === 'nap' ? 'stretch' : affection >= 3 ? 'fond' : 'tsun');
  post({ type: 'actionDone', value: n });
}
const _hand = new THREE.Vector3();
function tickAction(dt, t) {
  if (!action) return;
  action.t += dt; const k = action.t;
  if (action.name === 'snack') {
    const c = PROPS.cookie;
    // fly in, held at the mouth, three bites, gone
    const target = _hand.set(root.position.x, -0.32 + root.position.y, 1.12 + scarfOut);
    if (k < 1.0) c.position.lerp(target, Math.min(1, dt * 5));
    else {
      c.position.copy(target);
      if (k > 1.0 && state !== STATES.snackhold) { state = STATES.snackhold; stateName = 'snackhold'; drawFace(EXPR.happy); symbol.visible = false; }
      const bite = Math.floor((k - 1.2) / 0.9);
      if (bite > action.bites && bite <= 3) { action.bites = bite; squish = 1; if (bite < 3) c.userData.stage(bite); dropCrumbs(c.position); }
      if (action.bites >= 3) c.visible = false;
    }
    c.rotation.set(-0.12, Math.sin(t * 2) * 0.28, k < 1 ? (1 - k) * 3 : Math.sin(t * 1.3) * 0.05);
  } else if (action.name === 'tea') {
    PROPS.steam.visible = PROPS.mug.visible;
    PROPS.steam.position.set(root.position.x + 0.05, PROPS.mug.position.y + 0.15 + root.position.y + ((t * 0.4) % 0.3), 1.15 + scarfOut);
    PROPS.steam.material.opacity = 0.45 + Math.sin(t * 3) * 0.2;
  } else if (action.name === 'play') {
    // ball arcs in from the right, Grau headbutts it back three times
    const b = PROPS.ball, cycle = 2.0, i = Math.floor(k / cycle), u = (k % cycle) / cycle;
    if (i < 3) {
      const from = new THREE.Vector3(2.4, 2.2, 1.0), hit = new THREE.Vector3(root.position.x, 1.15, 0.4), away = new THREE.Vector3(-2.4, 2.4, 0.8);
      if (u < 0.5) { const v = u / 0.5; b.position.lerpVectors(from, hit, v); b.position.y += Math.sin(v * Math.PI) * 0.8; }
      else { const v = (u - 0.5) / 0.5; b.position.lerpVectors(hit, away, v); b.position.y += Math.sin(v * Math.PI) * 0.9; }
      b.rotation.z -= dt * 8;
      if (u > 0.4 && u < 0.5) { root.position.y = Math.max(root.position.y, Math.sin((u - 0.4) / 0.1 * Math.PI) * 0.35); }
      if (u >= 0.5 && action.hops <= i) { action.hops = i + 1; squish = 1; }
    } else b.visible = false;
  }
  else if (action.name === 'bubble') {
    if (k > 0.8 && k < 5.4 && t > (action.next || 0) && Math.sin(t * 2.2) > 0) { action.next = t + 0.16; blowBubble(); }
    if (k > 5.5 && stateName === 'blow') setEmotion('sparkle');
  } else if (action.name === 'nap') { if (k > 1.9 && stateName === 'yawn') setEmotion('sleepy'); }
  if (action.t >= ACTION_LEN[action.name]) endAction();
}

// ---------- animation loop ----------
const clock = new THREE.Clock(); let nextBlink = 2, sneezed = false, leapt = false;
function tick() {
  const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime; stateT += dt;
  // blink
  if (state.face !== 'sleepy' && state.face !== 'happy') {
    if (t > nextBlink) { blink = Math.min(1, blink + dt * 14); if (blink >= 1) nextBlink = t + 2.5 + Math.random() * 3.5; }
    else if (blink > 0) blink = Math.max(0, blink - dt * 10);
    if (blink > 0 || blinkDrawn) { drawFace(EXPR[state.face]); blinkDrawn = blink > 0; }
  }
  // base breathing
  let sy = 1 + Math.sin(t * 2.0) * 0.015, sxz = 1 - Math.sin(t * 2.0) * 0.008;
  let y = 0, yaw = 0, roll = 0, pitch = 0, armSwing = Math.sin(t * 2) * 0.05, raise = null, pose = null, rollA = 0, offX = 0;   // pose = [left, right] hand targets
  const m = state.motion, k = stateT;
  switch (m) {
    case 'tilt': roll = 0.1 * Math.min(1, k * 4); break;
    case 'read': pitch = 0.18; armSwing = 0; yaw = Math.sin(t * 0.4) * 0.05; break;
    case 'melt': sy *= 0.8; sxz *= 1.08; y = -0.15; pitch = 0.1; break;
    case 'sleep': sy *= 0.84 + Math.sin(t * 1.1) * 0.03; sxz *= 1.1; y = 0.08; pitch = 0.12; break;
    case 'hide': sy *= 0.9; sxz *= 1.04; y = -0.04; roll = Math.sin(t * 0.9) * 0.03; break;
    case 'type': pitch = 0.14; y = Math.abs(Math.sin(t * 9)) * 0.008; break;
    case 'tsun': yaw = 0.45 + Math.sin(t * 3) * 0.04; roll = -0.04; sy *= 0.97; sxz *= 1.02; break;
    case 'tsun2': yaw = 0.85 + Math.sin(t * 2) * 0.05; roll = -0.06; y = Math.abs(Math.sin(t * 4)) * 0.03; break;
    case 'sip': roll = Math.sin(t * 1.2) * 0.02; break;
    case 'hop': y = Math.max(0, Math.sin(Math.min(k, 0.5) * Math.PI * 2)) * 0.35; break;
    case 'bounce': y = Math.abs(Math.sin(t * 5)) * 0.12; armSwing = 0.4 + Math.sin(t * 10) * 0.2; break;
    case 'shake': roll = Math.sin(t * 40) * 0.04 * Math.max(0, 1 - k); pitch = 0.08; break;
    case 'sway': roll = Math.sin(t * 1.6) * 0.035; break;
    case 'sigh': sy *= 1 - Math.max(0, Math.sin(Math.min(k, 1.5) * Math.PI / 1.5)) * 0.08; break;
    case 'droop': y = -0.06; pitch = 0.22; sy *= 0.95; break;
    case 'peek': yaw = 0.4 + Math.sin(t * 0.8) * 0.06; roll = -0.05; break;
    case 'faceaway': yaw = Math.PI * Math.min(1, k * 2); break;
    case 'nod': pitch = Math.max(0, Math.sin(k * 9)) * 0.22 * Math.max(0, 1 - k / 2.2); break;
    case 'headshake': yaw = Math.sin(k * 12) * 0.35 * Math.max(0, 1 - k / 1.8); break;
    case 'puffup': sy *= 1.04; sxz *= 1.04; pitch = -0.14; roll = 0.05; raise = [0.35, 0.35]; break;
    case 'wobble': roll = Math.sin(t * 4) * 0.12; yaw = Math.cos(t * 4) * 0.12; y = -0.02; break;
    case 'jumpjoy': y = Math.abs(Math.sin(t * 7)) * 0.22; raise = [1.7, 1.7]; sy *= 1 + Math.sin(t * 14) * 0.03; break;
    case 'cheer': y = Math.abs(Math.sin(t * 4.5)) * 0.08; raise = [1.6 + Math.sin(t * 9) * 0.25, 1.6 - Math.sin(t * 9) * 0.25]; break;
    case 'wave': raise = [0, 1.9 + Math.sin(t * 12) * 0.35]; roll = -0.04; break;
    case 'stretch': { const e = Math.max(0, Math.sin(Math.min(k, 2.4) / 2.4 * Math.PI)); sy *= 1 + e * 0.12; sxz *= 1 - e * 0.05; raise = [e * 2.1, e * 2.1]; pitch = -e * 0.12; break; }
    case 'shiver': roll = Math.sin(t * 55) * 0.02; sxz *= 0.97; sy *= 0.97; raise = [-0.3, -0.3]; break;
    case 'pout': sxz *= 1.08 + Math.sin(t * 3) * 0.01; sy *= 0.96; yaw = 0.25; break;
    case 'lookaround': yaw = Math.sin(t * 1.3) * 0.5; roll = Math.sin(t * 1.3 + 1) * 0.04; break;
    case 'spin': yaw = Math.PI * 2 * Math.min(1, k / 1.1); y = Math.sin(Math.min(1, k / 1.1) * Math.PI) * 0.18; break;
    case 'bow': pitch = Math.max(0, Math.sin(Math.min(k, 1.6) / 1.6 * Math.PI)) * 0.45; break;
    case 'pump': raise = [0.2, 1.1 + Math.max(0, Math.sin(t * 6)) * 0.6]; pitch = -0.05; y = Math.max(0, Math.sin(t * 6)) * 0.03; break;
    case 'fidget': roll = Math.sin(t * 2.2) * 0.04; raise = [0.4 + Math.sin(t * 6) * 0.2, 0.4 - Math.sin(t * 6) * 0.2]; break;
    case 'yawn': { const c = k % 4, e = c < 2.4 ? Math.sin(c / 2.4 * Math.PI) : 0; sy *= 1 + e * 0.1; sxz *= 1 - e * 0.03; pitch = -e * 0.2; if (e > 0.25) pose = [null, { x: 0.13, y: -0.2, z: 1.12, s: 0.16 }]; else raise = [e, e]; break; }
    case 'sneeze': { const c = k % 3.6; if (c < 1.5) { const e = c / 1.5; pitch = -0.28 * e * e; sy *= 1 + 0.09 * e; roll = Math.sin(t * 30) * 0.012 * e; } else if (c < 1.95) { pitch = 0.55; sy *= 0.86; sxz *= 1.06; if (!sneezed) { sneezed = true; squish = 1.2; turn.rotation.x += 0.25; } } else sneezed = false; PROPS.puff.visible = c > 1.5 && c < 2.3; break; }
    case 'clap': { const e = Math.abs(Math.sin(t * 9)); y = (1 - e) * 0.04; const h = { x: 0.13 + e * 0.2, y: -0.22, z: 1.1, s: 0.15 }; pose = [h, h]; break; }
    case 'roll': { const u = Math.min(1, k / 1.7), e = u * u * (3 - 2 * u); rollA = -Math.PI * 2 * e; offX = Math.sin(u * Math.PI) * 0.45; y = Math.sin(u * Math.PI) * 0.1; break; }
    case 'doze': { const c = (k % 3.4) / 3.4; if (c < 0.82) { pitch = 0.42 * c * c / 0.67; sy *= 1 - 0.05 * c; } else { pitch = -0.06; y = Math.sin((c - 0.82) / 0.18 * Math.PI) * 0.06; } roll = Math.sin(t * 0.9) * 0.04; break; }
    case 'peekaboo': { const c = k % 3; if (c < 1.5) { const h = { x: 0.385, y: 0.07, z: 1.07, s: 0.285 }; pose = [h, h]; sy *= 0.96; pitch = 0.05; } else { raise = [1.2, 1.2]; y = Math.max(0, Math.sin((c - 1.5) * 5)) * 0.14; } break; }
    case 'listen': roll = Math.sin(t * 3.4) * 0.1; y = Math.abs(Math.sin(t * 3.4)) * 0.05; yaw = Math.sin(t * 1.7) * 0.18; raise = [0.35 + Math.sin(t * 6.8) * 0.3, 0.35 - Math.sin(t * 6.8) * 0.3]; break;
    case 'salute': if (k % 4 < 2.6) { pose = [null, { x: 0.62, y: 0.42, z: 0.82, s: 0.15 }]; pitch = -0.05; sy *= 1.02; } break;
    case 'leap': { const c = k % 1.9; if (c < 0.35) { sy *= 1 - c * 0.6; sxz *= 1 + c * 0.25; } else if (c < 1.15) { const e = Math.sin((c - 0.35) / 0.8 * Math.PI); y = e * 1.0; sy *= 1.06; raise = [1.8 * e, 1.8 * e]; leapt = true; } else if (leapt) { leapt = false; squish = 1.2; } break; }
    case 'shrug': { const e = Math.max(0, Math.sin(Math.min(k % 3.2, 1.8) / 1.8 * Math.PI)); raise = [0.8 * e, 0.8 * e]; roll = 0.09 * e; sy *= 1 - 0.03 * e; yaw = Math.sin(k * 5) * 0.08 * e; break; }
    case 'blow': { const e = Math.max(0, Math.sin(t * 2.2)); pitch = 0.05 + e * 0.07; sxz *= 1 + (1 - e) * 0.015; pose = [null, { x: 0.25, y: -0.6, z: 1.13, s: 0.15 }]; break; }
    case 'freeze': sy *= 1.02; break;
    case 'dance': y = Math.abs(Math.sin(t * 6)) * 0.07; roll = Math.sin(t * 3) * 0.1; raise = [0.8 + Math.sin(t * 6) * 0.5, 0.8 - Math.sin(t * 6) * 0.5]; break;
  }
  if (grab) {   // dangling from the finger: stretched, swinging with the drag velocity
    sy *= 1.07; sxz *= 0.96; roll = Math.max(-0.5, Math.min(0.5, -grab.vx * 0.25)); pitch = 0.08; armSwing = 0.5 + Math.sin(t * 9) * 0.25;
    grab.vx *= Math.max(0, 1 - dt * 4);
    root.position.y += (grab.wy - root.position.y) * Math.min(1, dt * 14);
  } else {
    const wasUp = root.position.y > 0.25;
    root.position.y += (y - root.position.y) * Math.min(1, dt * (dropping ? 9 : 12));
    if (dropping && root.position.y - y < 0.03) { dropping = false; squish = 1.3; const r2 = Math.random(); setEmotion(r2 < 0.35 ? 'annoyed' : r2 < 0.6 ? 'dizzy' : r2 < 0.8 ? 'pout' : 'tsun'); }
  }
  // peek: body half hidden behind the left edge of the screen, looking toward the centre
  if (grab) root.position.x += (grab.wx - root.position.x) * Math.min(1, dt * 14);
  else root.position.x += ((m === 'peek' ? -viewHalfW + 0.15 : m === 'dance' ? Math.sin(t * 3) * 0.25 : offX) - root.position.x) * Math.min(1, dt * (m === 'peek' ? 2.5 : 6));
  shadow.position.x = root.position.x;
  // sip: lift the mug for a moment every 5 s
  const ph = t % 5, sip = m === 'sip' && ph < 1.2 ? Math.sin(ph / 1.2 * Math.PI) : 0;
  PROPS.mug.position.y = -0.5 + sip * 0.38; PROPS.mug.rotation.x = 0.15 - sip * 0.6;
  squish = Math.max(0, squish - dt * 4); sy *= 1 - squish * 0.12; sxz *= 1 + squish * 0.07;
  squash.scale.set(sxz, sy, sxz); squash.position.y = -(1 - sy) * 0.9;
  if (yawOverride !== null) yaw = yawOverride;
  if (performance.now() < gazeUntil) { lookX += (gazeX - lookX) * Math.min(1, dt * 8); lookY += (gazeY - lookY) * Math.min(1, dt * 8); }
  else if (!gesture) { lookX *= Math.max(0, 1 - dt * 2); lookY *= Math.max(0, 1 - dt * 2); }
  turn.rotation.y += (yaw + lookX * 0.15 - turn.rotation.y) * Math.min(1, dt * 6);
  turn.rotation.z += (roll - turn.rotation.z) * Math.min(1, dt * 6);
  turn.rotation.x += (pitch - lookY * 0.06 - turn.rotation.x) * Math.min(1, dt * 6);
  tickSpin(dt); spinG.rotation.set(0, spin.a, rollA);
  // the scarf adds thickness in front: hands and held things move out by the same amount; its loose ends hang straight down and swing
  scarfOut = SEASON.scarf.visible ? 0.155 : 0;
  PROPS.book.position.z = 1.0 + scarfOut * 1.4; PROPS.wand.position.z = 1.24 + scarfOut; PROPS.mug.position.z = 1.08 + scarfOut; PROPS.teddy.position.z = 1.12 + scarfOut;
  if (scarfOut) { const e = SEASON.scarf.userData.ends, f = Math.min(1, dt * 7);
    e.rotation.x += (Math.max(-0.02, -turn.rotation.x + Math.abs(Math.sin(t * 1.7)) * 0.03 - Math.min(0.5, Math.abs(spin.v) * 0.05)) - e.rotation.x) * f;
    e.rotation.z += (Math.max(-0.35, Math.min(0.35, -turn.rotation.z * 0.9 + Math.sin(t * 1.3) * 0.03)) - e.rotation.z) * f; }
  const H = state.hold && HOLD[state.hold];
  arms.forEach((a, i) => {
    const u = a.userData, f = Math.min(1, dt * 8);
    const Q = pose && pose[i], X = Q || H;
    if (Q) a.position.lerp(_v.set(u.s * Q.x, Q.y + 0.06, Q.z + (Q.y < 0 ? scarfOut : 0)), f);
    else if (H) {
      const lift = state.hold === 'mug' ? sip * 0.38 : state.hold === 'type' ? Math.max(0, Math.sin(t * 14 + i * Math.PI)) * 0.06 : 0;
      a.position.lerp(_v.set(u.s * H.x, H.y + lift, H.z + scarfOut), f);
    } else if (raise && raise[i]) {
      const r = Math.max(-0.4, Math.min(2.2, raise[i])) / 2;   // 1 = arm straight up
      a.position.lerp(_v.set(u.base.x + u.s * 0.1 * r, u.base.y + 0.62 * r, u.base.z - 0.08 * r), f);
    } else a.position.lerp(u.base, f);
    a.rotation.x += ((Q ? 0 : H ? H.rx : 0) - a.rotation.x) * f;
    a.rotation.z += ((Q ? 0 : H ? u.s * H.rz : (i ? -1 : 1) * armSwing + (raise ? u.s * raise[i] : 0)) - a.rotation.z) * f;
    // when holding something the nub rounds up into a ball-like hand
    const n = u.nub;
    n.scale.lerp(X ? _v.setScalar(Q && Q.s || 0.15) : u.restScale, f);
    n.position.lerp(X ? _v.set(0, -0.06, 0) : u.restPos, f);
    n.rotation.z += ((X ? 0 : u.restRot) - n.rotation.z) * f;
  });
  if (PROPS.puff.visible) {
    const k2 = (stateT % 2.4) / 2.4;
    PROPS.puff.position.set(1.05 + k2 * 0.5, -0.2 + root.position.y, 0.6);
    PROPS.puff.scale.setScalar(0.25 + k2 * 0.4); PROPS.puff.material.opacity = 1 - k2;
  }
  feet.forEach((f, i) => { f.position.y = grab ? -0.9 + Math.sin(t * 7 + i * Math.PI) * 0.04 : -0.86; });
  if (symbol.visible) { symbol.position.set(0.95, 1.25 + root.position.y + Math.sin(t * 2.5) * 0.05, 0.3); symbol.material.opacity = Math.min(1, stateT * 4); }
  shadow.scale.setScalar(1 - root.position.y * 0.6);
  const ck = composeK + ((composeOn ? 1 : 0) - composeK) * Math.min(1, dt * 5);
  if (Math.abs(ck - composeK) > 1e-4) { composeK = ck; applyCamera(); }
  tickAction(dt, t); tickCrumbs(dt); tickBubbles(dt, t); tickSeason(dt, t); tickWeather(dt, t);
  if (!action) autonomy(performance.now());
  body.updateWorldMatrix(true, false);
  lenses.forEach(l => { l.material.clippingPlanes[0].copy(l.userData.local).applyMatrix4(body.matrixWorld); });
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
let lastPet = 0;
// gaze: sometimes Grau glances at the spot that was touched
let gazeX = 0, gazeY = 0, gazeUntil = 0;
const _p = new THREE.Vector3();
function glanceAt(x, y, prob, ms) {
  if (Math.random() > prob) return;
  _p.set(0, 0.1, 0); root.localToWorld(_p); _p.project(camera);
  const cx = (_p.x + 1) / 2 * innerWidth, cy = (1 - _p.y) / 2 * innerHeight, r = Math.min(innerWidth, innerHeight) * 0.28;
  gazeX = Math.max(-1, Math.min(1, (x - cx) / r)) * 1.1; gazeY = Math.max(-1, Math.min(1, (y - cy) / r)) * 1.2;
  gazeUntil = performance.now() + (ms || 1400);
}
// grab: long press lifts Grau; it follows the finger and drops back on release
let grab = null, dropping = false;
const grabPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0), _w = new THREE.Vector3();
function pointerWorld(x, y) { ndc.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera); return ray.ray.intersectPlane(grabPlane, _w) ? _w : null; }
function moveGrab(x, y) {
  const w = pointerWorld(x, y); if (!w || !grab) return;
  const nx = w.x - grab.ox, ny = Math.max(0, w.y - grab.oy);
  grab.vx += (nx - grab.wx) * 6; grab.wx = Math.max(-viewHalfW + 0.6, Math.min(viewHalfW - 0.6, nx)); grab.wy = Math.min(1.6, ny);
}
function emit(kind, part, count) { if (kind === 'pet' || kind === 'pet_long' || kind === 'hold') lastPet = performance.now(); post({ type: 'touch', kind, part, count }); }
// swipe sideways: turntable. It follows the finger, keeps spinning when flicked, then settles facing front again.
const spin = { a: 0, v: 0, on: false, until: 0, turned: 0, sent: 0 };
const pxPerUnit = () => innerWidth / (2 * viewHalfW);
function tickSpin(dt) {
  if (spin.on) { if (performance.now() - spin.last > 60) spin.v = 0; return; }
  if (!spin.a && !spin.v) return;
  spin.a += spin.v * dt; spin.turned += Math.abs(spin.v * dt); spin.v *= Math.exp(-dt * 1.5);
  if (Math.abs(spin.v) < 2.2) {
    const home = Math.round((spin.a + spin.v * 0.45) / (Math.PI * 2)) * Math.PI * 2;
    if (performance.now() > spin.until || Math.abs(spin.a - home) < 0.5) { if (Math.abs(spin.a - home) < 0.5) spinDone(); spin.v += ((home - spin.a) * 14 - spin.v * 6.5) * dt; if (Math.abs(home - spin.a) < 0.004 && Math.abs(spin.v) < 0.02) { spin.a = 0; spin.v = 0; } }
  }
}
function spinDone() {
  const n = Math.floor(spin.turned / (Math.PI * 2) + 0.15); if (!spin.turned) return; spin.turned = 0;
  if (n >= 1) { if (!action) setEmotion(n >= 3 ? 'dizzy' : 'surprised'); emit(n >= 3 ? 'spin_many' : 'spin', 'body', n); }
}
addEventListener('pointerdown', e => {
  lastInput = performance.now();
  { ndc.set(e.clientX / innerWidth * 2 - 1, -(e.clientY / innerHeight) * 2 + 1); ray.setFromCamera(ndc, camera); const h = ray.intersectObjects(bubbles.filter(b => b.visible && !b.userData.pop), false)[0]; if (h) { h.object.userData.pop = 0.001; return; } }
  const part = hitPart(e.clientX, e.clientY);
  gesture = { part, sx: e.clientX, sy: e.clientY, dir: 0, seg: 0, turns: 0, spin: false, x: e.clientX, y: e.clientY, t: performance.now(), dist: 0, petting: false, held: false };
  spin.v = 0; if (!part) return;
  gesture.holdTimer = setTimeout(() => {
    if (gesture && !gesture.petting && gesture.dist < 14) {
      gesture.held = true; emit('hold', gesture.part, 1);
      const w = pointerWorld(gesture.x, gesture.y);
      if (w && !action) {
        grab = { ox: w.x - root.position.x, oy: w.y - 0.35 - root.position.y, wx: root.position.x, wy: 0.35, vx: 0 };
        setEmotion('surprised'); setTimeout(() => { if (grab) setEmotion('tsun'); }, 700);
      } else setEmotion('tsun');
    }
  }, 650);
});
addEventListener('pointermove', e => {
  lastInput = performance.now();
  if (!gesture) return;
  if (grab) { moveGrab(e.clientX, e.clientY); gesture.x = e.clientX; gesture.y = e.clientY; return; }
  if (gesture.held) return;
  { // sideways and steady -> turn Grau; rubbing back and forth on the body -> petting
    const mx = e.clientX - gesture.x, X = e.clientX - gesture.sx, Y = e.clientY - gesture.sy, s = Math.sign(mx);
    if (s) { if (s !== gesture.dir) { if (Math.abs(gesture.seg) > 14) gesture.turns++; gesture.dir = s; gesture.seg = 0; } gesture.seg += mx; }
    if (!gesture.spin && !gesture.petting && gesture.turns === 0 && Math.abs(X) > 18 && Math.abs(X) > Math.abs(Y) * 1.7) { gesture.spin = true; spin.on = true; if (!spin.a) spin.turned = 0; clearTimeout(gesture.holdTimer); spin.last = performance.now(); }
    if (gesture.spin) {
      if (gesture.part && gesture.turns >= 2 && spin.turned < Math.PI * 3) { gesture.spin = false; spin.on = false; spin.until = 0; spin.turned = 0; spin.v = 0; }
      else { const now = performance.now(), d = mx / pxPerUnit() * 1.25, dt = Math.max(4, now - spin.last) / 1000; spin.a += d; spin.turned += Math.abs(d); spin.v = Math.max(-40, Math.min(40, spin.v * 0.6 + d / dt * 0.4)); spin.last = now; gesture.x = e.clientX; gesture.y = e.clientY; return; }
    }
  }
  if (!gesture.part) return;
  lookX = (e.clientX / innerWidth - 0.5) * 1.2; lookY = (e.clientY / innerHeight - 0.5) * 1.2;
  const d = Math.hypot(e.clientX - gesture.x, e.clientY - gesture.y);
  gesture.x = e.clientX; gesture.y = e.clientY; gesture.dist += d;
  if (gesture.dist > 40 && hitPart(e.clientX, e.clientY)) {
    if (!gesture.petting) {
      gesture.petting = true; clearTimeout(gesture.holdTimer);
      if (performance.now() - petStart > 4000) { petTotal = 0; petStart = performance.now(); }
      if (!petFace) { petFace = true; setEmotion('tsun'); }
    }
    petTotal += d;
    // one 'pet' event per ~350px of stroking; after ~4 strokes it counts as long petting
    const n = Math.floor(petTotal / 350);
    if (n > (gesture.petCount || 0)) { gesture.petCount = n; emit(n >= 4 ? 'pet_long' : 'pet', gesture.part, n); if (n >= 4 && stateName !== 'tsun2') setEmotion('tsun2'); }
  }
});
function endGesture() {
  if (!gesture) return;
  clearTimeout(gesture.holdTimer);
  const g = gesture; gesture = null;
  if (g.spin) { spin.on = false; spin.v *= 0.7; spin.until = performance.now() + 900; if (performance.now() - spin.last > 60) spin.v = 0; return; }
  if (!g.part) return;
  if (grab) { grab = null; dropping = true; lastInput = performance.now(); return; }
  if (g.petting) { setTimeout(() => { petFace = false; }, 1500); return; }
  if (g.held || g.dist > 14 || performance.now() - g.t > 600) return;
  const now = performance.now(); pokes = pokes.filter(x => now - x < 2500); pokes.push(now);
  const n = pokes.length; squish = 1;
  glanceAt(g.x, g.y, n >= 3 ? 0.9 : 0.6, 1500);
  const kind = n >= 5 ? 'poke_many' : n >= 2 ? 'poke_repeat' : 'poke';
  const rnd = Math.random();
  setEmotion(n >= 7 ? 'dizzy' : n >= 5 ? (rnd < 0.5 ? 'annoyed' : 'pout') : n >= 3 ? (rnd < 0.5 ? 'doubt' : 'deny')
    : g.part === 'belly' ? (rnd < 0.3 ? 'blank' : 'surprised') : g.part === 'head' ? (rnd < 0.35 ? 'curious' : 'question') : (rnd < 0.2 ? 'blank' : 'alert'));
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
    // right after petting keep the tsundere face instead of a template's soft emotion
    if (m.type === 'emotion' && performance.now() - lastPet < 3000 && ['fond', 'sulk', 'shy', 'relax', 'happy'].includes(m.value)) return;
    if (m.type === 'compose') { composeOn = !!m.value; return; }
    if (m.type === 'action') { startAction(m.value); return; }
    if (m.type === 'weather') { setWeather(String(m.kind || '')); return; }
    if (m.type === 'affection') { affection = Math.max(0, Math.min(4, m.value | 0)); return; }
    if (m.type === 'emotion' && action) return;
    if (m.type === 'emotion') { setEmotion(m.value); lastInput = performance.now(); }
  } catch {}
}
addEventListener('message', onMessage); document.addEventListener('message', onMessage);

window.grau = { setEmotion, states: Object.keys(STATES), act: startAction, _dbg: { THREE, SEASON, PROPS, arms, turn, body, spin } };

{ const skip = new Set([...petals, ...wx.rain, ...wx.snow, ...crumbs, ...bubbles, ground, shadow, face, ...lenses]);
  scene.traverse(o => { if (o.isMesh && !skip.has(o) && !(o.material && o.material.transparent)) { o.castShadow = true; o.receiveShadow = true; } });
  face.receiveShadow = true; }
setEmotion(params.get('emotion') || 'idle');
tick();
