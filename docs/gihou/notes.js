// 資料室。手元の Markdown を取り込んで読む。中身はこのアプリの配布物に含めず、端末の IndexedDB と、Claude の中では本人だけの保存領域に置く。
import { fold } from './kanji.js';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const CHUNK = 60000; // 1書類の上限 256KiB に収まる字数
export const hash = (s) => { let h = 5381; for (const c of s) h = (h * 33 + c.codePointAt(0)) >>> 0; return h.toString(36); };
export const titleOf = (text, name = '') => (/^#\s+(.+)$/m.exec(text)?.[1] || name.replace(/\.(md|markdown|txt)$/i, '')).trim() || '無題';
export const split = (id, n, text, at) => { const a = []; for (let i = 0; i < text.length; i += CHUNK) a.push(text.slice(i, i + CHUNK)); return a.map((t, i) => ({ id: `${id}-${i}`, d: { note: id, n, i, c: a.length, at, t } })); };
export function join(parts) {
  const by = {}; for (const p of parts) { const k = p.note + ':' + p.at; (by[k] ??= []).push(p); }
  const out = {}; for (const l of Object.values(by)) { const f = l[0]; if (l.length === f.c && !(out[f.note]?.at > f.at)) out[f.note] = { id: f.note, n: f.n, at: f.at, text: l.sort((a, b) => a.i - b.i).map((x) => x.t).join('') }; }
  return Object.values(out);
}

/* ---------- 読み解き ---------- */
const plain = (s) => s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*/g, '');
const STAR = /\s*([★☆]{5})\s*$/;
// 見出しの下の本文を項目に分ける。年の見出しは区分として扱い、その下の見出しを項目にする。
export function outline(text) {
  const secs = []; let sec, group = '', e;
  const open = (h, lv) => { const s = STAR.exec(h)?.[1] || ''; e = { h: plain(h.replace(STAR, '')).trim(), s, k: s ? (s.match(/★/g) || []).length : 0, g: group, lv, b: [] }; sec.items.push(e); };
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const m = /^(#{1,6})\s+(.+)$/.exec(line), lv = m?.[1].length;
    if (lv === 1) continue;
    if (lv === 2 || !sec) { group = ''; e = null; sec = { h: m ? plain(m[2]) : 'はじめに', b: [], items: [] }; secs.push(sec); if (m) continue; }
    if (lv === 3) { if (/^\d{4}年$/.test(m[2].trim())) { group = m[2].trim(); e = null; continue; } open(m[2], 3); group = ''; continue; }
    if (lv === 4 && group) { open(m[2], 4); continue; }
    (e || sec).b.push(line);
  }
  for (const s of secs) for (const x of s.items) x.f = fold(x.h + '\n' + plain(x.b.join('\n')));
  for (const s of secs) s.f = fold(plain(s.b.join('\n')));
  return secs.filter((s) => s.items.length || s.b.some((l) => l.trim()));
}
const inline = (s) => {
  const keep = [], hold = (h) => `\u0000${keep.push(h) - 1}\u0000`;
  const link = (u, t) => hold(`<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`);
  s = s.replace(/\u0000/g, '').replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, (_, t, u) => link(u, plain(t))).replace(/https?:\/\/[^\s)）、。<>"]+/g, (u) => link(u, u));
  return esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\u0000(\d+)\u0000/g, (_, i) => keep[i]);
};
export function html(lines) {
  let out = '', para = [], list = '', tab = [];
  const end = () => { if (para.length) out += `<p>${para.map(inline).join('<br>')}</p>`; if (list) out += `</${list}>`; if (tab.length) out += `<div class="tw"><table>${tab.map((r, i) => `<tr>${r.map((c) => (i ? `<td>${inline(c)}</td>` : `<th>${inline(c)}</th>`)).join('')}</tr>`).join('')}</table></div>`; para = []; list = ''; tab = []; };
  for (const l of lines) {
    let m;
    if (!l.trim()) { if (!list) end(); continue; }
    if ((m = /^(#{3,6})\s+(.+)$/.exec(l))) { end(); out += `<h3>${inline(m[2])}</h3>`; }
    else if ((m = /^\s*(-|\d+\.)\s+(.+)$/.exec(l))) { const k = m[1] === '-' ? 'ul' : 'ol'; if (list !== k) { end(); list = k; out += `<${k}>`; } out += `<li>${inline(m[2])}</li>`; }
    else if (/^\|.*\|\s*$/.test(l)) { if (!tab.length) end(); if (!/^\|[\s:|-]+\|\s*$/.test(l)) tab.push(l.trim().slice(1, -1).split('|').map((c) => c.trim())); }
    else { if (list || tab.length) end(); para.push(l); }
  }
  end(); return out;
}
export const lead = (e) => plain((e.b.find((l) => l.trim() && !/^(\||-|#|\[\d{4}-|出典|\*\*)/.test(l.trim())) || e.b.find((l) => l.trim()) || '')).slice(0, 90);

/* ---------- 保存 ---------- */
let notes = [], remote = null, index = null, onChange = () => {};
export let state = '';
export const list = () => notes;
const db = () => new Promise((ok, ng) => { const r = indexedDB.open('gihou', 1); r.onupgradeneeded = () => r.result.createObjectStore('notes', { keyPath: 'id' }); r.onsuccess = () => ok(r.result); r.onerror = () => ng(r.error); });
const tx = async (mode, fn) => { const d = await db(); try { return await new Promise((ok, ng) => { const t = d.transaction('notes', mode), r = fn(t.objectStore('notes')); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => ng(t.error); }); } finally { d.close(); } };
const save = async (n) => { try { await tx('readwrite', (s) => s.put({ id: n.id, n: n.n, at: n.at, text: n.text, sent: !!n.sent })); return true; } catch { return false; } };
const hold = (n) => { notes = [...notes.filter((x) => x.id !== n.id), { ...n, secs: outline(n.text) }].sort((a, b) => a.n.localeCompare(b.n, 'ja')); };
const send = async (x) => { const l = split(x.id, x.n, x.text, x.at); for (const p of l) await remote.doc(p.id).set(p.d); await clean(x.id, l.length); await index.doc(x.id).set({ n: x.n, at: x.at, c: l.length }); hold({ ...x, sent: true }); await save({ ...x, sent: true }); };
const say = (s) => { state = s; onChange(); };

let isReady; export const ready = new Promise((ok) => { isReady = ok; });
export async function start(cb) {
  onChange = cb;
  try { for (const n of (await tx('readonly', (s) => s.getAll())) || []) hold(n); if (notes.length) onChange(); } catch { /* 端末に置けない環境では、開くたびに読み直す */ }
  isReady();
  if (!globalThis.claude?.use) { const s = shelf(); if (s?.k && s.v !== SHELF) await unlock(s.k); return; }
  try {
    const [d, user] = await Promise.all([claude.use('db'), claude.use('user')]), uid = d && user && await user.id(); if (!uid) return;
    remote = d.collection(`data/users/${uid}/lists/notes`);
    index = d.collection(`data/users/${uid}/lists/noteindex`);
    if (!notes.length) say('資料を読み込んでいる');
    // 本文は合わせて数MBあり、一度には読みきれない。目録だけを読み、手元に無い資料を一冊ずつ取りに行く。
    const snap = await index.get(), all = snap.docs.map((x) => ({ id: x.id, ...x.data() }));
    if (!snap.metadata?.fromCache) for (const n of notes.filter((x) => x.sent && !all.some((g) => g.id === x.id))) await drop(n.id);
    const want = all.filter((g) => !(notes.find((x) => x.id === g.id)?.at >= g.at)); let miss = 0;
    for (const [i, g] of want.entries()) {
      say(`資料を読み込んでいる（${i + 1}／${want.length}）`);
      const parts = await Promise.all(Array.from({ length: g.c }, (_, k) => remote.doc(`${g.id}-${k}`).get())).catch(() => []);
      const [got] = join(parts.map((x) => x.data()).filter(Boolean));
      if (got) { const n = { ...got, sent: true }; hold(n); await save(n); } else miss++;
    }
    for (const n of notes.filter((x) => !x.sent)) await send(n); // つながる前に取り込んだもの
    say(miss ? `${miss}件の資料を読めなかった。開き直すと、もう一度読みに行く` : '');
  } catch { say('同期した資料を読めなかった。開き直すか、下から取り込む'); }
}
// 同梱の資料。配布物には暗号で入れてあり、鍵つきのリンクを一度開いた端末でだけ読める。
const SHELF = 2, SK = 'gihou:shelf';
const shelf = () => { try { return JSON.parse(localStorage.getItem(SK)); } catch { return null; } };
export async function unlock(k) {
  say('同梱の資料を開いている');
  try {
    const raw = Uint8Array.from(atob(k.trim().replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const key = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
    const r = await fetch(new URL('data/shelf.bin', import.meta.url)); if (!r.ok) throw Error('fetch');
    const buf = new Uint8Array(await r.arrayBuffer()), zip = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.slice(0, 12) }, key, buf.slice(12));
    const docs = JSON.parse(await new Response(new Blob([zip]).stream().pipeThrough(new DecompressionStream('gzip'))).text()); let kept = true;
    for (const d of docs) { const n = { id: hash(d.n), n: d.n, at: d.at, text: d.text }; hold(n); kept = await save(n) && kept; }
    try { localStorage.setItem(SK, JSON.stringify({ k, v: kept ? SHELF : 0 })); } catch { /* 次に開いたとき、もう一度リンクから入れる */ }
    say(kept ? '' : 'この端末に保存できなかった。閉じるまでは読める'); return true;
  } catch { say('同梱の資料を開けなかった。リンクが途中で切れていないか確かめる'); return false; }
}
async function drop(id) { notes = notes.filter((x) => x.id !== id); try { await tx('readwrite', (s) => s.delete(id)); } catch { /* 端末に無い */ } }
async function clean(id, keepN) { const c = (await index.doc(id).get()).data()?.c || 0; for (let i = keepN; i < c; i++) await remote.doc(`${id}-${i}`).delete(); }
export async function add(file) {
  const text = (await file.text()).replace(/^\uFEFF/, ''); if (!text.trim() || text.includes('\u0000')) throw Error('文字の資料ではない');
  const l = text.split(/^<!-- 次の資料 -->\s*$/m).filter((t) => t.trim()); let ok = true; // 一つのファイルに複数の資料をまとめられる
  for (const t of l) ok = await put(t.trim() + '\n', titleOf(t, file.name)) && ok;
  return ok;
}
async function put(text, n) {
  const x = { id: hash(n), n, at: Date.now(), text }; hold(x);
  const kept = await save(x);
  if (remote) { try { await send(x); } catch { return kept; } }
  return kept || !!remote;
}
export async function remove(id) { if (remote) { await clean(id, 0); await index.doc(id).delete(); } await drop(id); }
