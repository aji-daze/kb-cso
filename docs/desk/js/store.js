// 保存まわり。データは全部この端末の localStorage に入れる。
// サーバーを持たないので、機種をまたぐ移動は設定の書き出し／読み込みで行う。

const U = {
  // 0:00 からの経過分 → "09:30"
  hm(min) {
    const h = Math.floor(min / 60) % 24;
    const m = Math.round(min) % 60;
    return String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  },
  // "09:30" → 570
  min(hm) {
    const p = String(hm || '').split(':');
    return (parseInt(p[0], 10) || 0) * 60 + (parseInt(p[1], 10) || 0);
  },
  dateKey(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  },
  id() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  },
  el(id) { return document.getElementById(id); },
  // 「資料づくり 30分」「〜 1時間半」「〜 1.5h」の末尾を目安時間（分）として読む（ConTodo と同じ決まり）
  parseEst(text) {
    const raw = String(text);
    const z = raw.replace(/[０-９．]/g, (c) => (c === '．' ? '.' : String.fromCharCode(c.charCodeAt(0) - 0xFEE0)));
    const m = z.match(/^(.*?)[\s　、,（(]*(?:(\d+(?:\.\d+)?)\s*(?:時間|h|H)\s*(半)?\s*(?:(\d+)\s*(?:分|m|min))?|(\d+)\s*(?:分|m|min))[)）]?\s*$/);
    if (!m || !m[1].trim()) return { title: raw.trim(), est: 0 };
    const min = m[5] ? Number(m[5]) : Math.round(Number(m[2]) * 60 + (m[3] ? 30 : 0) + (m[4] ? Number(m[4]) : 0));
    return min > 0 && min <= 720 ? { title: raw.slice(0, m[1].length).trim(), est: min } : { title: raw.trim(), est: 0 };
  },
  estLabel(m) {
    if (m < 60) return m + '分';
    return (m % 60 ? (m / 60).toFixed(1).replace(/\.0$/, '') : m / 60) + '時間';
  },
};

const Store = (() => {
  const KEY = 'desk.v1';

  const DEFAULTS = {
    v: 1,
    settings: {
      theme: 'dark', skin: 'glass', wallpaper: 'waves',
      dayStart: '09:00', dayEnd: '18:00', focusMin: 25, breakMin: 5,
      keepOn: true,     // 開いている間は画面を消さない（横に置いて使う）
      hideBars: false,  // 時計・電池のバーも隠して全画面にする（アプリ版のみ）
    },
    tasks: [],
    blocks: [
      { id: 'b1', title: '朝の確認', start: '09:00', end: '09:30', kind: 'work', repeat: 'weekdays', date: null },
      { id: 'b2', title: '集中ブロック', start: '10:00', end: '12:00', kind: 'focus', repeat: 'weekdays', date: null },
      { id: 'b3', title: '昼休み', start: '12:00', end: '13:00', kind: 'rest', repeat: 'weekdays', date: null },
    ],
    notes: '',
    links: [
      { id: 'l0', label: 'ConTodo', url: 'https://aji-daze.github.io/chakushu/' },
      { id: 'l1', label: 'メール', url: 'https://mail.google.com/' },
      { id: 'l2', label: 'カレンダー', url: 'https://calendar.google.com/' },
      { id: 'l3', label: 'ドライブ', url: 'https://drive.google.com/' },
    ],
    focusLog: {},   // { "2026-09-19": { count: 3, min: 75 } }
    timer: null,    // 動作中のタイマー { mode, endsAt }
  };

  let state = read();
  const subs = [];

  function read() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return clone(DEFAULTS);
      const saved = JSON.parse(raw);
      // 壊れた項目があっても既定値で埋めて起動できるようにする。
      const s = clone(DEFAULTS);
      Object.keys(s).forEach((k) => {
        if (saved[k] === undefined || saved[k] === null) return;
        if (k === 'settings') Object.assign(s.settings, saved.settings);
        else s[k] = saved[k];
      });
      return s;
    } catch (e) {
      return clone(DEFAULTS);
    }
  }

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function save() {
    try {
      localStorage.setItem(KEY, JSON.stringify(state));
    } catch (e) {
      // 容量不足やプライベートモードでも画面は動かし続ける。
      console.warn('保存できなかった', e);
    }
    subs.forEach((fn) => fn(state));
  }

  return {
    get() { return state; },
    save,
    subscribe(fn) { subs.push(fn); },
    replace(next) { state = Object.assign(clone(DEFAULTS), next); save(); },
    export() { return JSON.stringify(state, null, 2); },
    defaults() { return clone(DEFAULTS); },
  };
})();
