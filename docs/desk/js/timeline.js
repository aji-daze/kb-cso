// 1日のタイムライン。時間の箱を並べ、いまどこにいるかを線で示す。
// ・‹ › で日を移って、先の予定も組める
// ・空いている所を押すとその時刻で追加、箱を押すと編集
// ・箱は長押し（マウスはそのまま）で上下に動かせる。下端のつまみで長さを変える
// ・「まとめて」で「9:00-10:30 資料作成」のような行を一度に入れられる

const Timeline = (() => {
  const SNAP = 5;          // ドラッグの刻み（分）
  const TAP_SNAP = 15;     // 空き時間を押したときの刻み（分）
  const DAY_FROM = 6;      // いつも見せる時間帯（時）
  const DAY_TO = 24;
  const WD = ['日', '月', '火', '水', '木', '金', '土'];

  let editing = null;      // 編集中のブロック id（新規は null）
  let view = new Date();   // 表示中の日
  let drag = null;         // ドラッグ中の情報
  let swallowClick = false;

  function hourPx() {
    const v = getComputedStyle(document.documentElement).getPropertyValue('--hour');
    return parseFloat(v) || 60;
  }

  function isToday(d) { return U.dateKey(d) === U.dateKey(new Date()); }
  function viewKey() { return U.dateKey(view); }
  function dayLabel(d) { return `${d.getMonth() + 1}月${d.getDate()}日（${WD[d.getDay()]}）`; }

  // 繰り返し条件を見て、その日に出すブロックだけ取り出す
  function todaysBlocks(d) {
    const day = d || new Date();
    const key = U.dateKey(day);
    const dow = day.getDay();
    const fromContodo = Bridge.available() ? Bridge.blocks(key) : [];
    return Store.get().blocks
      .filter((b) => {
        if (b.skip && b.skip.indexOf(key) !== -1) return false;
        if (b.repeat === 'daily') return true;
        if (b.repeat === 'weekdays') return dow >= 1 && dow <= 5;
        if (b.repeat === 'weekly') return b.dow === dow;
        return b.date === key;
      })
      .map((b) => Object.assign({}, b))
      .concat(fromContodo)
      .sort((a, b) => U.min(a.start) - U.min(b.start) || U.min(b.end) - U.min(a.end));
  }

  // 重なったブロックを横に割るための列決め
  function lanes(blocks) {
    const out = [];
    let group = [];
    let groupEnd = -1;
    const flush = () => {
      if (!group.length) return;
      const ends = [];
      group.forEach((b) => {
        let lane = ends.findIndex((e) => e <= U.min(b.start));
        if (lane === -1) { lane = ends.length; ends.push(0); }
        ends[lane] = U.min(b.end);
        b._lane = lane;
      });
      group.forEach((b) => { b._lanes = ends.length; });
      out.push.apply(out, group);
      group = [];
      groupEnd = -1;
    };
    blocks.forEach((b) => {
      if (group.length && U.min(b.start) >= groupEnd) flush();
      group.push(b);
      groupEnd = Math.max(groupEnd, U.min(b.end));
    });
    flush();
    return out;
  }

  function range(blocks) {
    let from = DAY_FROM;
    let to = DAY_TO;
    const s = Store.get().settings;
    from = Math.min(from, Math.floor(U.min(s.dayStart) / 60));
    blocks.forEach((b) => { from = Math.min(from, Math.floor(U.min(b.start) / 60)); });
    return { from: Math.max(0, from), to };
  }

  function durLabel(min) {
    if (min < 60) return min + '分';
    const h = Math.floor(min / 60);
    const m = min % 60;
    return m ? `${h}時間${m}分` : `${h}時間`;
  }

  function render() {
    const s = Store.get();
    const wrap = U.el('timeline');
    const blocks = lanes(todaysBlocks(view));
    const today = isToday(view);
    const now = new Date();
    const cur = now.getHours() * 60 + now.getMinutes();
    const { from: f0, to } = range(blocks);
    // 今日なら、いまの時刻も必ず見える範囲に入れる
    const from = today ? Math.min(f0, now.getHours()) : f0;
    const px = hourPx();
    const workFrom = U.min(s.settings.dayStart);
    const workTo = U.min(s.settings.dayEnd);

    U.el('tlDate').textContent = dayLabel(view);
    const ad = Bridge.available() ? Bridge.allDay(viewKey()) : [];
    const adEl = U.el('tlAllDay');
    adEl.hidden = !ad.length;
    adEl.innerHTML = ad.map((e) => `<span class="ad"${e.color ? ` style="--kc:${e.color}"` : ''}>${esc(e.title)}</span>`).join('');
    U.el('tlDate').classList.toggle('is-today', today);
    U.el('btnNow').textContent = today ? '現在' : '今日';

    let html = '';
    for (let h = from; h < to; h++) {
      const off = h * 60 + 59 < workFrom || h * 60 >= workTo ? ' off' : '';
      html += `<div class="hour${off}" data-hour="${h}"><span class="h-label">${String(h).padStart(2, '0')}:00</span></div>`;
    }

    blocks.forEach((b) => {
      const st = U.min(b.start);
      const en = Math.max(U.min(b.end), st + 15); // 短すぎても字が読める高さは残す
      const top = ((st - from * 60) / 60) * px;
      const hgt = Math.max(((en - st) / 60) * px - 2, 20);
      const live = today ? (st <= cur && en > cur ? ' now' : (en <= cur ? ' past' : '')) : '';
      const lane = b._lane || 0;
      const n = b._lanes || 1;
      const ro = b.src === 'contodo' && !b.ev; // シフトだけは ConTodo で直す。予定は動かせる
      const ct = b.src === 'contodo';
      const rep = b.repeat && b.repeat !== 'none' ? '<i class="rep" title="繰り返し">↻</i>' : '';
      const short = hgt < 38 ? ' short' : '';
      html += `<div class="block k-${b.kind || 'work'}${live}${short}${ro ? ' ro' : ''}" data-id="${b.id}"
        style="${b.color ? `--kc:${b.color};` : ''}top:${top}px;height:${hgt}px;left:calc(52px + (100% - 56px) * ${lane} / ${n});width:calc((100% - 56px) / ${n} - 3px)">
        <b>${rep}${esc(b.title)}</b><span class="when">${b.start}–${b.end}<em>${durLabel(U.min(b.end) - st)}</em>${ct ? ' · ConTodo' : ''}</span>
        ${ro ? '' : '<i class="grip" aria-hidden="true"></i>'}</div>`;
    });

    if (today && cur >= from * 60 && cur <= to * 60) {
      html += `<div class="nowline" style="top:${((cur - from * 60) / 60) * px}px"><span>${U.hm(cur)}</span></div>`;
    }
    if (!blocks.length) {
      html += '<div class="tl-empty">予定なし。空いている時間を押すか、「まとめて」で入れる。</div>';
    }

    wrap.innerHTML = html;
    wrap.dataset.from = from;
    renderSummary(blocks);
  }

  // パネル下の一行：予定の数と合計時間
  function renderSummary(blocks) {
    const el = U.el('tlSum');
    if (!el) return;
    const mins = blocks.reduce((a, b) => a + Math.max(0, U.min(b.end) - U.min(b.start)), 0);
    el.textContent = blocks.length ? `${blocks.length}件 · 合計 ${durLabel(mins)}` : '';
  }

  function esc(t) {
    return String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function scrollToNow() {
    const wrap = U.el('timelineWrap');
    const from = parseInt(U.el('timeline').dataset.from || '0', 10);
    let target;
    if (isToday(view)) {
      const now = new Date();
      target = now.getHours() * 60 + now.getMinutes();
    } else {
      const first = todaysBlocks(view)[0];
      target = first ? U.min(first.start) : U.min(Store.get().settings.dayStart);
    }
    const y = ((target - from * 60) / 60) * hourPx() - wrap.clientHeight / 3;
    wrap.scrollTop = Math.max(0, y);
  }

  function go(days) {
    if (days === 0) view = new Date();
    else { const d = new Date(view); d.setDate(d.getDate() + days); view = d; }
    render();
    setTimeout(scrollToNow, 0);
  }

  // ---------- 追加・編集 ----------
  function open(id, startMin) {
    // ConTodo から来たブロックは向こうが持ち主。こちらでは編集しない。
    if (id && String(id).indexOf('ct-') === 0) {
      // ConTodo の中で開いているなら、その日の時間割を ConTodo で開く
      const h = Bridge.host();
      if (h) { try { h.openDay(viewKey()); return; } catch (e) { /* 下の案内へ */ } }
      toast('ConTodo の予定は ConTodo のカレンダーで直す');
      return;
    }
    editing = id || null;
    const b = id ? Store.get().blocks.find((x) => x.id === id) : null;
    const base = b || defaultBlock(startMin);
    U.el('blockModalTitle').textContent = b ? '予定を編集' : `予定を追加 · ${dayLabel(view)}`;
    U.el('blkTitle').value = base.title || '';
    U.el('blkStart').value = base.start;
    U.el('blkEnd').value = base.end;
    U.el('blkRepeat').value = base.repeat || 'none';
    setKind(base.kind || 'work');
    renderTaskPick(!b);
    const rep = b && b.repeat && b.repeat !== 'none';
    U.el('blkDelete').hidden = !b;
    U.el('blkDeleteDay').hidden = !rep;
    U.el('blkDelete').textContent = rep ? '繰り返しごと削除' : '削除';
    U.el('blkRepNote').hidden = !rep;
    markDur();
    U.el('blockModal').hidden = false;
    if (!b) U.el('blkTitle').focus();
  }

  function defaultBlock(startMin) {
    let st;
    if (typeof startMin === 'number') st = startMin;
    else if (isToday(view)) {
      const now = new Date();
      st = Math.ceil((now.getHours() * 60 + now.getMinutes()) / 30) * 30;
    } else st = U.min(Store.get().settings.dayStart);
    st = Math.min(st, 23 * 60);
    return { title: '', start: U.hm(st), end: U.hm(Math.min(st + 60, 23 * 60 + 59)), repeat: 'none', kind: 'work' };
  }

  function setKind(k) {
    U.el('blkKind').value = k;
    document.querySelectorAll('#blkKinds button').forEach((b) => b.classList.toggle('on', b.dataset.kind === k));
  }

  // 長さボタンのうち、いまの長さと同じものに印
  // 新しく置くとき：未完了のタスクを並べ、押すと題名と（目安があれば）終了が入る
  function renderTaskPick(show) {
    const box = U.el('blkTasks');
    const list = show ? Tasks.all().filter((t) => !t.done && t.text).slice(0, 16) : [];
    box.hidden = !list.length;
    box.innerHTML = list.length ? '<span class="lbl">タスクから</span>' + list.map((t, i) =>
      `<button type="button" data-i="${i}">${esc(t.text)}${t.est ? `<small>${U.estLabel(t.est)}</small>` : ''}</button>`).join('') : '';
    box._list = list;
  }

  function markDur() {
    const d = U.min(U.el('blkEnd').value) - U.min(U.el('blkStart').value);
    document.querySelectorAll('#blkDurs button').forEach((b) => b.classList.toggle('on', parseInt(b.dataset.min, 10) === d));
  }

  function close() { U.el('blockModal').hidden = true; editing = null; }

  function save() {
    const s = Store.get();
    const start = U.el('blkStart').value || '09:00';
    let end = U.el('blkEnd').value || '10:00';
    if (U.min(end) <= U.min(start)) end = U.hm(Math.min(U.min(start) + 30, 23 * 60 + 59));
    const repeat = U.el('blkRepeat').value;
    const data = {
      title: U.el('blkTitle').value.trim() || '（無題）',
      start, end, repeat,
      kind: U.el('blkKind').value,
    };
    const cur = editing && s.blocks.find((b) => b.id === editing);
    // 新しい1回きりの予定は ConTodo の予定にする（カレンダー・ほかの端末・通知にも届く）
    if (!cur && repeat === 'none' && Bridge.available()) {
      Bridge.addEvent({ title: data.title, date: viewKey(), start, end, note: '', color: '' });
      close();
      render();
      toast('ConTodo の予定に入れた');
      return;
    }
    if (cur) {
      // 繰り返しの種類を変えたときは、いま見ている日を基準にする
      if (repeat !== cur.repeat) { data.date = viewKey(); data.dow = view.getDay(); }
      Object.assign(cur, data);
    } else {
      s.blocks.push(Object.assign({ id: U.id(), date: viewKey(), dow: view.getDay() }, data));
    }
    Store.save();
    close();
  }

  function remove() {
    const s = Store.get();
    s.blocks = s.blocks.filter((b) => b.id !== editing);
    Store.save();
    close();
  }

  // 繰り返しの予定を、表示中の日だけ休みにする
  function removeDay() {
    const b = Store.get().blocks.find((x) => x.id === editing);
    if (!b) return close();
    b.skip = (b.skip || []).concat(viewKey());
    Store.save();
    close();
    toast(`${dayLabel(view)}だけ外した`);
  }

  // ---------- ドラッグで動かす・長さを変える ----------
  function blockById(id) {
    if (String(id).indexOf('ct-e-') === 0) {
      // ConTodo の予定：動かした結果は ConTodo の予定に書き戻す
      return (Bridge.available() ? Bridge.blocks(viewKey()) : []).find((x) => x.id === id) || null;
    }
    return Store.get().blocks.find((x) => x.id === id);
  }

  function onDown(e) {
    const el = e.target.closest('.block');
    if (!el || el.classList.contains('ro') || e.button > 0) return;
    const b = blockById(el.dataset.id);
    if (!b) return;
    drag = {
      el, b, id: b.id,
      resize: !!e.target.closest('.grip'),
      y0: e.clientY, x0: e.clientX,
      st: U.min(b.start), en: U.min(b.end),
      active: false, mouse: e.pointerType === 'mouse',
      timer: null, nst: 0, nen: 0,
    };
    drag.nst = drag.st; drag.nen = drag.en;
    // 指は長押しで掴む（ただのスクロールと区別するため）。つまみはすぐ掴める
    if (!drag.mouse && !drag.resize) drag.timer = setTimeout(activate, 260);
    else if (!drag.mouse && drag.resize) activate();
  }

  function activate() {
    if (!drag) return;
    drag.active = true;
    drag.el.classList.add('dragging');
    try { if (navigator.vibrate) navigator.vibrate(12); } catch (err) {}
  }

  function onMove(e) {
    if (!drag) return;
    const dy = e.clientY - drag.y0;
    const dx = e.clientX - drag.x0;
    if (!drag.active) {
      if (drag.mouse && Math.abs(dy) > 4) activate();
      else if (!drag.mouse && (Math.abs(dy) > 8 || Math.abs(dx) > 8)) { cancelDrag(); return; }
      if (!drag.active) return;
    }
    const dm = Math.round((dy / hourPx()) * 60 / SNAP) * SNAP;
    const len = drag.en - drag.st;
    if (drag.resize) {
      drag.nst = drag.st;
      drag.nen = Math.min(24 * 60 - 1, Math.max(drag.st + 10, drag.en + dm));
    } else {
      drag.nst = Math.max(0, Math.min(24 * 60 - len, drag.st + dm));
      drag.nen = drag.nst + len;
    }
    const px = hourPx();
    const from = parseInt(U.el('timeline').dataset.from || '0', 10);
    drag.el.style.top = ((drag.nst - from * 60) / 60) * px + 'px';
    drag.el.style.height = Math.max(((drag.nen - drag.nst) / 60) * px - 2, 20) + 'px';
    const w = drag.el.querySelector('.when');
    if (w) w.innerHTML = `${U.hm(drag.nst)}–${U.hm(drag.nen)}<em>${durLabel(drag.nen - drag.nst)}</em>`;
  }

  function onUp() {
    if (!drag) return;
    const d = drag;
    cancelDrag();
    if (!d.active) return; // ただのタップは click で編集を開く
    swallowClick = true;
    setTimeout(() => { swallowClick = false; }, 50);
    if (d.nst === d.st && d.nen === d.en) { render(); return; }
    if (d.b.ev) {
      Bridge.moveEvent(d.b.ev, U.hm(d.nst), U.hm(d.nen));
      render();
      return;
    }
    d.b.start = U.hm(d.nst);
    d.b.end = U.hm(d.nen);
    Store.save();
    if (d.b.repeat && d.b.repeat !== 'none') toast('繰り返しの予定なので、ほかの日の時刻も変わった');
  }

  function cancelDrag() {
    if (!drag) return;
    clearTimeout(drag.timer);
    drag.el.classList.remove('dragging');
    drag = null;
  }

  // ---------- まとめて入力 ----------
  // 「9:00-10:30 資料作成」「13時 打合せ」「14:00〜15:00」などを1行1件で読む
  function normalize(line) {
    return line
      .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
      .replace(/[：]/g, ':')
      .replace(/(\d{1,2})時半/g, '$1:30')
      .replace(/(\d{1,2})時(\d{1,2})分?/g, '$1:$2')
      .replace(/(\d{1,2})時/g, '$1:00')
      .trim()
      // 時刻と時刻の間の区切りだけを「-」にそろえる（題名の「ー」は触らない）
      .replace(/^(\d{1,2}(?::\d{2})?)\s*(?:[-〜～~ー－–—]|から)\s*(?=\d)/, '$1-');
  }

  function guessKind(t) {
    if (/休|昼|ランチ|食|仮眠/.test(t)) return 'rest';
    if (/会議|打合|打ち合|mtg|ミーティング|面談|通話|電話|相談/i.test(t)) return 'meet';
    if (/集中|執筆|勉強|書く|作業|ポモ/.test(t)) return 'focus';
    return 'work';
  }

  function parseBulk(text) {
    const rows = [];
    text.split(/\r?\n/).forEach((raw) => {
      const l = normalize(raw);
      if (!l) return;
      const m = l.match(/^(\d{1,2})(?::(\d{2}))?(?:-(\d{1,2})(?::(\d{2}))?)?\s*(.*)$/);
      if (!m) return;
      if (m[2] === undefined && m[3] === undefined) return; // 数字だけの行は時刻とみなさない
      const st = parseInt(m[1], 10) * 60 + (parseInt(m[2], 10) || 0);
      let en = m[3] !== undefined ? parseInt(m[3], 10) * 60 + (parseInt(m[4], 10) || 0) : null;
      if (st >= 24 * 60) return;
      const title = (m[5] || '').replace(/^[\s:・、,]+/, '').trim() || '（無題）';
      rows.push({ st, en, title });
    });
    // 終わりが書いていない行は、次の行の始まりまで（なければ1時間）
    rows.forEach((r, i) => {
      if (r.en === null || r.en <= r.st) {
        const next = rows.slice(i + 1).find((x) => x.st > r.st);
        r.en = next && next.st - r.st <= 180 ? next.st : r.st + 60;
      }
      r.en = Math.min(r.en, 24 * 60 - 1);
    });
    return rows.map((r) => ({ title: r.title, start: U.hm(r.st), end: U.hm(r.en), kind: guessKind(r.title) }));
  }

  function openBulk() {
    U.el('bulkTitle').textContent = `まとめて追加 · ${dayLabel(view)}`;
    U.el('bulkText').value = '';
    previewBulk();
    U.el('bulkModal').hidden = false;
    U.el('bulkText').focus();
  }

  function previewBulk() {
    const rows = parseBulk(U.el('bulkText').value);
    const KL = { work: '仕事', focus: '集中', meet: '打合せ', rest: '休憩' };
    U.el('bulkPreview').innerHTML = rows.length
      ? rows.map((r) => `<li><span class="t">${r.start}–${r.end}</span><span class="n">${esc(r.title)}</span><span class="k k-${r.kind}">${KL[r.kind]}</span></li>`).join('')
      : '<li class="none">時刻で始まる行が、ここに並ぶ</li>';
    U.el('bulkSave').disabled = !rows.length;
    U.el('bulkSave').textContent = rows.length ? `${rows.length}件を追加` : '追加';
  }

  function saveBulk() {
    const rows = parseBulk(U.el('bulkText').value);
    if (!rows.length) return;
    const s = Store.get();
    const rep = U.el('bulkRepeat').value;
    if (rep === 'none' && Bridge.available()) {
      rows.forEach((r) => Bridge.addEvent({ title: r.title, date: viewKey(), start: r.start, end: r.end, note: '', color: '' }));
      U.el('bulkModal').hidden = true;
      render();
      toast(`${rows.length}件を ConTodo の予定に入れた`);
      return;
    }
    rows.forEach((r) => s.blocks.push(Object.assign({ id: U.id(), repeat: rep, date: viewKey(), dow: view.getDay() }, r)));
    Store.save();
    U.el('bulkModal').hidden = true;
    toast(`${rows.length}件を入れた`);
  }

  // ---------- 小さなお知らせ ----------
  let toastTimer = null;
  function toast(msg, undo) {
    const el = U.el('toast');
    if (!el) return;
    el.textContent = msg;
    if (undo) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = '元に戻す';
      b.onclick = () => { el.hidden = true; undo(); };
      el.append(b);
    }
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, undo ? 6000 : 2400);
  }

  function bind() {
    U.el('btnAddBlock').addEventListener('click', () => open(null));
    U.el('btnBulk').addEventListener('click', openBulk);
    U.el('btnNow').addEventListener('click', () => (isToday(view) ? scrollToNow() : go(0)));
    U.el('btnPrevDay').addEventListener('click', () => go(-1));
    U.el('btnNextDay').addEventListener('click', () => go(1));
    U.el('tlDate').addEventListener('click', () => go(0));

    U.el('blkSave').addEventListener('click', save);
    U.el('blkCancel').addEventListener('click', close);
    U.el('blkDelete').addEventListener('click', remove);
    U.el('blkDeleteDay').addEventListener('click', removeDay);
    U.el('blockModal').addEventListener('click', (e) => { if (e.target.id === 'blockModal') close(); });
    U.el('blkTitle').addEventListener('keydown', (e) => { if (e.key === 'Enter') save(); });
    U.el('blkKinds').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-kind]');
      if (b) setKind(b.dataset.kind);
    });
    U.el('blkTasks').addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-i]');
      const box = U.el('blkTasks');
      const t = btn && box._list && box._list[parseInt(btn.dataset.i, 10)];
      if (!t) return;
      U.el('blkTitle').value = t.text;
      box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === btn));
      if (t.est) {
        const st = U.min(U.el('blkStart').value || '09:00');
        U.el('blkEnd').value = U.hm(Math.min(st + t.est, 23 * 60 + 59));
        markDur();
      }
    });
    U.el('blkDurs').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-min]');
      if (!b) return;
      const st = U.min(U.el('blkStart').value || '09:00');
      U.el('blkEnd').value = U.hm(Math.min(st + parseInt(b.dataset.min, 10), 23 * 60 + 59));
      markDur();
    });
    // 開始を動かしたら、長さを保ったまま終了もずらす
    let lastStart = null;
    U.el('blkStart').addEventListener('focus', () => { lastStart = U.el('blkStart').value; });
    U.el('blkStart').addEventListener('change', () => {
      const prev = U.min(lastStart || U.el('blkStart').value);
      const len = U.min(U.el('blkEnd').value) - prev;
      const st = U.min(U.el('blkStart').value);
      if (len > 0) U.el('blkEnd').value = U.hm(Math.min(st + len, 23 * 60 + 59));
      lastStart = U.el('blkStart').value;
      markDur();
    });
    U.el('blkEnd').addEventListener('change', markDur);

    U.el('bulkText').addEventListener('input', previewBulk);
    U.el('bulkSave').addEventListener('click', saveBulk);
    U.el('bulkCancel').addEventListener('click', () => { U.el('bulkModal').hidden = true; });
    U.el('bulkModal').addEventListener('click', (e) => { if (e.target.id === 'bulkModal') U.el('bulkModal').hidden = true; });

    const tl = U.el('timeline');
    tl.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', cancelDrag);
    // 掴んでいる間は画面が流れないようにする
    tl.addEventListener('touchmove', (e) => { if (drag && drag.active) e.preventDefault(); }, { passive: false });
    tl.addEventListener('contextmenu', (e) => { if (e.target.closest('.block')) e.preventDefault(); });

    tl.addEventListener('click', (e) => {
      if (swallowClick) return;
      const blk = e.target.closest('.block');
      if (blk) return open(blk.dataset.id);
      // 空いている所：押した位置の時刻で追加
      const rect = tl.getBoundingClientRect();
      const from = parseInt(tl.dataset.from || '0', 10);
      const min = from * 60 + ((e.clientY - rect.top) / hourPx()) * 60;
      open(null, Math.max(0, Math.floor(min / TAP_SNAP) * TAP_SNAP));
    });

    Store.subscribe(render);
    setInterval(() => { if (!drag) render(); }, 60 * 1000); // 現在線を進める
  }

  return { render, bind, scrollToNow, todaysBlocks, open, close, openBulk, toast };
})();
