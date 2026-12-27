// Scarf clipping check: steps every state (and the snack/tea/play actions) on a virtual clock and measures how deep
// scarf vertices get inside the arms and held props. Run: node clip.test.js
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 60, height: 60 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
  await p.addInitScript(() => { let now = 0; const q = []; performance.now = () => now; window.requestAnimationFrame = f => q.push(f);
    WebGL2RenderingContext.prototype.drawElements = () => {}; WebGL2RenderingContext.prototype.drawArrays = () => {};
    window.__step = ms => { now += ms; q.splice(0).forEach(f => f(now)); }; });
  await p.goto('file://' + path.join(__dirname, 'grau3d.html') + '?noauto=1&season=winter');
  const res = await p.evaluate(() => {
    const G = window.grau, { THREE, SEASON, PROPS, arms, turn } = G._dbg, v = new THREE.Vector3(), inv = new THREE.Matrix4(), out = {};
    const parts = []; SEASON.scarf.traverse(o => { if (o.isMesh) parts.push(o); });
    const shapes = m => { m.geometry.computeBoundingBox(); const bb = m.geometry.boundingBox, t = m.geometry.type; return { m, c: bb.getCenter(new THREE.Vector3()), h: bb.getSize(new THREE.Vector3()).multiplyScalar(0.5), t }; };
    const held = ['book', 'mug', 'teddy', 'wand'].map(k => { const a = []; PROPS[k].traverse(o => { if (o.isMesh && true) a.push(shapes(o)); }); return [k, PROPS[k], a]; });
    const nubs = arms.map((a, i) => ['arm' + i, a, [shapes(a.userData.nub)]]);
    const check = name => {
      if (!SEASON.scarf.visible) return; turn.updateWorldMatrix(true, true);
      for (const [k, root, sh] of [...nubs, ...held]) { if (!root.visible) continue;
        for (const s of sh) { inv.copy(s.m.matrixWorld).invert(); const sc = new THREE.Vector3().setFromMatrixScale(s.m.matrixWorld);
          for (const q of parts) { const P = q.geometry.attributes.position; for (let i = 0; i < P.count; i += 2) {
            v.fromBufferAttribute(P, i).applyMatrix4(q.matrixWorld).applyMatrix4(inv).sub(s.c).divide(s.h); let d;
            if (/Box/.test(s.t)) d = Math.min((1 - Math.abs(v.x)) * s.h.x * sc.x, (1 - Math.abs(v.y)) * s.h.y * sc.y, (1 - Math.abs(v.z)) * s.h.z * sc.z);
            else if (/Cyl/.test(s.t)) d = Math.min((1 - Math.hypot(v.x, v.z)) * s.h.x * sc.x, (1 - Math.abs(v.y)) * s.h.y * sc.y);
            else d = (1 - v.length()) * Math.min(s.h.x * sc.x, s.h.y * sc.y, s.h.z * sc.z);
            if (d > 0.004) { const key = name + ' ' + k + ' x ' + parts.indexOf(q); out[key] = Math.max(out[key] || 0, +d.toFixed(3)); } } } } }
    };
    let n = 0; const run = (name, sec) => { for (let i = 0; i < sec * 25; i++) { window.__step(40); if (i > 10 && i % 4 === 0) { check(name); n++; } } };
    for (const s of G.states) { G.setEmotion(s); run(s, 5); G.setEmotion('idle'); for (let i = 0; i < 25; i++) window.__step(40); }
    for (const a of ['snack', 'tea', 'play', 'music', 'bubble', 'nap']) { G.act(a); run('act:' + a, 7); }
    return { n, out };
  });
  console.log('samples', res.n, 'errors', errs); Object.entries(res.out).sort((a, b) => b[1] - a[1]).forEach(e => console.log(...e));
  const bad = errs.length || Object.values(res.out).some(d => d > 0.03); console.log(bad ? 'FAILED' : 'ALL OK'); await b.close(); process.exit(bad ? 1 : 0);
})();
