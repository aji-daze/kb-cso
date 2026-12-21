// 集中タイマー（作業→休憩の往復）。終わり時刻を保存するので、
// 画面を閉じて戻ってきても続きから表示される。

const Timer = (() => {
  let tick = null;
  let next = 'focus';  // 次に始めるのは作業か休憩か
  let hint = '';       // 「休憩へ」のような案内

  function state() { return Store.get().timer; }

  function todayLog() {
    const s = Store.get();
    const k = U.dateKey(new Date());
    if (!s.focusLog[k]) s.focusLog[k] = { count: 0, min: 0 };
    return s.focusLog[k];
  }

  function start(mode) {
    const s = Store.get();
    const len = mode === 'break' ? s.settings.breakMin : s.settings.focusMin;
    s.timer = { mode, endsAt: Date.now() + len * 60 * 1000, len };
    Store.save();
    run();
  }

  function stop() {
    if (state()) next = 'focus';  // 手で止めたら作業からやり直す
    hint = '';
    Store.get().timer = null;
    Store.save();
    render();
  }

  function finish() {
    const t = state();
    if (!t) return;
    if (t.mode === 'focus') {
      const log = todayLog();
      log.count += 1;
      log.min += t.len;
      // ConTodo があれば、そちらの記録にも1本ぶん積む
      if (Bridge.available()) Bridge.logSession(t.len, true);
    }
    next = t.mode === 'focus' ? 'break' : 'focus';
    Store.get().timer = null;
    Store.save();
    notify(next);
    render();
  }

  function notify(nextMode) {
    try {
      if (navigator.vibrate) navigator.vibrate([120, 60, 120]);
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 660;
      gain.gain.value = 0.05;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    } catch (e) { /* 音が出せない環境は黙って無視 */ }
    hint = nextMode === 'break' ? '休憩へ' : '作業へ';
  }

  function run() {
    if (tick) clearInterval(tick);
    tick = setInterval(render, 250);
    render();
  }

  const fmt = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

  // ConTodo の中で開いているとき：ConTodo のポモドーロをそのまま映し、ボタンもそちらを動かす
  function renderHost(h) {
    let t = null;
    try { t = h.timerInfo(); } catch (e) { return false; }
    const disp = U.el('timerDisplay');
    disp.textContent = fmt(Math.max(0, t.left | 0));
    disp.classList.toggle('run', !!t.running);
    U.el('timerMode').textContent = t.label + (t.started && !t.running ? ' ・ 一時停止' : '');
    U.el('btnTimer').textContent = t.running ? '一時停止' : t.started ? '再開' : '開始';
    U.el('btnTimerReset').textContent = 'リセット';
    if (!tick) tick = setInterval(render, 500);
    stats(Store.get());
    return true;
  }

  function render() {
    const s = Store.get();
    const t = s.timer;
    const disp = U.el('timerDisplay');
    const h = Bridge.host();
    if (h && !t && renderHost(h)) return;

    // DESK 側が止まっていて ConTodo でポモドーロが回っているときは、そちらを映す
    const ct = !t && Bridge.available() ? Bridge.runningTimer() : null;
    if (ct) {
      const sec = Math.ceil(ct.left / 1000);
      disp.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
      disp.classList.add('run');
      U.el('timerMode').textContent = ct.phase === 'focus' ? 'ConTodo 集中中' : 'ConTodo 休憩中';
      U.el('btnTimer').textContent = '開始';
      if (!tick) tick = setInterval(render, 250);
      stats(s);
      return;
    }

    if (t) {
      const left = Math.max(0, t.endsAt - Date.now());
      const sec = Math.ceil(left / 1000);
      disp.textContent = `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;
      disp.classList.add('run');
      U.el('timerMode').textContent = t.mode === 'break' ? '休憩中' : '作業中';
      hint = '';
      U.el('btnTimer').textContent = '停止';
      if (left <= 0) finish();
    } else {
      if (tick) { clearInterval(tick); tick = null; }
      disp.classList.remove('run');
      disp.textContent = `${String(next === 'break' ? s.settings.breakMin : s.settings.focusMin).padStart(2, '0')}:00`;
      U.el('timerMode').textContent = hint || (next === 'break' ? '休憩待ち' : '待機');
      U.el('btnTimer').textContent = '開始';
    }

    stats(s);
  }

  // 本数と分。ConTodo があるならそちらの記録を正とする。
  function stats(s) {
    const key = U.dateKey(new Date());
    const ct = Bridge.available() ? Bridge.focus(key) : null;
    const log = ct || s.focusLog[key] || { count: 0, min: 0 };
    U.el('timerDone').textContent = ct && ct.streak ? `今日 ${log.count} 本 / 連続 ${ct.streak} 日` : `今日 ${log.count} 本`;
    U.el('timerMin').textContent = `${log.min} 分`;
  }

  function toggle() {
    const h = Bridge.host();
    if (h && !state()) { try { h.timer('toggle'); } catch (e) {} render(); return; }
    if (state()) stop(); else start(next);
  }

  function reset() {
    const h = Bridge.host();
    if (h && !state()) { try { h.timer('reset'); } catch (e) {} render(); return; }
    stop();
  }

  function bind() {
    U.el('btnTimer').addEventListener('click', toggle);
    U.el('btnTimerReset').addEventListener('click', reset);
    if (state()) run(); else render();
  }

  return { bind, render, toggle };
})();
