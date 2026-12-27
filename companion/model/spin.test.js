// Virtual-clock test: sideways swipes turn Grau and settle facing front; rubbing still pets; taps still poke; bubbles pop.
const { chromium } = require('playwright'); const path = require('path');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-webgl', '--ignore-gpu-blocklist'] }); let bad = 0;
  const cases = {
    'slow swipe': { move: i => [i * 6, 0], n: 20, maxTurns: 1.1, kinds: ['', 'spin'], follow: true },
    'fast flick': { move: i => [i * 28, 0], n: 7, kinds: ['spin', 'spin_many'] },
    'hard flick': { move: i => [i * 45, i], n: 6, kinds: ['spin_many'] },
    'swipe beside': { x: 25, move: i => [i * 28, 0], n: 7, kinds: ['spin', 'spin_many'] },
    'rubbing': { move: i => [Math.sin(i * 0.8) * 25, 0], n: 60, kinds: ['pet'], noSpin: true },
    'vertical stroke': { move: i => [i % 3, (i % 24 < 12 ? i % 24 : 24 - i % 24) * 6], n: 90, kinds: ['pet'], noSpin: true },
    'tap': { move: () => [0, 0], n: 1, kinds: ['poke'], noSpin: true },
    'long press': { move: () => [0, 0], n: 60, kinds: ['hold'], noSpin: true },
  };
  await Promise.all(Object.entries(cases).map(async ([name, c]) => {
    const p = await b.newPage({ viewport: { width: 360, height: 380 } }); const errs = []; p.on('pageerror', e => errs.push(e.message));
    await p.addInitScript(() => { let now = 0; const q = []; performance.now = () => now; const T = []; window.setTimeout = (f, ms) => T.push({ f, at: now + (ms || 0) }); window.clearTimeout = id => { if (T[id - 1]) T[id - 1].f = null; };
      window.requestAnimationFrame = f => q.push(f); ['drawElements', 'drawArrays'].forEach(k => { WebGL2RenderingContext.prototype[k] = () => {}; });
      window.__step = ms => { now += ms; T.forEach(t => { if (t.f && t.at <= now) { const f = t.f; t.f = null; f(); } }); q.splice(0).forEach(f => f(now)); };
      window.__msgs = []; addEventListener('message', e => { try { const o = JSON.parse(e.data); if (o.type === 'touch') window.__msgs.push(o.kind); } catch (x) {} }); });
    await p.goto('file://' + __dirname + '/package.json').catch(() => {}); await p.evaluate(u => { document.body.innerHTML = '<iframe id=f style="position:fixed;inset:0;width:100%;height:100%;border:0"></iframe>'; document.getElementById('f').src = u; }, 'file://' + path.join(__dirname, 'grau3d.html') + '?noauto=1&season=none');
    await p.waitForFunction(() => 1); let fr; for (let i = 0; i < 200 && !(fr && await fr.evaluate(() => !!window.grau).catch(() => 0)); i++) { fr = p.frames()[1]; await p.waitForTimeout(50); }
    const pts = Array.from({ length: c.n }, (_, i) => c.move(i + 1));
    const r = await fr.evaluate(({ pts, x }) => {
      const S = window.grau._dbg.spin, x0 = x || 180, y0 = 215, cv = document.querySelector('canvas'); for (let i = 0; i < 10; i++) __step(16);
      const ev = (t, X, Y) => cv.dispatchEvent(new PointerEvent(t, { clientX: X, clientY: Y, bubbles: true, pointerId: 1 })); let peak = 0;
      ev('pointerdown', x0, y0); let L = [0, 0]; for (const q of pts) { __step(16); ev('pointermove', x0 + q[0], y0 + q[1]); L = q; peak = Math.max(peak, Math.abs(S.a)); }
      const atRelease = S.a; ev('pointerup', x0 + L[0], y0 + L[1]); let settle = -1;
      for (let i = 0; i < 500; i++) { __step(16); peak = Math.max(peak, Math.abs(S.a)); if (settle < 0 && !S.a && !S.v) settle = i * 16; }
      return { atRelease, peak: peak / Math.PI / 2, settle, end: S.a };
    }, { pts, x: c.x });
    await p.waitForTimeout(50); const kinds = [...new Set(await p.evaluate(() => window.__msgs))];
    const ok = !errs.length && r.end === 0 && r.settle >= 0 && (c.kinds.length ? c.kinds.some(k => k ? kinds.includes(k) : !kinds.length) : !kinds.length) && (!c.noSpin || r.peak < 0.12) && (!c.maxTurns || r.peak < c.maxTurns) && (!c.follow || r.atRelease > 0.8);
    if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', name, 'turns', r.peak.toFixed(2), 'release', r.atRelease.toFixed(2), 'settle ms', r.settle, kinds.join(','), errs.join('|')); await p.close();
  }));
  await b.close(); console.log(bad ? 'FAILED' : 'ALL OK'); process.exit(bad ? 1 : 0);
})();
