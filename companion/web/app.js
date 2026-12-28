'use strict';
/* Grau — plain JS, no build step. */
(function () {
  const $ = (id) => document.getElementById(id);
  const STATES = ['work','idle','question','thinking','bored','alert','sleepy','peek','hide','sigh','shy','relax','doubt','surprised','annoyed','proud','faceaway','sulk','fond','gloom','sparkle','nod','deny','smug','wink','teary','dizzy','excited','cheer','wave','stretch','shiver','pout','curious','spin','bow','determined','worried','blank','dance','idea','content','yawn','sneeze','clap','roll','doze','peekaboo','listen','salute','leap','shrug'];
  const NATIVE = typeof window.GrauNative !== 'undefined';
  const FALLBACK_PERSONA = {
    name: 'Grau',
    system: 'あなたは「グラウ」。灰色の丸い小さな存在。結論を先に、丁寧語で、1回の返答は{maxSentences}文以内。返答の最後に <emo>状態名</emo> を付ける。\n状態名: idle, question, thinking, bored, alert, sleepy, peek, hide, sigh, shy, relax, doubt, surprised, annoyed, proud, faceaway, sulk, fond, gloom, sparkle\n現在: {now}\nユーザー: {profile}\n記憶: {memories}\nメモ: {notes}',
    states: STATES, fewshot: [], style: { maxSentences: 3 }
  };
  const NO_BACKEND = '今は応答できません。設定の「ローカルモデル」でモデルを取り込むか、「外部API」にキーを入力してください。';
  const HEAVY = /調べ|計算|詳しく|なぜ|比較|コード|プログラム|要約して|翻訳|解説|仕組み|違い/;
  const PRESETS = [
    { name: 'Gemini', base: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'gemini-3.5-flash-lite' },
    { name: 'Groq', base: 'https://api.groq.com/openai/v1/', model: 'llama-3.3-70b-versatile' },
    { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1/', model: 'meta-llama/llama-3.3-70b-instruct:free' }
  ];

  let persona = FALLBACK_PERSONA;
  let level = 0, lang = 'ja', room = 'talk', fbOn = true, lastMsgTs = 0, bookCache = [], newsItems = [], newsTs = 0;
  const ROOM_ORDER = ['talk', 'advice', 'books', 'news', 'hobby', 'write', 'english'];
  let busy = false, summing = false, curAbort = null, curLocalId = null;
  let idleTimer = null;

  /* ---------- helpers ---------- */
  function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2200); }
  window.grauToast = toast;
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const lsSet = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    if (props) for (const k in props) { if (k === 'class') e.className = props[k]; else if (k.startsWith('on')) e.addEventListener(k.slice(2), props[k]); else e[k] = props[k]; }
    kids.forEach(c => e.append(c));
    return e;
  }

  /* ---------- IndexedDB ---------- */
  const STORES = { messages: { keyPath: 'id', autoIncrement: true }, profile: { keyPath: 'key' }, summaries: { keyPath: 'id', autoIncrement: true }, notes: { keyPath: 'id', autoIncrement: true }, settings: { keyPath: 'key' }, usage: { keyPath: 'key' }, touchlog: { keyPath: 'id', autoIncrement: true }, books: { keyPath: 'id', autoIncrement: true }, threads: { keyPath: 'uid' }, archive: { keyPath: 'id', autoIncrement: true }, touchtalk: { keyPath: 'id', autoIncrement: true } };
  let db;
  function openDB() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('grau', 6);
      r.onupgradeneeded = () => { for (const n in STORES) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, STORES[n]); };
      r.onsuccess = () => { db = r.result; res(); };
      r.onerror = () => rej(r.error);
    });
  }
  function tx(store, mode, fn) {
    return new Promise((res, rej) => {
      const t = db.transaction(store, mode); const s = t.objectStore(store);
      const r = fn(s);
      t.oncomplete = () => res(r && r.result);
      t.onerror = t.onabort = () => rej(t.error);
    });
  }
  const dbAll = (s) => tx(s, 'readonly', (o) => o.getAll());
  const dbPutRaw = (s, v) => tx(s, 'readwrite', (o) => o.put(v));
  const dbDelRaw = (s, k) => tx(s, 'readwrite', (o) => o.delete(k));
  const dbClearRaw = (s) => tx(s, 'readwrite', (o) => o.clear());
  const dbGet = (s, k) => tx(s, 'readonly', (o) => o.get(k));
  async function getSetting(k, d) { const r = await dbGet('settings', k); return r ? r.value : d; }
  // sync-aware writes: stable ids, update times, deletion tombstones, change tracking
  const SYNC_STORES = { messages: 1, summaries: 1, notes: 1, books: 1, profile: 1, threads: 1, archive: 1, touchtalk: 1 };
  const SYNC_SET = ['verbosity', 'directness', 'styleVer', 'talkRules', 'fbOn', 'newsOn', 'aff', 'wtopics'];
  let syncQuiet = false;
  function mkUid() { return (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10); }
  async function addTombs(ids) {
    if (!ids.length) return;
    const r = await dbGet('settings', 'tomb'), list = (r && r.value) || [], ts = Date.now();
    ids.forEach(id => list.push({ id, ts }));
    await dbPutRaw('settings', { key: 'tomb', value: list });
  }
  const tombId = (s, v) => s === 'profile' ? 'profile:' + v.key : v && v.uid;
  async function dbPut(s, v) {
    if (!syncQuiet && SYNC_STORES[s]) {
      if (s === 'profile') v.updatedAt = Date.now(); else { if (!v.uid) v.uid = mkUid(); if (s === 'messages' || s === 'threads' || s === 'archive' || s === 'touchtalk') v.upd = Date.now(); }
      syncTouch();
    }
    return dbPutRaw(s, v);
  }
  async function dbDel(s, k) {
    if (!syncQuiet && SYNC_STORES[s]) { const v = s === 'profile' ? { key: k } : await dbGet(s, k); const id = v && tombId(s, v); if (id) await addTombs([id]); syncTouch(); }
    return dbDelRaw(s, k);
  }
  async function dbClear(s) {
    if (!syncQuiet && SYNC_STORES[s]) { const ids = (await dbAll(s)).map(v => tombId(s, v)).filter(Boolean); await addTombs(ids); syncTouch(); }
    return dbClearRaw(s);
  }
  const setSetting = (k, value) => { if (!syncQuiet && SYNC_SET.includes(k)) syncTouch(); return dbPutRaw('settings', { key: k, value }); };

  /* ---------- emotion / iframe ---------- */
  const frame = $('char');
  let frameReady = false, pendingEmo = 'idle';
  function emote(v) {
    if (!STATES.includes(v)) v = 'idle';
    pendingEmo = v;
    try { frame.contentWindow.postMessage(JSON.stringify({ type: 'emotion', value: v }), '*'); } catch (e) {}
  }
  frame.addEventListener('load', () => { frameReady = true; emote(pendingEmo); });

  /* ---------- emo tag handling ---------- */
  function cleanText(raw) {
    let t = raw.replace(/<emo>[\s\S]*?<\/emo>/g, '');
    const i = t.lastIndexOf('<');
    if (i >= 0) { const tail = t.slice(i); if ('<emo>'.startsWith(tail) || tail.startsWith('<emo>')) t = t.slice(0, i); else if (/^<\/?e?m?o?>?$/.test(tail)) t = t.slice(0, i); }
    return t.trim();
  }
  function parseEmo(raw) {
    const m = [...raw.matchAll(/<emo>\s*([a-z]+)\s*<\/emo>/g)];
    const v = m.length ? m[m.length - 1][1] : 'idle';
    return STATES.includes(v) ? v : 'idle';
  }

  /* ---------- persona / prompt ---------- */
  async function loadPersona() {
    for (const u of ['persona.json', '../persona/persona.json']) {
      try { const r = await fetch(u); if (r.ok) { const j = await r.json(); if (j && j.system) return j; } } catch (e) {}
    }
    if (NATIVE) { try { const j = JSON.parse(window.GrauNative.readAsset('persona.json')); if (j && j.system) return j; } catch (e) {} }
    return FALLBACK_PERSONA;
  }
  function bigrams(s) {
    s = (s || '').toLowerCase().replace(/[\s、。，．,.!?！？「」()（）]/g, '');
    const out = new Set(); for (let i = 0; i < s.length - 1; i++) out.add(s.slice(i, i + 2)); return out;
  }
  async function retrieveMemories(query) {
    const sums = await dbAll('summaries');
    return window.GrauMemory ? window.GrauMemory.pickSummaries(sums, query, 2).map(s => s.text) : [];   // always the latest + up to 2 matching
  }
  /* ---------- memory v2: canonical facts {k, v, t, exp?} kept in the 'profile' store (key = id, value = v) ---------- */
  const MEMO = () => window.GrauMemory;
  async function factsAll() { const M = MEMO(); return (await dbAll('profile')).map(p => ({ id: p.key, k: p.k || (M ? M.canonK(p.key) : p.key), v: p.value, t: p.t || p.updatedAt || 0, exp: p.exp })); }
  async function profileForPrompt(query) {
    const M = MEMO(), now = Date.now(); const facts = (await factsAll()).filter(f => f.v && !(f.exp && f.exp <= now));
    if (!M) return facts.slice(0, 8);
    const top = M.rank(facts, query || '', now, 8), nm = facts.find(f => f.k === '呼び名');
    if (nm && !top.includes(nm)) top.unshift(nm);
    return top;
  }
  async function factUpsert(k, v) {
    const M = MEMO(); if (!M) { await dbPut('profile', { key: k, value: v }); return { action: 'add' }; }
    const now = Date.now(), facts = await factsAll(), r = M.upsert(facts, k, v, now);
    if (r.action === 'none') return r;
    const f = r.fact; let id;
    if (r.action === 'replace') id = facts[r.index].id;
    else { id = f.k; if (facts.some(x => x.id === id)) id = f.k + '#' + now.toString(36); }
    const rec = { key: id, value: f.v, k: f.k, t: f.t }; if (f.exp) rec.exp = f.exp;
    await dbPut('profile', rec); return r;
  }
  async function memoryMaintain() {
    const M = MEMO(); if (!M) return; const now = Date.now();
    for (const p of await dbAll('profile')) {          // migrate legacy {key,value} records, drop expired facts
      if (!p.k) { p.k = M.canonK(p.key); p.t = p.updatedAt || now; const e = M.expiryFor(p.k, p.value, p.t, now); if (e) p.exp = e; await dbPutRaw('profile', p); }
      if (p.exp && p.exp <= now) await dbDel('profile', p.key);
    }
    const c = M.compactSummaries(await dbAll('summaries'), 40, 20, 400);
    if (c) { for (const s of c.remove) await dbDel('summaries', s.id); await dbPut('summaries', c.add); }
  }
  const tlineOr = (path, vars, fb) => { const T = window.GrauTalk; const l = T && T.tline && T.tline(path, vars); return l && l.text ? l : { text: fb[Math.floor(Math.random() * fb.length)], emo: 'idle' }; };
  // 覚えて / 忘れて commands: no LLM call. Returns {text, emo} or null.
  async function memoryCmd(text) {
    const M = MEMO(); if (!M) return null; const c = M.parseCommand(text); if (!c) return null;
    const refresh = () => { if ($('memory').classList.contains('on')) renderMemory(); };
    if (c.type === 'remember') { await factUpsert(c.k, c.v); refresh(); return tlineOr('memory.ack', { what: c.v }, ['覚えました。', '記録しました。必要なときに、思い出します。']); }
    const hit = M.matchForget(await factsAll(), c.kw);
    for (const f of hit) await dbDel('profile', f.id);
    refresh();
    return hit.length ? tlineOr('memory.forget', {}, ['忘れました。', '消しました。もう参照しません。']) : tlineOr('memory.forgetNone', {}, ['該当する記憶は、ありませんでした。']);
  }
  // occasional "recall" line (token-free): a fact at least 2 days old, at most once a day
  async function recallLine() {
    const T = window.GrauTalk; if (!T || !T.tline || localStorage.getItem('grau.recall.day') === today()) return null;
    const now = Date.now(), old = (await factsAll()).filter(f => f.v && f.k !== '呼び名' && !(f.exp && f.exp <= now) && now - f.t >= 2 * 86400000);
    if (!old.length) return null;
    const f = old[Math.floor(Math.random() * old.length)], l = T.tline('memory.recall', { fact: f.v }); if (!l || !l.text) return null;
    localStorage.setItem('grau.recall.day', today()); return l;
  }
  async function styleVals() {
    const st = persona.style || {};
    const def = Math.min(1, Math.max(0, ((st.maxSentences || 8) - 2) / 12));
    // v2: older installs stored a short default; reset once so AI replies become longer
    if (await getSetting('styleVer', 1) < 2) { await dbPutRaw('settings', { key: 'verbosity', value: def }); await dbPutRaw('settings', { key: 'styleVer', value: 2 }); }
    return { verb: await getSetting('verbosity', def), direct: await getSetting('directness', st.directness != null ? st.directness : 0.5) };
  }
  const roomsOf = () => (persona.rooms && Object.keys(persona.rooms).length) ? persona.rooms : { talk: { name: '雑談', temperature: 0.8, prompt: '', starters: [] } };
  const langFor = (r) => r === 'english' ? (fbOn ? 'learn' : 'en') : 'ja';
  function booksText() {
    const list = bookCache.slice(-30).reverse().map(b => '『' + b.title + '』' + (b.author ? '(' + b.author + ')' : '') + ' ' + b.status + (b.note ? ': ' + b.note : ''));
    return list.join('\n') || '（まだ登録なし）';
  }
  function newsText() {
    return newsItems.map((n, i) => (i + 1) + '. ' + n.title + (n.desc ? ' — ' + n.desc : '') + (n.date ? ' (' + n.date + ')' : '')).join('\n') || '（取得できていません）';
  }
  async function buildMessages(userText, o) {
    o = o || {};
    const rm = o.room || room, lg = o.lang || lang;
    const { verb, direct } = await styleVals();
    const profile = (await profileForPrompt(userText)).map(f => '- ' + f.k + ': ' + f.v).join('\n') || '（まだ何も知らない）';
    const mems = (await retrieveMemories(userText)).map(t => '- ' + t.replace(/\n+/g, ' / ')).join('\n') || '（なし）';
    const notes = (await dbAll('notes')).slice(-8).map(n => '- ' + n.text).join('\n') || '（なし）';
    const now = new Date().toLocaleString('ja-JP', { dateStyle: 'full', timeStyle: 'short' });
    let sys = persona.system
      .replace(/\{maxSentences\}/g, o.touch ? '2' : String(Math.round(2 + verb * 12)))
      .replace(/\{profile\}/g, profile).replace(/\{memories\}/g, mems).replace(/\{notes\}/g, notes).replace(/\{now\}/g, now);
    if (direct < 0.35) sys += '\n指摘はより婉曲に。'; else if (direct > 0.65) sys += '\n指摘は率直に。';
    const rdef = roomsOf()[rm] || {};
    if (rdef.prompt) sys += '\n' + rdef.prompt.replace(/\{books\}/g, booksText()).replace(/\{newsTime\}/g, newsTs ? new Date(newsTs).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' }) : '不明').replace(/\{news\}/g, newsText());
    sys += ((persona.affection && persona.affection.stance) || [])[level] || '';
    sys += ctBlock();
    sys += wxPrompt();
    if (wReady()) { const p = wPace(); sys += '\n\n# 執筆の状況（数字のみ）\n連続' + p.streak + '日、今週' + p.weekChars + '字、応募作' + p.mainTotal + '/' + p.target + '字、必要ペース1日' + p.pace + '字、初稿の締めまで' + p.daysLeft + '日。数字は求められたときか、励ますときだけ触れる。'; }
    const n = Math.max(6, Math.round(2 + verb * 12));
    if (o.touch) {
      const L = touchLimits();
      sys += '\n' + (persona.touchChat || '').replace(/\{maxLines\}/g, String(L.lines)).replace(/\{maxChars\}/g, String(L.chars));
    } else if (lg === 'ja') {
      sys += '\n\n# 返答の長さ（重要）\n会話例は口調の見本であり、長さの見本ではない。短く切り上げない。\n- 挨拶や短い一言にも2〜4文で返し、関連する話題を一つ広げるか、質問を一つ返す。\n- 質問・相談・意見を求められたら、' + n + '文以上で詳しく書く。構成は内容に合わせて毎回変え、決まった型（結論→理由→具体策）を繰り返さない。箇条書きは本当に必要なときだけ。';
    } else {
      sys += '\n\n# Reply length (important)\nThe examples show tone, not length. Do not cut replies short.\n- Even short greetings get 2-4 sentences: add one related remark or ask one question.\n- For questions, requests for advice or opinions, write at least ' + n + ' sentences. Vary the structure to fit the content; do not repeat a fixed conclusion-reasons-steps template. Use bullet points only when they really help.';
    }
    if (!o.touch) sys += (persona.lang && persona.lang[lg]) || '';
    lastSystem = sys;
    const msgs = [{ role: 'system', content: sys }];
    ((lg !== 'ja' && persona.fewshot_en) || persona.fewshot || []).slice(0, rm === 'talk' ? 10 : 4).forEach(f => { msgs.push({ role: 'user', content: f.user }, { role: 'assistant', content: f.assistant }); });
    const th = o.touch ? null : await thrFor(rm);
    const hist = (await dbAll('messages')).filter(m => (m.room || 'talk') === rm && (!th || m.threadId === th.uid)).slice(-16);
    if (o.touch) {
      // ふれあい: the conversation there is mostly template lines and button taps, kept in touchlog, not in messages.
      // Without them the model cannot see what Grau just said and answers out of context.
      const cut = Date.now() - 40 * 60 * 1000;
      const tl = (await dbAll('touchlog')).filter(r => r.ts >= cut && r.text).slice(-12);
      const seq = [];
      tl.forEach(r => {
        const role = r.role === 'user' ? 'user' : 'assistant';
        const prev = seq[seq.length - 1];
        if (prev && prev.role === role) prev.content += '\n' + r.text; else seq.push({ role, content: r.text });
      });
      while (seq.length && seq[0].role !== 'user') seq.shift();
      if (!seq.length || seq[seq.length - 1].role !== 'user') seq.push({ role: 'user', content: userText });
      seq.forEach(m => msgs.push(m));
    } else hist.forEach(m => msgs.push({ role: m.role, content: m.raw || m.text }));
    if (o.touch) {   // the model tends to ignore length rules buried in the system prompt: restate them on the last turn
      const last = msgs[msgs.length - 1];
      const L = touchLimits();
      if (last && last.role === 'user') last.content += '\n\n（ふれあい画面での返答：話題に合わせて1〜' + L.lines + '文、全体で' + L.chars + '文字以内。前置き・見出し・箇条書きなし。チャットへの誘導はしない。）';
    }
    return msgs;
  }
  let lastSystem = '';

  /* ---------- backends ---------- */
  const providers = () => lsGet('grau.providers', []);
  const saveProviders = (p) => lsSet('grau.providers', p);
  async function usageCount(p) { const r = await dbGet('usage', p.id + '|' + today()); return r ? r.n : 0; }
  async function usageInc(p) { const k = p.id + '|' + today(); const r = await dbGet('usage', k); await dbPut('usage', { key: k, n: (r ? r.n : 0) + 1 }); }

  function localStatus() {
    if (!NATIVE) return { state: 'ready', mock: true };
    try { return JSON.parse(window.GrauNative.llmStatus()); } catch (e) { return { state: 'error' }; }
  }

  function toPrompt(msgs, tmpl) {
    let sys = '', out = '';
    const turns = [];
    msgs.forEach(m => { if (m.role === 'system') sys += m.content + '\n'; else turns.push(m); });
    if (tmpl === 'chatml') {
      out += '<|im_start|>system\n' + sys.trim() + '<|im_end|>\n';
      turns.forEach(m => { out += '<|im_start|>' + m.role + '\n' + m.content + '<|im_end|>\n'; });
      return out + '<|im_start|>assistant\n';
    }
    let first = true;
    turns.forEach(m => {
      const c = first && m.role === 'user' ? sys.trim() + '\n\n' + m.content : m.content; first = first && m.role !== 'user';
      out += '<start_of_turn>' + (m.role === 'assistant' ? 'model' : 'user') + '\n' + c + '<end_of_turn>\n';
    });
    return out + '<start_of_turn>model\n';
  }

  const localCbs = {};
  window.grauOnToken = (id, chunk, done) => { const c = localCbs[id]; if (c) c.tok(chunk, done); };
  window.grauOnError = (id, msg) => { const c = localCbs[id]; if (c) c.err(msg); };

  function genLocal(msgs, opts, onDelta) {
    if (!NATIVE) return genMock(onDelta);
    return new Promise(async (res, rej) => {
      const id = 'r' + Date.now() + Math.random().toString(36).slice(2, 6);
      let acc = '';
      curLocalId = id;
      localCbs[id] = {
        tok: (chunk, done) => { acc += chunk; onDelta(acc); if (done) { delete localCbs[id]; curLocalId = null; res(acc); } },
        err: (m) => { delete localCbs[id]; curLocalId = null; rej(new Error(m)); }
      };
      const tmpl = await getSetting('tmpl', 'gemma');
      window.GrauNative.generate(id, toPrompt(msgs, tmpl), opts.maxTokens, opts.temperature);
    });
  }

  function genMock(onDelta) {
    let text = '結論から言います。これはデスクトップ確認用のモック応答です。\n\n- **要点**: 実機ではローカルモデルか外部APIが応答します\n- 設定は `設定` タブから\n\n```\nconst a = 1;\n```\n詳細は https://example.com/docs を見てください。<emo>proud</emo>';
    if (lang === 'en') text = 'Conclusion first. This is a mock reply for desktop checks.\n\n- **Point**: the real app answers with a local model or an API\n- Settings live in the `Settings` tab\n\nTell me if you want more detail.<emo>idle</emo>';
    if (lang === 'learn') text = 'Good question. I usually go to bed around midnight, so I feel sleepy in the morning.\n\n---\n**Feedback**\n- ✗ I go to bed at midnight yesterday → ✓ I went to bed at midnight yesterday（過去の話なので過去形）\n- 自然な言い方: I went to bed around midnight last night.\n- 表現: **sleepy** = 眠い\n<emo>proud</emo>';
    return new Promise((res) => {
      let i = 0, acc = '';
      const t = setInterval(() => { acc = text.slice(0, i += 3); onDelta(acc); if (i >= text.length) { clearInterval(t); onDelta(text); res(text); } }, 30);
      curAbort = { abort() { clearInterval(t); res(acc); } };
    });
  }

  async function genExternal(p, msgs, opts, onDelta) {
    await usageInc(p);
    const ctl = new AbortController(); curAbort = ctl;
    const to = setTimeout(() => ctl.abort(), 60000);
    try {
      const base = p.base.endsWith('/') ? p.base : p.base + '/';
      const r = await fetch(base + 'chat/completions', {
        method: 'POST', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + p.key },
        body: JSON.stringify({ model: p.model, messages: msgs, stream: true, temperature: opts.temperature, max_tokens: opts.apiMaxTokens || opts.maxTokens })
      });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      if (!r.body || !r.body.getReader) { const j = await r.json(); const t = j.choices[0].message.content; onDelta(t); return t; }
      const rd = r.body.getReader(), dec = new TextDecoder();
      let buf = '', acc = '';
      for (;;) {
        const { value, done } = await rd.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl).trim(); buf = buf.slice(nl + 1);
          if (!line.startsWith('data:')) continue;
          const d = line.slice(5).trim();
          if (d === '[DONE]') continue;
          try { const j = JSON.parse(d); const c = j.choices && j.choices[0] && ((j.choices[0].delta && j.choices[0].delta.content) || (j.choices[0].message && j.choices[0].message.content)); if (c) { acc += c; onDelta(acc); } } catch (e) {}
        }
      }
      if (!acc) throw new Error('empty');
      return acc;
    } finally { clearTimeout(to); curAbort = null; }
  }

  /* ---------- router ---------- */
  async function candidates(text) {
    const heavy = text.length > 120 || HEAVY.test(text);
    const ext = [];
    for (const p of providers()) {
      if (!p.key || !p.base || !p.model) continue;
      if (p.cap > 0 && (await usageCount(p)) >= p.cap) continue;
      ext.push({ type: 'ext', p });
    }
    const loc = localStatus().state === 'ready' ? [{ type: 'local' }] : [];
    return heavy ? ext.concat(loc) : loc.concat(ext);
  }
  async function route(text, msgs, opts, onDelta) {
    const list = await candidates(text);
    if (!list.length) return null;
    let lastErr;
    for (const c of list) {
      try {
        if (c.type === 'local') return { raw: await genLocal(msgs, opts, onDelta), src: 'device' };
        return { raw: await genExternal(c.p, msgs, opts, onDelta), src: 'api', prov: c.p.name || 'API' };
      }
      catch (e) { lastErr = e; if (e.name === 'AbortError' && stopped) throw e; }
    }
    throw lastErr || new Error('failed');
  }
  let stopped = false;

  /* ---------- markdown (safe, minimal) ---------- */
  const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  function inline(s) {
    const codes = [];
    s = s.replace(/`([^`\n]+)`/g, (m, c) => { codes.push(c); return '\u0001' + (codes.length - 1) + '\u0001'; });
    s = s.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" data-ext="1">$1</a>');
    s = s.replace(/(^|[\s(（])(https?:\/\/[^\s<)）]+)/g, '$1<a href="$2" data-ext="1">$2</a>');
    return s.replace(/\u0001(\d+)\u0001/g, (m, i) => '<code>' + codes[+i] + '</code>');
  }
  function md(src) {
    const blocks = [];
    let t = escHtml(src).replace(/```[^\n]*\n?([\s\S]*?)(```|$)/g, (m, c) => { blocks.push('<pre><code>' + c.replace(/\n$/, '') + '</code></pre>'); return '\u0000' + (blocks.length - 1) + '\u0000'; });
    const out = []; let para = [], list = null;
    const flushP = () => { if (para.length) { out.push('<p>' + para.join('<br>') + '</p>'); para = []; } };
    const flushL = () => { if (list) { out.push('<' + list.t + '>' + list.items.map(i => '<li>' + i + '</li>').join('') + '</' + list.t + '>'); list = null; } };
    for (const line of t.split('\n')) {
      let m;
      if ((m = line.match(/^\u0000(\d+)\u0000$/))) { flushP(); flushL(); out.push(blocks[+m[1]]); }
      else if ((m = line.match(/^\s*[-*・]\s+(.*)$/))) { flushP(); if (!list || list.t !== 'ul') { flushL(); list = { t: 'ul', items: [] }; } list.items.push(inline(m[1])); }
      else if ((m = line.match(/^\s*\d+[.)．]\s+(.*)$/))) { flushP(); if (!list || list.t !== 'ol') { flushL(); list = { t: 'ol', items: [] }; } list.items.push(inline(m[1])); }
      else if (!line.trim()) { flushP(); flushL(); }
      else { flushL(); para.push(inline(line)); }
    }
    flushP(); flushL();
    return out.join('');
  }

  /* ---------- chat log ---------- */
  const log = $('log'), msgBox = $('msg');
  let history = [];            // messages shown in the log (in memory)
  let lastDay = '';
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const pad2 = (n) => String(n).padStart(2, '0');
  const hhmm = (ts) => { const d = new Date(ts); return pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  const dayKey = (ts) => { const d = new Date(ts); return d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(); };
  const dayLabel = (ts) => new Date(ts).toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' });
  const nearBottom = () => log.scrollHeight - log.scrollTop - log.clientHeight < 90;
  const toBottom = () => { log.scrollTop = log.scrollHeight; };
  function srcLabel(m) { return m.src === 'rule' ? '定型' : m.src === 'device' ? '端末' : m.src === 'api' ? 'API(' + (m.prov || '') + ')' : ''; }
  function addDay(ts) { const k = dayKey(ts); if (k !== lastDay) { lastDay = k; log.append(el('div', { class: 'day' }, dayLabel(ts))); } }

  function renderBody(t) {
    const m = t.match(/\n\s*-{3,}\s*\n\s*\*\*Feedback\*\*:?/i);
    if (!m) return md(t.replace(/\n\s*-{1,3}\s*$/, ''));
    const rest = t.slice(m.index + m[0].length);
    const fb = md(rest.trim()).replace(/✗/g, '<span class="x">✗</span>').replace(/✓/g, '<span class="ok">✓</span>');
    return md(t.slice(0, m.index)) + '<div class="fbBox"><div class="fbLabel">添削</div>' + fb + '</div>';
  }
  function metaOf(m) {
    const meta = el('div', { class: 'meta' }, hhmm(m.ts));
    if (m.role === 'assistant') { const s = srcLabel(m); if (s) meta.append('・' + s + (m.lang === 'en' ? '・英語' : m.lang === 'learn' ? '・学習' : '')); }
    if (m.role === 'assistant' && m.threadId) meta.append(starBtn(m));
    meta.append(el('button', { class: 'more', 'aria-label': 'メニュー', onclick: (e) => { e.stopPropagation(); openMenu(m, e.currentTarget); } }, '⋯'));
    return meta;
  }
  function buildRow(m, animate) {
    const b = el('div', { class: 'b' });
    if (m.role === 'assistant') b.innerHTML = renderBody(m.text); else b.textContent = m.text;
    const col = el('div', { class: 'col' }, b, metaOf(m));
    const row = el('div', { class: 'm ' + (m.role === 'user' ? 'user' : 'grau') + (animate ? ' in' : '') });
    row.dataset.ts = m.ts;
    if (m.role === 'assistant') row.append(el('div', { class: 'av' }));
    row.append(col);
    row._m = m;
    attachHold(b, m);
    return row;
  }
  function addMsg(m, animate) {
    addDay(m.ts);
    const row = buildRow(m, animate); log.append(row); history.push(m);
    return row;
  }
  function startGrauRow() {
    addDay(Date.now());
    const b = el('div', { class: 'b' }, el('span', { class: 'typing' }, el('i'), el('i'), el('i')));
    const row = el('div', { class: 'm grau in' }, el('div', { class: 'av' }), el('div', { class: 'col' }, b));
    log.append(row); toBottom();
    return {
      row, b, got: false,
      update(t) { if (!t) return; const stick = nearBottom(); this.got = true; b.classList.add('stream'); b.innerHTML = renderBody(t); if (stick) toBottom(); },
      drop() { row.remove(); }
    };
  }
  async function finishGrau(h, m) {
    m.role = 'assistant'; m.ts = Date.now();
    m.room = m.room || room; m.threadId = m.threadId || (await thrFor(m.room)).uid; m.id = await dbPut('messages', m); lastMsgTs = m.ts; await thrTouch(m);
    if (m.room !== room || m.threadId !== curBy[room]) { h.row.remove(); return; }
    history.push(m);
    const stick = nearBottom();
    h.row.replaceWith(buildRow(m, false));
    if (stick) toBottom();
  }

  /* ---------- menu (long-press / ⋯) ---------- */
  const menu = $('menu');
  function closeMenu() { menu.hidden = true; }
  function popMenu(anchor, items) {
    menu.textContent = '';
    items.forEach(([label, fn]) => menu.append(el('button', { type: 'button', onclick: async (e) => { if (items.keep && items.keep(label)) return; closeMenu(); await fn(); } }, label)));
    menu.hidden = false;
    const r = anchor.getBoundingClientRect(), mw = menu.offsetWidth, mh = menu.offsetHeight;
    menu.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.left)) + 'px';
    menu.style.top = Math.max(8, r.top - mh - 4 > 8 ? r.top - mh - 4 : r.bottom + 4) + 'px';
  }
  function openMenu(m, anchor) {
    const items = [['コピー', () => { copyText(m.text); toast('コピーしました'); }]];
    const lastA = [...history].reverse().find(x => x.role === 'assistant');
    if (m.role === 'assistant') {
      if (m === lastA && !busy && history.indexOf(m) > 0) items.push(['再生成', () => regen(m)]);
      items.push([m.noMem ? '記憶させない（設定済み）' : '記憶させない', () => noMemory(m)]);
    } else if (!busy) items.push(['編集して再送', () => editResend(m)]);
    if (m.role === 'assistant' && m.threadId) items.push([arcSet.has(TH().arcKey(m.threadId, m.ts)) ? '保存を外す' : '保存', () => arcToggle(m)]);
    popMenu(anchor, items);
  }
  document.addEventListener('pointerdown', (e) => { if (!menu.hidden && !menu.contains(e.target)) closeMenu(); }, true);
  function attachHold(node, m) {
    let t = null;
    const cancel = () => { clearTimeout(t); t = null; };
    node.addEventListener('pointerdown', () => { cancel(); t = setTimeout(() => { t = null; openMenu(m, node); }, 520); });
    ['pointerup', 'pointermove', 'pointercancel', 'pointerleave'].forEach(ev => node.addEventListener(ev, cancel));
    node.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  function copyText(t) {
    try { if (navigator.clipboard && window.isSecureContext) { navigator.clipboard.writeText(t).catch(() => {}); return; } } catch (e) {}
    const ta = el('textarea', { value: t }); ta.style.cssText = 'position:fixed;opacity:0;top:0'; document.body.append(ta); ta.select();
    try { document.execCommand('copy'); } catch (e) {} ta.remove();
  }
  async function noMemory(m) {
    m.noMem = true; await dbPut('messages', m);
    const i = history.indexOf(m);
    const prev = i > 0 ? history[i - 1] : null;
    if (prev && prev.role === 'user') { prev.noMem = true; await dbPut('messages', prev); }
    toast('記憶させません');
  }
  log.addEventListener('click', (e) => {
    const a = e.target.closest && e.target.closest('a[data-ext]');
    if (!a) return;
    e.preventDefault();
    const u = a.getAttribute('href');
    if (!/^https?:\/\//.test(u)) return;
    if (NATIVE && window.GrauNative.openUrl) window.GrauNative.openUrl(u); else window.open(u, '_blank', 'noopener');
  });

  /* ---------- keyboard: keep the log pinned to the bottom when the viewport resizes ---------- */
  let wasNear = true;
  log.addEventListener('scroll', () => { wasNear = nearBottom(); });
  window.addEventListener('resize', () => { if (wasNear && $('chat').classList.contains('on')) { toBottom(); setTimeout(toBottom, 120); } });

  /* ---------- input ---------- */
  function setBusy(v) {
    busy = v; $('inputBar').classList.toggle('busy', v);
    $('send').setAttribute('aria-label', v ? '停止' : '送信');
    syncSend();
    $('chatStatus').textContent = v ? '考え中' : '';
  }
  $('send').addEventListener('mousedown', (e) => e.preventDefault());
  function syncSend() { $('send').disabled = !busy && !msgBox.value.trim(); }
  function autosize() {
    msgBox.style.height = 'auto';
    const max = parseFloat(getComputedStyle(msgBox).lineHeight) * 8 + 20;
    msgBox.style.height = Math.min(msgBox.scrollHeight, max) + 'px';
  }
  msgBox.addEventListener('input', () => { autosize(); syncSend(); lastInput = Date.now(); });
  $('inputBar').addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) { stopped = true; if (curAbort) curAbort.abort(); if (curLocalId && NATIVE) window.GrauNative.cancel(curLocalId); return; }
    const t = msgBox.value.trim(); if (!t) return;
    if (summing) { toast('少し待ってください'); return; }
    msgBox.value = ''; autosize(); syncSend(); lastInput = Date.now();
    send(t);
  });

  /* ---------- talk (token-free) ---------- */
  let talkReady = false;
  async function talkCtx(now) {
    const profile = await dbAll('profile');
    const sums = (await dbAll('summaries')).map(s => s.text);
    const users = (await dbAll('messages')).filter(m => m.role === 'user' && !m.noMem).slice(-8).map(m => m.text).concat(tUser);
    const cx = window.GrauTalk.buildCtx(profile, sums, users, now); cx.level = level; return cx;
  }
  const BYE = /^(またね|じゃあね|じゃね|ばいばい|バイバイ)[。.～〜]?$/;

  async function postGrauLocal(h, text, emo, extra) {
    await finishGrau(h, Object.assign({ text, raw: text, emo, src: 'rule' }, extra || {}));
    emote(emo);
  }
  async function goodbye(userText) {
    if (busy) return;
    setBusy(true); stopped = false; lastInput = Date.now();
    const um = await saveMsg({ role: 'user', text: userText || 'またね', ts: Date.now(), room: 'talk' }); addMsg(um, true); toBottom();
    const h = startGrauRow(); emote('thinking');
    await sleep(550 + Math.random() * 300);
    const f = window.GrauTalk.farewell(await talkCtx());
    await postGrauLocal(h, f.text, f.emo);
    setBusy(false);
    setTimeout(() => { if (!busy) emote('thinking'); }, 3000);
  }
  /* ---------- ふれあい (token-free, no input) ---------- */
  const replyBox = $('reply');
  let cur = { text: '', emo: 'idle', chips: [] }, chipMode = 'quick', touchLastTs = 0, tUser = [], panelTimer = null;
  const TQUICK = ['話して', 'おはよう', 'ありがとう', '疲れた', 'またね'];
  // The speech panel must stay above Grau's head (the iframe reports where it is) and never need scrolling.
  let headTop = 0;
  function panelRoom() {
    const el = $('rtext'), stage = $('stage');
    const top = el.getBoundingClientRect().top - stage.getBoundingClientRect().top;
    const side = !!(wideMq && wideMq.matches);
    if (!headTop || side || $('touch').classList.contains('composing')) return 0;
    return Math.max(60, headTop - top - 26);   // 26: source tag + gap
  }
  function fitPanel() { const r = panelRoom(); $('rtext').style.maxHeight = r ? r + 'px' : ''; }
  function touchLimits() {
    const el = $('rtext'), cs = getComputedStyle(el);
    const fs = parseFloat(cs.fontSize) || 16, lh = parseFloat(cs.lineHeight) || fs * 1.55;
    const padV = (parseFloat(cs.paddingTop) || 10) + (parseFloat(cs.paddingBottom) || 10);
    const w = (el.clientWidth || $('stage').clientWidth - 24) - (parseFloat(cs.paddingLeft) || 14) - (parseFloat(cs.paddingRight) || 14);
    const room = panelRoom() || Math.round(innerHeight * 0.26);
    const rows = Math.max(2, Math.floor((room - padV) / lh));
    const cpl = Math.max(10, Math.floor(w / fs));
    const lines = Math.max(1, Math.min(5, rows - 1));
    return { lines, chars: Math.max(30, Math.floor(rows * cpl * 0.85)) };
  }
  // after a reply ends: drop trailing sentences until the text fits without scrolling
  function trimToPanel(t) {
    const el = $('rtext'); if (!t) return t;
    el.textContent = t;
    if (el.scrollHeight <= el.clientHeight + 2) return t;
    const parts = t.match(/[^。？！?!\n]+[。？！?!]*\n?/g) || [t];
    while (parts.length > 1) { parts.pop(); const s = parts.join('').trim(); el.textContent = s; if (el.scrollHeight <= el.clientHeight + 2) return s; }
    return parts.join('').trim();
  }
  window.addEventListener('resize', () => setTimeout(fitPanel, 50));
  function setPanel(t, src) {
    const el = $('rtext'); el.textContent = t || ''; $('srcTag').textContent = t && src ? src : ''; replyBox.hidden = !t;
    el.classList.remove('more'); el.scrollTop = 0;
    requestAnimationFrame(() => el.classList.toggle('long', el.scrollHeight > el.clientHeight + 4));
  }
  $('rtext').addEventListener('click', () => { const el = $('rtext'); if (el.classList.contains('long') || el.classList.contains('more')) el.classList.toggle('more'); });
  const srcOf = () => cur.src === undefined ? '定型' : cur.src;
  async function logTouch(role, text) {
    touchLastTs = Date.now();
    if (role === 'user') tUser.push(text), tUser = tUser.slice(-10);
    await dbPut('touchlog', { role, text, ts: touchLastTs });
    const all = await dbAll('touchlog');
    for (const r of all.slice(0, Math.max(0, all.length - 30))) await dbDel('touchlog', r.id);
  }
  function quickLabels() {
    let q = window.GrauTalk.quick ? window.GrauTalk.quick(new Date()) : [];
    if (!q.length) q = TQUICK.slice();
    if (!q.includes('話して')) q.unshift('話して');
    q = q.filter(x => x !== 'またね'); if (ctLinked() && !q.includes('予定')) q.push('予定'); if (wr.on && !q.includes('執筆')) q.push('執筆'); q.push('またね');
    return q;
  }
  function renderTChips() {
    const box = $('tchips'); box.textContent = '';
    let labels;
    if (cur.hold) { box.textContent = ''; return; }
    if (cur.chips && cur.chips.length) { chipMode = cur.dlg ? 'dlg' : 'follow'; labels = cur.chips.filter(x => x !== 'またね').concat(['またね']); }
    else { chipMode = 'quick'; labels = quickLabels(); }
    labels.forEach(c => box.append(el('button', { type: 'button', onclick: () => onTChip(c) }, c)));
    box.append(el('button', { type: 'button', class: 'pen', 'aria-label': '自由に話す', onclick: openCompose }, '✎'));
    box.scrollTop = 0;
  }
  // wide landscape (tablet): the speech panel moves into the right-hand column
  const wideMq = window.matchMedia ? window.matchMedia('(min-width:840px) and (min-height:480px) and (orientation:landscape)') : null;
  function placeReply() { const w = wideMq && wideMq.matches; const to = $(w ? 'side' : 'stage'); if (replyBox.parentNode !== to) to.insertBefore(replyBox, to.firstChild); }
  if (wideMq) { (wideMq.addEventListener ? wideMq.addEventListener('change', placeReply) : wideMq.addListener(placeReply)); placeReply(); }
  const DLG_KEY = 'grau.dialog', MIN30 = 30 * 60 * 1000;
  const saveDlg = () => { try { if (cur.dlg) localStorage.setItem(DLG_KEY, JSON.stringify({ cur, ts: Date.now() })); else localStorage.removeItem(DLG_KEY); } catch (e) {} };
  function dlgExpired() {
    if (!cur.dlg) return false;
    let s = null; try { s = JSON.parse(localStorage.getItem(DLG_KEY)); } catch (e) {}
    if (s && Date.now() - s.ts < MIN30) return false;
    cur = { text: cur.text, emo: cur.emo, chips: [] }; saveDlg(); renderTChips(); return true;
  }
  async function showDialogNode(id, nodeId, node) {
    const end = !node.chips.length;
    cur = { text: node.text, emo: node.emo, chips: node.chips.map(c => c.label), dchips: node.chips, dlg: end ? null : { id, node: nodeId } };
    if (end) { const m = miniSet(null, 'ほかには'); cur.chips = m.chips; cur.quickSet = m.quickSet; }
    saveDlg(); clearTimeout(panelTimer);
    setPanel(cur.text, srcOf()); emote(cur.emo); renderTChips();
    await logTouch('grau', cur.text);
    if (end) affAdd('dlg');
  }
  // after a one-shot reply or a finished dialog: 「ほかには」 + 2 time-appropriate quick buttons + 「またね」
  function miniSet(ctx, first, skip) {
    const T = window.GrauTalk;
    let q = (T.quick ? T.quick(new Date()) : []).filter(x => !['話して', 'またね', skip].includes(x));
    if (!q.length) q = TQUICK.filter(x => !['話して', 'またね', skip].includes(x));
    q = q.sort(() => Math.random() - 0.5).slice(0, first === 'ほかには' ? 2 : 1);
    return { chips: [first].concat(q), quickSet: q };
  }
  let holdSeq = 0, youTimer = null;
  function sayYou(label) {
    const y = $('youSaid'); y.textContent = label; y.classList.add('on');
    clearTimeout(youTimer); youTimer = setTimeout(() => y.classList.remove('on'), 2000);
  }
  async function startDialog(ctx, opt) {
    const T = window.GrauTalk; const d = T.pickDialog && T.pickDialog(ctx, opt); if (!d) return false;
    const node = T.dialogNode(d.id, d.start, ctx); if (!node) return false;
    await showDialogNode(d.id, d.start, node); return true;
  }
  async function showLine(line, record) {
    cur = { text: line.text, emo: line.emo || 'idle', chips: line.chips || [], quickSet: line.quickSet || [], hold: !!line.hold, src: line.src, newsTitle: line.newsTitle }; saveDlg();
    clearTimeout(panelTimer);
    setPanel(cur.text, srcOf()); emote(cur.emo); renderTChips();
    if (record !== false) await logTouch('grau', cur.text);
  }
  // touch reactions replace the panel text for ~4s, then it is restored
  function flashPanel(text) {
    setPanel(text); clearTimeout(panelTimer);
    panelTimer = setTimeout(() => setPanel(cur.text, srcOf()), 4000);
  }
  // warmer follow-ups: one continuation chip + one reaction chip (never the one just pressed)
  const CONT = ['それで？', 'もっと聞かせて', 'それから？', 'うんうん', '続きは？'];
  const REACT = ['いいね', 'なるほどね', 'ふふっ', 'すごい', 'ありがと', 'わかる'];
  const PLAIN = ['そうですか。', 'なるほど。', 'ええ。', 'そうですね。', '……そうですか。', '承知しました。'];
  const pickOf = (a, skip) => { const x = a.filter(v => v !== skip); return x[Math.floor(Math.random() * x.length)]; };
  async function onTChip(label) {
    lastInput = Date.now(); holdSeq++;
    sayYou(label);
    const ctx = await talkCtx();
    await logTouch('user', label);
    const T = window.GrauTalk;
    if (cur.dlg && label !== 'またね') {
      const c = (cur.dchips || []).find(x => x.label === label);
      if (c) {
        const node = c.next && T.dialogNode(cur.dlg.id, c.next, ctx);
        if (node) await showDialogNode(cur.dlg.id, c.next, node);
        else { const m = miniSet(ctx, 'ほかには'); cur = { text: cur.text, emo: cur.emo, chips: m.chips, quickSet: m.quickSet }; saveDlg(); renderTChips(); affAdd('dlg'); }
        return;
      }
    }
    if (label === 'またね') { const f = T.farewell(ctx); await showLine({ text: f.text, emo: f.emo }); setTimeout(() => emote('thinking'), 3000); return; }
    if (await wChip(label)) return;
    if (label === '予定' && ctLinked()) { await showAgendaList(); return; }
    if (label === 'チャットで続ける') { await setRoom('talk'); showTab('chat'); return; }
    if (label === '詳しく' && cur.newsTitle) { await setRoom('news'); showTab('chat'); msgBox.value = 'このニュースについて：' + cur.newsTitle; autosize(); syncSend(); return; }
    if (label === 'チャットで聞く') { msgBox.value = 'さっきの話を詳しく：' + cur.text; autosize(); syncSend(); showTab('chat'); return; }
    if (label === '話して') { const nl = await newsLine(); if (nl) { await showLine(nl); return; } if (Math.random() < 0.6 && await startDialog(ctx)) return; const it = T.pickInitiate(ctx); await showLine(it ? { text: it.text, emo: it.emo, chips: it.replies } : { text: '今は、話すことがありません。', emo: 'idle' }); return; }
    if (REACT.includes(label)) {
      const rl = (T.tline && T.tline('chipReact.' + label, {}, { level })) || { text: pickOf(PLAIN, ''), emo: 'idle' };
      const q = miniSet(ctx, 'ほかには', label).quickSet;
      await showLine({ text: rl.text, emo: rl.emo, chips: [pickOf(CONT, '')].concat(q), quickSet: q }); affAdd('dlg'); return;
    }
    if (label === 'ほかには' || CONT.includes(label)) {
      if (await startDialog(ctx)) return;
      const it = T.pickInitiate(ctx); await showLine(it ? { text: it.text, emo: it.emo, chips: it.replies } : { text: '今は、話すことがありません。', emo: 'idle' }); return;
    }
    const isQuick = chipMode === 'quick' || (cur.quickSet || []).includes(label);
    if (isQuick && await startDialog(ctx, { trigger: label })) return;
    let r = null;
    const viaRule = () => { const x = T.matchRule(label, ctx); return x ? { text: x.text, emo: x.emo } : null; };
    if (isQuick) r = viaRule() || (T.chipReply && T.chipReply(label, ctx));
    else r = (T.chipReply && T.chipReply(label, ctx)) || viaRule();
    if (!r) r = { text: pickOf(PLAIN, ''), emo: 'idle' };
    if (!(r.chips && r.chips.length)) {
      if (!isQuick && r.id && Math.random() < 0.7) {
        const d = T.pickDialog && T.pickDialog(ctx, { after: r.id });
        const node = d && T.dialogNode(d.id, d.start, ctx);
        if (node) {
          const my = ++holdSeq;
          await showLine({ text: r.text, emo: r.emo, hold: true });
          setTimeout(() => { if (my === holdSeq) showDialogNode(d.id, d.start, node); }, 1200);
          return;
        }
      }
      let m;
      if (isQuick) m = miniSet(ctx, 'ほかには', label);
      else { const q = miniSet(ctx, 'ほかには', label).quickSet.slice(0, 1); m = { chips: [pickOf(CONT, label), pickOf(REACT, label)].concat(q), quickSet: q }; }
      r.chips = m.chips; r.quickSet = m.quickSet;
    }
    await showLine(r);
  }

  /* ---------- touch reactions (token-free) ---------- */
  let lastTouchAt = 0;
  const isTri = (c) => { const n = (Math.sqrt(8 * c + 1) - 1) / 2; return n === Math.floor(n); };
  function onTouch(o) {
    if (o.kind === 'pet' || o.kind === 'pet_long') affAdd('pet'); else if (o.kind === 'poke_many') affAdd('poke');
    if (!talkReady || !window.GrauTalk.touchReply) return;
    if ((o.kind === 'pet' || o.kind === 'pet_long') && !isTri(o.count || 1)) return;
    const now = Date.now();
    if (now - lastTouchAt < 2500) return;
    const r = window.GrauTalk.touchReply(o.kind, o.part, { now: new Date(), level });
    if (!r) return;
    lastTouchAt = now; lastInput = now;
    flashPanel(r.text);
    if (r.emo && r.emo !== pendingEmo) setTimeout(() => emote(r.emo), 600);
  }
  window.addEventListener('message', (ev) => {
    if (ev.source !== frame.contentWindow) return;
    let o; try { o = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data; } catch (e) { return; }
    if (o && o.type === 'layout') { headTop = o.headTop; fitPanel(); }
    else if (o && o.type === 'touch') onTouch(o);
    else if (o && o.type === 'actionDone' && pendingAct) pendingAct(o.value);
  });

  async function postInitiate(item) {
    showTab('touch');
    await showLine({ text: item.text, emo: item.emo || 'idle', chips: item.replies || [] });
  }
  const HOUR3 = 3 * 3600 * 1000, MIN10 = 10 * 60 * 1000;
  async function maybeInitiate(reason) {
    if (busy || summing || !talkReady) return false;
    const lastChat = lastMsgTs;
    dlgExpired();
    if (cur.dlg) return false;
    if (reason === 'resume' && await agendaOpen('soon')) return true;
    if (reason === 'resume' && Date.now() - Math.max(lastChat, touchLastTs) < HOUR3) return false;
    if (reason === 'resume' && await wxShow('open')) return true;
    if (reason === 'resume' && Math.random() < 0.5 && await greetLine()) return true;
    if (reason === 'resume' && Math.random() < 0.5 && await agendaOpen('other')) return true;
    { const nl = await newsLine(); if (nl) { showTab('touch'); await showLine(nl); return true; } }
    if (reason === 'idle' && Math.random() < 0.5) { const c = await talkCtx(); showTab('touch'); if (await startDialog(c)) return true; }
    if (await wxShow('init')) return true;
    { const rl = Math.random() < 0.2 ? await recallLine() : null; if (rl) { const m = miniSet(null, 'ほかには'); showTab('touch'); await showLine({ text: rl.text, emo: rl.emo, chips: m.chips, quickSet: m.quickSet }); return true; } }
    const item = window.GrauTalk.pickInitiate(await talkCtx());
    if (!item) return false;
    await postInitiate(item);
    return true;
  }
  let lastInput = Date.now(), idleDone = false, idleTimer2 = null;
  function armIdle(ms) {
    clearTimeout(idleTimer2);
    idleTimer2 = setTimeout(async () => {
      if (idleDone) return;
      const rest = MIN10 - (Date.now() - lastInput);
      if (document.hidden || busy || rest > 0 || wTimer || (wf && wf.step) || !$('touch').classList.contains('on') || (cur.chips && cur.chips.length)) return armIdle(Math.max(rest, 60000));
      idleDone = true; await maybeInitiate('idle');
    }, ms);
  }

  /* ---------- ふれあい: free text (compose) ---------- */
  const compose = $('compose'), cmsg = $('cmsg'), stageEl = $('stage');
  let composing = false, composeBusy = false;
  const postCompose = (v) => { try { frame.contentWindow.postMessage(JSON.stringify({ type: 'compose', value: v }), '*'); } catch (e) {} };
  const setCbH = () => document.documentElement.style.setProperty('--cbH', compose.offsetHeight + 'px');
  function openCompose() {
    if (composing || busy) return;
    composing = true;
    const sh = stageEl.offsetHeight; stageEl.style.height = sh + 'px'; stageEl.style.flex = 'none';   // keep the iframe size while the keyboard resizes the WebView
    $('touch').classList.add('composing'); $('tchips').style.display = 'none'; compose.hidden = false;
    setCbH(); postCompose(true); cmsg.focus();
  }
  function closeCompose() {
    if (!composing) return;
    composing = false; compose.hidden = true; $('tchips').style.display = ''; $('touch').classList.remove('composing');
    stageEl.style.flex = ''; stageEl.style.height = ''; cmsg.blur(); postCompose(false);
  }
  $('touch').addEventListener('scroll', (e) => { e.target.scrollTop = 0; });
  cmsg.addEventListener('input', () => {
    cmsg.style.height = 'auto'; cmsg.style.height = Math.min(cmsg.scrollHeight, parseFloat(getComputedStyle(cmsg).lineHeight) * 4 + 20) + 'px';
    $('csend').disabled = !cmsg.value.trim(); setCbH();
  });
  $('cclose').onclick = () => closeCompose();
  $('csend').addEventListener('mousedown', (e) => e.preventDefault());
  compose.addEventListener('submit', (e) => {
    e.preventDefault();
    const t = cmsg.value.trim(); if (!t || busy) return;
    cmsg.value = ''; cmsg.style.height = ''; $('csend').disabled = true;
    closeCompose(); composeSend(t);
  });
  replyBox.addEventListener('click', () => { if (composeBusy) { stopped = true; if (curAbort) curAbort.abort(); if (curLocalId && NATIVE) window.GrauNative.cancel(curLocalId); } });
  const SOCIAL_RULE = /^(greet_|goodnight|going_sleep|thanks|okaeri|otsukare|bye_ish|hisashiburi|good_job|cheers|sorry)/;
  async function composeSend(text) {
    if (wWantsText()) { lastInput = Date.now(); holdSeq++; await wText(text); return; }
    const prevLine = cur && cur.text, prevDlg = !!(cur && cur.dlg);
    lastInput = Date.now(); holdSeq++; sayYou(text); tUser.push(text); tUser = tUser.slice(-10);
    await logTouch('user', text);
    const ctx = await talkCtx(), T = window.GrauTalk;
    await ttSave('user', text);
    { const mc = await memoryCmd(text); if (mc) { await ttSave('assistant', mc.text, mc.emo, 'rule'); const m = miniSet(ctx, 'ほかには'); await showLine({ text: mc.text, emo: mc.emo, chips: m.chips, quickSet: m.quickSet, src: '定型' }); return; } }
    // Template rules only when they cannot break the flow: never as an answer to Grau's own question or inside a dialog,
    // and, when a model is available, only for social one-liners (greetings, thanks, goodnight...).
    const askedBefore = !!(prevLine && (prevDlg || /[か？?]。?$|ますか|ですか|ませんか/.test(prevLine.trim())));
    const llmOk = (await candidates(text)).length > 0;
    if (talkReady && text.length <= 30 && !askedBefore && await getSetting('talkRules', true)) {
      const r = T.matchRule(text, ctx);
      if (r && (!llmOk || SOCIAL_RULE.test(r.id))) {
        await ttSave('assistant', r.text, r.emo, 'rule');
        const m = miniSet(ctx, 'ほかには');
        await showLine({ text: r.text, emo: r.emo, chips: m.chips, quickSet: m.quickSet, src: '定型' }); return;
      }
    }
    setBusy(true); composeBusy = true; stopped = false;
    cur = { text: '…', emo: 'thinking', chips: [], hold: true }; setPanel('…', ''); renderTChips(); emote('thinking');
    const saved = lang; lang = 'ja';
    let res = null, err = null;
    try {
      const msgs = await buildMessages(text, { room: 'talk', lang: 'ja', touch: true });
      res = await route(text, msgs, { maxTokens: 200, apiMaxTokens: 300, temperature: (roomsOf().talk || {}).temperature || 0.8 }, (acc) => setPanel(cleanText(acc) || '…', ''));
    } catch (e) { err = e; } finally { lang = saved; }
    const raw = res && res.raw;
    let shown, emo = 'idle', src = '', meta = {};
    if (res == null && !err) { shown = NO_BACKEND; emo = 'sigh'; }
    else if (err && !raw) { shown = stopped ? '（中断しました）' : '応答に失敗しました（' + err.message + '）'; emo = 'gloom'; }
    else { shown = cleanText(raw) || '…'; emo = parseEmo(raw); src = res.src === 'api' ? 'API(' + res.prov + ')' : '端末'; meta = { src: res.src, prov: res.prov }; }
    shown = trimToPanel(shown.replace(/[^。\n]*チャットで[^。\n]*。?/g, '').trim() || shown);
    await ttSave('assistant', shown, emo, meta.src || (raw ? '' : 'rule'));
    composeBusy = false; setBusy(false);
    await showLine({ text: shown, emo, chips: raw ? ['チャットで続ける'] : [], src });
  }


  /* ---------- ふれあいログ (free text typed in ふれあい; permanent, separate from chat) ---------- */
  async function ttSave(role, text, emo, src) {
    const r = { role, text, ts: Date.now() }; if (emo) r.emo = emo; if (src) r.src = src;
    r.id = await dbPut('touchtalk', r); return r;
  }
  let ttArc = new Set();
  const ttKey = (e) => TH().arcKey('touch', e.ts);
  async function renderTT() {
    const box = $('ttList'), q = $('ttSearch').value.trim().toLowerCase();
    const all = (await dbAll('touchtalk')).sort((a, b) => (a.ts || 0) - (b.ts || 0));
    await thrLoad(); ttArc = new Set(arc.filter(a => a.threadId === 'touch').map(a => TH().arcKey('touch', a.msgTs)));
    const list = all.filter(e => !q || String(e.text || '').toLowerCase().includes(q)).reverse();
    box.textContent = '';
    if (!list.length) box.append(el('div', { class: 'empty' }, q ? '見つかりません' : 'まだ記録はありません'));
    let day = '';
    list.forEach(e => {
      const dk = dayKey(e.ts);
      if (dk !== day) { day = dk; box.append(el('div', { class: 'tday' }, dayLabel(e.ts))); }
      const mine = e.role === 'user';
      const btns = el('div', { class: 'ab' }, el('button', { type: 'button', class: 'acp', onclick: () => { copyText(e.text); toast('コピーしました'); } }, 'コピー'));
      if (!mine) btns.append(el('button', { type: 'button', class: 'tstar' + (ttArc.has(ttKey(e)) ? ' on' : ''), 'aria-pressed': String(ttArc.has(ttKey(e))), onclick: () => ttStar(e, all) }, ttArc.has(ttKey(e)) ? '★' : '☆'));
      const del = el('button', { type: 'button', class: 'tdel2' }, '削除'); twoTap(del, async () => { await dbDel('touchtalk', e.id); renderTT(); }); btns.append(del);
      box.append(el('div', { class: 'tt ' + (mine ? 'u' : 'g') }, el('small', {}, (mine ? 'あなた' : 'Grau') + '　' + hhmm(e.ts)), el('div', { class: 'at' }, e.text), btns));
    });
  }
  async function ttStar(e, all) {
    const key = ttKey(e);
    if (arcSet.has(key)) { const it = arc.find(a => TH().arcKey(a.threadId, a.msgTs) === key); if (it) { await dbDel('archive', it.id); arc = arc.filter(x => x !== it); } arcSet.delete(key); toast('保存を外しました'); }
    else {
      const prev = all.slice().reverse().find(x => x.role === 'user' && x.ts < e.ts);
      const it = { text: e.text, emo: e.emo, savedAt: Date.now(), ts: Date.now(), threadId: 'touch', threadTitle: 'ふれあい', msgTs: e.ts, question: prev ? Array.from(prev.text).slice(0, 200).join('') : '', memo: '', tags: [] };
      it.id = await dbPut('archive', it); arc.push(it); arcSet.add(key); toast('保存しました');
    }
    renderTT();
  }
  async function openTT() { closeCompose(); $('ttSearch').value = ''; $('ttPanel').hidden = false; await renderTT(); }
  $('ttBtn').onclick = openTT; $('ttOpen').onclick = openTT;
  $('ttX').onclick = () => { $('ttPanel').hidden = true; };
  $('ttSearch').addEventListener('input', renderTT);

  /* ---------- bookshelf ---------- */
  async function loadBooks() { bookCache = await dbAll('books'); }
  function openBookForm() { ['bkTitle', 'bkAuthor', 'bkNote'].forEach(i => $(i).value = ''); $('bkStatus').value = '読みたい'; $('bookDlg').hidden = false; $('bkTitle').focus(); }
  $('bkClose').onclick = () => { $('bookDlg').hidden = true; };
  $('bookForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = $('bkTitle').value.trim(); if (!title) return;
    await dbPut('books', { title, author: $('bkAuthor').value.trim(), status: $('bkStatus').value, note: $('bkNote').value.trim(), ts: Date.now() });
    await loadBooks(); $('bookDlg').hidden = true; toast('本棚に追加しました');
    if ($('memory').classList.contains('on')) renderBooks();
  });
  $('addBookMem').onclick = openBookForm;
  async function renderBooks() {
    const box = $('bookList'); box.textContent = '';
    for (const b of bookCache.slice().reverse()) {
      const sel = el('select', { onchange: async () => { b.status = sel.value; await dbPut('books', b); } }, ...['読みたい', '読書中', '読了'].map(s => el('option', { selected: s === b.status }, s)));
      box.append(el('div', { class: 'book' }, el('div', { class: 't' }, '『' + b.title + '』' + (b.author ? ' ' + b.author : ''), b.note ? el('small', null, b.note) : ''), sel,
        twoTap(el('button', { class: 'danger' }, '削除'), async () => { await dbDel('books', b.id); await loadBooks(); renderBooks(); })));
    }
    if (!box.firstChild) box.append(el('div', { class: 'small' }, 'まだ登録がありません'));
  }

  /* ---------- news (NHK RSS via native httpGet) ---------- */
  let newsOn = true;
  const NEWS_FEEDS = ['cat0', 'cat4', 'cat5', 'cat6', 'cat3'].map(c => 'https://www3.nhk.or.jp/rss/news/' + c + '.xml');
  const NEWS_FIXTURE = ['政府が来年度予算案の概算要求を決定', '日銀が金融政策を現状維持', '国際会議で気候変動対策の新たな枠組みに合意', '新型ロケットの打ち上げに成功', '全国で記録的な寒波、交通に影響'].map((t, i) => ({ title: t, desc: 'テスト用の見出しです。', ts: Date.now() - i * 3600e3 }));
  const httpCbs = {};
  window.grauOnHttp = (id, ok, body) => { const c = httpCbs[id]; if (c) { delete httpCbs[id]; c(ok, body); } };
  function httpGet(url) {
    return new Promise((res) => {
      if (!NATIVE || !window.GrauNative.httpGet) return res(null);
      const id = 'h' + Date.now() + Math.random().toString(36).slice(2, 5);
      const to = setTimeout(() => { delete httpCbs[id]; res(null); }, 15000);
      httpCbs[id] = (ok, body) => { clearTimeout(to); res(ok ? body : null); };
      window.GrauNative.httpGet(id, url);
    });
  }
  function parseRss(xml) {
    try {
      const d = new DOMParser().parseFromString(xml, 'text/xml');
      const tx = (i, t) => { const n = i.getElementsByTagName(t)[0]; return n ? n.textContent.trim() : ''; };
      return [...d.getElementsByTagName('item')].map(i => ({ title: tx(i, 'title'), desc: tx(i, 'description').replace(/<[^>]*>/g, '').slice(0, 90), ts: Date.parse(tx(i, 'pubDate')) || 0 })).filter(x => x.title);
    } catch (e) { return []; }
  }
  const fmtDate = (ts) => ts ? new Date(ts).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
  async function refreshNews(force) {
    if (!newsOn) return;
    if (!force && newsTs && Date.now() - newsTs < 3 * 3600e3) return;
    let items = [];
    if (!NATIVE) items = NEWS_FIXTURE;
    else { const bodies = await Promise.all(NEWS_FEEDS.map(httpGet)); bodies.forEach(b => { if (b) items = items.concat(parseRss(b)); }); }
    const seen = new Set();
    items = items.filter(x => !seen.has(x.title) && seen.add(x.title)).sort((p, q) => q.ts - p.ts).slice(0, 15).map(x => Object.assign(x, { date: fmtDate(x.ts) }));
    if (!items.length) return;
    newsItems = items; newsTs = Date.now();
    await setSetting('newsCache', { items, ts: newsTs });
  }
  async function newsLine(force) {
    if (!newsOn || !newsItems.length) return null;
    const k = today(); let s = await getSetting('newsShown', { d: '', n: 0 });
    if (s.d !== k) s = { d: k, n: 0 };
    if (s.n >= 2 || (!force && Math.random() > 0.25)) return null;
    s.n++; await setSetting('newsShown', s);
    const it = newsItems[Math.floor(Math.random() * Math.min(newsItems.length, 8))];
    return { text: '今日のニュースです。' + it.title + '。', emo: 'question', chips: ['詳しく', 'へえ'], newsTitle: it.title, src: '定型' };
  }

  /* ---------- affection / actions (token-free) ---------- */
  const AFF_DEF = { thresholds: [0, 20, 60, 130, 240], names: ['警戒', '観察', '許容', '信頼', '腹心'] };
  const affCfg = () => Object.assign({}, AFF_DEF, persona.affection || {});
  const freshDay = () => ({ d: today(), act: {}, pet: 0, dlg: 0, chat: 0, poke: 0 });
  let aff = { pts: 0, last: '', day: freshDay() };
  const levelOf = (p) => { let l = 0; affCfg().thresholds.forEach((t, i) => { if (p >= t) l = i; }); return l; };
  const saveAff = () => setSetting('aff', aff);
  async function loadAff(quiet) {
    aff = Object.assign({ pts: 0, last: '', day: freshDay() }, await getSetting('aff', null) || {});
    if (!aff.day || aff.day.d !== today()) aff.day = freshDay();
    if (aff.last) {
      const full = Math.floor((new Date(today()) - new Date(aff.last)) / 86400000) - 1;   // full days without opening
      if (full > 2) aff.pts = Math.max(0, aff.pts - 3 * (full - 2));
    }
    aff.last = today(); level = levelOf(aff.pts); await dbPutRaw('settings', { key: 'aff', value: aff }); paintAff(); if (quiet) postAff();
  }
  const postAff = () => { try { frame.contentWindow.postMessage(JSON.stringify({ type: 'affection', value: level }), '*'); } catch (e) {} };
  frame.addEventListener('load', postAff);
  function paintAff() {
    const c = affCfg(), th = c.thresholds, next = th[level + 1];
    $('affName').textContent = c.names[level] || '';
    $('affBar').style.width = (next == null ? 100 : Math.round(100 * (aff.pts - th[level]) / (next - th[level]))) + '%';
  }
  $('affMeter').onclick = () => {
    const c = affCfg(), d = aff.day, next = c.thresholds[level + 1];
    $('affInfo').textContent = 'レベル: ' + c.names[level] + '（' + (level + 1) + '/' + c.thresholds.length + '）\n好感度: ' + aff.pts + (next == null ? '（最大）' : '（次まで ' + (next - aff.pts) + '）') +
      '\n今日: お茶 ' + (d.act.tea || 0) + '/3　おやつ ' + (d.act.snack || 0) + '/3　あそぶ ' + (d.act.play || 0) + '/3\nなでる ' + d.pet + '/6　会話 ' + d.dlg + '/5　チャット ' + d.chat + '/5';
    $('affSheet').hidden = false;
  };
  $('affClose').onclick = () => { $('affSheet').hidden = true; };
  async function affAdd(kind, key) {
    if (aff.day.d !== today()) aff.day = freshDay();
    const dd = aff.day; let n = 0;
    if (kind === 'act') { if ((dd.act[key] || 0) >= 3) return false; dd.act[key] = (dd.act[key] || 0) + 1; n = 2; }
    else if (kind === 'poke') { if (dd.poke <= -3) return false; dd.poke--; n = -1; }
    else { const cap = { pet: 6, dlg: 5, chat: 5, write: 1 }[kind]; if ((dd[kind] || 0) >= cap) return false; dd[kind] = (dd[kind] || 0) + 1; n = 1; }
    const old = level; aff.pts = Math.max(0, aff.pts + n); level = levelOf(aff.pts);
    await saveAff(); paintAff();
    if (level !== old) { postAff(); levelChanged(old, level); }
    return true;
  }
  function levelChanged(old, now) {
    const l = window.GrauTalk.act && window.GrauTalk.act(null, now > old ? 'levelup' : 'leveldown', now);
    if (!l) { toast('好感度: ' + affCfg().names[now]); return; }
    setTimeout(async () => { if (busy || composing) return; const m = miniSet(null, 'ほかには'); showTab('touch'); await showLine({ text: l.text, emo: l.emo, chips: m.chips, quickSet: m.quickSet }); }, actionBusy ? 3500 : 900);
  }
  let actionBusy = false, pendingAct = null;
  const setActBtns = (dis) => document.querySelectorAll('#actRow button').forEach(b => { b.disabled = dis; });
  async function doAction(id) {
    if (actionBusy || busy || composing || !talkReady) return;
    const T = window.GrauTalk;
    if ((aff.day.act[id] || 0) >= 3) { const l = T.act(null, 'limit', level); await showLine({ text: l ? l.text : '今日はもう十分です。', emo: l ? l.emo : 'idle' }); return; }
    lastInput = Date.now(); holdSeq++; actionBusy = true; setActBtns(true);
    const s = T.act(id, 'start', level) || { text: '…', emo: 'idle' };
    await showLine({ text: s.text, emo: s.emo, chips: [], hold: true });
    try { frame.contentWindow.postMessage(JSON.stringify({ type: 'action', value: id }), '*'); } catch (e) {}
    await new Promise((res) => { pendingAct = res; setTimeout(res, 9500); });
    pendingAct = null;
    await affAdd('act', id);
    const e = T.act(id, 'end', level) || { text: '…', emo: 'idle' };
    actionBusy = false; setActBtns(false);
    await showLine({ text: e.text, emo: e.emo, chips: e.chips && e.chips.length ? e.chips : T.actionChips(id) });
  }
  document.querySelectorAll('#actRow button').forEach(b => b.addEventListener('click', () => doAction(b.dataset.act)));
  async function greetLine() {
    const g = window.GrauTalk.act && window.GrauTalk.act(null, 'greet', level);
    if (!g || cur.dlg) return false;
    showTab('touch'); await showLine({ text: g.text, emo: g.emo, chips: g.chips || [] }); return true;
  }

  /* ---------- ConTodo (read-only snapshot of the Drive sync file) ---------- */
  const CTN = () => NATIVE && window.GrauNative.contodoRead ? window.GrauNative : null;
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const hm2min = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const hmFix = (s) => { const m = /^(\d{1,2}):(\d{2})$/.exec(s || ''); return m ? m[1].padStart(2, '0') + ':' + m[2] : ''; };
  let ct = null, ctErr = '', ctReading = false;      // ct = { name, readAt, items, tasks, focus }
  function ctBuild(o, now) {
    const days = []; for (let i = 0; i < 7; i++) days.push(ymd(addDays(now, i)));
    const jobs = {}; (o.jobs || []).forEach(j => { if (j && j.id != null) jobs[j.id] = String(j.name || ''); });
    const items = [];
    (Array.isArray(o.events) ? o.events : []).forEach(e => { if (e && days.includes(e.date)) items.push({ date: e.date, start: hmFix(e.start), end: hmFix(e.end), title: String(e.title || '').slice(0, 40), shift: false }); });
    (Array.isArray(o.shifts) ? o.shifts : []).forEach(s => { if (s && days.includes(s.date)) items.push({ date: s.date, start: hmFix(s.start), end: hmFix(s.end), title: (jobs[s.jobId] || 'バイト').slice(0, 20), shift: true }); });
    items.sort((a, b) => (a.date + (a.start || '00:00')).localeCompare(b.date + (b.start || '00:00')));
    const tasks = o.tasks.filter(t => t && !t.done && !t.sample).slice(0, 15).map(t => { const st = (t.steps || []).find(s => s && !s.done); return { title: String(t.title || '').slice(0, 40), step: st ? String(st.text || '').slice(0, 40) : '' }; });
    let focus = 0;
    (Array.isArray(o.sessions) ? o.sessions : []).forEach(s => { if (s && s.at && ymd(new Date(s.at)) === days[0]) focus += +s.min || 0; });
    const g = o.wgoal && typeof o.wgoal === 'object' ? o.wgoal : null;
    const wgoal = g ? { name: String(g.name || ''), deadline: g.deadline, draftBy: g.draftBy, target: +g.target || 0, base: +g.base || 0, baseDate: g.baseDate, min: +g.min || 200, checkDate: g.checkDate, checkRatio: +g.checkRatio || 0 } : null;
    const wlogs = Array.isArray(o.wlogs) ? o.wlogs.filter(l => l && !l.deleted && l.date).map(l => ({ id: l.id, date: l.date, chars: +l.chars || 0, min: +l.min || 0, kind: l.kind })) : [];
    return { items, tasks, focus: Math.round(focus), wgoal, wlogs };
  }
  async function loadCt() { const s = await getSetting('contodo', null); if (s && s.readAt) ct = s; paintCt(); }
  function readContodo() {
    const n = CTN(); if (!n || !n.contodoName() || ctReading) return Promise.resolve(false);
    ctReading = true; paintCt();
    return new Promise((res) => {
      const id = 'c' + Date.now(); const to = setTimeout(() => { if (ctCbs[id]) { delete ctCbs[id]; ctErr = '読み込みがタイムアウトしました'; ctReading = false; paintCt(); res(false); } }, 20000);
      ctCbs[id] = async (ok, body) => {
        clearTimeout(to); ctReading = false;
        try {
          if (!ok) throw new Error(body);
          let o; try { o = JSON.parse(body); } catch (e) { throw new Error('ConTodoの形式ではありません'); }
          if (!o || o.v !== 1 || !Array.isArray(o.tasks)) throw new Error('ConTodoの形式ではありません（v1ではありません）');
          const now = new Date();
          ct = Object.assign({ name: n.contodoName(), readAt: now.getTime() }, ctBuild(o, now)); ctErr = '';
          await setSetting('contodo', ct); res(true); pushQueue();
          verifySent(o);
        } catch (e) { ctErr = String(e.message || e); res(false); }
        paintCt(); renderTChips();
      };
      try { n.contodoRead(id); } catch (e) { clearTimeout(to); delete ctCbs[id]; ctErr = '読み込めませんでした'; ctReading = false; paintCt(); res(false); }
    });
  }
  const ctCbs = {};
  window.__contodoDone = (id, ok, body) => { const c = ctCbs[id]; if (c) { delete ctCbs[id]; c(ok, body); } };
  window.__contodoPicked = async () => { ctErr = ''; await readContodo(); paintCt(); };
  function paintCt() {
    const n = CTN(), st = $('ctStatus'); if (!st) return;
    const name = n ? n.contodoName() : '';
    $('ctPick').disabled = !n; $('ctRead').disabled = !n || !name || ctReading; $('ctClear').disabled = !n || !name;
    let t;
    if (!n) t = 'アプリ版でのみ使えます';
    else if (!name) t = '未連携';
    else {
      t = 'ファイル: ' + name;
      if (ct && ct.readAt) {
        const at = new Date(ct.readAt);
        t += '\n最終読み込み: ' + (at.getMonth() + 1) + '/' + at.getDate() + ' ' + String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0') +
          '\n予定 ' + ct.items.filter(i => !i.shift).length + '件・シフト ' + ct.items.filter(i => i.shift).length + '件・未完了タスク ' + ct.tasks.length + '件';
      } else t += '\nまだ読み込んでいません';
      if (ctReading) t += '\n読み込み中…';
    }
    if (ctErr) t += '\n' + ctErr;
    st.textContent = t;
  }
  $('ctPick').onclick = () => { const n = CTN(); if (n) n.contodoPick(); };
  $('ctRead').onclick = () => readContodo();
  $('ctClear').onclick = async () => { const n = CTN(); if (n) n.contodoClear(); ct = null; ctErr = ''; await setSetting('contodo', null); paintCt(); renderTChips(); pushQueue(); };
  const ctLinked = () => !!(ct && CTN() && CTN().contodoName());
  const ctWd = (d) => '日月火水木金土'[d.getDay()];
  const ctLine = (i) => (i.start ? i.start + (i.end ? '-' + i.end : '') : '終日') + ' ' + i.title;
  function ctDay(now, off) { const k = ymd(addDays(now, off)); return ct.items.filter(i => i.date === k); }
  function ctBlock(now) {
    if (!ctLinked()) return '';
    now = now || new Date();
    const at = new Date(ct.readAt), ats = (at.getMonth() + 1) + '/' + at.getDate() + ' ' + String(at.getHours()).padStart(2, '0') + ':' + String(at.getMinutes()).padStart(2, '0');
    const j = (a) => a.map(ctLine).join('、') || 'なし';
    let wk = [];
    for (let d = 2; d < 7; d++) ctDay(now, d).forEach(i => { const x = addDays(now, d); wk.push((x.getMonth() + 1) + '/' + x.getDate() + '(' + ctWd(x) + ') ' + ctLine(i)); });
    const tk = ct.tasks.slice(0, 8).map(t => t.title + (t.step ? '（次の一歩: ' + t.step + '）' : '')).join('、') || 'なし';
    return '\n\n# ユーザーの予定とタスク（ConTodoより、' + ats + '時点）\n今日: ' + j(ctDay(now, 0)) + '\n明日: ' + j(ctDay(now, 1)) + '\n今週: ' + (wk.slice(0, 10).join('、') || 'なし') +
      (ct.focus ? '\n今日の集中: ' + ct.focus + '分' : '') + '\n未完了タスク: ' + tk + '\n予定やタスクに触れるのは、話題に関係するときか、直近の予定が迫っているときだけ。毎回持ち出さない。';
  }
  // agenda candidates for a moment in time: [{kind, key, vars}]
  function ctCands(now) {
    if (!ct) return [];
    const out = [], nm = now.getHours() * 60 + now.getMinutes(), td = ctDay(now, 0), tm = ctDay(now, 1), d0 = ymd(now);
    const soon = td.filter(i => hm2min(i.start) != null && hm2min(i.start) > nm && hm2min(i.start) - nm <= 180)[0];
    if (soon) out.push({ kind: 'soon', key: 'soon|' + d0 + soon.start + soon.title, vars: { title: soon.title, time: soon.start, mins: hm2min(soon.start) - nm } });
    const first = td.find(i => !i.shift && hm2min(i.start) != null && hm2min(i.start) > nm);
    if (first) out.push({ kind: 'today_first', vars: { title: first.title, time: first.start } });
    const sh = td.find(i => i.shift && (hm2min(i.end) == null || hm2min(i.end) > nm));
    if (sh) out.push({ kind: 'shift_today', vars: { job: sh.title, time: sh.start, end: sh.end } });
    const tmr = tm.find(i => !i.shift) || tm[0];
    if (tmr && now.getHours() >= 17) out.push({ kind: 'tomorrow', vars: { title: tmr.title, time: tmr.start || '終日' } });
    const tk = ct.tasks.find(t => t.step);
    if (tk) out.push({ kind: 'task_step', vars: { task: tk.title, step: tk.step } });
    if (!td.length && now.getHours() < 20) out.push({ kind: 'free_day', vars: {} });
    if (!ct.tasks.length) out.push({ kind: 'all_done', vars: {} });
    return out;
  }
  const AGK = 'grau.agenda';
  const agUsed = () => { let s = null; try { s = JSON.parse(localStorage.getItem(AGK)); } catch (e) {} return s && s.d === today() ? s : { d: today(), kinds: [], keys: [] }; };
  async function agendaOpen(phase) {
    if (!ctLinked() || !talkReady || !window.GrauTalk.agenda || busy || composing) return false;
    const u = agUsed(), now = new Date();
    let c = ctCands(now).filter(x => phase === 'soon' ? x.kind === 'soon' && !u.keys.includes(x.key) : x.kind !== 'soon' && !u.kinds.includes(x.kind));
    if (phase !== 'soon') c = c.sort(() => Math.random() - 0.5);
    for (const x of c) {
      const l = window.GrauTalk.agenda(x.kind, x.vars); if (!l || !l.text) continue;
      if (x.kind === 'soon') u.keys.push(x.key); else u.kinds.push(x.kind);
      try { localStorage.setItem(AGK, JSON.stringify(u)); } catch (e) {}
      const m = miniSet(null, 'ほかには'); showTab('touch');
      await showLine({ text: l.text, emo: l.emo, chips: l.chips && l.chips.length ? l.chips : m.chips, quickSet: m.quickSet }); return true;
    }
    return false;
  }
  async function showAgendaList() {
    const now = new Date(), td = ctDay(now, 0);
    let text = '今日：' + (td.length ? td.map(ctLine).join('／') : '予定なし') + '。未完了：' + ct.tasks.length + '件';
    const c = ctCands(now).filter(x => x.kind !== 'tomorrow' || true);
    const pickK = c.find(x => x.kind === 'soon') || c.find(x => x.kind === 'today_first') || c.find(x => x.kind === 'shift_today') || c.find(x => x.kind === 'task_step') || c[0];
    const l = pickK && window.GrauTalk.agenda ? window.GrauTalk.agenda(pickK.kind, pickK.vars) : null;
    const m = miniSet(null, 'ほかには', '予定');
    await showLine({ text: text + (l && l.text ? '\n' + l.text : ''), emo: l ? l.emo : 'idle', chips: m.chips, quickSet: m.quickSet });
  }
  // a notification line for a given slot time (null if nothing fits)
  function ctSlotLine(w, seen) {
    if (!ctLinked() || !window.GrauTalk.agenda) return null;
    const c = ctCands(w).filter(x => x.kind !== 'free_day' && x.kind !== 'all_done' && !seen.has(x.kind === 'task_step' ? 'ts' : x.kind + ymd(w)));
    if (!c.length) return null;
    const x = c[Math.floor(Math.random() * c.length)], l = window.GrauTalk.agenda(x.kind, x.vars, { now: w });
    if (!l || !l.text) return null;
    seen.add(x.kind === 'task_step' ? 'ts' : x.kind + ymd(w));
    return { id: 'agenda:' + x.kind + ':' + ymd(w), text: l.text, emo: l.emo, replies: [] };
  }

  /* ---------- sync between devices (one JSON file on Google Drive) ---------- */
  const SYNC_META = 'grau.sync', SYNC_KEYS = 'grau.syncKeys', SYNC_DEV = 'grau.device';
  let syMeta = lsGet(SYNC_META, {}), syBusy = false, syStatus = '', syTimer = 0, syId = 0, syDirty = false; const syWait = {};
  const saveSyMeta = () => lsSet(SYNC_META, syMeta);
  const syDevice = () => { let d = localStorage.getItem(SYNC_DEV); if (!d) { d = 'd' + mkUid().slice(0, 8); localStorage.setItem(SYNC_DEV, d); } return d; };
  const syNative = () => (NATIVE && window.GrauNative.syncPick && window.GrauNative.syncRead && window.GrauNative.syncWrite) ? window.GrauNative : null;
  function syncTouch() {
    syMeta.localRev = Date.now(); saveSyMeta(); syDirty = true;
    if (syMeta.linked) syncSoon(5000);
  }
  function syncSoon(ms) { clearTimeout(syTimer); syTimer = setTimeout(() => syncRun(false), ms); }
  window.__grauSyncDone = (id, ok, text) => { const w = syWait[id]; if (!w) return; delete syWait[id]; ok ? w.res(text) : w.rej(new Error(text)); };
  const syCall = (fn, ...a) => new Promise((res, rej) => {
    const id = 's' + (++syId); syWait[id] = { res, rej };
    setTimeout(() => { if (syWait[id]) { delete syWait[id]; rej(new Error('時間がかかりすぎました')); } }, 60000);
    try { syNative()[fn](id, ...a); } catch (e) { delete syWait[id]; rej(e); }
  });
  const hash32 = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0; return h.toString(36); };
  async function ensureUids() {
    for (const s of ['messages', 'summaries', 'notes', 'books']) {
      for (const v of await dbAll(s)) {
        if (v.uid) continue;
        v.uid = 'L' + (s === 'messages' ? v.role : s[0]) + (v.ts || 0) + hash32(String(v.text || v.title || ''));
        await dbPutRaw(s, v);
      }
    }
  }
  const noId = (v) => { const o = Object.assign({}, v); delete o.id; return o; };
  async function syLocalData() {
    await ensureUids();
    const byTs = (a, b) => (a.ts || 0) - (b.ts || 0) || String(a.uid).localeCompare(String(b.uid));
    const st = async (k, d) => await getSetting(k, d);
    const settings = {}; for (const k of SYNC_SET.filter(x => x !== 'aff')) { const v = await st(k, undefined); if (v !== undefined) settings[k] = v; }
    const d = {
      messages: (await dbAll('messages')).map(noId).sort(byTs),
      profile: (await dbAll('profile')).sort((a, b) => String(a.key).localeCompare(String(b.key))),
      summaries: (await dbAll('summaries')).map(noId).sort(byTs), notes: (await dbAll('notes')).map(noId).sort(byTs), books: (await dbAll('books')).map(noId).sort(byTs),
      threads: (await dbAll('threads')).sort(byTs), archive: (await dbAll('archive')).map(noId).sort(byTs), touchtalk: (await dbAll('touchtalk')).map(noId).sort(byTs),
      aff: await st('aff', null), settings, tombs: ((await st('tomb', [])) || []).slice().sort((a, b) => String(a.id).localeCompare(String(b.id)))
    };
    return d;
  }
  const canon = (x) => JSON.stringify(x, (k, v) => (v && typeof v === 'object' && !Array.isArray(v)) ? Object.keys(v).sort().reduce((o, kk) => { o[kk] = v[kk]; return o; }, {}) : v);
  function mergeAff(a, b) {
    if (!a) return b; if (!b) return a;
    const o = Object.assign({}, a); o.pts = Math.max(a.pts || 0, b.pts || 0); o.last = [a.last || '', b.last || ''].sort().pop();
    const da = a.day || {}, db_ = b.day || {};
    if (da.d === db_.d) {
      const day = Object.assign({}, da); ['pet', 'dlg', 'chat', 'write'].forEach(k => { day[k] = Math.max(da[k] || 0, db_[k] || 0); }); day.poke = Math.min(da.poke || 0, db_.poke || 0);
      day.act = Object.assign({}, da.act); Object.keys(db_.act || {}).forEach(k => { day.act[k] = Math.max(day.act[k] || 0, db_.act[k] || 0); }); o.day = day;
    } else o.day = String(da.d || '') >= String(db_.d || '') ? da : db_;
    return o;
  }
  // L = local data, R = remote data; lRev/rRev decide settings; returns merged data
  function mergeData(L, R, lRev, rRev) {
    const tm = new Map(); [].concat(L.tombs || [], R.tombs || []).forEach(t => { if (t && t.id && (!tm.has(t.id) || tm.get(t.id) < t.ts)) tm.set(t.id, t.ts); });
    const cutoff = Date.now() - 60 * 86400000;
    const tombs = [...tm].filter(([, ts]) => ts > cutoff).map(([id, ts]) => ({ id, ts }));
    const uni = (a, b, newer) => {
      const m = new Map(); (a || []).forEach(v => m.set(v.uid, v));
      (b || []).forEach(v => { const x = m.get(v.uid); if (!x || (newer && (v.upd || v.ts || 0) > (x.upd || x.ts || 0))) m.set(v.uid, v); });
      return [...m.values()].filter(v => !tm.has(v.uid));
    };
    const byTs = (x, y) => (x.ts || 0) - (y.ts || 0) || String(x.uid).localeCompare(String(y.uid));
    const pm = new Map(); (L.profile || []).forEach(p => pm.set(p.key, p));
    (R.profile || []).forEach(p => { const x = pm.get(p.key); if (!x || (p.updatedAt || 0) > (x.updatedAt || 0) || ((p.updatedAt || 0) === (x.updatedAt || 0) && rRev > lRev)) pm.set(p.key, p); });
    const profile = [...pm.values()].filter(p => !(tm.has('profile:' + p.key) && tm.get('profile:' + p.key) >= (p.updatedAt || 0))).sort((a, b) => String(a.key).localeCompare(String(b.key)));
    const settings = rRev > lRev ? Object.assign({}, L.settings, R.settings) : Object.assign({}, R.settings, L.settings);
    { const seen = new Set(), wt = []; [].concat((L.settings || {}).wtopics || [], (R.settings || {}).wtopics || []).forEach(h => { const k = h.topic + '|' + h.date; if (!seen.has(k)) { seen.add(k); wt.push(h); } }); if (wt.length) settings.wtopics = wt.sort((x, y) => String(x.date).localeCompare(String(y.date))); }
    const out = { messages: uni(L.messages, R.messages, true).sort(byTs), profile, summaries: uni(L.summaries, R.summaries).sort(byTs), notes: uni(L.notes, R.notes).sort(byTs), books: uni(L.books, R.books, true).sort(byTs), threads: uni(L.threads, R.threads, true).sort(byTs), archive: uni(L.archive, R.archive, true).sort(byTs), touchtalk: uni(L.touchtalk, R.touchtalk, true).sort(byTs), aff: mergeAff(L.aff, R.aff), settings, tombs: tombs.sort((a, b) => String(a.id).localeCompare(String(b.id))) };
    return out;
  }
  const withProviders = (d) => { if (lsGet(SYNC_KEYS, false)) d.providers = providers(); return d; };
  async function syApply(m, remote) {
    // keep our data in case something goes wrong (not synced, not exported)
    try { await dbPutRaw('settings', { key: 'syncBackup', value: { at: Date.now(), data: await syLocalData() } }); } catch (e) {}
    const old = await dbAll('messages'), lastId = await getSetting('lastSummarized', 0), lastMsg = old.find(x => x.id === lastId), lastTs = lastMsg ? (lastMsg.ts || 0) : 0;
    syncQuiet = true;
    try {
      for (const s of ['messages', 'summaries', 'notes', 'books', 'profile', 'threads', 'archive', 'touchtalk']) { await dbClearRaw(s); for (const v of (m[s] || [])) await dbPutRaw(s, v); }
      for (const k of Object.keys(m.settings || {})) await dbPutRaw('settings', { key: k, value: m.settings[k] });
      if (m.aff) await dbPutRaw('settings', { key: 'aff', value: m.aff });
      await dbPutRaw('settings', { key: 'tomb', value: m.tombs });
      const nm = await dbAll('messages'); let nl = 0; nm.forEach(x => { if ((x.ts || 0) <= lastTs && x.id > nl) nl = x.id; });
      await dbPutRaw('settings', { key: 'lastSummarized', value: nl });
      if (lsGet(SYNC_KEYS, false) && remote && Array.isArray(remote.providers)) {
        const cur = providers(), ids = new Set(cur.map(p => p.id));
        remote.providers.forEach(p => { if (p && p.id && !ids.has(p.id)) cur.push(p); }); saveProviders(cur);
      }
    } finally { syncQuiet = false; }
    newsOn = await getSetting('newsOn', true); fbOn = await getSetting('fbOn', true); wTopics = await getSetting('wtopics', []) || [];
    await loadBooks(); await loadAff(true); await loadRoom(); if ($('memory').classList.contains('on')) renderMemory(); renderSettings();
    lastMsgTs = (await dbAll('messages')).reduce((t, x) => Math.max(t, x.ts || 0), 0);
  }
  function syBusyNow() { return busy || summing || composeBusy; }
  async function syncRun(manual) {
    if (!syMeta.linked || syBusy || !syNative()) return;
    if (syBusyNow()) { syncSoon(8000); return; }
    syBusy = true; syStatus = '同期しています…'; paintSync();
    try {
      const startDirty = syDirty; syDirty = false;
      let remote = null; const text = String(await syCall('syncRead') || '').trim();
      if (text) { let j = null; try { j = JSON.parse(text); } catch (e) {} if (j && j.app === 'grau' && j.v === 1 && j.data) remote = j; else throw new Error('Grauの同期ファイルではありません'); }
      if (remote) { remote.data = Object.assign({}, remote.data); remote.prov = remote.data.providers; delete remote.data.providers; }
      if (remote && lsGet(SYNC_KEYS, false) && Array.isArray(remote.prov)) {
        const cur = providers(), ids = new Set(cur.map(p => p.id)); let add = false;
        remote.prov.forEach(p => { if (p && p.id && !ids.has(p.id)) { cur.push(p); add = true; } }); if (add) saveProviders(cur);
      }
      const L = await syLocalData(), lRev = Number(syMeta.localRev) || 0, last = Number(syMeta.lastRev) || 0, rRev = remote ? Number(remote.rev) || 0 : 0;
      let act;
      if (!remote) act = 'push';
      else if (rRev === lRev && canon(remote.data) === canon(L)) act = 'none';
      else if (lRev <= last && rRev > last) act = 'pull';
      else if (rRev <= last && lRev > last) act = 'push';
      else act = 'merge';
      let data = L;
      if (remote && act !== 'none' && act !== 'push') {
        data = mergeData(L, remote.data, lRev, rRev);
        if (canon(data) !== canon(L)) await syApply(data, { providers: remote.prov });
        if (manual) toast(act === 'pull' ? '他の端末の変更を取り込みました' : '両方の変更を合わせました');
      } else if (remote && act === 'push') { data = mergeData(L, remote.data, lRev, rRev); }
      let rev = Math.max(lRev, rRev);
      if (act === 'push' || act === 'merge') {
        rev = Date.now(); const body = { app: 'grau', v: 1, rev, device: syDevice(), data: withProviders(data) };
        if (act === 'merge' && remote && canon(remote.data) === canon(data) && !lsGet(SYNC_KEYS, false) && !remote.prov) { rev = rRev; }
        else await syCall('syncWrite', JSON.stringify(body));
      }
      syMeta.localRev = rev; syMeta.lastRev = rev; syMeta.at = Date.now(); saveSyMeta(); syStatus = '';
      if (manual && act !== 'pull' && act !== 'merge') toast('同期しました');
      if (!startDirty && syDirty) syDirty = false;
    } catch (e) {
      syDirty = true; syStatus = '同期できませんでした: ' + String((e && e.message) || e).slice(0, 80);
      if (manual) toast(syStatus);
    } finally { syBusy = false; paintSync(); }
  }
  function paintSync() {
    const st = $('syStatus'); if (!st) return;
    const n = syNative(), name = n ? n.syncName() : '';
    ['syNew', 'syOpen'].forEach(i => { $(i).disabled = !n; });
    $('syNow').disabled = !n || !syMeta.linked || syBusy; $('syOff').disabled = !n || !syMeta.linked;
    $('syKeys').checked = !!lsGet(SYNC_KEYS, false);
    let t;
    if (!n) t = 'アプリ版でのみ使えます';
    else if (!syMeta.linked || !name) t = '未設定';
    else { t = 'ファイル: ' + name; t += '\n最終同期: ' + (syMeta.at ? (() => { const d = new Date(syMeta.at); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); })() : 'まだ'); }
    if (syStatus) t += '\n' + syStatus;
    st.textContent = t;
  }
  window.__grauSyncPicked = () => { syMeta.linked = true; syMeta.lastRev = 0; saveSyMeta(); syStatus = ''; syDirty = true; paintSync(); syncRun(true); };
  $('syNew').onclick = () => { const n = syNative(); if (n) n.syncPick('new'); };
  $('syOpen').onclick = () => { const n = syNative(); if (n) n.syncPick('open'); };
  $('syNow').onclick = () => syncRun(true);
  $('syOff').onclick = () => { const n = syNative(); if (n) n.syncClear(); syMeta = { localRev: syMeta.localRev }; saveSyMeta(); syStatus = ''; paintSync(); toast('同期をやめました。ドライブのファイルは残ります'); };
  $('syKeys').onchange = (e) => { lsSet(SYNC_KEYS, e.target.checked); syncTouch(); };
  setInterval(() => { if (!document.hidden && syMeta.linked) syncRun(false); }, 5 * 60 * 1000);

  /* ---------- 執筆モード (writing habit; ConTodo is the record, nothing of the manuscript is kept) ---------- */
  const WR = () => window.GrauWriting;
  let wr = { on: false, time: '22:00' }, wf = null, wTopics = [], wTimer = null;
  const wKinds = { '応募作': 'main', 'ドリルB': 'B', 'ドリルC': 'C', 'ドリルD': 'D', 'ドリルE': 'E', '筆写A': 'A' };
  async function loadWr() { wr.on = await getSetting('wrOn', false); wr.time = await getSetting('wrTime', '22:00'); wTopics = await getSetting('wtopics', []) || []; wrPaint(); }
  const wReady = () => wr.on && ct && ct.wgoal && WR();
  const wPace = () => WR().pace(ct.wgoal, ct.wlogs || [], today());
  const wTalk = () => (window.GrauTalk && window.GrauTalk.wline) ? window.GrauTalk : null;
  const wlineOr = (key, vars, dflt) => { const T = wTalk(); const l = T && T.wline(key, vars); return l && l.text ? l : { text: dflt, emo: 'idle' }; };
  const nf = (n) => Number(n || 0).toLocaleString('ja-JP');
  function wVars() { if (!wReady()) return {}; const p = wPace(); return { streak: p.streak, today: nf(p.todayChars), pace: nf(p.pace), week: nf(p.weekChars), week_chars: nf(p.weekChars), days: p.weekDays, main: nf(p.mainTotal), main_total: nf(p.mainTotal), target: nf(p.target), daysLeft: p.daysLeft, delta: nf(Math.abs(p.planDelta)) }; }
  function wrPaint() {
    if (!$('wrOn')) return;
    $('wrOn').checked = wr.on; $('wrTime').value = wr.time; $('wrTime').disabled = !wr.on;
    const n = CTN(); let t = '';
    if (wr.on) {
      if (!n || !ctLinked()) t = 'ConTodoの連携が必要です（上の「ConTodo連携」でファイルを選ぶ）';
      else if (ct && !ct.wgoal) t = 'ConTodoを最新版にしてください（執筆記録に未対応）';
      else t = '夜の通知: ' + wr.time + '（記録がある日は出しません）。いつもの通知は止めています。';
      if (wPending > 0) t += '\n保留中の記録: ' + wPending + '件';
    }
    $('wrStatus').textContent = t;
    $('wTools').hidden = !wr.on; $('wToolsH').hidden = !wr.on;
  }
  let wPending = 0;
  $('wrOn').onchange = async (e) => {
    wr.on = e.target.checked; await setSetting('wrOn', wr.on);
    if (wr.on && !ctLinked()) { toast('執筆モードにはConTodoの連携が必要です'); const n = CTN(); if (n) n.contodoPick(); }
    wrPaint(); renderTChips(); pushQueue(); renderMemory();
  };
  $('wrTime').onchange = async (e) => { wr.time = e.target.value || '22:00'; await setSetting('wrTime', wr.time); pushQueue(); };

  /* -- write-back to ConTodo: re-read, patch wlogs only, bump rev, write -- */
  const wWait = {};
  window.__contodoWDone = (id, ok, err) => { const c = wWait[id]; if (c) { delete wWait[id]; c(ok, err); } };
  function ctRawRead() {
    return new Promise((res, rej) => {
      const n = CTN(), id = 'r' + Date.now() + Math.random().toString(36).slice(2, 5);
      const to = setTimeout(() => { delete ctCbs[id]; rej(new Error('読み込みがタイムアウトしました')); }, 20000);
      ctCbs[id] = (ok, body) => { clearTimeout(to); ok ? res(body) : rej(new Error(body)); };
      try { n.contodoRead(id); } catch (e) { clearTimeout(to); delete ctCbs[id]; rej(e); }
    });
  }
  function ctRawWrite(text) {
    return new Promise((res, rej) => {
      const n = CTN(), id = 'w' + Date.now() + Math.random().toString(36).slice(2, 5);
      const to = setTimeout(() => { delete wWait[id]; rej(new Error('書き込みがタイムアウトしました')); }, 20000);
      wWait[id] = (ok, err) => { clearTimeout(to); ok ? res() : rej(new Error(err)); };
      try { n.contodoWrite(id, text); } catch (e) { clearTimeout(to); delete wWait[id]; rej(e); }
    });
  }
  async function writeLogs(entries) {
    const n = CTN();
    const pend = (await getSetting('wpending', [])) || [], all = pend.concat(entries);
    const keep = async (msg) => { await setSetting('wpending', all); wPending = all.length; ctErr = msg; paintCt(); wrPaint(); return { ok: false, err: msg, pending: all.length }; };
    if (!n || !n.contodoWrite || !n.contodoName()) return keep('ConTodoが連携されていません');
    try {
      const text = await ctRawRead();
      let o; try { o = JSON.parse(text); } catch (e) { return keep('ConTodoの形式ではありません'); }
      if (!o || o.v !== 1 || !Array.isArray(o.tasks)) return keep('ConTodoの形式ではありません');
      if (!('wgoal' in o)) return keep('ConTodoを最新版にしてください（執筆記録に未対応）');
      if (!Array.isArray(o.wlogs)) o.wlogs = [];
      // ConTodo contract: edits bump upd past the stored one; rev = max(now, read rev + 1); every other key (syncRev included) is written back as read
      all.forEach(e => {
        const i = o.wlogs.findIndex(x => x && x.id === e.id);
        if (i >= 0) { const prev = o.wlogs[i]; o.wlogs[i] = Object.assign({}, prev, e, { upd: Math.max(Date.now(), (Number(prev.upd) || 0) + 1, Number(e.upd) || 0) }); }
        else o.wlogs.push(e);
      });
      o.rev = Math.max(Date.now(), (Number(o.rev) || 0) + 1);
      await ctRawWrite(JSON.stringify(o, null, /^\{\s*\n/.test(text) ? 2 : 0));
      await setSetting('wpending', []); wPending = 0; ctErr = '';
      // remember what was written: if a concurrent ConTodo write wins the race, the next read re-adds it
      const cut = Date.now() - 14 * 864e5, sent = ((await getSetting('wsent', [])) || []).filter(x => x.at >= cut && !all.some(e => e.id === x.id));
      await setSetting('wsent', sent.concat(all.map(e => Object.assign({}, e, { at: e.at || Date.now() }))));
      const now = new Date(); ct = Object.assign({ name: n.contodoName(), readAt: now.getTime() }, ctBuild(o, now)); await setSetting('contodo', ct);
      paintCt(); wrPaint(); return { ok: true };
    } catch (e) {
      const m = /許可/.test(String(e.message)) ? '書き込み許可がありません。ファイルを選び直してください' : String(e.message || e);
      return keep(m);
    }
  }
  async function verifySent(o) {
    if (!o || !('wgoal' in o)) return;
    const have = new Map((Array.isArray(o.wlogs) ? o.wlogs : []).map(x => [x && x.id, x]));
    const sent = (await getSetting('wsent', [])) || [];
    const lost = sent.filter(e => { const x = have.get(e.id); return !x || (Number(x.upd) || 0) < (Number(e.upd) || 0); });
    if (lost.length && !verifySent.busy) { verifySent.busy = true; try { await writeLogs(lost); } finally { verifySent.busy = false; } }
  }
  async function flushPending() { const p = (await getSetting('wpending', [])) || []; wPending = p.length; if (p.length && ct && ct.wgoal) await writeLogs([]); }

  /* -- 執筆 quick-button flow (token-free) -- */
  const todayKey = (k) => 'grau.w.' + k;
  const wDeclined = () => localStorage.getItem(todayKey('declined')) === today();
  async function wSay(text, emo, chips, hold) { const mm = chips ? { chips, quickSet: [] } : miniSet(null, 'ほかには'); await showLine({ text, emo: emo || 'idle', chips: mm.chips, quickSet: mm.quickSet, hold: !!hold }); }
  async function wStart() {
    if (!wReady()) { await wSay(ct && !ct.wgoal ? 'ConTodoを最新版にしてください（執筆記録に未対応）。' : 'ConTodoの連携が必要です。設定で選んでください。', 'idle', ['ほかには']); return; }
    wf = { step: 'ask' }; const l = wlineOr('ask', wVars(), '今日の執筆は。');
    await wSay(l.text, l.emo, ['書いた', 'まだ', '今日は無理']);
  }
  async function wDrillSuggest() {
    const T = wTalk(), p = WR().drillPick(today(), ct.wlogs || [], T ? T.wdata().topics : {}, wTopics, ct.wgoal && ct.wgoal.draftBy);
    localStorage.setItem(todayKey('sug'), JSON.stringify(Object.assign({ date: today() }, p)));
    wf = { step: 'drill', preset: p };
    const intro = wlineOr('drill_intro.' + (p.bprime ? 'Bprime' : p.kind), wVars(), '');
    const body = p.main ? p.text + '。' : '「' + (p.topic || 'お題は自由') + '」' + (p.emotion ? '（感情：' + p.emotion + '）' : '') + (p.route ? '（経路：' + p.route + '）' : '') + p.chars + '字。';
    await wSay((intro.text ? intro.text + '\n' : '') + (p.main ? '' : 'お題：') + body, intro.emo || 'determined', ['書いた', '今日は無理']);
  }
  async function wNo() {
    if (wDeclined()) { wf = null; const l = wlineOr('declined', wVars(), '了解しました。'); await wSay(l.text, l.emo); return; }
    if (localStorage.getItem(todayKey('offered')) === today()) { localStorage.setItem(todayKey('declined'), today()); wf = null; const l = wlineOr('declined', wVars(), '了解しました。'); await wSay(l.text, l.emo); return; }
    localStorage.setItem(todayKey('offered'), today()); wf = { step: 'offer' };
    const l = wlineOr('fallback', wVars(), 'ドリル800字なら、どうでしょう。ゼロの日を作らないことが優先です。');
    await wSay(l.text, l.emo, ['ドリルをやる', 'やめておく']);
  }
  async function wAskChars() { wf.step = 'chars'; await wSay('字数は。', 'idle', ['200', '400', '800', '1200', '2000', '数字で入力']); }
  async function wAskKind() {
    if (wf.preset && wf.preset.kind) { wf.kind = wf.preset.kind; wf.topic = wf.preset.main ? '' : (wf.preset.topic || ''); return wAskHeading(); }
    wf.step = 'kind'; await wSay('種類は。', 'idle', ['応募作', 'ドリルB', 'ドリルC', 'ドリルD', 'ドリルE', '筆写A']);
  }
  async function wAskHeading() { wf.step = 'heading'; await wSay('見出しは（短く）。なければ「なし」。', 'idle', ['なし']); }
  async function wAfterHeading() {
    if (wf.kind === 'B' && WR().drillWeek(ct.wlogs || [], today()) >= 3) { wf.step = 'note'; await wSay('比喩を使った箇所と理由を、一行で。なければ「なし」。', 'thinking', ['なし']); return; }
    await wCommit();
  }
  async function wCommit() {
    const f = wf; wf = null; const now = Date.now();
    if (!f.topic && f.kind && f.kind !== 'main' && f.kind !== 'A') { try { const s = JSON.parse(localStorage.getItem(todayKey('sug'))); if (s && s.date === today() && s.kind === f.kind) f.topic = s.topic || ''; } catch (e) {} }
    const e = { id: 'w' + mkUid().replace(/-/g, '').slice(0, 14), date: today(), chars: f.chars, kind: f.kind, heading: f.heading || '', topic: f.topic || '', note: f.note || '', src: 'grau', at: now, upd: now, deleted: false };
    if (f.min) e.min = f.min;
    if (e.topic && f.kind !== 'main' && f.kind !== 'A') { wTopics = wTopics.concat([{ topic: e.topic, date: e.date, kind: e.kind }]).slice(-200); await setSetting('wtopics', wTopics); }
    const r = await writeLogs([e]);
    // keep the numbers current even when the write is pending
    if (!r.ok) { ct.wlogs = (ct.wlogs || []).concat([{ id: e.id, date: e.date, chars: e.chars, min: e.min || 0, kind: e.kind }]); await setSetting('contodo', ct); }
    const p = wPace(), first = await affAdd('write');
    const lk = f.kind === 'main' ? 'logged_main' : /^[BCDE]$/.test(f.kind) ? 'logged_drill' : 'logged';
    const l0 = wTalk() && wTalk().wline(lk, wVars()), l = l0 && l0.text ? l0 : wlineOr('logged', wVars(), '記録しました。連続' + p.streak + '日目です。');
    await wSay(l.text + (r.ok ? '' : '\n（ConTodoには、まだ書けていません：' + r.err + '）'), l.emo, null);
    pushQueue(); if ($('memory').classList.contains('on')) renderMemory();
  }
  async function wTimerStart() {
    wf = { step: 'timer' }; wTimerOn(15 * 60 * 1000);
    const sl = wlineOr('start15', wVars(), '始めます。……15分だけ。'); await wSay(sl.text, 'determined', [], true); emote('work');
  }
  function wTimerOn(ms) {
    wTimer = { end: Date.now() + ms, paused: 0, total: ms };
    $('wTimer').hidden = false; wTimerTick();
    clearInterval(wTimer.iv); wTimer.iv = setInterval(wTimerTick, 500);
  }
  function wTimerTick() {
    if (!wTimer) return;
    const left = wTimer.paused ? wTimer.paused : Math.max(0, wTimer.end - Date.now());
    const s = Math.ceil(left / 1000); $('wTime').textContent = String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
    $('wTimerPause').textContent = wTimer.paused ? '再開' : '一時停止';
    if (!wTimer.paused && left <= 0) wTimerEnd(true);
  }
  async function wTimerEnd(done) {
    if (!wTimer) return; const t = wTimer; clearInterval(t.iv); wTimer = null; $('wTimer').hidden = true;
    const spent = Math.round((t.total - (t.paused || Math.max(0, t.end - Date.now()))) / 60000);
    if (done) { wf = { step: 'chars', min: 15 }; const el_ = wlineOr('end15', wVars(), '15分、終了です。'); await wSay(el_.text + '\n字数は。', 'proud', ['200', '400', '800', '1200', '2000', '数字で入力']); }
    else { wf = { step: 'ask' }; await wSay('止めました。' + (spent > 0 ? spent + '分、進めました。' : ''), 'idle', ['書いた', '今日は無理']); }
  }
  $('wTimerPause').onclick = () => { if (!wTimer) return; if (wTimer.paused) { wTimer.end = Date.now() + wTimer.paused; wTimer.paused = 0; } else wTimer.paused = Math.max(1, wTimer.end - Date.now()); wTimerTick(); };
  $('wTimerStop').onclick = () => wTimerEnd(false);
  async function wSetChars(n) { n = Math.round(Number(n)); if (!(n > 0) || n > 100000) { await wSay('数字で教えてください。', 'idle', ['200', '400', '800', '1200', '2000', '数字で入力']); return; } wf.chars = n; await wAskKind(); }
  // returns true when the chip belongs to the flow
  async function wChip(label) {
    if (label === '執筆' && wr.on) { await wStart(); return true; }
    if (!wf) return false;
    if (label === 'またね') { if (wTimer) wTimerEnd(false); wf = null; return false; }
    const s = wf.step;
    if (s === 'ask' || s === 'notyet' || s === 'drill' || s === 'offer') {
      if (label === '書いた') { wf.step = 'chars'; await wAskChars(); return true; }
      if (label === 'まだ' && s === 'ask') { wf.step = 'notyet'; const l = wlineOr('notyet', wVars(), 'では、今から15分だけ。'); await wSay(l.text, l.emo, ['今から15分', 'ドリルにする', '今日は無理']); return true; }
      if (label === '今から15分') { await wTimerStart(); return true; }
      if (label === 'ドリルにする' || label === 'ドリルをやる') { await wDrillSuggest(); return true; }
      if (label === '今日は無理') { await wNo(); return true; }
      if (label === 'やめておく') { localStorage.setItem(todayKey('declined'), today()); wf = null; const l = wlineOr('declined', wVars(), '了解しました。'); await wSay(l.text, l.emo); return true; }
    }
    if (s === 'chars') { if (label === '数字で入力') { wf.await = 'chars'; openCompose(); return true; } if (/^\d+$/.test(label)) { await wSetChars(label); return true; } }
    if (s === 'kind' && wKinds[label]) { wf.kind = wKinds[label]; wf.topic = ''; await wAskHeading(); return true; }
    if (s === 'heading' && label === 'なし') { await wAfterHeading(); return true; }
    if (s === 'note' && label === 'なし') { await wCommit(); return true; }
    return false;
  }
  async function wText(text) {   // text typed in the compose bar while a step awaits it
    const s = wf.step; text = String(text || '').trim();
    if (s === 'chars') { await wSetChars(text.replace(/[,，、]/g, '').replace(/[０-９]/g, d => String.fromCharCode(d.charCodeAt(0) - 65248))); return; }
    if (s === 'heading') { wf.heading = text.slice(0, 40); await wAfterHeading(); return; }
    if (s === 'note') { wf.note = text.slice(0, 80); await wCommit(); return; }
  }
  const wWantsText = () => !!(wf && (wf.step === 'heading' || wf.step === 'note' || (wf.step === 'chars' && wf.await)));

  /* -- checkpoint line on open (once) + notification payload -- */
  async function wOpenLine() {
    if (!wReady()) return false;
    const p = wPace();
    if (wReady() && ct.wgoal.checkDate && today() > ct.wgoal.checkDate && localStorage.getItem(todayKey('alt')) !== 'done') {
      localStorage.setItem(todayKey('alt'), 'done'); showTab('touch');
      const l = p.behind ? wlineOr('checkpoint_switch', wVars(), '1/31時点で目標の60%に届いていません。新潮を見送って文學界新人賞（9月末）に出すか、文學界には別の作品を書くかを選んでください。同じ作品を両方には出せません。') : wlineOr('checkpoint_ok', wVars(), '1/31のチェックを通過しました。');
      await wSay(l.text, l.emo, ['執筆', 'ほかには']); return true;
    }
    return false;
  }
  function pushWriting(cfgOk) {
    const n = CTN(); if (!n || !n.setWriting) return;
    const T = wTalk(), W = T ? T.wdata() : {};
    const strs = (a) => (Array.isArray(a) ? a : []).map(e => typeof e === 'string' ? e : e && e.text).filter(Boolean);
    let weekly = '', logged = '', wk = { c: 0, d: 0 };
    if (wReady()) {
      const p = wPace(); wk = { c: p.weekChars, d: p.weekDays };
      const v = Object.assign(wVars(), { week: '{week_chars}', week_chars: '{week_chars}', days: '{days}' });
      const l = T && T.wline('weekly', v), l2 = T && T.wline(p.planDelta < 0 ? 'weekly_behind' : 'weekly_ahead', v);
      weekly = (l && l.text || '今週は{week_chars}字、{days}日でした。応募作は' + nf(p.mainTotal) + '字、必要ペースは1日' + nf(p.pace) + '字です。') + (l2 && l2.text ? '\n' + l2.text : '');
      if (p.todayCount > 0) logged = today();
    }
    n.setWriting(JSON.stringify({ on: wr.on, time: wr.time, nightly: strs(W.nightly).slice(0, 12), weekly, logged, weekChars: wk.c, weekDays: wk.d }));
  }
  /* -- tools in the 記憶 tab -- */
  function wRenderTools() {
    if (!wr.on || !$('wProg')) return;
    const box = $('wProg'); box.textContent = '';
    const line = (t, cls) => box.append(el('div', { class: cls || 'wl' }, t));
    if (!ct) { line('ConTodoを連携すると、進み具合が出ます。'); }
    else if (!ct.wgoal) { line('ConTodoを最新版にしてください（執筆記録に未対応）。'); }
    else {
      const p = wPace(), pct = Math.min(100, Math.round(100 * p.mainTotal / Math.max(1, p.target)));
      line('応募作 ' + nf(p.mainTotal) + ' / ' + nf(p.target) + '字（' + pct + '%）');
      box.append(el('div', { class: 'bar' }, el('i', { style: 'width:' + pct + '%;background:var(--accent)' })));
      line('必要ペース 1日' + nf(p.pace) + '字（初稿 ' + nf(p.draftPace) + (p.checkPace ? ' / 1/31 ' + nf(p.checkPace) : '') + '）　残り' + p.daysLeft + '日');
      line('予定との差 ' + (p.planDelta >= 0 ? '+' : '−') + nf(Math.abs(p.planDelta)) + '字');
      line('連続 ' + p.streak + '日　今週 ' + nf(p.weekChars) + '字 / ' + p.weekDays + '日');
      if (ct.wgoal.checkDate) line('1/31の目標 ' + nf(Math.round(ct.wgoal.target * (ct.wgoal.checkRatio || 0))) + '字：' + (p.behind ? '届いていません。新潮を見送って文學界（9月末）に出すか、文學界には別の作品を書くかを選んでください' : today() > ct.wgoal.checkDate ? '達成' : '残り' + nf(Math.max(0, Math.round(ct.wgoal.target * ct.wgoal.checkRatio) - p.mainTotal)) + '字'), p.behind ? 'wl warn' : 'wl');
      const T = wTalk(), ck = T && WR().checklistItem(today(), T.wdata().checklist);
      if (ck) line('応募前チェック：' + ck.text, 'wl chk');
    }
    if (wPending) line('保留中の記録 ' + wPending + '件（次に書き込めたとき送ります）', 'wl warn');
  }
  $('wSimGo').onclick = () => {
    const t = $('wSim').value, r = WR().simileCheck(t), out = $('wSimRes'); out.textContent = '';
    out.append(el('div', { class: 'wl' }, '直喩 ' + r.count + '箇所 / ' + nf(r.length) + '字　→　1万字あたり ' + r.density + '（目標 10以下）' + (r.density <= 10 ? '。目標の範囲です' : '。多めです') + '（暗喩は数えられません）'));
    const pv = el('div', { class: 'wprev' }); let pos = 0;
    r.hits.forEach(h => { pv.append(t.slice(pos, h.at)); pv.append(el('mark', null, t.substr(h.at, h.len))); pos = h.at + h.len; }); pv.append(t.slice(pos)); out.append(pv);
  };
  $('wSimClr').onclick = () => { $('wSim').value = ''; $('wSimRes').textContent = ''; };
  function wCut() { const r = WR().cutCheck($('wCutB').value, $('wCutA').value, 0.7); $('wCutRes').textContent = ($('wCutB').value && $('wCutA').value) ? '残り ' + r.percent + '%（目標70%以下）' + (r.ok ? '。達成です' : '。あと' + nf(r.needed) + '字削ります') : ''; }
  $('wCutB').oninput = $('wCutA').oninput = wCut;

  /* ---------- weather (Open-Meteo; only the city name is sent, to geocoding) ---------- */
  let wxCity = null, wxData = null, wxTs = 0, wxErr = '';
  async function loadWx() {
    wxCity = await getSetting('wxCity', null); const c = await getSetting('wxCache', null);
    if (wxCity && c && c.lat === wxCity.lat && c.lon === wxCity.lon) { wxData = c.data; wxTs = c.ts; }
    paintWx();
  }
  async function wxGet(url) {
    if (NATIVE && window.GrauNative.httpGet) return await httpGet(url);
    try { const r = await fetch(url); return r.ok ? await r.text() : null; } catch (e) { return null; }
  }
  const postWx = () => { if (wxData) try { frame.contentWindow.postMessage(JSON.stringify({ type: 'weather', kind: wxData.kind }), '*'); } catch (e) {} };
  frame.addEventListener('load', postWx);
  async function wxSetCity(name) {
    name = String(name || '').trim(); wxErr = '';
    if (!name) { wxCity = null; wxData = null; await setSetting('wxCity', null); await setSetting('wxCache', null); paintWx(); return; }
    const body = await wxGet('https://geocoding-api.open-meteo.com/v1/search?name=' + encodeURIComponent(name) + '&count=1&language=ja');
    let r = null; try { r = JSON.parse(body).results[0]; } catch (e) {}
    if (!r) { wxErr = body ? '見つかりませんでした' : '取得できませんでした'; paintWx(); return; }
    wxCity = { name: r.name || name, lat: r.latitude, lon: r.longitude }; wxData = null; wxTs = 0;
    await setSetting('wxCity', wxCity); await setSetting('wxCache', null);
    await wxRefresh(true); paintWx();
  }
  async function wxRefresh(force) {
    if (!wxCity || !window.GrauWeather) return;
    if (!force && wxData && Date.now() - wxTs < 3 * 3600e3) return;
    const body = await wxGet('https://api.open-meteo.com/v1/forecast?latitude=' + wxCity.lat + '&longitude=' + wxCity.lon + '&current=temperature_2m,weather_code&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=2');
    let w = null; try { w = window.GrauWeather.parse(JSON.parse(body)); } catch (e) {}
    if (!w) { wxErr = '天気を取得できませんでした'; paintWx(); return; }
    wxData = w; wxTs = Date.now(); wxErr = '';
    await setSetting('wxCache', { lat: wxCity.lat, lon: wxCity.lon, ts: wxTs, data: w }); postWx(); paintWx();
  }
  function paintWx() {
    if (!$('wxStatus')) return;
    $('wxCity').value = wxCity ? wxCity.name : $('wxCity').value;
    $('wxStatus').textContent = wxErr || (wxCity ? (wxData ? window.GrauWeather.line(wxCity.name, wxData).replace('天気: ', '') : wxCity.name + '（まだ取得していません）') : '未設定');
  }
  $('wxSave').onclick = () => wxSetCity($('wxCity').value);
  const wxPrompt = () => (wxCity && wxData && Date.now() - wxTs < 12 * 3600e3 && window.GrauWeather) ? '\n' + window.GrauWeather.line(wxCity.name, wxData) : '';
  // token-free weather line: once a day; 'open' = first open of the day in the morning (5-11h), 'init' = when initiating
  async function wxLine(mode) {
    const T = window.GrauTalk; if (!wxCity || !wxData || !T || !T.tline || localStorage.getItem('grau.wx.day') === today()) return null;
    const h = new Date().getHours();
    if (mode === 'open' ? !(h >= 5 && h < 11 && Math.random() < 0.6) : Math.random() > 0.3) return null;
    const W = window.GrauWeather, l = T.tline('weather.' + W.lineKey(wxData), W.vars(wxData));
    if (!l || !l.text) return null;
    localStorage.setItem('grau.wx.day', today()); return l;
  }
  async function wxShow(mode) { const l = await wxLine(mode); if (!l) return false; const m = miniSet(null, 'ほかには'); showTab('touch'); await showLine({ text: l.text, emo: l.emo, chips: m.chips, quickSet: m.quickSet }); return true; }

  /* ---------- notifications (native) ---------- */
  const notifCfg = () => { try { return NATIVE && window.GrauNative.notifyConfig ? JSON.parse(window.GrauNative.notifyConfig()) : null; } catch (e) { return null; } };
  async function pushQueue() {
    if (!NATIVE || !window.GrauNative.setTalkQueue || !talkReady) return;
    const cfg = notifCfg(); if (!cfg) return;
    pushWriting();
    const items = [];
    if (cfg.enabled && !wr.on) {
      const now = new Date(), when = [];
      for (let d = 0; d < 7; d++) for (const t of [cfg.t1, cfg.t2]) {
        const [hh, mm] = String(t).split(':').map(Number);
        const x = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, hh || 0, mm || 0);
        if (x > now) when.push(x);
      }
      when.sort((a, b) => a - b);
      const exclude = [], seen = new Set();
      for (const w of when.slice(0, 10)) {
        if (Math.random() < 0.5) { const al = ctSlotLine(w, seen); if (al) { items.push(al); continue; } }
        const it = window.GrauTalk.pickInitiate(await talkCtx(w), { record: false, exclude });
        if (!it) continue;
        exclude.push(it.id); items.push({ id: it.id, text: it.text, emo: it.emo, replies: it.replies });
      }
    }
    window.GrauNative.setTalkQueue(JSON.stringify(items));
  }
  let pendingOpen = null, handledOpen = '', openedFromNotif = false;
  async function handleOpen(json) {
    let o; try { o = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { return; }
    if (!o || !o.text) return;
    const key = (o.id || '') + '|' + o.text;
    if (key === handledOpen) return;
    handledOpen = key;
    if (cur.text === o.text) { showTab('touch'); return; }
    if (window.GrauTalk) window.GrauTalk.markUsed(o.id);
    if (/^writing:/.test(o.id || '')) { wf = { step: 'ask' }; await postInitiate({ id: o.id, text: o.text, emo: o.emo || 'idle', replies: ['書いた', 'まだ', '今日は無理'] }); return; }
    await postInitiate({ id: o.id, text: o.text, emo: o.emo || 'idle', replies: Array.isArray(o.replies) ? o.replies : [] });
  }
  window.grauOnNotificationOpen = (json) => { if (!window.__grauReady) pendingOpen = json; else handleOpen(json); };
  window.grauCheckPending = () => {
    if (!NATIVE || !window.GrauNative.takePendingOpen) return;
    const j = window.GrauNative.takePendingOpen();
    if (j) window.grauOnNotificationOpen(j);
  };
  async function onShow() {
    if (!window.__grauReady) return;
    window.grauCheckPending();
    await sleep(50);
    refreshNews(false); wxRefresh(false);
    if (syMeta.linked && Date.now() - (syMeta.at || 0) > 2 * 60 * 1000) syncRun(false);
    if (ctLinked() && Date.now() - ct.readAt > MIN10) await readContodo();
    await maybeInitiate('resume');
    pushQueue();
  }
  window.grauOnShow = onShow;
  document.addEventListener('visibilitychange', () => { if (!document.hidden) onShow(); });

  /* ---------- chat ---------- */
  async function saveMsg(m) { m.room = m.room || 'talk'; m.threadId = m.threadId || (await thrFor(m.room)).uid; m.id = await dbPut('messages', m); lastMsgTs = m.ts; await thrTouch(m); return m; }
  async function send(text, opts) {
    opts = opts || {};
    if (busy) return;
    if (talkReady && room === 'talk' && lang === 'ja' && !opts.regen && BYE.test(text.trim())) return goodbye(text.trim());
    setBusy(true); stopped = false;
    clearTimeout(idleTimer); lastInput = Date.now();
    const rm = room, lg = lang;
    const st = $('starters'); if (st) st.remove();
    let um = opts.regen;
    if (!um) { um = await saveMsg({ role: 'user', text, ts: Date.now(), room: rm }); addMsg(um, true); }
    toBottom();
    const h = startGrauRow(); emote('thinking');

    { const mc = (!opts.regen && lg === 'ja') ? await memoryCmd(text) : null; if (mc) { await sleep(300); await postGrauLocal(h, mc.text, mc.emo); setBusy(false); scheduleIdle(); return; } }
    // 1) 定型（トークンを使わない）: 雑談 + 日本語のみ
    if (talkReady && rm === 'talk' && lg === 'ja' && text.length <= 30 && await getSetting('talkRules', true)) {
      const ctx = await talkCtx();
      const r = window.GrauTalk.matchRule(text, ctx);
      if (r) {
        await sleep(450 + Math.random() * 350);
        if (stopped) { h.drop(); setBusy(false); emote('idle'); return; }
        await postGrauLocal(h, r.text, r.emo);
        affAdd('chat'); setBusy(false); scheduleIdle(); return;
      }
    }

    // 2) LLM
    let res = null, err = null;
    try {
      const msgs = await buildMessages(text, { room: rm, lang: lg });
      const sv = await styleVals();
      const temp = (roomsOf()[rm] || {}).temperature || 0.7;
      res = await route(text, msgs, { maxTokens: Math.round(120 + sv.verb * 500), apiMaxTokens: 1500, temperature: temp }, (acc) => h.update(cleanText(acc)));
    } catch (e) { err = e; }
    const raw = res && res.raw;
    let shown, emo = 'idle', meta = {};
    if (res == null && !err) { shown = NO_BACKEND; emo = 'sigh'; }
    else if (err && !raw) { shown = stopped ? '（中断しました）' : '応答に失敗しました（' + err.message + '）。設定を確認してください。'; emo = 'gloom'; }
    else { shown = cleanText(raw) || '…'; emo = parseEmo(raw); meta = { src: res.src, prov: res.prov, lang: lg === 'ja' ? undefined : lg }; }
    await finishGrau(h, Object.assign({ text: shown, raw: raw || shown, emo, room: rm }, meta));
    emote(emo);
    if (raw) affAdd('chat');
    setBusy(false);
    scheduleIdle();
  }

  /* ---------- rooms ---------- */
  const roomName = (r) => (roomsOf()[r] || {}).name || r;
  function paintRoom() {
    const box = $('rooms'); box.textContent = '';
    ROOM_ORDER.filter(r => roomsOf()[r]).forEach(r => box.append(el('button', { type: 'button', class: r === room ? 'on' : '', 'data-room': r, onclick: () => setRoom(r) }, roomName(r))));
    const on = box.querySelector('.on'); if (on) on.scrollIntoView({ inline: 'center', block: 'nearest' });
    $('tgFb').hidden = room !== 'english'; $('addBookBtn').hidden = room !== 'books';
    $('roomTools').hidden = room !== 'english' && room !== 'books';
    $('tgFb').textContent = '添削 ' + (fbOn ? 'ON' : 'OFF');
    msgBox.placeholder = room === 'english' ? (fbOn ? 'Write in English' : 'Message') : 'メッセージ';
  }
  async function loadRoom(o) {
    o = o || {};
    const every = await dbAll('messages'); await thrLoad(); await thrMigrate(every);
    const t = await thrFor(room); paintHead(t);
    const all = every.filter(m => m.threadId === t.uid);
    history = []; lastDay = ''; log.textContent = '';
    let from = Math.max(0, all.length - 80);
    if (o.focusTs) { const i = all.findIndex(m => m.ts === o.focusTs); if (i >= 0 && i < from) from = Math.max(0, i - 20); }
    all.slice(from).forEach(m => addMsg(m, false));
    if (!history.length) showStarters();
    toBottom(); wasNear = true; applySearch();
    if (o.focusTs) { const r = [...log.children].find(c => c._m && c._m.ts === o.focusTs); if (r) { r.scrollIntoView({ block: 'center' }); r.classList.add('flash'); setTimeout(() => r.classList.remove('flash'), 2200); wasNear = false; } }
  }
  function showStarters() {
    const r = roomsOf()[room] || {}; const box = el('div', { id: 'starters' }, el('div', { class: 't' }, r.name ? r.name + 'の話題' : ''));
    (r.starters || []).forEach(s => box.append(el('button', { type: 'button', onclick: () => { msgBox.value = s; autosize(); syncSend(); msgBox.focus(); } }, s)));
    if (r.starters && r.starters.length) log.append(box);
  }
  async function setRoom(r, silent) {
    if (!roomsOf()[r]) r = 'talk';
    if (busy && r !== room) { toast('応答中です'); return; }
    room = r; lang = langFor(r); await setSetting('room', r);
    closeSearch(); paintRoom(); await loadRoom();
    if (r === 'news') refreshNews(false);
  }
  $('tgFb').onclick = async () => { fbOn = !fbOn; await setSetting('fbOn', fbOn); lang = langFor(room); paintRoom(); };
  $('addBookBtn').onclick = () => openBookForm();


  /* ---------- conversations (threads) and the reply archive ---------- */
  const TH = () => window.GrauThreads;
  let threads = [], arc = [], arcSet = new Set(), curBy = {}, thrPend = {};   // thrPend: new threads not saved until their first message
  const fmtDT = (ts) => { const d = new Date(ts); return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()); };
  async function thrLoad() {
    threads = await dbAll('threads'); arc = await dbAll('archive');
    Object.keys(thrPend).forEach(u => { const p = thrPend[u]; if (threads.some(x => x.uid === u)) delete thrPend[u]; else if (curBy[p.room || 'talk'] === u) threads.push(p); else delete thrPend[u]; });
    arcSet = new Set(arc.map(a => TH().arcKey(a.threadId, a.msgTs)));
  }
  async function thrNewRec(rm, title, extra) {
    const now = Date.now();
    const t = Object.assign({ uid: mkUid(), title: title || TH().DEFAULT_TITLE, room: rm, ts: now, created: now, updated: now, auto: true }, extra || {});
    thrPend[t.uid] = t; threads.push(t); return t;
  }
  // messages from before threads (or written by an older client) go into one thread per room
  async function thrMigrate(all) {
    const orph = all.filter(m => !m.threadId); if (!orph.length) return;
    const by = {}; orph.forEach(m => { const r = m.room || 'talk'; (by[r] = by[r] || []).push(m); });
    for (const rm in by) {
      const list = by[rm].sort((a, b) => (a.ts || 0) - (b.ts || 0)), uid = 'T-legacy-' + rm;
      let t = threads.find(x => x.uid === uid) || await dbGet('threads', uid);
      if (!t) { t = { uid, title: TH().LEGACY_TITLE, room: rm, ts: list[0].ts || Date.now(), created: list[0].ts || Date.now(), updated: list[list.length - 1].ts || Date.now(), auto: false }; await dbPutRaw('threads', t); threads.push(t); }
      else if (!threads.includes(t)) threads.push(t);
      for (const m of list) { m.threadId = uid; await dbPutRaw('messages', m); }
    }
  }
  async function thrFor(rm) {
    rm = rm || room;
    let t = curBy[rm] && threads.find(x => x.uid === curBy[rm]);
    if (t) return t;
    const id = await getSetting('thr.' + rm, '');
    t = threads.find(x => x.uid === id && (x.room || 'talk') === rm) || TH().sortThreads(threads.filter(x => (x.room || 'talk') === rm))[0];
    if (!t) t = await thrNewRec(rm);
    curBy[rm] = t.uid; return t;
  }
  async function thrSet(t) { curBy[t.room || 'talk'] = t.uid; await dbPutRaw('settings', { key: 'thr.' + (t.room || 'talk'), value: t.uid }); }
  async function thrTouch(m) {
    const t = threads.find(x => x.uid === m.threadId); if (!t) return;
    t.updated = Math.max(t.updated || 0, m.ts || Date.now());
    if (m.role === 'user' && t.auto) { t.title = TH().cleanTitle(m.text); t.auto = false; if (m.threadId === curBy[room]) paintHead(t); }
    delete thrPend[t.uid]; await dbPut('threads', t);
  }
  function paintHead(t) { $('thrTitle').textContent = t.title; $('thrTitle').title = t.title; }
  async function thrGreet() {
    if (room !== 'talk' || !talkReady || !window.GrauTalk.act) return;
    const g = window.GrauTalk.act(null, 'greet', level); if (!g || !g.text) return;
    const m = await saveMsg({ role: 'assistant', text: g.text, raw: g.text, emo: g.emo, src: 'rule', ts: Date.now(), room });
    addMsg(m, true); toBottom(); emote(g.emo || 'idle');
  }
  async function thrNewConv() {
    if (busy) return toast('応答中です');
    const t0 = await thrFor(room);
    const used = (await dbAll('messages')).some(m => m.threadId === t0.uid && m.role === 'user');
    closePanels();
    if (!used) { msgBox.focus(); return; }
    const t = await thrNewRec(room); await thrSet(t); await loadRoom(); await thrGreet(); msgBox.focus();
  }
  async function thrOpen(t) {
    if (busy && t.uid !== curBy[room]) return toast('応答中です');
    await thrSet(t); closePanels(); await loadRoom();
  }
  async function thrDelete(t) {
    if (busy && t.uid === curBy[t.room || 'talk']) return toast('応答中です');
    for (const m of (await dbAll('messages')).filter(x => x.threadId === t.uid)) await dbDel('messages', m.id);
    if (thrPend[t.uid]) delete thrPend[t.uid]; else await dbDel('threads', t.uid);
    threads = threads.filter(x => x.uid !== t.uid);
    if (curBy[t.room || 'talk'] === t.uid) {
      delete curBy[t.room || 'talk'];
      const had = threads.some(x => (x.room || 'talk') === (t.room || 'talk'));
      await loadRoom(); if (!had) await thrGreet();
    }
    await renderThreads();
  }
  function startRename(t, node) {
    const inp = el('input', { class: 'tren', value: t.title, maxLength: 60 });
    node.replaceWith(inp); inp.focus(); inp.select();
    let done = false;
    const fin = async (save) => {
      if (done) return; done = true;
      const v = inp.value.trim();
      if (save && v && v !== t.title) { t.title = v; t.auto = false; await dbPut('threads', t); if (t.uid === curBy[room]) paintHead(t); }
      renderThreads();
    };
    inp.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); fin(true); } else if (e.key === 'Escape') fin(false); };
    inp.onblur = () => fin(true);
  }
  async function renderThreads(rename) {
    const box = $('thrList'); const q = $('thrSearch').value;
    const mb = new Map();
    (await dbAll('messages')).forEach(m => { if (m.threadId) { if (!mb.has(m.threadId)) mb.set(m.threadId, []); mb.get(m.threadId).push(m); } });
    for (const l of mb.values()) l.sort((a, b) => (a.ts || 0) - (b.ts || 0));
    const list = TH().searchThreads(threads.filter(t => (t.room || 'talk') === room), mb, q);
    box.textContent = '';
    if (!list.length) box.append(el('div', { class: 'empty' }, q ? '見つかりません' : '会話はありません'));
    for (const { t, snip } of list) {
      const prev = snip || TH().previewOf(mb.get(t.uid));
      const tt = el('span', { class: 'tt' }, t.title);
      const body = el('button', { type: 'button', class: 'tb', onclick: () => thrOpen(t) }, tt, el('small', {}, fmtDT(t.updated || t.ts) + (prev ? '　' + prev : '')));
      const del = el('button', { type: 'button', class: 'tdel', 'aria-label': '削除' }, '削除'); twoTap(del, () => thrDelete(t));
      const row = el('div', { class: 'thr' + (t.uid === curBy[room] ? ' on' : '') }, body, el('button', { type: 'button', class: 'tedit', 'aria-label': '名前を変える', onclick: () => startRename(t, tt) }, '✎'), del);
      row.dataset.uid = t.uid; box.append(row);
      if (rename === t.uid) startRename(t, tt);
    }
    $('thrRoom').textContent = roomName(room);
  }
  function closePanels() {
    let any = false;
    ['thrPanel', 'arcPanel'].forEach(i => { if (!$(i).hidden) { $(i).hidden = true; any = true; } });
    return any;
  }
  async function openThreads(rename) { closeMenu(); $('arcPanel').hidden = true; $('thrSearch').value = ''; $('thrPanel').hidden = false; await renderThreads(rename); }
  $('thrBtn').onclick = () => { if ($('thrPanel').hidden) openThreads(); else closePanels(); };
  $('thrX').onclick = closePanels; $('arcX').onclick = closePanels;
  $('thrNew').onclick = thrNewConv; $('thrNew2').onclick = thrNewConv;
  $('thrSearch').addEventListener('input', () => renderThreads());
  { let t = null, long = false; const b = $('thrTitle');
    b.addEventListener('pointerdown', () => { long = false; clearTimeout(t); t = setTimeout(() => { long = true; openThreads(curBy[room]); }, 520); });
    ['pointerup', 'pointermove', 'pointercancel', 'pointerleave'].forEach(ev => b.addEventListener(ev, () => clearTimeout(t)));
    b.addEventListener('click', () => { if (long) { long = false; return; } if ($('thrPanel').hidden) openThreads(); else closePanels(); }); }

  // reply archive
  function starBtn(m) {
    const on = arcSet.has(TH().arcKey(m.threadId, m.ts));
    const b = el('button', { type: 'button', class: 'star' + (on ? ' on' : ''), 'aria-label': on ? '保存を外す' : '保存', 'aria-pressed': String(on) }, on ? '★' : '☆');
    b.onclick = async (e) => { e.stopPropagation(); await arcToggle(m); const n = starBtn(m); b.replaceWith(n); };
    return b;
  }
  async function arcToggle(m) {
    const key = TH().arcKey(m.threadId, m.ts);
    if (arcSet.has(key)) {
      const it = arc.find(a => TH().arcKey(a.threadId, a.msgTs) === key);
      if (it) { await dbDel('archive', it.id); arc = arc.filter(x => x !== it); }
      arcSet.delete(key); toast('保存を外しました');
    } else {
      const t = threads.find(x => x.uid === m.threadId);
      const it = TH().makeArchive(m, history, t, Date.now()); it.id = await dbPut('archive', it);
      arc.push(it); arcSet.add(key); toast('保存しました');
    }
    [...log.children].forEach(r => { if (r._m === m) { const o = r.querySelector('.star'); if (o) o.replaceWith(starBtn(m)); } });
    if (!$('arcPanel').hidden) renderArchive();
  }
  function renderArchive() {
    const box = $('arcList'), list = TH().searchArchive(arc, $('arcSearch').value);
    box.textContent = '';
    if (!list.length) box.append(el('div', { class: 'empty' }, $('arcSearch').value ? '見つかりません' : '保存した返答はまだありません'));
    list.forEach(it => {
      const txt = el('div', { class: 'at' }, it.text);
      txt.onclick = () => txt.classList.toggle('open');
      const memo = el('textarea', { class: 'am', rows: 2, placeholder: 'メモ', value: it.memo || '' }); memo.hidden = !it.memo;
      memo.onblur = async () => { const v = memo.value.trim(); if (v !== (it.memo || '')) { it.memo = v; await dbPut('archive', it); } };
      const exists = threads.some(t => t.uid === it.threadId);
      const del = el('button', { type: 'button' }, '削除'); twoTap(del, async () => { await dbDel('archive', it.id); arc = arc.filter(x => x !== it); arcSet.delete(TH().arcKey(it.threadId, it.msgTs)); renderArchive(); [...log.children].forEach(r => { if (r._m && r._m.threadId === it.threadId && r._m.ts === it.msgTs) { const o = r.querySelector('.star'); if (o) o.replaceWith(starBtn(r._m)); } }); });
      const btns = el('div', { class: 'ab' },
        exists ? el('button', { type: 'button', class: 'ago', onclick: () => arcJump(it) }, '元の会話') : el('span', { class: 'gone' }, it.threadId === 'touch' ? 'ふれあいの返答' : '元の会話は削除済み'),
        el('button', { type: 'button', class: 'acp', onclick: () => { copyText(it.text); toast('コピーしました'); } }, 'コピー'),
        el('button', { type: 'button', class: 'amemo', onclick: () => { memo.hidden = !memo.hidden; if (!memo.hidden) memo.focus(); } }, 'メモ'), del);
      box.append(el('div', { class: 'arc' }, el('div', { class: 'aq' }, (it.question ? 'Q. ' + TH().oneLine(it.question, 60) : '') ), txt, memo, el('small', {}, fmtDT(it.savedAt) + '　' + (it.threadTitle || '')), btns));
    });
  }
  async function arcJump(it) {
    const t = threads.find(x => x.uid === it.threadId); if (!t) return toast('元の会話はありません');
    if (busy) return toast('応答中です');
    room = t.room || 'talk'; lang = langFor(room); await setSetting('room', room); await thrSet(t);
    closePanels(); closeSearch(); paintRoom(); await loadRoom({ focusTs: it.msgTs });
  }
  $('arcBtn').onclick = async () => { if (!$('arcPanel').hidden) return closePanels(); closeMenu(); $('thrPanel').hidden = true; await thrLoad(); $('arcSearch').value = ''; $('arcPanel').hidden = false; renderArchive(); };
  $('arcSearch').addEventListener('input', renderArchive);

  /* ---------- room menu / search / scroll button ---------- */
  let resetArmed = false;
  $('roomMenuBtn').onclick = (e) => {
    e.stopPropagation(); resetArmed = false;
    const items = [['会話をリセット', async () => {
      if (busy) return toast('応答中です');
      { const th = await thrFor(room); for (const m of (await dbAll('messages')).filter(x => x.threadId === th.uid)) await dbDel('messages', m.id); if (!th.legacy && th.title !== TH().DEFAULT_TITLE) { th.title = TH().DEFAULT_TITLE; th.auto = true; await dbPut('threads', th); } }
      await loadRoom(); toast(roomName(room) + 'の会話を消しました');
    }]];
    items.keep = (label) => { if (!resetArmed) { resetArmed = true; const b = [...menu.children].find(x => x.textContent === label); if (b) b.textContent = '本当に消す'; return true; } return false; };
    popMenu($('roomMenuBtn'), items);
    menu.style.top = ($('roomMenuBtn').getBoundingClientRect().bottom + 4) + 'px';
  };
  function applySearch() {
    const q = $('searchIn').value.trim().toLowerCase();
    let any = false;
    [...log.children].forEach(c => {
      if (c.classList.contains('day')) c.classList.toggle('hide', !!q);
      else if (c._m) { const hit = !!q && (c._m.text || '').toLowerCase().includes(q); c.classList.toggle('hit', hit); c.classList.toggle('hide', !!q && !hit); any = any || hit; }
    });
  }
  function closeSearch() { $('searchBar').hidden = true; $('searchIn').value = ''; applySearch(); }
  $('srchBtn').onclick = () => { const s = $('searchBar'); if (s.hidden) { s.hidden = false; $('searchIn').focus(); } else closeSearch(); };
  $('searchX').onclick = closeSearch;
  $('searchIn').addEventListener('input', applySearch);
  const tbb = $('toBottomBtn');
  log.addEventListener('scroll', () => { tbb.hidden = nearBottom(); });
  tbb.onclick = () => { toBottom(); tbb.hidden = true; };

  /* ---------- regenerate / edit & resend ---------- */
  async function regen(m) {
    const i = history.indexOf(m); const prev = history[i - 1];
    if (!prev || prev.role !== 'user' || busy) return;
    await dbDel('messages', m.id); history.splice(i, 1);
    const row = [...log.children].find(c => c._m === m); if (row) row.remove();
    await send(prev.text, { regen: prev });
  }
  async function editResend(m) {
    const i = history.indexOf(m);
    for (const x of history.slice(i)) await dbDel('messages', x.id);
    await loadRoom();
    msgBox.value = m.text; autosize(); syncSend(); msgBox.focus();
  }
  window.grauBack = () => { if (!$('ttPanel').hidden) { $('ttPanel').hidden = true; return true; } if (closePanels()) return true; if (composing) { closeCompose(); return true; } if (!$('bookDlg').hidden) { $('bookDlg').hidden = true; return true; } if (!menu.hidden) { closeMenu(); return true; } if (!$('touch').classList.contains('on')) { showTab('touch'); return true; } return false; };

  /* ---------- tabs ---------- */
  function showTab(n) {
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === n));
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === n));
    if (n === 'memory') renderMemory(); if (n === 'settings') renderSettings();
    if (n === 'touch' && window.__grauReady) dlgExpired();
    if (n === 'chat') { if (!busy) loadRoom(); setTimeout(toBottom, 0); wasNear = true; }
    if (n !== 'touch') closeCompose();
  }
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));

  /* ---------- memory screen ---------- */
  function twoTap(btn, fn) {
    let armed = false;
    btn.onclick = () => { if (!armed) { armed = true; btn.textContent = '本当に?'; setTimeout(() => { armed = false; btn.textContent = '削除'; }, 2500); } else fn(); };
    return btn;
  }
  async function renderMemory() {
    renderBooks(); wRenderTools();
    const pl = $('profileList'); pl.textContent = '';
    for (const p of (await dbAll('profile')).sort((x, y) => String(x.k || x.key).localeCompare(String(y.k || y.key)))) {
      const v = el('textarea', { value: p.value, rows: 1 });
      const left = p.exp ? '（' + Math.max(0, Math.ceil((p.exp - Date.now()) / 86400000)) + '日で消えます）' : '';
      pl.append(el('div', { class: 'item' }, el('div', { class: 'k small' }, (p.k || p.key) + (left ? '\n' + left : '')), v,
        el('button', { onclick: async () => { await dbPut('profile', Object.assign({}, p, { value: v.value, t: Date.now() })); toast('保存しました'); } }, '保存'),
        twoTap(el('button', { class: 'danger' }, '削除'), async () => { await dbDel('profile', p.key); renderMemory(); })));
    }
    if (!pl.firstChild) pl.append(el('div', { class: 'small' }, 'まだ何も覚えていません'));
    for (const [store, id] of [['summaries', 'summaryList'], ['notes', 'noteList']]) {
      const box = $(id); box.textContent = '';
      for (const s of await dbAll(store)) {
        const v = el('textarea', { value: s.text, rows: 3 });
        box.append(el('div', { class: 'item' }, v,
          el('button', { onclick: async () => { s.text = v.value; await dbPut(store, s); toast('保存しました'); } }, '保存'),
          twoTap(el('button', { class: 'danger' }, '削除'), async () => { await dbDel(store, s.id); renderMemory(); })));
      }
      if (!box.firstChild) box.append(el('div', { class: 'small' }, 'なし'));
    }
  }
  $('addFact').onclick = async () => { const k = $('newKey').value.trim(), v = $('newVal').value.trim(); if (!k || !v) return; await factUpsert(k, v); $('newKey').value = $('newVal').value = ''; renderMemory(); };
  $('addNote').onclick = async () => { const t = $('newNote').value.trim(); if (!t) return; await dbPut('notes', { text: t, ts: Date.now() }); $('newNote').value = ''; renderMemory(); };

  /* ---------- settings screen ---------- */
  function renderLlm(ev) {
    const s = localStatus();
    const names = { none: '未設定（モデルがありません）', loading: '読み込み中', ready: s.mock ? '準備完了（デスクトップ確認用のモック）' : '準備完了', error: 'エラー' };
    let t = '状態: ' + (names[s.state] || s.state);
    if (s.path) t += '\nモデル: ' + s.path + '（' + s.sizeMB + ' MB）';
    if (s.message) t += '\n' + s.message;
    $('llmStatus').textContent = t; $('llmStatus').style.whiteSpace = 'pre-wrap';
    if (ev) {
      const bar = $('dlBar');
      bar.style.width = (ev.progress >= 0 ? Math.round(ev.progress * 100) : 50) + '%';
      $('dlText').textContent = ({ downloading: 'ダウンロード中 ', importing: '取り込み中 ', loading: '読み込み中 ' }[ev.phase] || '') + (ev.message || '');
    }
  }
  window.grauOnModel = (ev) => { renderLlm(ev); if (ev.phase === 'ready' || ev.phase === 'error') toast(ev.message); };

  function renderProviders() {
    const box = $('providers'); box.textContent = '';
    const list = providers();
    list.forEach((p, i) => {
      const f = (label, key, type, ph) => { const inp = el('input', { type: type || 'text', value: p[key] == null ? '' : p[key], placeholder: ph || '' }); inp.onchange = () => { p[key] = key === 'cap' ? Math.max(0, parseInt(inp.value, 10) || 0) : inp.value.trim(); saveProviders(list); }; return el('label', null, label, inp); };
      const card = el('div', { class: 'card provider' },
        el('div', { class: 'head' }, el('span', null, (p.name || '(名称なし)')),
          el('span', null,
            el('button', { onclick: () => { if (i > 0) { list.splice(i - 1, 0, list.splice(i, 1)[0]); saveProviders(list); renderProviders(); } } }, '↑'), ' ',
            twoTap(el('button', { class: 'danger' }, '削除'), () => { list.splice(i, 1); saveProviders(list); renderProviders(); }))),
        f('名前', 'name'), f('ベースURL', 'base'), f('モデル', 'model'), f('APIキー', 'key', 'password'), f('1日の上限回数（0=無制限）', 'cap', 'number'));
      usageCount(p).then(n => card.querySelector('.head span').textContent = (p.name || '(名称なし)') + '　本日 ' + n + ' 回');
      box.append(card);
    });
    if (!list.length) box.append(el('div', { class: 'small' }, '外部APIは未設定です'));
  }
  function mkId() { return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function renderPresets() {
    const b = $('presets'); b.textContent = '';
    PRESETS.forEach(pr => b.append(el('button', { onclick: () => { const l = providers(); l.push({ id: mkId(), name: pr.name, base: pr.base, model: pr.model, key: '', cap: 200 }); saveProviders(l); renderProviders(); } }, pr.name + 'を追加')));
  }
  async function renderSettings() {
    renderLlm(); renderProviders(); renderPresets();
    $('tmpl').value = await getSetting('tmpl', 'gemma');
    $('talkRules').checked = await getSetting('talkRules', true);
    $('newsOn').checked = newsOn; paintCt(); paintSync(); wrPaint();
    const nc = notifCfg();
    $('notifOn').disabled = $('notifT1').disabled = $('notifT2').disabled = !nc;
    if (nc) { $('notifOn').checked = nc.enabled; $('notifT1').value = nc.t1; $('notifT2').value = nc.t2; }
    $('notifText').textContent = !nc ? 'アプリ版でのみ使えます' : nc.enabled && !nc.allowed ? '通知が許可されていません。端末の設定で許可してください。' : '時刻は前後10分ほどずれます';
    const sv = await styleVals(); $('sVerb').value = sv.verb; $('sDirect').value = sv.direct; styleText(sv.verb, sv.direct);
    $('ver').textContent = 'Grau ' + (NATIVE ? 'アプリ版 ' + window.GrauNative.appVersion() : 'ブラウザ版（モック）');
  }
  function styleText(v, d) { $('styleText').textContent = '返答は約' + Math.round(2 + v * 12) + '文以内 / 指摘: ' + (d < 0.35 ? '婉曲' : d > 0.65 ? '率直' : '標準'); }
  $('sVerb').oninput = async (e) => { await setSetting('verbosity', +e.target.value); styleText(+e.target.value, +$('sDirect').value); };
  $('sDirect').oninput = async (e) => { await setSetting('directness', +e.target.value); styleText(+$('sVerb').value, +e.target.value); };
  $('newsOn').onchange = async (e) => { newsOn = e.target.checked; await setSetting('newsOn', newsOn); if (newsOn) refreshNews(true); };
  $('talkRules').onchange = (e) => setSetting('talkRules', e.target.checked);
  function saveNotif() {
    if (!NATIVE || !window.GrauNative.setNotify) return;
    window.GrauNative.setNotify($('notifOn').checked, $('notifT1').value || '12:15', $('notifT2').value || '20:40');
    setTimeout(() => { renderSettings(); pushQueue(); }, 600);
  }
  ['notifOn', 'notifT1', 'notifT2'].forEach(id => $(id).onchange = saveNotif);
  $('notifTest').onclick = () => { if (NATIVE && window.GrauNative.testNotification) window.GrauNative.testNotification(); else toast('アプリ版でのみ使えます'); };
  $('tmpl').onchange = (e) => setSetting('tmpl', e.target.value);
  $('addProvider').onclick = () => { const l = providers(); l.push({ id: mkId(), name: '', base: '', model: '', key: '', cap: 200 }); saveProviders(l); renderProviders(); };
  $('importModel').onclick = () => NATIVE ? window.GrauNative.importModel() : toast('アプリ版でのみ使えます');
  $('dlModel').onclick = () => { const u = $('dlUrl').value.trim(); if (!u) return; NATIVE ? window.GrauNative.downloadModel(u) : toast('アプリ版でのみ使えます'); };
  $('dlCancel').onclick = () => NATIVE && window.GrauNative.cancelDownload();
  $('delModel').onclick = () => NATIVE && window.GrauNative.deleteModel();
  $('clearChat').onclick = async () => { await dbClear('messages'); await dbClear('threads'); await dbClear('touchtalk'); curBy = {}; await setSetting('lastSummarized', 0); await loadRoom(); toast('会話履歴を消しました'); };

  /* ---------- export / import ---------- */
  async function exportAll() {
    const data = { app: 'grau', version: 1, exportedAt: new Date().toISOString(), providers: providers(), stores: {} };
    for (const s of Object.keys(STORES)) data.stores[s] = (await dbAll(s)).filter(r => !(s === 'settings' && r.key === 'syncBackup'));
    const text = JSON.stringify(data, null, 1), name = 'grau-' + today() + '.json';
    if (NATIVE && window.GrauNative.saveText) { window.GrauNative.saveText(name, text); return; }
    const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: name });
    document.body.append(a); a.click(); a.remove();
  }
  $('exportData').onclick = exportAll;
  $('importData').onclick = () => $('importFile').click();
  $('importFile').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      const d = JSON.parse(await f.text());
      if (d.app !== 'grau' || !d.stores) throw new Error('形式が違います');
      syncQuiet = true;
      try { for (const s of Object.keys(STORES)) { if (!d.stores[s]) continue; await dbClear(s); for (const v of d.stores[s]) await dbPut(s, v); } } finally { syncQuiet = false; }
      syncTouch();
      if (Array.isArray(d.providers)) saveProviders(d.providers);
      toast('読み込みました'); renderSettings();
    } catch (err) { toast('読み込めませんでした: ' + err.message); }
    e.target.value = '';
  };

  /* ---------- memory formation ---------- */
  function scheduleIdle() { clearTimeout(idleTimer); idleTimer = setTimeout(summarize, 5 * 60 * 1000); }
  async function summarize() {
    if (busy || summing) return;
    const last = await getSetting('lastSummarized', 0);
    const all = (await dbAll('messages')).filter(m => m.id > last);
    const lastTT = await getSetting('lastSummarizedTT', 0);
    const tt = (await dbAll('touchtalk')).filter(r => !r.deleted && r.ts > lastTT && r.text);
    const fresh = all.filter(m => !m.noMem).concat(tt).sort((a, b) => (a.ts || 0) - (b.ts || 0));
    if (fresh.length < 6) return;
    summing = true;
    try {
      const convo = fresh.map(m => (m.role === 'user' ? 'ユーザー: ' : 'グラウ: ') + m.text).join('\n');
      const msgs = [
        { role: 'system', content: 'あなたは会話記録の整理係です。出力はJSONのみ。' },
        { role: 'user', content: '次の会話を3行で要約し、ユーザー自身についての事実（名前・職業・好み・予定・目標など）があれば抽出してください。項目名は、当てはまるなら 好き・嫌い・仕事・予定・家族・健康・最近・呼び名 のどれかにしてください。\n形式: {"summary":"3行の要約","facts":{"項目":"内容"}}\n事実がなければ facts は {} にしてください。\n\n' + convo }
      ];
      const res = await route('要約', msgs, { maxTokens: 400, temperature: 0.2 }, () => {});
      const raw = res && res.raw;
      if (!raw) return;
      const m = raw.match(/\{[\s\S]*\}/);
      let j = null; try { j = m && JSON.parse(m[0]); } catch (e) {}
      if (!NATIVE && !j) j = { summary: '（モック）会話の要約', facts: {} };
      if (j && typeof j.summary === 'string' && j.summary.trim()) {
        await dbPut('summaries', { text: j.summary.trim(), ts: Date.now() });
        if (j.facts && typeof j.facts === 'object') for (const k in j.facts) { const v = String(j.facts[k] || '').trim(); if (k && v) await factUpsert(k, v); }
        await memoryMaintain();
        if (all.length) await setSetting('lastSummarized', all[all.length - 1].id);
        if (tt.length) await setSetting('lastSummarizedTT', Math.max(...tt.map(r => r.ts)));
      }
    } catch (e) { /* 次の機会に再試行 */ }
    finally { summing = false; }
  }
  window.grauOnHide = summarize;
  document.addEventListener('visibilitychange', () => { if (document.hidden) summarize(); });

  /* ---------- init ---------- */
  (async function init() {
    await openDB();
    persona = await loadPersona();
    talkReady = !!(await window.GrauTalk.load());
    newsOn = await getSetting('newsOn', true); fbOn = await getSetting('fbOn', true);
    const nc = await getSetting('newsCache', null); if (nc) { newsItems = nc.items || []; newsTs = nc.ts || 0; }
    await loadBooks();
    await loadAff();
    await memoryMaintain(); await loadWx();
    await loadCt(); await loadWr(); flushPending();
    lastMsgTs = (await dbAll('messages')).reduce((t, m) => Math.max(t, m.ts || 0), 0);
    room = await getSetting('room', 'talk'); if (!roomsOf()[room]) room = 'talk'; lang = langFor(room);
    paintRoom(); await loadRoom();
    const tl = await dbAll('touchlog');
    tUser = tl.filter(r => r.role === 'user').slice(-10).map(r => r.text);
    if (tl.length) touchLastTs = tl[tl.length - 1].ts;
    const lg = [...tl].reverse().find(r => r.role === 'grau');
    cur = { text: lg ? lg.text : 'ご用件をどうぞ。', emo: 'idle', chips: [] };
    try { const s = JSON.parse(localStorage.getItem('grau.dialog')); if (s && s.cur && s.cur.dlg && Date.now() - s.ts < 30 * 60 * 1000) cur = s.cur; } catch (e) {}
    setPanel(cur.text, srcOf()); renderTChips();
    refreshNews(false);
    if (!providers().length && !(await getSetting('seeded', false))) {
      saveProviders(PRESETS.map(p => ({ id: mkId(), name: p.name, base: p.base, model: p.model, key: '', cap: 200 })));
      await setSetting('seeded', true);
    }
    const lastA = [...history].reverse().find(m => m.role === 'assistant');
    pendingEmo = lastA && lastA.emo ? 'peek' : 'idle';
    emote(pendingEmo);
    syncSend();
    window.__grauReady = true;
    // 初回だけ通知の許可を尋ねる（アプリ版）
    if (NATIVE && window.GrauNative.setNotify && !(await getSetting('notifAsked', false))) {
      await setSetting('notifAsked', true);
      const nc = notifCfg(); if (nc) window.GrauNative.setNotify(true, nc.t1, nc.t2);
    }
    if (pendingOpen) { const j = pendingOpen; pendingOpen = null; openedFromNotif = true; await handleOpen(j); }
    window.grauCheckPending();
    readContodo().then(() => {});
    if (wxCity) await Promise.race([wxRefresh(false), sleep(2500)]);
    if (syMeta.linked) await syncRun(false);
    let did = false;
    if (!openedFromNotif && !cur.dlg) did = (await agendaOpen('soon')) || (await wxShow('open')) || (await greetLine()) || (await agendaOpen('other')) || (await wOpenLine());
    if (!did) await maybeInitiate('resume');
    pushQueue();
    armIdle(MIN10);
    window.grauDebug = { onChip: onTChip, showLine, tt: () => dbAll('touchtalk'), thr: () => ({ threads: threads.filter(t => !thrPend[t.uid]), arc, curBy }), wx: () => ({ wxCity, wxData }), wxSet: wxSetCity, wxLine, facts: factsAll, cmd: memoryCmd, wr: () => ({ wr, wf, ct, wTopics, emo: pendingEmo }), wPace: () => wPace(), wWrite: writeLogs, sync: () => syncRun(true), syMeta: () => syMeta, syData: syLocalData, contodo: () => ({ ct, err: ctErr, block: ctBlock() }), ctRead: readContodo, agenda: agendaOpen, initiate: async () => { const it = window.GrauTalk.pickInitiate(await talkCtx()); if (it) await postInitiate(it); return !!it; }, history: () => history, aff: () => aff, level: () => level, setPts: async (p) => { aff.pts = p; level = levelOf(p); await saveAff(); paintAff(); postAff(); }, cur: () => cur, lastSystem: () => lastSystem, setRoom, books: () => bookCache, news: () => newsItems, newsLine: async () => { const l = await newsLine(true); if (l) await showLine(l); return !!l; }, room: () => room, talkReady: () => talkReady, queue: pushQueue };
  })();
})();
