// 使い方: node tools/gihou/verify.mjs <本文フォルダ...> --en <英文フォルダ>
// 1. 引用が原典の本文に一字一句あるか  2. 技法どうしのリンク切れ  3. 作家の計測値を作り直す
// 本文フォルダには、青空文庫のテキストからルビ・注記を除いたもの（書名で始まる .txt）を置く。
import fs from 'node:fs'; import path from 'node:path';
const D = new URL('../../docs/gihou/', import.meta.url);
const load = (f) => import(new URL(f, D));
const [{ TERMS1, CATS }, { TERMS2 }, { TERMS3 }, { SOURCES }, { AUTHORS, MEASURE, REGIONS }, { ERAS }, { FIXES }, { measure }] = await Promise.all(
  ['data/terms1.js', 'data/terms2.js', 'data/terms3.js', 'data/sources.js', 'data/authors.js', 'data/eras.js', 'data/fixes.js', 'measure.js'].map(load));
const args = process.argv.slice(2), i = args.indexOf('--en'), en = args[i + 1], ja = args.slice(0, i);
const files = ja.flatMap((d) => fs.readdirSync(d).map((f) => [f, path.join(d, f)]));
const cache = {}, norm = (s) => s.replace(/[\s　]+/g, '');
const text = (k) => cache[k] ??= k.startsWith('en:') ? fs.readFileSync(path.join(en, k.slice(3)), 'latin1') : (() => { const f = files.find(([n]) => n.startsWith(k)); if (!f) throw Error('本文なし ' + k); return fs.readFileSync(f[1], 'utf8'); })();
const T = [...TERMS1, ...TERMS2, ...TERMS3], ids = new Set(T.map((t) => t.id)); let bad = 0, q = 0;
const err = (...a) => { bad++; console.log('NG', ...a); };
if (ids.size !== T.length) err('id重複');
for (const t of T) {
  for (const k of ['id', 'c', 'n', 'y', 'o', 'd', 'e', 'x', 'p', 'w']) if (!t[k]) err(t.id, k, 'が空');
  if (!CATS.some(([c]) => c === t.c)) err(t.id, 'cat');
  for (const r of t.r) if (!ids.has(r) || r === t.id) err(t.id, 'リンク切れ', r);
  for (const [s, body, why, tr] of t.q) { q++; if (!SOURCES[s]) { err(t.id, '出典なし', s); continue; }
    const k = SOURCES[s][3]; if (!why || (k.startsWith('en:') && !tr)) err(t.id, '解説か訳なし', s);
    if (!norm(text(k)).includes(norm(body))) err(t.id, s, '原典にない:', body); }
}
for (const a of AUTHORS) { if (!REGIONS.includes(a.g)) err(a.id, a.g); for (const r of a.t) if (!ids.has(r)) err(a.id, r); }
for (const e of ERAS) for (const r of e.r) if (!ids.has(r)) err(e.id, r);
for (const f of FIXES) for (const r of f.t) if (!ids.has(r)) err(f.id, r);
// 教科書・プロット・逆引き（増補）・作家の詳細・文献の参照切れ
const [{ BOOK, PARTS }, { FIXES2 }, { PLOTS, WORKS }, { DETAIL }, { REFS }] = await Promise.all(['data/book.js', 'data/fixes2.js', 'data/plots.js', 'data/authors2.js', 'data/refs.js'].map(load));
const fx = new Set([...FIXES, ...FIXES2].map((f) => f.id)), bk = new Set(BOOK.map((b) => b.id));
if (fx.size !== FIXES.length + FIXES2.length) err('逆引きのid重複');
for (const o of [...BOOK, ...PLOTS]) for (const r of o.r) if (!ids.has(r)) err(o.id, r);
for (const b of BOOK) { if (!PARTS[b.p]) err(b.id, '部'); for (const f of b.f) if (!fx.has(f)) err(b.id, f); }
for (const f of FIXES2) { if (!bk.has(f.b)) err(f.id, f.b); for (const r of f.t) if (!ids.has(r)) err(f.id, r); }
for (const a of AUTHORS) if (DETAIL[a.id]?.length !== 4) err(a.id, '詳細なし');
const keys = new Set([...[...ids].map((x) => 't-' + x), ...[...bk].map((x) => 'b-' + x), ...[...fx].map((x) => 'f-' + x), ...AUTHORS.map((a) => 'a-' + a.id), ...[...PLOTS, ...WORKS].map((x) => 's-' + x.id)]);
const { BOOKS } = await load('data/books.js'); for (const x of BOOKS) { for (const k of ['t', 'j', 'y', 'c']) if (!x[k]) err(x.t, k, 'が空'); if (!x.n.startsWith('https://ndlsearch.ndl.go.jp/books/')) err(x.t, 'url'); for (const r of x.r) if (!keys.has(r)) err(x.t, r); }
const { MANUALS, CLASSICS } = await load('data/classics.js'); const cid = new Set();
for (const x of CLASSICS) { if (cid.has(x.id)) err(x.id, 'id重複'); cid.add(x.id); if (!MANUALS[x.b]) err(x.id, x.b); for (const k of ['m', 'h', 'q', 'k', 'u']) if (!x[k]) err(x.id, k, 'が空'); for (const r of x.r) if (!keys.has(r)) err(x.id, r); }
for (const x of REFS) { for (const k of ['t', 'a', 'j', 'y', 'u', 'g']) if (!x[k]) err(x.t, k, 'が空'); if (!/^https:/.test(x.u)) err(x.t, 'url'); for (const r of x.r) if (!keys.has(r)) err(x.t, r); }
const { PRIZES } = await load('data/prizes.js'); for (const x of PRIZES) { if (!(x.min < x.max) || !/^\d{4}-\d\d-\d\d$/.test(x.end) || x.past.length !== 3 || !x.say.length || ['net', 'doujin', 'self', 'other'].some((k) => x.ng?.[k] === undefined) || !x.think.length) err(x.id, '賞の欄'); for (const u of [...x.u.map((y) => y[1]), ...x.say.map((y) => y[2])]) if (u && !u.startsWith('https://')) err(x.id, 'url'); }
{ const { readFileSync } = await import('node:fs'), b = readFileSync(new URL('../../docs/gihou/data/shelf.bin', import.meta.url)); if (b.length < 1000 || b.includes('三角猫') || b.subarray(12, 14).equals(Buffer.from([0x1f, 0x8b]))) err('shelf.bin', '暗号になっていない'); }
console.log(`教科書${BOOK.length} 逆引き増補${FIXES2.length} 型${PLOTS.length} 解剖${WORKS.length} 文献${REFS.length} 先人の作法${CLASSICS.length}`);
const M = {};
for (const [k, fs_] of Object.entries(MEASURE)) { if (!AUTHORS.some((a) => a.id === k)) err('計測', k);
  const m = measure(fs_.map(text).join('\n')); for (const x in m) m[x] = +m[x].toFixed(4); M[k] = { ...m, w: fs_.map((f) => f.replace(/（.*/, '')) }; }
fs.writeFileSync(new URL('data/metrics.js', D), 'export const METRICS = ' + JSON.stringify(M, null, 0).replace(/},/g, '},\n') + ';\n');
console.log(`技法${T.length} 引用${q} 作家${AUTHORS.length} 流れ${ERAS.length} 逆引き${FIXES.length} / 不備${bad}`);
console.table(Object.fromEntries(Object.entries(M).map(([k, m]) => [k, { avg: m.avg, cv: m.cv, short: m.short, kanji: m.kanji, talk: m.talk, simile: m.simile, run: m.run }])));
process.exit(bad ? 1 : 0);
