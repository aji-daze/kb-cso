/* Grau — pure helpers for chat conversations (threads) and the reply archive. No DOM, no storage. */
(function (root) {
  'use strict';
  const DEFAULT_TITLE = '新しい会話';
  const LEGACY_TITLE = 'これまでの会話';

  // First user message -> short title (~20 chars), token-free.
  function cleanTitle(text, max) {
    max = max || 20;
    let t = String(text || '').replace(/https?:\/\/\S+/g, '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim();
    t = t.replace(/^[「『（(\[【\s]+/, '').replace(/[」』）)\]】\s]+$/, '');
    t = t.replace(/^(あの[、,]?|えっと[、,]?|ねえ[、,]?|ちょっと[、,]?)/, '');
    const m = t.match(/^[^。！？!?\n]{1,}[。！？!?]?/);   // first sentence
    if (m) t = m[0].replace(/[。！？!?]$/, '');
    t = t.trim();
    if (!t) return DEFAULT_TITLE;
    const a = Array.from(t);
    return a.length > max ? a.slice(0, max - 1).join('') + '…' : t;
  }
  const byUpdated = (a, b) => (b.updated || b.ts || 0) - (a.updated || a.ts || 0) || String(a.uid).localeCompare(String(b.uid));
  function sortThreads(list) { return list.slice().sort(byUpdated); }
  function oneLine(t, n) { const a = Array.from(String(t || '').replace(/\s+/g, ' ').trim()); return a.length > n ? a.slice(0, n).join('') + '…' : a.join(''); }
  function previewOf(msgs) { const l = (msgs || []).filter(m => m && m.text).slice(-1)[0]; return l ? oneLine(l.text, 40) : ''; }
  // threads: array; msgsByThread: Map uid -> messages (ts asc); q: query. Returns [{t, snip}]
  function searchThreads(threads, msgsByThread, q) {
    q = String(q || '').trim().toLowerCase();
    return sortThreads(threads).map(t => {
      if (!q) return { t, snip: '' };
      if (String(t.title || '').toLowerCase().includes(q)) return { t, snip: '' };
      const m = ((msgsByThread && msgsByThread.get(t.uid)) || []).find(x => String(x.text || '').toLowerCase().includes(q));
      return m ? { t, snip: oneLine(m.text, 40) } : null;
    }).filter(Boolean);
  }
  const arcKey = (threadId, msgTs) => threadId + '|' + msgTs;
  // history: messages shown in the thread; m: the assistant message being saved
  function makeArchive(m, history, thread, now) {
    const i = history.indexOf(m);
    let q = '';
    for (let j = (i < 0 ? history.length : i) - 1; j >= 0; j--) if (history[j].role === 'user') { q = history[j].text || ''; break; }
    return { text: String(m.text || ''), emo: m.emo, savedAt: now, ts: now, threadId: thread ? thread.uid : m.threadId, threadTitle: thread ? thread.title : '', msgTs: m.ts, question: Array.from(q).slice(0, 200).join(''), memo: '', tags: [] };
  }
  function searchArchive(items, q) {
    q = String(q || '').trim().toLowerCase();
    return items.slice().sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0)).filter(a => !q || [a.text, a.question, a.memo, a.threadTitle, (a.tags || []).join(' ')].some(s => String(s || '').toLowerCase().includes(q)));
  }
  const api = { DEFAULT_TITLE, LEGACY_TITLE, cleanTitle, sortThreads, previewOf, searchThreads, arcKey, makeArchive, searchArchive, oneLine };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.GrauThreads = api;
})(typeof window !== 'undefined' ? window : globalThis);
