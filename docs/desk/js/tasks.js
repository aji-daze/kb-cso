// 今日のタスク。終わるまで残り、完了すると一覧から消える（直後なら「元に戻す」で戻せる）。

const Tasks = (() => {
  // DESK 自身のタスクと ConTodo のタスクを1つの一覧にする
  function all() {
    const mine = Store.get().tasks.map((t) => Object.assign({ src: 'desk' }, t));
    return mine.concat(Bridge.available() ? Bridge.tasks() : []);
  }

  function render() {
    const list = U.el('taskList');
    U.el('taskInput').placeholder = Bridge.available() ? 'やること（ConTodo に入る・「〜 30分」で目安）' : 'やること（「〜 30分」で目安）';
    const items = all().filter((t) => !t.done).sort((a, b) => a.at - b.at);
    if (!items.length) {
      list.innerHTML = '<li class="t-empty">タスクなし。</li>';
      return;
    }
    list.innerHTML = items.map((t) => `
      <li data-id="${t.id}" data-src="${t.src}">
        <button class="tick" aria-label="完了">✓</button>
        <span class="t-body">
          <span class="t-text">${esc(t.text)}${t.est ? `<small class="t-est">${U.estLabel(t.est)}</small>` : ''}</span>
          ${t.step ? `<span class="t-step">→ ${esc(t.step)}</span>` : ''}
        </span>
        ${t.src === 'contodo' ? '<span class="t-src" title="ConTodo のタスク">C</span>' : '<button class="t-del" aria-label="削除">×</button>'}
      </li>`).join('');
  }

  function esc(t) {
    return String(t || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  function add(text) {
    const v = text.trim();
    if (!v) return;
    // ConTodo があればそちらに入れる（スマホの ConTodo にも同期される）
    const pe = U.parseEst(v);
    if (Bridge.available() && Bridge.addTask(pe.title, pe.est)) {
      render();
      Clock.refresh();
      return;
    }
    const own = { id: U.id(), text: pe.title, done: false, at: Date.now() };
    if (pe.est) own.est = pe.est;
    Store.get().tasks.push(own);
    Store.save();
  }

  function toggle(id, src) {
    if (src === 'contodo') {
      // ConTodo 側は「次の一歩」を1つ進める。全部済んでいればタスクを完了にする。
      Bridge.advance(id);
      const t = Bridge.tasks().find((x) => x.id === id);
      const show = () => { render(); Clock.refresh(); };
      show();
      if (t && t.done) Timeline.toast('完了した', () => { Bridge.undone(id); show(); });
      return;
    }
    const t = Store.get().tasks.find((x) => x.id === id);
    if (!t) return;
    const s = Store.get();
    const day = U.dateKey(new Date());
    t.done = true;
    t.doneAt = Date.now();
    s.tasks = s.tasks.filter((x) => !x.done || (x.doneAt && U.dateKey(new Date(x.doneAt)) === day)); // 前の日までに終えた分は消す
    Store.save();
    Timeline.toast('完了した', () => { t.done = false; delete t.doneAt; Store.save(); });
  }

  function remove(id) {
    const s = Store.get();
    s.tasks = s.tasks.filter((t) => t.id !== id);
    Store.save();
  }

  // 文字をその場で直す
  function edit(li, id) {
    const t = Store.get().tasks.find((x) => x.id === id);
    if (!t || li.querySelector('.t-edit')) return;
    const span = li.querySelector('.t-text');
    const input = document.createElement('input');
    input.className = 't-edit';
    input.value = t.text;
    span.replaceWith(input);
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);

    const commit = () => {
      const v = input.value.trim();
      if (v) { t.text = v; Store.save(); } else render();
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') input.blur();
      if (e.key === 'Escape') render();
    });
  }

  function bind() {
    U.el('taskForm').addEventListener('submit', (e) => {
      e.preventDefault();
      add(U.el('taskInput').value);
      U.el('taskInput').value = '';
    });

    U.el('taskList').addEventListener('click', (e) => {
      const li = e.target.closest('li[data-id]');
      if (!li) return;
      const id = li.dataset.id;
      const src = li.dataset.src;
      if (e.target.closest('.tick')) return toggle(id, src);
      if (src === 'contodo') return;  // ConTodo のタスクは DESK からは消さない・書き換えない
      if (e.target.closest('.t-del')) return remove(id);
      if (e.target.closest('.t-text')) return edit(li, id);
    });

    Store.subscribe(render);
  }

  return { render, bind, all };
})();
