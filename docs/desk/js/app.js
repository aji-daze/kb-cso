// 画面全体のつなぎ。テーマ、設定、メモ、キーボード操作、書き出し／読み込み。

(() => {
  // ---------- テーマ ----------
  function applyTheme() {
    const st = Store.get().settings;
    document.documentElement.dataset.skin = st.skin || 'glass';
    Wallpaper.apply();
    const t = st.theme;
    const dark = t === 'dark' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta) meta.content = dark ? '#0b0b0d' : '#eceef1';
  }

  function toggleTheme() {
    const s = Store.get();
    s.settings.theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    Store.save();
  }

  // ---------- メモ（打ち終わりから少し待って保存） ----------
  let noteTimer = null;
  function bindNotes() {
    const ta = U.el('notes');
    ta.value = Store.get().notes || '';
    ta.addEventListener('input', () => {
      clearTimeout(noteTimer);
      U.el('noteSaved').textContent = '…';
      noteTimer = setTimeout(() => {
        Store.get().notes = ta.value;
        Store.save();
        U.el('noteSaved').textContent = '保存済み';
        setTimeout(() => { U.el('noteSaved').textContent = ''; }, 1500);
      }, 600);
    });
  }

  // ---------- 設定 ----------
  function openSettings() {
    const s = Store.get().settings;
    U.el('setStart').value = s.dayStart;
    U.el('setEnd').value = s.dayEnd;
    U.el('setFocus').value = s.focusMin;
    U.el('setBreak').value = s.breakMin;
    U.el('setTheme').value = s.theme;
    U.el('setSkin').value = s.skin || 'glass';
    U.el('setWall').value = s.wallpaper || 'waves';
    U.el('setKeep').checked = s.keepOn !== false;
    U.el('setHide').checked = !!s.hideBars;
    Links.render();
    U.el('settingsModal').hidden = false;
  }

  function readSettings() {
    const s = Store.get().settings;
    s.dayStart = U.el('setStart').value || s.dayStart;
    s.dayEnd = U.el('setEnd').value || s.dayEnd;
    s.focusMin = Math.min(120, Math.max(5, parseInt(U.el('setFocus').value, 10) || 25));
    s.breakMin = Math.min(60, Math.max(1, parseInt(U.el('setBreak').value, 10) || 5));
    s.theme = U.el('setTheme').value;
    s.skin = U.el('setSkin').value;
    s.wallpaper = U.el('setWall').value;
    s.keepOn = U.el('setKeep').checked;
    s.hideBars = U.el('setHide').checked;
    if (U.min(s.dayEnd) <= U.min(s.dayStart)) s.dayEnd = U.hm(Math.min(U.min(s.dayStart) + 60, 23 * 60 + 59));
    Store.save();
    applyTheme();
    Screen.apply();
  }

  // ---------- 横に置いて使うための画面設定 ----------
  // ConTodo（アプリ版）の中なら、画面オン・バーの色・全画面をアプリに頼む。
  // ブラウザだけで開いているときは、画面オンだけ Wake Lock で試す。
  const Screen = (() => {
    let lock = null;
    let caps = null;
    async function wake(want) {
      try {
        if (want && !lock && navigator.wakeLock && document.visibilityState === 'visible') {
          lock = await navigator.wakeLock.request('screen');
          lock.addEventListener('release', () => { lock = null; });
        } else if (!want && lock) { await lock.release(); lock = null; }
      } catch (e) { lock = null; }
    }
    function apply() {
      const st = Store.get().settings;
      const h = Bridge.host();
      if (h) {
        try { caps = h.screen({ keep: st.keepOn !== false, hide: !!st.hideBars }); } catch (e) { caps = null; }
      } else {
        wake(st.keepOn !== false);
      }
      // バーを隠す設定は、アプリ版でできるときだけ出す
      U.el('rowHide').hidden = !(caps && caps.immersive);
    }
    document.addEventListener('visibilitychange', () => { if (!Bridge.host()) wake(Store.get().settings.keepOn !== false); });
    return { apply };
  })();

  // ---------- ConTodo との同期の表示 ----------
  function renderChip() {
    const chip = U.el('ctChip');
    chip.hidden = !Bridge.available();
    if (chip.hidden) return;
    const si = Bridge.syncInfo();
    let txt = 'ConTodo';
    chip.classList.remove('warn', 'busy');
    if (si.busy) { txt += ' · 同期中…'; chip.classList.add('busy'); }
    else if (si.msg) { txt += ' · 同期できません'; chip.classList.add('warn'); }
    else if (si.on && si.at) {
      const d = new Date(si.at);
      const today = U.dateKey(d) === U.dateKey(new Date());
      txt += ` · 同期 ${today ? '' : (d.getMonth() + 1) + '/' + d.getDate() + ' '}${U.hm(d.getHours() * 60 + d.getMinutes())}`;
    }
    chip.textContent = txt;
    chip.title = si.msg || (Bridge.host() ? '押すと今すぐ同期' : 'ConTodo のデータを表示中');
  }

  function bindChip() {
    U.el('ctChip').addEventListener('click', () => {
      const h = Bridge.host();
      if (!h) return;
      const si = Bridge.syncInfo();
      if (!si.on) { Timeline.toast('ConTodo の設定で「ドライブと同期」を始めると、スマホと揃う'); return; }
      try {
        const p = h.sync();
        renderChip();
        if (p && p.then) p.then(() => { renderAll(); }).catch(() => renderChip());
      } catch (e) { /* 次の表示で出す */ }
    });
    setInterval(renderChip, 15 * 1000);
  }

  // Android の戻るボタン：開いている窓があればそれを閉じる（ConTodo から呼ばれる）
  window.__deskBack = () => {
    const open = ['blockModal', 'bulkModal', 'settingsModal', 'helpModal'].filter((id) => !U.el(id).hidden);
    if (!open.length) return false;
    if (open.indexOf('settingsModal') !== -1) readSettings();
    open.forEach((id) => { U.el(id).hidden = true; });
    return true;
  };

  function bindSettings() {
    U.el('btnSettings').addEventListener('click', openSettings);
    U.el('setClose').addEventListener('click', () => { readSettings(); U.el('settingsModal').hidden = true; });
    U.el('settingsModal').addEventListener('click', (e) => {
      if (e.target.id === 'settingsModal') { readSettings(); U.el('settingsModal').hidden = true; }
    });
    ['setStart', 'setEnd', 'setFocus', 'setBreak', 'setTheme', 'setSkin', 'setWall', 'setKeep', 'setHide'].forEach((id) => {
      U.el(id).addEventListener('change', readSettings);
    });

    // 壁紙に自分の画像を使う
    U.el('btnWallPick').addEventListener('click', () => U.el('wallFile').click());
    U.el('wallFile').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!f) return;
      Wallpaper.fromFile(f).then(() => {
        Store.get().settings.wallpaper = 'custom';
        U.el('setWall').value = 'custom';
        Store.save();
        Wallpaper.apply();
      }).catch(() => alert('この画像は読めない。'));
    });
    U.el('btnWallClear').addEventListener('click', () => {
      Wallpaper.drop().then(() => {
        Store.get().settings.wallpaper = 'waves';
        U.el('setWall').value = 'waves';
        Store.save();
        Wallpaper.apply();
      });
    });

    U.el('btnExport').addEventListener('click', () => {
      const blob = new Blob([Store.export()], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `desk-${U.dateKey(new Date())}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    });

    U.el('btnImport').addEventListener('click', () => U.el('importFile').click());
    U.el('importFile').addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const data = JSON.parse(r.result);
          if (!confirm('いまのデータを、読み込んだ内容で置き換える。よいか？')) return;
          Store.replace(data);
          applyTheme();
          renderAll();
        } catch (err) {
          alert('このファイルは読めない。');
        }
      };
      r.readAsText(f);
      e.target.value = '';
    });
  }

  // ---------- ヘルプ ----------
  function bindHelp() {
    U.el('btnHelp').addEventListener('click', () => { U.el('helpModal').hidden = false; });
    U.el('helpClose').addEventListener('click', () => { U.el('helpModal').hidden = true; });
    U.el('helpModal').addEventListener('click', (e) => { if (e.target.id === 'helpModal') U.el('helpModal').hidden = true; });
  }

  // ---------- キーボード ----------
  function bindKeys() {
    document.addEventListener('keydown', (e) => {
      const tag = (e.target.tagName || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select';

      if (e.key === 'Escape') {
        ['blockModal', 'bulkModal', 'settingsModal', 'helpModal'].forEach((id) => { U.el(id).hidden = true; });
        if (typing) e.target.blur();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

      const k = e.key.toLowerCase();
      if (k === 'n') { e.preventDefault(); U.el('taskInput').focus(); }
      else if (k === 'b') { e.preventDefault(); Timeline.open(null); }
      else if (k === 'm') { e.preventDefault(); Timeline.openBulk(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); U.el('btnPrevDay').click(); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); U.el('btnNextDay').click(); }
      else if (k === 'f') { e.preventDefault(); Timer.toggle(); }
      else if (k === 't') { e.preventDefault(); U.el('btnNow').click(); }
      else if (k === 'd') { e.preventDefault(); toggleTheme(); applyTheme(); }
      else if (k === '?' || (e.shiftKey && k === '/')) { U.el('helpModal').hidden = false; }
    });
  }

  // ---------- Android ウィジェット向けの受け渡し ----------
  // WebView 側（APK）が window.DeskAndroid を注入する。ブラウザで開いたときは何もしない。
  function publishSnapshot() {
    const now = new Date();
    const cur = now.getHours() * 60 + now.getMinutes();
    const blocks = Timeline.todaysBlocks().map((b) => ({
      title: b.title, start: b.start, end: b.end, kind: b.kind || 'work', src: b.src || 'desk',
    }));
    const undone = Tasks.all().filter((t) => !t.done);
    const tasks = undone.slice(0, 8).map((t) => ({ text: t.text, step: t.step || '', src: t.src }));
    const s = Store.get();
    const key = U.dateKey(now);
    const focus = (Bridge.available() && Bridge.focus(key)) || s.focusLog[key] || { count: 0, min: 0 };
    const snap = {
      at: Date.now(),
      dayStart: s.settings.dayStart, dayEnd: s.settings.dayEnd,
      now: U.hm(cur), blocks, tasks, remain: undone.length, focus,
      running: !!s.timer || !!(Bridge.available() && Bridge.runningTimer()),
    };
    const json = JSON.stringify(snap);
    try { localStorage.setItem('desk.snapshot', json); } catch (e) { /* 容量不足なら諦める */ }
    try { if (window.DeskAndroid && window.DeskAndroid.publish) window.DeskAndroid.publish(json); } catch (e) {}
  }

  function renderAll() {
    Timeline.render();
    Tasks.render();
    Timer.render();
    Links.render();
    Clock.refresh();
    U.el('notes').value = Store.get().notes || '';
    renderChip();
    publishSnapshot();
  }

  // ---------- 起動 ----------
  function init() {
    applyTheme();
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', applyTheme);

    U.el('btnTheme').addEventListener('click', () => { toggleTheme(); applyTheme(); });

    Timeline.bind();
    Tasks.bind();
    Timer.bind();
    Links.bind();
    bindNotes();
    bindSettings();
    bindHelp();
    bindKeys();
    bindChip();
    if (Bridge.host()) document.documentElement.classList.add('in-contodo');
    Screen.apply();

    renderAll();
    Clock.start();
    Store.attach();
    Store.subscribe(publishSnapshot);
    // ConTodo 側の変更を拾って描き直す
    Bridge.watch(renderAll);
    setInterval(publishSnapshot, 60 * 1000);
    setTimeout(Timeline.scrollToNow, 60);

    // 日付が変わったら表示を作り直す
    let day = U.dateKey(new Date());
    setInterval(() => {
      const now = U.dateKey(new Date());
      if (now !== day) { day = now; renderAll(); }
    }, 60 * 1000);

    if ('serviceWorker' in navigator) {
      // 新しい版が入ったら一度だけ読み直す（古い画面が残らないように）
      const had = !!navigator.serviceWorker.controller;
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (had && !reloaded) { reloaded = true; location.reload(); }
      });
      navigator.serviceWorker.register('sw.js').catch(() => {});
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
