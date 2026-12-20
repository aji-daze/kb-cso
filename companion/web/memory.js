/* Grau memory v2: pure helpers (canonical facts, expiry, retrieval, summary compaction, remember/forget commands). No DOM, no storage. */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const CANON = { 好き: ['好き', '好物', '趣味', '好み', 'すき'], 嫌い: ['嫌い', '苦手', 'きらい', '嫌なもの'], 仕事: ['仕事', '職業', '職場', '会社', 'バイト', '勤務先', '学校', '学業'], 予定: ['予定', 'スケジュール', '約束'], 家族: ['家族', 'family', '親', '兄弟', '姉妹', 'ペット'], 健康: ['健康', '体調', '持病', '病気', '睡眠'], 最近: ['最近', '近況', '直近'], 呼び名: ['呼び名', '名前', 'なまえ', '氏名', 'ニックネーム', 'name'] };
  const KEYS = Object.keys(CANON);
  const canonK = (key) => { const s = String(key || '').trim(); for (const k of KEYS) if (CANON[k].some(a => s === a)) return k; for (const k of KEYS) if (CANON[k].some(a => a.length >= 2 && s.includes(a))) return k; return s; };
  const norm = (s) => String(s || '').normalize('NFKC').toLowerCase().replace(/[\s、。，．,.!?！？「」『』()（）\-ー〜~・:：]/g, '');
  const bigramSet = (s) => { s = norm(s); const o = new Set(); if (s.length === 1) o.add(s); for (let i = 0; i < s.length - 1; i++) o.add(s.slice(i, i + 2)); return o; };
  const jaccard = (a, b) => { if (!a.size || !b.size) return 0; let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n); };
  function similar(v1, v2) {
    const a = norm(v1), b = norm(v2); if (!a || !b) return false;
    if (a === b || (Math.min(a.length, b.length) >= 2 && (a.includes(b) || b.includes(a)))) return true;
    return jaccard(bigramSet(a), bigramSet(b)) >= 0.5;
  }
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const sod = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  // returns a Date (local midnight) or null
  function parseDate(v, now) {
    const s = String(v || '').normalize('NFKC'), n = now instanceof Date ? now : new Date(now), base = sod(n); let m;
    if ((m = /(\d{4})[-\/年](\d{1,2})[-\/月](\d{1,2})/.exec(s))) return new Date(+m[1], +m[2] - 1, +m[3]);
    if ((m = /(\d{1,2})月(\d{1,2})日|(?:^|\D)(\d{1,2})\/(\d{1,2})(?:\D|$)/.exec(s))) {
      const mo = +(m[1] || m[3]), da = +(m[2] || m[4]); let d = new Date(n.getFullYear(), mo - 1, da);
      if (d.getTime() < base - 180 * DAY) d = new Date(n.getFullYear() + 1, mo - 1, da);
      return d;
    }
    if (/明後日|あさって/.test(s)) return new Date(base + 2 * DAY);
    if (/明日|あした/.test(s)) return new Date(base + DAY);
    if (/今日|きょう|本日/.test(s)) return new Date(base);
    return null;
  }
  // 予定: expires one day after its date (kept through the following day); no date -> 14 days. 最近: 21 days.
  function expiryFor(k, v, t, now) {
    if (k === '予定') { const d = parseDate(v, new Date(t || now)); return d ? sod(d) + 2 * DAY : (t || now) + 14 * DAY; }
    if (k === '最近') return (t || now) + 21 * DAY;
    return undefined;
  }
  const prune = (facts, now) => facts.filter(f => !(f.exp && f.exp <= now));
  // facts: [{id?, k, v, t, exp?}]. Same k and similar v replaces; otherwise appended.
  function upsert(facts, k, v, now) {
    k = canonK(k); v = String(v || '').trim(); if (!k || !v) return { facts, action: 'none' };
    const i = facts.findIndex(f => f.k === k && similar(f.v, v));
    const rec = { k, v, t: now }; const exp = expiryFor(k, v, now, now); if (exp) rec.exp = exp;
    if (i >= 0) { const nf = Object.assign({}, facts[i], rec); if (!exp) delete nf.exp; const out = facts.slice(); out[i] = nf; return { facts: out, action: 'replace', fact: nf, index: i }; }
    return { facts: facts.concat([rec]), action: 'add', fact: rec, index: facts.length };
  }
  // IDF-weighted bigram overlap + recency bonus exp(-days/30); returns top n facts
  function rank(facts, query, now, n) {
    n = n || 8; const q = bigramSet(query), N = facts.length || 1;
    const sets = facts.map(f => bigramSet(f.k + f.v)), df = new Map();
    sets.forEach(s => s.forEach(g => df.set(g, (df.get(g) || 0) + 1)));
    const idf = (g) => Math.log(1 + N / (df.get(g) || 1));
    return facts.map((f, i) => { let ov = 0; sets[i].forEach(g => { if (q.has(g)) ov += idf(g); }); const days = Math.max(0, (now - (f.t || now)) / DAY); return { f, score: ov + Math.exp(-days / 30) }; })
      .sort((a, b) => b.score - a.score).slice(0, n).map(x => x.f);
  }
  // more than max summaries -> merge the oldest `take` into one (concatenate, truncate to cap chars)
  function compactSummaries(sums, max, take, cap) {
    max = max || 40; take = take || 20; cap = cap || 400;
    if (sums.length <= max) return null;
    const sorted = sums.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0)), old = sorted.slice(0, take);
    const text = old.map(s => String(s.text || '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / ').slice(0, cap);
    return { remove: old, add: { text, ts: old[old.length - 1].ts || 0, merged: true } };
  }
  // retrieval for summaries: always the latest, plus up to `extra` matching older ones
  function pickSummaries(sums, query, extra) {
    if (!sums.length) return [];
    const sorted = sums.slice().sort((a, b) => (a.ts || 0) - (b.ts || 0)), latest = sorted[sorted.length - 1], q = bigramSet(query), out = [latest];
    sorted.slice(0, -1).map(s => { let n = 0; bigramSet(s.text).forEach(g => { if (q.has(g)) n++; }); return { s, n }; }).filter(x => x.n >= 2).sort((a, b) => b.n - a.n).slice(0, extra == null ? 2 : extra).forEach(x => out.push(x.s));
    return out;
  }
  const guessK = (t) => /呼んで|呼び名|ニックネーム/.test(t) ? '呼び名' : /嫌い|苦手/.test(t) ? '嫌い' : /好き|好物|お気に入り/.test(t) ? '好き' : /明日|来週|予定|\d+月\d+日|\d+\/\d+|約束|締切|〆切/.test(t) ? '予定' : /仕事|会社|バイト|職場|勤務|学校|授業/.test(t) ? '仕事' : /家族|母|父|妹|弟|姉|兄|祖母|祖父|ペット|犬|猫/.test(t) ? '家族' : /病院|薬|頭痛|体調|睡眠|アレルギー|持病/.test(t) ? '健康' : /最近|このごろ|ここ数日/.test(t) ? '最近' : 'メモ';
  const REM = /(?:覚えて|おぼえて|覚えといて|覚えておいて|忘れないで|わすれないで)(?:ください|下さい|ね|よ|くれ|ほしい)*[。！!～~]*$/;
  const FOR = /(?:忘れて|わすれて|消して|けして)(?:ください|下さい|ね|よ|くれ)*[。！!～~]*$/;
  // -> {type:'remember', k, v} | {type:'forget', kw} | null. Long texts (manuscripts) are never commands.
  function parseCommand(text) {
    let s = String(text || '').trim(); if (!s || s.length > 60) return null;
    let m;
    if ((m = /^(?:覚えて|おぼえて)[、,:：\s]+(.+)$/.exec(s)) && m[1].trim().length >= 2) { const c = m[1].replace(/[。！!]+$/, '').trim(); return { type: 'remember', k: guessK(c), v: c }; }
    if (REM.test(s)) {
      let c = s.replace(REM, '').replace(/[、,:：\s]+$/, '').replace(/^(?:これ|それ|あのさ)?[、,:：\s]*/, '').replace(/(?:ということ|っていうこと|ってこと|こと)$/, '').replace(/^(?:私は|僕は|俺は|わたしは)/, '').trim();
      if (!c) { const mm = /^(?:覚えて|おぼえて)[、,:：\s]*(.+)$/.exec(s); c = mm ? mm[1].trim() : ''; }
      if (!c || c.length < 2) return null;
      return { type: 'remember', k: guessK(c), v: c };
    }
    if ((m = /^(?:忘れて|わすれて|消して|けして)[、,:：\s]+(.+)$/.exec(s)) && m[1].length >= 1) return { type: 'forget', kw: m[1].replace(/[。！!]+$/, '').trim() };
    if (FOR.test(s)) { const kw = s.replace(FOR, '').replace(/(?:のこと|について|の話|っていう|という)?(?:を|は)?$/, '').replace(/(?:のこと|について|の話)$/, '').trim(); if (kw.length >= 1) return { type: 'forget', kw }; }
    return null;
  }
  function matchForget(facts, kw) { const n = norm(kw); if (!n) return []; const ck = canonK(kw); return facts.filter(f => f.k === ck || norm(f.v).includes(n) || (n.length >= 2 && similar(f.v, kw))); }

  const api = { canonK, norm, bigramSet, jaccard, similar, parseDate, expiryFor, prune, upsert, rank, compactSummaries, pickSummaries, parseCommand, matchForget, guessK, KEYS, DAY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GrauMemory = api;
})(typeof window !== 'undefined' ? window : globalThis);
