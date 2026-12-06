'use strict';
/* Grau — plain JS, no build step. */
(function () {
  const $ = (id) => document.getElementById(id);
  const STATES = ['idle','question','thinking','bored','alert','sleepy','peek','hide','sigh','shy','relax','doubt','surprised','annoyed','proud','faceaway','sulk','fond','gloom','sparkle'];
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
  let busy = false, curAbort = null, curLocalId = null;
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
  const STORES = { messages: { keyPath: 'id', autoIncrement: true }, profile: { keyPath: 'key' }, summaries: { keyPath: 'id', autoIncrement: true }, notes: { keyPath: 'id', autoIncrement: true }, settings: { keyPath: 'key' }, usage: { keyPath: 'key' } };
  let db;
  function openDB() {
    return new Promise((res, rej) => {
      const r = indexedDB.open('grau', 1);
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
  const dbPut = (s, v) => tx(s, 'readwrite', (o) => o.put(v));
  const dbDel = (s, k) => tx(s, 'readwrite', (o) => o.delete(k));
  const dbClear = (s) => tx(s, 'readwrite', (o) => o.clear());
  const dbGet = (s, k) => tx(s, 'readonly', (o) => o.get(k));
  async function getSetting(k, d) { const r = await dbGet('settings', k); return r ? r.value : d; }
  const setSetting = (k, value) => dbPut('settings', { key: k, value });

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
    const q = bigrams(query); if (!q.size) return [];
    const sums = await dbAll('summaries');
    return sums.map(s => { let n = 0; for (const g of bigrams(s.text)) if (q.has(g)) n++; return { s, n }; })
      .filter(x => x.n >= 2).sort((a, b) => b.n - a.n).slice(0, 3).map(x => x.s.text);
  }
  async function styleVals() {
    const st = persona.style || {};
    const def = ((st.maxSentences || 3) - 2) / 6;
    return { verb: await getSetting('verbosity', def), direct: await getSetting('directness', st.directness != null ? st.directness : 0.5) };
  }
  async function buildMessages(userText) {
    const { verb, direct } = await styleVals();
    const profile = (await dbAll('profile')).map(p => '- ' + p.key + ': ' + p.value).join('\n') || '（まだ何も知らない）';
    const mems = (await retrieveMemories(userText)).map(t => '- ' + t.replace(/\n+/g, ' / ')).join('\n') || '（なし）';
    const notes = (await dbAll('notes')).slice(-8).map(n => '- ' + n.text).join('\n') || '（なし）';
    const now = new Date().toLocaleString('ja-JP', { dateStyle: 'full', timeStyle: 'short' });
    let sys = persona.system
      .replace(/\{maxSentences\}/g, String(Math.round(2 + verb * 6)))
      .replace(/\{profile\}/g, profile).replace(/\{memories\}/g, mems).replace(/\{notes\}/g, notes).replace(/\{now\}/g, now);
    if (direct < 0.35) sys += '\n指摘はより婉曲に。'; else if (direct > 0.65) sys += '\n指摘は率直に。';
    const msgs = [{ role: 'system', content: sys }];
    (persona.fewshot || []).forEach(f => { msgs.push({ role: 'user', content: f.user }, { role: 'assistant', content: f.assistant }); });
    const hist = (await dbAll('messages')).slice(-16);
    hist.forEach(m => msgs.push({ role: m.role, content: m.raw || m.text }));
    return msgs;
  }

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
    const text = '結論から言います。これはデスクトップ確認用のモック応答です。実機ではローカルモデルか外部APIが応答します。<emo>proud</emo>';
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
        body: JSON.stringify({ model: p.model, messages: msgs, stream: true, temperature: opts.temperature, max_tokens: opts.maxTokens })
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
      try { return c.type === 'local' ? await genLocal(msgs, opts, onDelta) : await genExternal(c.p, msgs, opts, onDelta); }
      catch (e) { lastErr = e; if (e.name === 'AbortError' && stopped) throw e; }
    }
    throw lastErr || new Error('failed');
  }
  let stopped = false;

  /* ---------- chat ---------- */
  function setBubble(t) { $('bubbleText').textContent = t || '…'; const b = $('bubble'); b.scrollTop = b.scrollHeight; }

  async function send(text) {
    if (busy) return;
    busy = true; stopped = false;
    $('send').textContent = '停止';
    clearTimeout(idleTimer);
    await dbPut('messages', { role: 'user', text, ts: Date.now() });
    setBubble('…'); emote('thinking');
    let raw = null, err = null;
    try {
      const msgs = await buildMessages(text);
      const sv = await styleVals();
      raw = await route(text, msgs, { maxTokens: Math.round(120 + sv.verb * 500), temperature: 0.7 }, (acc) => setBubble(cleanText(acc)));
    } catch (e) { err = e; }
    let shown, emo = 'idle';
    if (raw == null && !err) { shown = NO_BACKEND; emo = 'sigh'; }
    else if (err && !(raw)) { shown = stopped ? '（中断しました）' : '応答に失敗しました（' + err.message + '）。設定を確認してください。'; emo = 'gloom'; }
    else { shown = cleanText(raw) || '…'; emo = parseEmo(raw); }
    setBubble(shown);
    await dbPut('messages', { role: 'assistant', text: shown, raw: raw || shown, emo, ts: Date.now() });
    emote(emo);
    busy = false; $('send').textContent = '送信';
    scheduleIdle();
  }

  $('inputBar').addEventListener('submit', (e) => {
    e.preventDefault();
    if (busy) { stopped = true; if (curAbort) curAbort.abort(); if (curLocalId && NATIVE) window.GrauNative.cancel(curLocalId); return; }
    const t = $('msg').value.trim(); if (!t) return;
    $('msg').value = ''; send(t);
  });

  /* ---------- history overlay ---------- */
  async function showHistory() {
    const list = $('historyList'); list.textContent = '';
    let day = '';
    for (const m of await dbAll('messages')) {
      const d = new Date(m.ts).toLocaleDateString('ja-JP');
      if (d !== day) { day = d; list.append(el('div', { class: 'day' }, d)); }
      list.append(el('div', { class: 'msgRow ' + m.role }, el('div', null, m.text)));
    }
    if (!list.firstChild) list.append(el('div', { class: 'day' }, 'まだ会話がありません'));
    $('history').classList.add('open'); list.scrollTop = list.scrollHeight;
  }
  const closeHistory = () => $('history').classList.remove('open');
  $('closeHistory').onclick = closeHistory;
  $('bubble').addEventListener('click', showHistory);
  let ty = null;
  $('bubble').addEventListener('touchstart', (e) => { ty = e.touches[0].clientY; }, { passive: true });
  $('bubble').addEventListener('touchend', (e) => { if (ty != null && ty - e.changedTouches[0].clientY > 40) showHistory(); ty = null; });
  window.grauBack = () => { if ($('history').classList.contains('open')) { closeHistory(); return true; } if (!$('chat').classList.contains('on')) { showTab('chat'); return true; } return false; };

  /* ---------- tabs ---------- */
  function showTab(n) {
    document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === n));
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === n));
    if (n === 'memory') renderMemory(); if (n === 'settings') renderSettings();
  }
  document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => showTab(b.dataset.tab));

  /* ---------- memory screen ---------- */
  function twoTap(btn, fn) {
    let armed = false;
    btn.onclick = () => { if (!armed) { armed = true; btn.textContent = '本当に?'; setTimeout(() => { armed = false; btn.textContent = '削除'; }, 2500); } else fn(); };
    return btn;
  }
  async function renderMemory() {
    const pl = $('profileList'); pl.textContent = '';
    for (const p of await dbAll('profile')) {
      const v = el('textarea', { value: p.value, rows: 1 });
      pl.append(el('div', { class: 'item' }, el('div', { class: 'k small' }, p.key), v,
        el('button', { onclick: async () => { await dbPut('profile', { key: p.key, value: v.value }); toast('保存しました'); } }, '保存'),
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
  $('addFact').onclick = async () => { const k = $('newKey').value.trim(), v = $('newVal').value.trim(); if (!k || !v) return; await dbPut('profile', { key: k, value: v }); $('newKey').value = $('newVal').value = ''; renderMemory(); };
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
    const sv = await styleVals(); $('sVerb').value = sv.verb; $('sDirect').value = sv.direct; styleText(sv.verb, sv.direct);
    $('ver').textContent = 'Grau ' + (NATIVE ? 'アプリ版 ' + window.GrauNative.appVersion() : 'ブラウザ版（モック）');
  }
  function styleText(v, d) { $('styleText').textContent = '返答は約' + Math.round(2 + v * 6) + '文以内 / 指摘: ' + (d < 0.35 ? '婉曲' : d > 0.65 ? '率直' : '標準'); }
  $('sVerb').oninput = async (e) => { await setSetting('verbosity', +e.target.value); styleText(+e.target.value, +$('sDirect').value); };
  $('sDirect').oninput = async (e) => { await setSetting('directness', +e.target.value); styleText(+$('sVerb').value, +e.target.value); };
  $('tmpl').onchange = (e) => setSetting('tmpl', e.target.value);
  $('addProvider').onclick = () => { const l = providers(); l.push({ id: mkId(), name: '', base: '', model: '', key: '', cap: 200 }); saveProviders(l); renderProviders(); };
  $('importModel').onclick = () => NATIVE ? window.GrauNative.importModel() : toast('アプリ版でのみ使えます');
  $('dlModel').onclick = () => { const u = $('dlUrl').value.trim(); if (!u) return; NATIVE ? window.GrauNative.downloadModel(u) : toast('アプリ版でのみ使えます'); };
  $('dlCancel').onclick = () => NATIVE && window.GrauNative.cancelDownload();
  $('delModel').onclick = () => NATIVE && window.GrauNative.deleteModel();
  $('clearChat').onclick = async () => { await dbClear('messages'); await setSetting('lastSummarized', 0); setBubble('…'); toast('会話履歴を消しました'); };

  /* ---------- export / import ---------- */
  async function exportAll() {
    const data = { app: 'grau', version: 1, exportedAt: new Date().toISOString(), providers: providers(), stores: {} };
    for (const s of Object.keys(STORES)) data.stores[s] = await dbAll(s);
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
      for (const s of Object.keys(STORES)) { if (!d.stores[s]) continue; await dbClear(s); for (const v of d.stores[s]) await dbPut(s, v); }
      if (Array.isArray(d.providers)) saveProviders(d.providers);
      toast('読み込みました'); renderSettings();
    } catch (err) { toast('読み込めませんでした: ' + err.message); }
    e.target.value = '';
  };

  /* ---------- memory formation ---------- */
  function scheduleIdle() { clearTimeout(idleTimer); idleTimer = setTimeout(summarize, 5 * 60 * 1000); }
  async function summarize() {
    if (busy) return;
    const last = await getSetting('lastSummarized', 0);
    const fresh = (await dbAll('messages')).filter(m => m.id > last);
    if (fresh.length < 6) return;
    busy = true;
    try {
      const convo = fresh.map(m => (m.role === 'user' ? 'ユーザー: ' : 'グラウ: ') + m.text).join('\n');
      const msgs = [
        { role: 'system', content: 'あなたは会話記録の整理係です。出力はJSONのみ。' },
        { role: 'user', content: '次の会話を3行で要約し、ユーザー自身についての事実（名前・職業・好み・予定・目標など）があれば抽出してください。\n形式: {"summary":"3行の要約","facts":{"項目":"内容"}}\n事実がなければ facts は {} にしてください。\n\n' + convo }
      ];
      const raw = await route('要約', msgs, { maxTokens: 400, temperature: 0.2 }, () => {});
      if (!raw) return;
      const m = raw.match(/\{[\s\S]*\}/);
      let j = null; try { j = m && JSON.parse(m[0]); } catch (e) {}
      if (!NATIVE && !j) j = { summary: '（モック）会話の要約', facts: {} };
      if (j && typeof j.summary === 'string' && j.summary.trim()) {
        await dbPut('summaries', { text: j.summary.trim(), ts: Date.now() });
        if (j.facts && typeof j.facts === 'object') for (const k in j.facts) { const v = String(j.facts[k] || '').trim(); if (k && v) await dbPut('profile', { key: k, value: v }); }
        await setSetting('lastSummarized', fresh[fresh.length - 1].id);
      }
    } catch (e) { /* 次の機会に再試行 */ }
    finally { busy = false; }
  }
  window.grauOnHide = summarize;
  document.addEventListener('visibilitychange', () => { if (document.hidden) summarize(); });

  /* ---------- init ---------- */
  (async function init() {
    await openDB();
    persona = await loadPersona();
    const msgs = await dbAll('messages');
    const lastA = [...msgs].reverse().find(m => m.role === 'assistant');
    setBubble(lastA ? lastA.text : 'ご用件をどうぞ。');
    if (!providers().length && !(await getSetting('seeded', false))) {
      saveProviders(PRESETS.map(p => ({ id: mkId(), name: p.name, base: p.base, model: p.model, key: '', cap: 200 })));
      await setSetting('seeded', true);
    }
    if (lastA && lastA.emo) pendingEmo = 'peek'; else pendingEmo = 'idle';
    emote(pendingEmo);
    window.__grauReady = true;
  })();
})();
