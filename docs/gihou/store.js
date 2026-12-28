// 書き込んだものの保存。Claude の中で開いたときは db に置いて端末間で同期し、単体で開いたときは端末内に置く。
// 書類の種類: t-<技法id> {fav,done,note} / e-… 用例 / d-… 練習 / o-… 自分の項目 / b-<章id> 教科書の済 / p-… 自作の弱点 / r-… 応募する作品 / u-… AIの使用記録
const K = 'gihou:docs', P = 'gihou:pend';
const read = (k, v) => { try { return JSON.parse(localStorage.getItem(k)) ?? v; } catch { return v; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } };
let docs = read(K, {}), pend = new Set(read(P, [])), remote = null, busy = false, onChange = () => {};
const hosted = !!globalThis.claude?.use;
export let status = hosted ? '同期の準備中' : 'この端末の中だけに保存';
const setStatus = (s) => { if (s !== status) { status = s; onChange('status'); } };
const keep = () => { const ok = write(K, docs); write(P, [...pend]); return ok; };

export const get = (id) => docs[id];
export const all = (prefix) => Object.entries(docs).filter(([k]) => k.startsWith(prefix)).map(([id, d]) => ({ id, ...d })).sort((a, b) => (b.at || 0) - (a.at || 0));
export function put(id, data) { docs = { ...docs, [id]: { ...data, at: data.at || Date.now() } }; mark(id); }
export function del(id) { const { [id]: _, ...rest } = docs; docs = rest; mark(id); }
export const newId = (p) => p + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function mark(id) { if (hosted) pend.add(id); if (!keep() && !remote) setStatus('保存できていません（端末の保存領域が使えない）'); flush(); }

async function flush() {
  if (!remote || busy) return; busy = true;
  try {
    while (pend.size) {
      const id = [...pend][0], d = docs[id], ref = remote.db.doc(remote.path + '/' + id);
      if (d) await ref.set(d); else await ref.delete();
      if (docs[id] === d) pend.delete(id);
      keep();
    }
    setStatus('同期済み');
  } catch { setStatus('未送信あり。次に開いたときに送り直す'); }
  busy = false;
}
export async function start(cb) {
  onChange = cb; if (!hosted) return;
  const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]).catch(() => []);
  const uid = db && user && await user.id();
  if (!uid) return setStatus('同期なし。この端末の中だけに保存');
  const path = 'data/users/' + uid;
  db.collection(path).onSnapshot((snap) => {
    if (snap.metadata?.fromCache && !snap.docs.length) return;
    const next = {}; for (const d of snap.docs) next[d.id] = d.data();
    for (const id of pend) { if (docs[id]) next[id] = docs[id]; else delete next[id]; }
    const same = JSON.stringify(next) === JSON.stringify(docs);
    docs = next; keep(); remote = { db, path }; if (!pend.size) setStatus('同期済み'); flush(); if (!same) onChange('data');
  }, () => setStatus('同期に失敗。この端末の中だけに保存'));
}
export const dump = () => JSON.stringify({ app: 'gihou', docs }, null, 1);
export function load(text) {
  const j = JSON.parse(text); if (j?.app !== 'gihou' || typeof j.docs !== 'object') throw Error('この辞典の控えではない');
  let n = 0; for (const [id, d] of Object.entries(j.docs)) if (/^[tedobpru]-[\w-]+$/.test(id) && d && typeof d === 'object') { if ((docs[id]?.at || 0) <= (d.at || 0)) { put(id, d); n++; } }
  return n;
}
