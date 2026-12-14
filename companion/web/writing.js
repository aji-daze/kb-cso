/* Grau 執筆モード: pure logic (pace, streak, drills, simile check, notification decision). No DOM, no storage. */
(function (root) {
  'use strict';
  const DAY = 86400000;
  const dnum = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '')); return m ? Math.floor(Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY) : NaN; };
  const dstr = (n) => { const d = new Date(n * DAY); return d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0') + '-' + String(d.getUTCDate()).padStart(2, '0'); };
  const addDays = (s, n) => dstr(dnum(s) + n);
  const dow = (s) => (dnum(s) + 4) % 7;                      // 0 = Sunday
  const weekStart = (s) => addDays(s, -((dow(s) + 6) % 7));  // Monday
  const live = (logs) => (Array.isArray(logs) ? logs : []).filter(l => l && !l.deleted && l.date && Number(l.chars) >= 0);
  const sum = (a) => a.reduce((t, l) => t + (Number(l.chars) || 0), 0);

  // goal = ConTodo wgoal, logs = wlogs, today = 'YYYY-MM-DD'
  function pace(goal, logs, today) {
    const g = goal || {}, ls = live(logs);
    const base = Number(g.base) || 0, target = Number(g.target) || 0, min = Number(g.min) || 200;
    const mainTotal = base + sum(ls.filter(l => l.kind === 'main' && (!g.baseDate || l.date >= g.baseDate)));
    const remaining = Math.max(0, target - mainTotal);
    const daysLeft = Math.max(1, dnum(g.draftBy) - dnum(today) + 1);
    const draftPace = Math.ceil(remaining / daysLeft);
    let checkPace = 0, daysToCheck = 0;
    if (g.checkDate && today <= g.checkDate) {
      daysToCheck = Math.max(1, dnum(g.checkDate) - dnum(today) + 1);
      checkPace = Math.max(0, Math.ceil((target * (Number(g.checkRatio) || 0) - mainTotal) / daysToCheck));
    }
    const total = Math.max(1, dnum(g.draftBy) - dnum(g.baseDate));
    const el = Math.min(total, Math.max(0, dnum(today) - dnum(g.baseDate)));
    const plan = Math.round(base + (target - base) * el / total);
    // days (any kind, deleted excluded) with total >= min
    const byDay = {}; ls.forEach(l => { byDay[l.date] = (byDay[l.date] || 0) + (Number(l.chars) || 0); });
    const ok = (d) => (byDay[d] || 0) >= min;
    let streak = 0, d = ok(today) ? today : addDays(today, -1);
    while (ok(d)) { streak++; d = addDays(d, -1); }
    const ws = weekStart(today), we = addDays(ws, 6);
    const wk = ls.filter(l => l.date >= ws && l.date <= we);
    const weekDays = Object.keys(byDay).filter(k => k >= ws && k <= we && ok(k)).length;
    const todayChars = byDay[today] || 0;
    const behind = !!g.checkDate && today > g.checkDate && mainTotal < target * (Number(g.checkRatio) || 0);
    return { mainTotal, target, remaining, daysLeft, draftPace, checkPace, daysToCheck, pace: Math.max(draftPace, checkPace), plan, planDelta: mainTotal - plan, streak, weekChars: sum(wk), weekDays, todayChars, todayCount: ls.filter(l => l.date === today).length, loggedToday: todayChars >= min, behind, min };
  }

  /* ---- drills ---- */
  const ROUTES = ['行動', '省略', '物', '会話の齟齬', '時間操作', '知覚の偏り'];
  const ORDER = ['B', 'C', 'D', 'E'];
  const SIZE = { B: 2000, C: 800, D: 800, E: 0 };
  function drillWeek(logs, today) {   // 1-based week of drills since the first drill log; 0 if none
    const ds = live(logs).filter(l => ORDER.includes(l.kind)).map(l => l.date).sort();
    if (!ds.length) return 1;
    return Math.floor((dnum(today) - dnum(ds[0])) / 7) + 1;
  }
  function drillKind(today, logs, draftBy) {
    const draft = draftBy || '2027-03-07';
    if (today > draft) return { kind: 'E', main: true, text: '応募作の10枚を7枚に' };
    if (today >= '2027-01-01') return { kind: 'B' };
    const ds = live(logs).filter(l => ORDER.includes(l.kind)).sort((a, b) => a.date.localeCompare(b.date) || (a.at || 0) - (b.at || 0));
    const last = ds.length ? ds[ds.length - 1].kind : null;
    let i = last ? (ORDER.indexOf(last) + 1) % 4 : 0;
    const eRecent = ds.some(l => l.kind === 'E' && dnum(today) - dnum(l.date) < 7);
    if (ORDER[i] === 'E' && eRecent) i = 0;
    return { kind: ORDER[i] };
  }
  // topics = talk.json writing.topics ({B:[str], C:[{topic,routes}], D:[], E:[]}); hist = [{topic,date}]
  function drillPick(today, logs, topics, hist, draftBy, rnd) {
    rnd = rnd || Math.random;
    const k = drillKind(today, logs, draftBy);
    if (k.main) return Object.assign({ chars: 0, bprime: false }, k);
    const list = ((topics || {})[k.kind] || []).map(t => typeof t === 'string' ? { topic: t } : t).filter(t => t && t.topic);
    const recent = new Set((hist || []).filter(h => dnum(today) - dnum(h.date) < 60).map(h => h.topic));
    let pool = list.filter(t => !recent.has(t.topic));
    if (!pool.length) pool = list.slice().sort((a, b) => ((hist || []).filter(h => h.topic === a.topic).map(h => h.date).sort().pop() || '').localeCompare(((hist || []).filter(h => h.topic === b.topic).map(h => h.date).sort().pop() || '')));
    const t = pool.length ? pool[Math.floor(rnd() * (k.kind === 'E' || !recent.size ? pool.length : pool.length))] : null;
    let route = '';
    if (k.kind === 'C') { const rs = t && t.routes && t.routes.length ? t.routes : ROUTES; route = rs[Math.floor(rnd() * rs.length)]; }
    return { kind: k.kind, topic: t ? t.topic : '', emotion: t && t.emotion || '', route, chars: SIZE[k.kind] || 800, bprime: k.kind === 'B' && drillWeek(logs, today) >= 3 };
  }

  /* ---- local tools ---- */
  const SIMILE = /ような|ように|みたい|まるで|かのよう|如く|あたかも|さながら/g;
  function simileCheck(text) {
    const t = String(text || ''), hits = []; SIMILE.lastIndex = 0; let m;
    while ((m = SIMILE.exec(t))) hits.push({ at: m.index, len: m[0].length, word: m[0] });
    const len = t.replace(/\s/g, '').length;
    return { count: hits.length, length: len, density: len ? Math.round(hits.length / len * 10000 * 10) / 10 : 0, hits };
  }
  function cutCheck(before, after, goal) {
    before = Number(before) || 0; after = Number(after) || 0; goal = goal || 0.7;
    const ratio = before ? after / before : 0;
    return { ratio, percent: Math.round(ratio * 100), ok: before > 0 && ratio <= goal + 1e-9, needed: Math.max(0, after - Math.floor(before * goal)) };
  }
  function checklistItem(today, list, from) {
    from = from || '2027-03-20';
    if (today < from || !Array.isArray(list) || !list.length) return null;
    const n = dnum(today) - dnum(from);
    return { index: n % list.length, text: list[n % list.length] };
  }

  /* ---- night notification ---- */
  // loggedCount: non-deleted wlogs entries dated today (any kind). Sunday always carries the weekly summary.
  function decideNight(loggedCount, today) {
    if (dow(today) === 0) return 'weekly';
    return Number(loggedCount) >= 1 ? 'skip' : 'nightly';
  }

  const api = { dnum, dstr, addDays, dow, weekStart, pace, drillKind, drillPick, drillWeek, simileCheck, cutCheck, checklistItem, decideNight, ROUTES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.GrauWriting = api;
})(typeof window !== 'undefined' ? window : globalThis);
