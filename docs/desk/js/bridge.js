// ConTodo（aji-daze/chakushu）との連携。
// どちらも https://aji-daze.github.io で配信されるため同一オリジンになり、
// localStorage をそのまま読み書きできる。サーバーもトークンも要らない。
//
// 書き込む直前に必ず読み直す。ConTodo を別タブで開いていても、
// 相手の変更を消してしまわないようにするため。

const Bridge = (() => {
  const KEY = 'chakushu.v1';
  const TKEY = 'chakushu.timer.v2';

  function read(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }

  function state() {
    const s = read(KEY);
    if (!s || typeof s !== 'object') return null;
    ['tasks', 'sessions', 'events', 'shifts', 'jobs', 'parking'].forEach((k) => {
      if (!Array.isArray(s[k])) s[k] = [];
    });
    return s;
  }

  function available() { return !!state(); }

  // ConTodo の中に重ねて開かれているとき、親（ConTodo）が窓口を出している。
  // そのときはタイマー・同期・カレンダーを ConTodo に任せる
  function host() {
    try {
      const h = window.parent !== window && window.parent.__deskHost;
      return h && h.v ? h : null;
    } catch (e) { return null; }
  }

  // ConTodo の同期の状態（ドライブのファイル）
  function syncInfo() {
    const h = host();
    if (h) { try { return h.status(); } catch (e) { /* 下で読む */ } }
    const m = read('contodo.sync');
    return { on: !!(m && m.kind), at: (m && m.at) || 0, busy: false, msg: '' };
  }

  // DESK で書いたタスクは ConTodo に入れる（スマホにも同期される）
  function addTask(text, est) {
    return write((s) => {
      const id = Math.random().toString(36).slice(2, 10);
      const t = { id, title: text, done: false, steps: [], createdAt: Date.now() };
      if (est) t.est = est;
      s.tasks.push(t);
      const cur = s.tasks.find((t) => t.id === s.currentId && !t.done);
      if (!cur || cur.sample) s.currentId = id;
    });
  }

  // 終日の予定（時刻のないもの）
  function allDay(dateKey) {
    const s = state();
    if (!s) return [];
    return s.events.filter((e) => e.date === dateKey && !e.start).map((e) => ({ title: e.title, color: okColor(e.color) }));
  }

  function okColor(c) { return /^#[0-9a-fA-F]{6}$/.test(c || '') ? c : ''; }

  // DESK の共有データ（繰り返しの時間ブロック・メモ・リンク）。ConTodo の同期ファイルに乗る
  function deskData() {
    const s = state();
    return s && s.desk && typeof s.desk === 'object' ? s.desk : null;
  }
  function writeDesk(fn) {
    return write((s) => {
      if (!s.desk || typeof s.desk !== 'object') s.desk = {};
      fn(s.desk);
      s.desk.upd = Date.now();
    });
  }

  // 1回きりの予定は ConTodo の予定として作る（ConTodo のカレンダーにも出て、通知も届く）
  function addEvent(ev) {
    return write((s) => {
      s.events.push(Object.assign({ id: Math.random().toString(36).slice(2, 10) }, ev));
    });
  }

  // ConTodo の予定の時刻を変える（DESK で長押しして動かしたとき）
  function moveEvent(id, start, end) {
    return write((s) => {
      const e = s.events.find((x) => x.id === id);
      if (e) { e.start = start; e.end = end; }
    });
  }

  // 読み直してから書く
  function write(fn) {
    const s = state();
    if (!s) return false;
    fn(s);
    s.rev = Date.now();
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { return false; }
    return true;
  }

  // ---------- タスク ----------
  // ConTodo は「タスク＋小さな一歩（steps）」を持つ。DESK では次の一歩を添えて出す。
  function tasks() {
    const s = state();
    if (!s) return [];
    return s.tasks.filter((t) => !t.sample || !t.done).map((t) => {
      const step = (t.steps || []).find((x) => !x.done) || null;
      return {
        id: t.id,
        text: t.title,
        step: step ? step.text : '',
        stepId: step ? step.id : null,
        est: Number(t.est) || 0,
        done: !!t.done,
        doneAt: t.doneAt || 0,
        src: 'contodo',
        at: 0,
      };
    });
  }

  // 次の一歩があればそれを、なければタスク自体を完了にする
  function advance(taskId) {
    return write((s) => {
      const t = s.tasks.find((x) => x.id === taskId);
      if (!t) return;
      const step = (t.steps || []).find((x) => !x.done);
      // doneAt は ConTodo のカレンダー「進捗」に出すための時刻
      if (step) { step.done = true; step.doneAt = Date.now(); }
      else { t.done = true; t.doneAt = Date.now(); }
    });
  }

  function undone(taskId) {
    return write((s) => {
      const t = s.tasks.find((x) => x.id === taskId);
      if (t) { t.done = false; delete t.doneAt; }
    });
  }

  // ---------- 予定・シフト → タイムラインのブロック ----------
  function blocks(dateKey) {
    const s = state();
    if (!s) return [];
    const out = [];

    s.events.forEach((e) => {
      if (e.date !== dateKey || !e.start) return;
      out.push({
        id: 'ct-e-' + e.id, title: e.title,
        start: e.start, end: e.end || U.hm(U.min(e.start) + 60),
        kind: 'meet', repeat: 'none', date: dateKey, src: 'contodo', ev: e.id,
        color: okColor(e.color), ref: e.date,
      });
    });

    s.shifts.forEach((sh) => {
      if (sh.date !== dateKey || !sh.start) return;
      const job = s.jobs.find((j) => j.id === sh.jobId);
      const type = (s.shiftTypes || []).find((t) => t.id === sh.typeId);
      let end = sh.end || U.hm(U.min(sh.start) + 60);
      if (U.min(end) <= U.min(sh.start)) end = '24:00';   // 日をまたぐシフトは、その日の分だけ
      out.push({
        id: 'ct-s-' + sh.id, title: ((job && job.name) || 'シフト') + (type && type.name ? ' ' + type.name : ''),
        start: sh.start, end,
        kind: 'work', repeat: 'none', date: dateKey, src: 'contodo',
        color: okColor(job && job.color), ref: sh.date,
      });
    });

    return out;
  }

  // ---------- 集中の記録 ----------
  function focus(dateKey) {
    const s = state();
    if (!s) return null;
    const today = s.sessions.filter((x) => dayKey(x.at) === dateKey);
    return {
      min: today.reduce((a, x) => a + (x.min || 0), 0),
      count: today.filter((x) => x.complete).length,
      streak: streak(s.sessions),
    };
  }

  function dayKey(ms) { return U.dateKey(new Date(ms)); }

  function streak(sessions) {
    const days = new Set(sessions.map((x) => dayKey(x.at)));
    let n = 0;
    const d = new Date();
    // 今日がまだ0分なら、昨日までの連続として数える
    if (!days.has(U.dateKey(d))) d.setDate(d.getDate() - 1);
    while (days.has(U.dateKey(d))) { n += 1; d.setDate(d.getDate() - 1); }
    return n;
  }

  // DESK で回した集中も ConTodo の記録に入れる（kind で区別できるようにする）
  function logSession(min, complete) {
    return write((s) => {
      s.sessions.push({
        id: 'desk' + Date.now().toString(36),
        at: Date.now(), min, taskId: s.currentId || null,
        complete: !!complete, kind: 'desk', distractions: 0,
      });
    });
  }

  // ConTodo 側で回っているポモドーロ
  function runningTimer() {
    const t = read(TKEY);
    if (!t || !t.running || !t.endAt) return null;
    const left = t.endAt - Date.now();
    if (left <= 0) return null;
    return { phase: t.phase, left, round: t.round || 0 };
  }

  // ---------- 変更の監視 ----------
  // 別タブ（ConTodo）の保存は storage イベントで届く。
  // 同一タブ内の変化と、イベントが来ない場合に備えて rev も見張る。
  function watch(fn) {
    let rev = (state() || {}).rev || 0;
    window.addEventListener('storage', (e) => {
      if (e.key === KEY || e.key === TKEY) { rev = (state() || {}).rev || 0; fn(); }
    });
    setInterval(() => {
      const r = (state() || {}).rev || 0;
      if (r !== rev) { rev = r; fn(); }
    }, 4000);
  }

  return { available, deskData, writeDesk, addEvent, moveEvent, host, syncInfo, addTask, allDay, state, tasks, advance, undone, blocks, focus, logSession, runningTimer, watch };
})();
