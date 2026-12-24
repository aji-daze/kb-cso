'use strict';
/* Grau — token-free talk engine (定型会話). Plain JS, no network except loading talk.json. */
(function () {
  const WEEK = ['日曜日', '月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日'];
  const STOP = new Set(['今日', '明日', '昨日', '今回', '前回', '先日', '最近', '時間', '時々', '自分', '相手', '以下', '以上', '場合', '必要', '可能', '今後', '現在', 'ユーザー', 'グラウ', 'こと', 'もの', 'ため', 'それ', 'これ', 'あれ', '結論', '要約', '会話', '質問', '回答', '返答', '内容', '話題', '状態', '状況', '確認', '説明', '問題', '情報', '部分', '全部', '感じ', '理由', '方法', '予定', 'メッセージ', 'ありがとう']);
  const TOKEN = /[ァ-ヺー]{2,8}|[一-鿿々]{2,8}|[A-Za-z][A-Za-z0-9]{2,7}/g;
  const USED_MAX = 60;
  let data = null;

  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };

  async function load() {
    for (const u of ['talk.json', '../persona/talk.json']) {
      try { const r = await fetch(u); if (r.ok) { const j = await r.json(); if (j && j.version) return (data = j); } } catch (e) {}
    }
    if (typeof window.GrauNative !== 'undefined') {
      try { const j = JSON.parse(window.GrauNative.readAsset('talk.json')); if (j && j.version) return (data = j); } catch (e) {}
    }
    return (data = null);
  }

  function slotOf(d) {
    const h = d.getHours();
    return h >= 5 && h < 10 ? 'morning' : h >= 10 && h < 17 ? 'day' : h >= 17 && h < 22 ? 'evening' : 'night';
  }
  const timeOk = (list, d) => !list || !list.length || list.includes(slotOf(d));
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  /* ---- template fill (vars first, then slots, recursive, depth cap 5) ---- */
  function fill(tpl, ctx, depth) {
    depth = depth || 0;
    return String(tpl).replace(/\{(\w+)\}/g, (m, k) => {
      const v = ctxVar(ctx, k);
      if (v) return v;
      const sl = data && data.slots && data.slots[k];
      if (sl && sl.length && depth < 5) return fill(pick(sl), ctx, depth + 1);
      return '';
    });
  }
  function ctxVar(ctx, k) {
    const d = ctx.now || new Date();
    if (k === 'weekday') return WEEK[d.getDay()];
    if (k === 'hour') return String(d.getHours());
    if (ctx.vars && ctx.vars[k] != null) return String(ctx.vars[k]);
    if (k === 'topic' || k === 'fact' || k === 'name') return ctx[k] || '';
    return '';
  }
  const known = (ctx, k) => k === 'topic' || k === 'fact' || k === 'name' ? !!ctx[k] : true;

  /* ---- context from memory ---- */
  function buildCtx(profile, summaries, userTexts, now) {
    const ctx = { now: now || new Date() };
    const nameF = (profile || []).find(p => /名前|なまえ|氏名|呼び名|name/i.test(p.key) && p.value);
    if (nameF) ctx.name = String(nameF.value).trim().slice(0, 12);
    const facts = (profile || []).filter(p => p.value && !(nameF && p === nameF));
    if (facts.length) ctx.fact = String(pick(facts).value).trim().slice(0, 24);
    ctx.topic = extractTopic(summaries, userTexts);
    return ctx;
  }
  function extractTopic(summaries, userTexts) {
    const score = new Map();
    const add = (text, w) => {
      const seen = new Set();
      for (const t of String(text || '').match(TOKEN) || []) {
        if (STOP.has(t) || /^[ー]+$/.test(t) || seen.has(t)) continue;
        seen.add(t); score.set(t, (score.get(t) || 0) + w);
      }
    };
    (summaries || []).slice(-3).forEach((s, i) => add(s, 1 + i));
    (userTexts || []).slice(-8).forEach((s, i) => add(s, 2 + i * 0.5));
    let best = '', bs = 0;
    for (const [t, s] of score) { const v = s + Math.min(t.length, 4) * 0.1; if (v > bs) { bs = v; best = t; } }
    return best;
  }

  /* ---- initiate ---- */
  function pickInitiate(ctx, opts) {
    if (!data || !data.initiate) return null;
    opts = opts || {};
    const d = ctx.now || new Date();
    const used = lsGet('grau.talk.used', []);
    const skip = new Set(used.concat(opts.exclude || []));
    const md = String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
    const inWin = (e) => !e.when || ((!e.when.from || md >= e.when.from) && (!e.when.to || md <= e.when.to));   // optional season window, inclusive, never wraps the year
    const ok = (e) => timeOk(e.time, d) && inWin(e) && (e.needs || []).every(n => known(ctx, n));
    let pool = data.initiate.filter(e => ok(e) && !skip.has(e.id));
    if (!pool.length) pool = data.initiate.filter(e => ok(e) && !(opts.exclude || []).includes(e.id));
    if (!pool.length) return null;
    let r = pool.reduce((s, e) => s + (e.weight > 0 ? e.weight : 1), 0) * Math.random(), e = pool[pool.length - 1];
    for (const c of pool) { r -= c.weight > 0 ? c.weight : 1; if (r <= 0) { e = c; break; } }
    const out = { id: e.id, text: fill(e.text, ctx), emo: e.emo || 'idle', replies: (e.replies || []).map(x => fill(x, ctx)).filter(Boolean) };
    if (opts.record !== false) markUsed(e.id);
    return out;
  }
  function markUsed(id) {
    const used = lsGet('grau.talk.used', []).filter(x => x !== id);
    used.push(id);
    lsSet('grau.talk.used', used.slice(-USED_MAX));
  }

  /* ---- rules ---- */
  function matchRule(text, ctx) {
    if (!data || !data.rules) return null;
    const d = ctx.now || new Date();
    let best = null;
    for (const r of data.rules) {
      if (!timeOk(r.time, d) || !(r.replies || []).length) continue;
      if (best && (r.priority || 0) <= (best.priority || 0)) continue;
      let hit = false;
      for (const p of r.patterns || []) { try { if (new RegExp(p).test(text)) { hit = true; break; } } catch (e) {} }
      if (hit) best = r;
    }
    if (!best) return null;
    const last = lsGet('grau.talk.last', {});
    const all = best.replies.map((_, i) => i);
    const needsUnknown = (t) => (String(t).match(/\{(topic|fact|name)\}/g) || []).some(m => !known(ctx, m.slice(1, -1)));
    let idx = all.filter(i => !needsUnknown(best.replies[i].text));
    if (!idx.length) idx = all;
    const alt = idx.filter(i => i !== last[best.id]);
    const i = pick(alt.length ? alt : idx);
    last[best.id] = i; lsSet('grau.talk.last', last);
    const rep = best.replies[i];
    return { id: best.id, text: fill(rep.text, ctx), emo: rep.emo || 'idle' };
  }

  /* ---- touch reactions ---- */
  function touchReply(kind, part, ctx) {
    const tt = data && data.touch; if (!tt) return null;
    ctx = ctx || { now: new Date() };
    const list = (k) => { const g = tt[k] || {}; return (g[part] || []).concat(g.any || []); };
    let pool = list(kind);
    if (!pool.length && kind !== 'poke') pool = list('poke');
    const lv = ctx.level == null ? 0 : ctx.level;
    pool = pool.filter(e => e && e.text && (e.needs || []).every(n => known(ctx, n)) && (e.minLevel == null || lv >= e.minLevel) && (e.maxLevel == null || lv <= e.maxLevel));
    if (!pool.length) return null;
    const used = lsGet('grau.talk.touchUsed', []);
    const fresh = pool.filter(e => !used.includes(e.text));
    const e = pick(fresh.length ? fresh : pool);
    used.push(e.text); lsSet('grau.talk.touchUsed', used.slice(-10));
    return { text: fill(e.text, ctx), emo: e.emo || 'idle' };
  }

  /* ---- chips (ふれあい) ---- */
  const chipSec = () => (data && data.chip) || null;
  function quick(now) {
    const c = chipSec(); if (!c || !c.quick) return [];
    const seen = new Set();
    return c.quick.filter(q => q && q.label && timeOk(q.time, now || new Date())).map(q => q.label).filter(l => !seen.has(l) && seen.add(l));
  }
  function chipClassify(label) {
    const c = chipSec(); if (!c || !c.categories) return null;
    for (const cat of c.categories) for (const p of cat.patterns || []) { try { if (new RegExp(p).test(label)) return cat.id; } catch (e) {} }
    return null;
  }
  function chipReply(label, ctx) {
    const c = chipSec(); const id = chipClassify(label);
    if (!c || !id || !c.replies || !(c.replies[id] || []).length) return null;
    ctx = ctx || { now: new Date() };
    let pool = c.replies[id].filter(e => e && e.text && (e.needs || []).every(n => known(ctx, n)));
    if (!pool.length) return null;
    const used = lsGet('grau.talk.chipUsed', []);
    const fresh = pool.filter(e => !used.includes(e.text));
    const e = pick(fresh.length ? fresh : pool);
    used.push(e.text); lsSet('grau.talk.chipUsed', used.slice(-10));
    return { id, text: fill(e.text, ctx), emo: e.emo || 'idle', chips: (e.chips || []).map(x => fill(x, ctx)).filter(Boolean) };
  }

  /* ---- dialogs (branching, token-free) ---- */
  function weighted(pool) {
    let r = pool.reduce((s, e) => s + (e.weight > 0 ? e.weight : 1), 0) * Math.random(), x = pool[pool.length - 1];
    for (const c of pool) { r -= c.weight > 0 ? c.weight : 1; if (r <= 0) { x = c; break; } }
    return x;
  }
  function pickDialog(ctx, opt) {
    const list = data && data.dialogs; if (!list || !list.length) return null;
    opt = opt || {};
    ctx = ctx || { now: new Date() };
    const used = lsGet('grau.talk.dlgUsed', []);
    const special = (e) => (e.trigger && e.trigger.length) || (e.after && e.after.length);
    const ok = (e) => {
      if ((e.minLevel || 0) > (ctx.level || 0)) return false;
      if (!(e.nodes && e.nodes[e.start || 'n1'] && timeOk(e.time, ctx.now || new Date()) && (e.needs || []).every(n => known(ctx, n)))) return false;
      if (opt.trigger) return (e.trigger || []).includes(opt.trigger);
      if (opt.after) return (e.after || []).includes(opt.after);
      return !special(e);
    };
    let pool = list.filter(e => ok(e) && !used.includes(e.id));
    if (!pool.length) pool = list.filter(ok);
    if (!pool.length) return null;
    const d = weighted(pool);
    used.push(d.id); lsSet('grau.talk.dlgUsed', used.slice(-20));
    return { id: d.id, start: d.start || 'n1' };
  }
  function dialogNode(id, nodeId, ctx) {
    const d = data && data.dialogs && data.dialogs.find(x => x.id === id);
    const n = d && d.nodes && d.nodes[nodeId]; if (!n) return null;
    ctx = ctx || { now: new Date() };
    return { text: fill(n.text, ctx), emo: n.emo || 'idle', chips: (n.chips || []).map(c => ({ label: fill(c.label, ctx), next: c.next || null })).filter(c => c.label) };
  }

  /* ---- actions / affection lines ---- */
  // act('tea','start',level) / act(null,'levelup',level) / act(null,'limit')
  function act(id, key, level, ctx) {
    const root = data && data.actions; if (!root) return null;
    const node = id ? (root[id] || {})[key] : root[key];
    if (!node || typeof node !== 'object') return null;
    let arr = node;
    if (!Array.isArray(node) || Array.isArray(node[0])) {   // per-level: object keyed by level, or array of arrays
      let l = level == null ? 0 : level;
      while (l > 0 && !(node[l] && node[l].length)) l--;
      arr = node[l] || [];
    }
    if (!arr.length) return null;
    ctx = ctx || { now: new Date() };
    const k = 'grau.talk.act.' + (id || '') + key + (level == null ? '' : level);
    const used = lsGet(k, []);
    const norm = (e) => typeof e === 'string' ? { text: e } : e;
    const fresh = arr.filter(e => !used.includes(norm(e).text));
    const e = norm(pick(fresh.length ? fresh : arr));
    used.push(e.text); lsSet(k, used.slice(-3));
    return { text: fill(e.text, ctx), emo: e.emo || 'idle', chips: (e.chips || []).map(x => fill(x, ctx)).filter(Boolean) };
  }
  const actionChips = (id) => (((data && data.actions || {})[id] || {}).chips || []).slice();

  /* ---- agenda lines (ConTodo) ---- */
  function agenda(kind, vars, ctx) {
    const list = ((data && data.agenda) || {})[kind];
    if (!Array.isArray(list) || !list.length) return null;
    const k = 'grau.talk.ag.' + kind, used = lsGet(k, []);
    const norm = (e) => typeof e === 'string' ? { text: e } : e;
    const fresh = list.filter(e => !used.includes(norm(e).text));
    const e = norm(pick(fresh.length ? fresh : list));
    used.push(e.text); lsSet(k, used.slice(-3));
    const c = Object.assign({ now: new Date() }, ctx || {}, { vars: vars || {} });
    return { text: fill(e.text, c), emo: e.emo || 'idle', chips: (e.chips || []).map(x => fill(x, c)).filter(Boolean) };
  }

  /* ---- writing mode lines (talk.json writing.*) ---- */
  const wdata = () => (data && data.writing) || {};
  function wline(key, vars, ctx) {
    const list = String(key).split('.').reduce((o, k) => o && o[k], wdata());
    if (!Array.isArray(list) || !list.length) return null;
    const k = 'grau.talk.wr.' + key, used = lsGet(k, []);
    const norm = (e) => typeof e === 'string' ? { text: e } : e;
    const fresh = list.filter(e => !used.includes(norm(e).text));
    const e = norm(pick(fresh.length ? fresh : list));
    used.push(e.text); lsSet(k, used.slice(-3));
    const c = Object.assign({ now: new Date() }, ctx || {}, { vars: vars || {} });
    return { text: fill(e.text, c), emo: e.emo || 'idle' };
  }

  /* ---- generic section line: tline('memory.ack', vars) ---- */
  function tline(path, vars, ctx) {
    let list = String(path).split('.').reduce((o, k) => o && o[k], data || {});
    if (!Array.isArray(list) || !list.length) return null;
    const lv = ctx && ctx.level != null ? ctx.level : null;
    if (lv != null) { const ok = list.filter(e => !e || typeof e === 'string' || (e.minLevel || 0) <= lv); if (ok.length) list = ok; }
    const k = 'grau.talk.tl.' + path, used = lsGet(k, []);
    const norm = (e) => typeof e === 'string' ? { text: e } : e;
    const fresh = list.filter(e => !used.includes(norm(e).text));
    const e = norm(pick(fresh.length ? fresh : list));
    used.push(e.text); lsSet(k, used.slice(-3));
    const c = Object.assign({ now: new Date() }, ctx || {}, { vars: vars || {} });
    return { text: fill(e.text, c), emo: e.emo || 'idle' };
  }

  /* ---- farewell ---- */
  function farewell(ctx) {
    const list = (data && data.farewell) || [];
    if (!list.length) return { text: 'では、また。', emo: 'idle' };
    const last = lsGet('grau.talk.lastFarewell', -1);
    const idx = list.map((_, i) => i).filter(i => i !== last);
    const i = pick(idx.length ? idx : [0]);
    lsSet('grau.talk.lastFarewell', i);
    return { text: fill(list[i].text, ctx || { now: new Date() }), emo: list[i].emo || 'idle' };
  }

  window.GrauTalk = { load, buildCtx, extractTopic, pickInitiate, markUsed, matchRule, touchReply, act, actionChips, agenda, wline, wdata, tline, quick, pickDialog, dialogNode, chipClassify, chipReply, farewell, slotOf, isLoaded: () => !!data };
})();
