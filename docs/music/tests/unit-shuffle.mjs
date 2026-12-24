// シャッフルの質を数で確かめる。ブラウザ不要: node docs/music/tests/unit-shuffle.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../js/shuffle.js', import.meta.url), 'utf8');
const { smartOrder } = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'));

const H = 3600000, NOW = 1e12, N = 500;
const mk = (artists) => artists.flatMap(([a, n]) => Array.from({ length: n }, (_, i) => ({ id: `${a}-${i}`, artist: a, album: `${a}LP` })));
const plain = (ts) => { const r = ts.map((t) => t.id); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; };
const adj = (ids) => ids.filter((id, i) => i && id.split('-')[0] === ids[i - 1].split('-')[0]).length;
const avg = (f) => { let s = 0; for (let i = 0; i < N; i++) s += f(); return s / N; };
let n = 0;
const step = (name, f) => { const d = f(); n++; console.log('PASS -', name, d || ''); };

const lib = mk([['Ado', 15], ['YOASOBI', 10], ['Ava', 10], ['Kik', 8], ['Mika', 8], ['Luz', 7]]); // 58曲
step('曲が抜けたり重なったりしない', () => {
  for (let i = 0; i < N; i++) assert.deepEqual(smartOrder(lib, null, NOW).sort(), lib.map((t) => t.id).sort());
});
step('同じアーティストが続かない', () => {
  const a = avg(() => adj(plain(lib))), b = avg(() => adj(smartOrder(lib, null, NOW)));
  assert.equal(b, 0);
  return `(58曲あたり 前 ${a.toFixed(1)}回 → ${b}回)`;
});
step('半分が同じアーティストでも、続かずに置ける', () => {
  const t = mk([['Ado', 10], ['X', 5], ['Y', 5]]);
  for (let i = 0; i < N; i++) assert.equal(adj(smartOrder(t, null, NOW)), 0);
});
step('直前の曲と同じアーティストから始まらない', () => {
  for (let i = 0; i < N; i++) assert.ok(!smartOrder(lib, lib[0], NOW)[0].startsWith('Ado-'));
});
step('最近聴いた曲は後ろに回る', () => {
  const t = lib.map((x, i) => ({ ...x, lastPlayed: i % 4 === 0 ? NOW - 3 * H : 0 }));
  const rec = new Set(t.filter((x) => x.lastPlayed).map((x) => x.id));
  const head = (ids) => ids.slice(0, 15).filter((id) => rec.has(id)).length;
  const a = avg(() => head(plain(t))), b = avg(() => head(smartOrder(t, null, NOW)));
  assert.ok(b < a / 2, `${a} -> ${b}`);
  return `(最初の15曲に混じる数 前 ${a.toFixed(1)}曲 → ${b.toFixed(1)}曲)`;
});
step('毎回ちがう並びで、1曲目も偏らない', () => {
  const firsts = new Set(Array.from({ length: N }, () => smartOrder(lib, null, NOW)[0]));
  assert.ok(firsts.size > 50, `1曲目の種類=${firsts.size}`);
});
step('アーティスト不明・1曲・0曲・1人だけでも壊れない', () => {
  assert.equal(smartOrder(mk([['不明', 30]]), null, NOW).length, 30);
  assert.equal(smartOrder(mk([['Ado', 9]]), null, NOW).length, 9);
  assert.equal(smartOrder([{ id: 'a' }]).length, 1);
  assert.deepEqual(smartOrder([]), []);
});
step('5000曲でも待たされない', () => {
  const t = Array.from({ length: 5000 }, (_, i) => ({ id: 's' + i, artist: 'a' + (i % 800), album: 'b' + (i % 900) }));
  const t0 = performance.now(); smartOrder(t); const ms = performance.now() - t0;
  assert.ok(ms < 1500, `${ms}ms`);
  return `(${Math.round(ms)}ms)`;
});
console.log(`\n${n} passed, 0 failed`);
