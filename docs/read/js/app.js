// ぽちゃ文庫 — 画面制御。
import * as DB from './db.js';
import * as Paper from './paper.js';
import * as Notes from './notes.js';
import * as Stats from './stats.js';
import * as Aozora from './aozora.js';
import * as Quotes from './quotes.js';
import * as Font from './font.js';
import * as Drive from './drive.js';
import * as OneDrive from './onedrive.js';
import * as Folder from './folder.js';
import { Pager } from './pager.js';
import * as MdView from './mdview.js';
import * as Dict from './dict.js';
import * as Speech from './speech.js';
import * as PdfView from './pdfview.js';
import { mdToChapters, txtToChapters } from './md.js';
import { readEpub } from './epub.js';
import { readZip } from './zip.js';
import { splitAozora, decodeText, looksAozora, resplitParagraphs } from './md.js';
import { supported as zipOK } from './zip.js';

const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const plain = (html) => { const d = document.createElement('div'); d.innerHTML = html; d.querySelectorAll('rt,rp').forEach((x) => x.remove()); return d.textContent || ''; };

const KINDS = { pdf: 'PDF', ndl: '国会図書館', epub: 'EPUB', md: 'Markdown', txt: 'テキスト', aozora: '青空文庫', paper: '紙', kindle: 'Kindle' };
// 本の状態。取り込んだ本は stack（本棚にあるだけ）。開くと reading、読み終えると done。
const STATUS = { stack: '本棚', reading: '読んでいる', done: '読んだ' };
// 棚の絞り込み。「本棚」は状態を問わず全部を見せる。
const SHELF_TABS = { all: '本棚', reading: '読んでいる', done: '読んだ' };
// 状態を移すときの言い方（本の画面・まとめて選んだとき）
const MOVE = { reading: '読んでいるへ', done: '読んだへ', stack: '外す' };
const MOVE_LONG = { reading: '「読んでいる」に入れる', done: '読み終えた（「読んだ」へ）', stack: '「読んでいる」「読んだ」から外す（本棚に戻す）' };

// 本ではない Markdown（覚え書き・調べもの・分析メモなど）は「文書」として別に並べ、
// 横書きのまま1枚の紙のようにスクロールして読む。この長さ以上の Markdown は
// 小説などの本とみなして棚に入れる。どちらも後から移せる。
const DOC_MAX = 50000;
const isDoc = (b) => b.shelf === 'doc';
const DOC_SORTS = { opened: '最近開いた順', added: '入れた順', title: '名前の順', folder: 'フォルダごと' };

const S = {
  view: 'now',
  docSort: 'opened',    // 文書の並べ替え
  docQ: '',             // 文書の絞り込みの文字
  docs: [],             // 文書（books ストアのうち shelf: 'doc'）
  all: [],              // 本と文書の両方
  shelfTab: 'all',
  shelfSort: 'added',   // 棚の並べ替え
  shelfView: 'list',    // 棚の見せ方：list（題名と著者の一覧）／grid（表紙）
  shelfQ: '',           // 棚の中を探す文字
  shelfAuthor: null,    // 作家で絞る（null なら全部）
  pick: null,           // 選んでいる最中は Set。ふだんは null
  noteTag: null,
  chrome: { theme: 'sumi', accent: 'kohaku', font: 'system' },
  paper: Paper.defaults(),
  books: [],
};

// ---------------------------------------------------------------- 共通 UI
let toastT = null;
function toast(msg) {
  let el = $('#toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; document.body.appendChild(el); }
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastT);
  toastT = setTimeout(() => { el.hidden = true; }, 2600);
}

// ---- シート・読書画面と Android の「戻る」 ---------------------------
// シートを開く／読書画面を開くたびに history を1つ積む。積み方は「今の
// history.state」を見て決める：同じ階層（シート→シートの差し替えなど）
// なら pushState せず replaceState で上書きし、二重に積まない。
// 閉じる側（✕・背景タップ・閉じるボタン）は history.back() を呼んで、
// 積んだぶんをその場で消費する。popstate 側（Android の「戻る」）は
// 逆に history.back() を呼ばない（もう戻り終えたあとに届くイベントなので、
// ここで back() すると無限ループ・二重処理になる）。
function pushSheetHistory() {
  const want = (R.open || D.open || P.open) ? 'reader-sheet' : 'sheet';
  const st = history.state;
  if (st && st.layer === want) history.replaceState({ layer: want }, '');
  else history.pushState({ layer: want }, '');
}
function pushReaderHistory() {
  const st = history.state;
  // シートの上から読む（本の詳細→読む）ときは、そのシートの分を読書画面に
  // 差し替える。ゼロからの読書開始（ホームの「つづき」など）は新しく積む。
  if (st && st.layer === 'sheet') history.replaceState({ layer: 'reader' }, '');
  else history.pushState({ layer: 'reader' }, '');
}

// こちらから history.back() した回数。届いた popstate が自分の戻しか、
// Android の「戻る」かを見分けるのに使う。
let selfBack = 0;
function goBack() { selfBack++; history.back(); }

let sheetEl = null, scrimEl = null;
// DOM を消すだけ。history には触らない（シートを別のシートに差し替えるときに使う）。
function dismissSheetDOM() {
  if (sheetEl) sheetEl.remove();
  if (scrimEl) scrimEl.remove();
  sheetEl = scrimEl = null;
}
// ✕・背景タップ・「やめる」などユーザーの「閉じる」操作から呼ぶ。
// 積んだ history をその場で1つ消費する。
function closeSheet() {
  if (!sheetEl) return;
  dismissSheetDOM();
  const st = history.state;
  if (st && (st.layer === 'sheet' || st.layer === 'reader-sheet')) goBack();
}
function sheet(html, onMount) {
  dismissSheetDOM();
  scrimEl = document.createElement('div');
  scrimEl.className = 'scrim';
  scrimEl.onclick = closeSheet;
  sheetEl = document.createElement('div');
  sheetEl.className = 'sheet';
  sheetEl.innerHTML = '<div class="grab"></div><button class="x" id="sheet-x" aria-label="閉じる">✕</button>' + html;
  document.body.append(scrimEl, sheetEl);
  $('#sheet-x', sheetEl).onclick = closeSheet;
  pushSheetHistory();
  if (onMount) onMount(sheetEl);
  return sheetEl;
}
function confirmSheet(title, body, okLabel, danger) {
  return new Promise((done) => {
    sheet('<h3>' + esc(title) + '</h3><p style="color:var(--sub);font-size:13.5px;line-height:1.8;margin:0">' + body + '</p>' +
      '<div class="actions"><button class="btn" id="c-no">やめる</button>' +
      '<button class="btn ' + (danger ? 'danger' : 'primary') + '" id="c-ok">' + esc(okLabel || 'する') + '</button></div>',
      (el) => {
        $('#c-no', el).onclick = () => { closeSheet(); done(false); };
        $('#c-ok', el).onclick = () => { closeSheet(); done(true); };
      });
  });
}

// 表紙は全部同じ作り（昔の文庫本の装い）。紙と帯の色を6通り用意し、題名で決める。
// 同じ本はいつも同じ色。横文字の題名は横に組む。
function coverClass(b) {
  let h = 0;
  for (const c of (b.title || '?')) h = (h * 31 + c.codePointAt(0)) >>> 0;
  return 'bc ed-' + (h % 6) + (/[\u3040-\u9fff]/.test(b.title || '') ? '' : ' yoko');
}

// ---------------------------------------------------------------- 見た目（アプリ側）
function applyChrome() {
  const r = document.documentElement;
  r.dataset.theme = S.chrome.theme;
  r.dataset.accent = S.chrome.accent;
  r.dataset.font = S.chrome.font;
  const bg = getComputedStyle(document.body).backgroundColor;
  Paper.tint(bg);
  // 次の起動で、描画の前に同じ配色を当てるための控え（index.html の先頭で読む）
  r.style.backgroundColor = bg;
  try {
    localStorage.setItem('pocha.chrome', JSON.stringify(
      { theme: S.chrome.theme, accent: S.chrome.accent, font: S.chrome.font, bg }));
  } catch {}
}

// ================================================================ 本の取り込み
// 紙・Kindle の本は本文を持たない（chapters が null）。そのときは 0 章として数える。
function chapChars(chapters) { return (chapters || []).map((c) => plain(c.html).length); }

// 取り込んだ本は「本棚」に入るだけ（stack）。開いた時点で「読んでいる」に移る。
// 紙・Kindle の登録は読んでいる本を書きとめるものなので、呼び出し側が reading を渡す。
// 同じ取り込み元（同じ名前のファイル）の本がもうあれば、新しく作らずに中身だけ入れ替える。
// 読んだ位置・印・抜き書き・ページ設定・状態はそのまま残る。
const sameSource = (src) => (src ? S.all.find((b) => b.source === src) : null);

async function addBook(meta, chapters, status = 'stack') {
  const counts = chapChars(chapters);
  const old = sameSource(meta.source);
  const fresh = {
    id: DB.uid('b'),
    title: meta.title || '(無題)',
    author: meta.author || '',
    kind: meta.kind,
    source: meta.source || '',
    status,
    added: Date.now(),
    finished: 0,
    vertical: !!meta.vertical,
    mood: meta.vertical ? 'wa_v' : (meta.kind === 'md' ? 'memo' : 'wa_v'),
    chapChars: counts,
    chars: counts.reduce((a, b) => a + b, 0),
    cover: meta.cover || null,
    paraFix: 1,                   // 段落を1行ずつ組む版で取り込んだ（前の版の本は起動時に直す）
    manual: meta.manual || null,
    src: meta.ref || null,        // 取り込み元（OneDrive・フォルダ）。開くときに新しい版が無いか見る
  };
  const book = old && !isDoc(old)
    ? Object.assign({}, old, {
      title: fresh.title, author: fresh.author || old.author, kind: fresh.kind, vertical: fresh.vertical,
      chapChars: counts, chars: fresh.chars, cover: fresh.cover || old.cover, paraFix: 1,
      src: fresh.src || old.src || null, refreshed: Date.now(), stub: false,
    })
    : fresh;
  await DB.put('books', book);
  if (chapters) await DB.put('files', { id: book.id, chapters });
  await loadBooks();
  return Object.assign({ _upd: book !== fresh }, book);
}

// 文書は元の Markdown をそのまま持つ（描くたびに組む。本のような章分けはしない）。
async function addDoc(meta, text) {
  const old = sameSource(meta.source);
  const fresh = {
    id: DB.uid('d'),
    title: meta.title || '(無題)',
    author: '',
    kind: meta.kind || 'md',
    shelf: 'doc',
    source: meta.source || '',
    status: 'stack',
    added: Date.now(),
    finished: 0,
    chars: text.length,
    snip: MdView.snippet(text),
    cover: null,
    manual: null,
    src: meta.ref || null,
  };
  const doc = old && isDoc(old)
    ? Object.assign({}, old, { title: fresh.title, chars: fresh.chars, snip: fresh.snip, src: fresh.src || old.src || null, refreshed: Date.now() })
    : fresh;
  await DB.put('books', doc);
  await DB.put('files', { id: doc.id, md: text });
  await loadBooks();
  return Object.assign({ _upd: doc !== fresh }, doc);
}

async function addPdf(meta, blob) {
  const old = sameSource(meta.source);
  const asDoc = old ? isDoc(old) : !(meta.ref && meta.ref.lib);
  const fresh = {
    id: DB.uid(asDoc ? 'd' : 'b'), title: meta.title || '(無題)', author: '', kind: 'pdf',
    source: meta.source || '', status: 'stack', added: Date.now(), finished: 0, chars: 0, chapChars: [],
    snip: '', cover: null, manual: null, src: meta.ref || null, ...(asDoc ? { shelf: 'doc' } : {}),
  };
  const rec = old ? Object.assign({}, old, { title: fresh.title, kind: 'pdf', src: fresh.src || old.src || null, refreshed: Date.now(), stub: false }) : fresh;
  await DB.put('books', rec);
  await DB.put('files', { id: rec.id, pdf: blob });   // 入れ直しなら、取り出した文字も作り直す
  await loadBooks();
  return Object.assign({ _upd: !!old }, rec);
}

// 「本 3冊・文書 2件を入れました」
function putLabel(n, nd, nu = 0) {
  const nb = n - nd;
  return [nb ? '本' + nb + '冊' : '', nd ? '文書' + nd + '件' : ''].filter(Boolean).join('・') + 'を入れました' +
    (nu ? '（うち' + nu + '件は同じ名前のものを新しい版に更新）' : '');
}

export const BOOK_EXT = /\.(epub|pdf|md|markdown|txt|text|zip)$/i;
const isBookName = (n) => BOOK_EXT.test(n || '');

// 取り込みの本体。ファイル選択・Google ドライブ・OneDrive のどれからでもここに来る。
async function importBlob(filename, blob, source, ref = null, status = 'stack') {
  const name = String(filename).replace(/\.[^.]+$/, '');

  // 青空文庫のテキストは zip で配られる（中身は Shift_JIS、ルビは ｜漢字《かんじ》）
  if (/\.zip$/i.test(filename) && !/\.epub$/i.test(filename)) {
    if (!zipOK()) throw new Error('この端末のブラウザは zip を展開できません');
    const zip = await readZip(blob);
    const entry = zip.names().find((n) => /\.txt$/i.test(n) && !n.startsWith('__MACOSX'));
    if (!entry) throw new Error('zip の中にテキストがありません');
    const bytes = await zip.bytes(entry);
    const text = decodeText(bytes);
    const a = splitAozora(text);
    const title = a.title || name;
    return addBook({
      title, author: a.author, kind: 'aozora', vertical: true, source: source || filename, ref,
    }, txtToChapters(a.body, title), status);
  }

  // PDF は中身をそのまま持つ（ページの絵は開くときに描く）。置き場は他と同じ決まり
  if (/\.pdf$/i.test(filename) || blob.type === 'application/pdf') return addPdf({ title: name, source: source || filename, ref }, blob);

  if (/\.epub$/i.test(filename) || blob.type === 'application/epub+zip') {
    if (!zipOK()) throw new Error('この端末のブラウザは EPUB の展開に対応していません');
    const b = await readEpub(blob);
    return addBook({
      title: b.title || name, author: b.author, kind: 'epub',
      vertical: b.vertical, cover: b.cover, source: source || filename, ref,
    }, b.chapters, status);
  }
  // 文字コードは中身から判別する。青空文庫のテキストは Shift_JIS なので、
  // UTF-8 と決めつけると読めない（zip を展開した .txt がこれに当たる）。
  const text = decodeText(await blob.arrayBuffer());
  const isMd = /\.(md|markdown)$/i.test(filename);

  // 展開済みの青空文庫テキストも、zip と同じように扱う
  if (!isMd && looksAozora(text)) {
    const a = splitAozora(text);
    const title = a.title || name;
    return addBook({
      title, author: a.author, kind: 'aozora', vertical: true, source: source || filename, ref,
    }, txtToChapters(a.body, title), status);
  }

  // 本棚に入るのは、ドライブの本棚から入れたものと青空文庫・EPUB。それ以外の Markdown・テキストは文書。
  // 前に入れたものの入れ直しなら、置き場（文書／本）は前と同じにする。
  const prev = sameSource(source || filename);
  const lib = !!(ref && ref.lib);
  if (prev ? isDoc(prev) : !lib) return addDoc({ title: name, source: source || filename, ref, kind: isMd ? 'md' : 'txt' }, text);
  const chs = isMd ? mdToChapters(text, name) : txtToChapters(text, name);
  return addBook({
    title: name, kind: isMd ? 'md' : 'txt',
    vertical: !isMd && /[《》｜]/.test(text), source: source || filename, ref,
  }, chs, status);
}

// 取り込んだ本を、覚えているフォルダ（OneDrive の同期先など）へ複製する。
// OneDrive が同期してくれるので、他の端末の「フォルダを開く」に出てくる。
async function mirrorToFolder(files) {
  if (!Folder.supported()) return 0;
  if ((await DB.setting('mirror')) === false) return 0;
  if (!(await Folder.getHandle())) return 0;
  if (!(await Folder.canWrite())) return 0;
  let n = 0;
  for (const f of files) {
    try { await Folder.saveInto(f.name, f, { sub: '' }); n++; }
    catch (e) { console.warn('複製できません', f.name, e); }
  }
  return n;
}

async function importFiles(files) {
  let n = 0, nd = 0, nu = 0, err = 0, first = '';
  const ok = [];
  for (const f of files) {
    try { const r = await importBlob(f.name, f); ok.push(f); n++; if (r && isDoc(r)) nd++; if (r && r._upd) nu++; }
    catch (e) { console.warn(f.name, e); err++; if (!first) first = e.message || String(e); }
  }
  const copied = ok.length ? await mirrorToFolder(ok) : 0;
  if (n) toast(putLabel(n, nd, nu) +
    (copied ? '／' + copied + '件をフォルダにも保存' : '') +
    (err ? '（' + err + '件は読めませんでした）' : ''));
  else if (err) toast('読み込めませんでした: ' + first.slice(0, 60));
  render();
  return { n, err, first, copied };
}

// Android の共有シートから来た起動（?share=1）。sw.js が横取りして Cache
// 'pocha-share' に置いたファイルを取り出し、importFiles にそのまま渡す（OS2-02）。
async function importFromShare() {
  const params = new URLSearchParams(location.search);
  if (params.get('share') !== '1') return;
  // 先に URL から外す（あとで失敗しても、開き直すたびに二重に処理しない）
  const url = new URL(location.href);
  url.searchParams.delete('share');
  history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  if (!('caches' in window)) return;
  try {
    const cache = await caches.open('pocha-share');
    const idxRes = await cache.match('./__share__/index');
    const idx = idxRes ? await idxRes.json() : { n: 0 };
    const files = [];
    for (let i = 0; i < (idx.n || 0); i++) {
      const res = await cache.match('./__share__/file-' + i);
      if (!res) continue;
      const blob = await res.blob();
      const name = decodeURIComponent(res.headers.get('X-Share-Filename') || ('共有された本' + i));
      files.push(new File([blob], name, { type: blob.type }));
    }
    for (const k of await cache.keys()) await cache.delete(k);   // 使い終わったら空にする
    if (!files.length) { toast('ファイルだけ受け取れます'); return; }
    await importFiles(files);
  } catch (e) { console.warn('共有の取り込み', e); }
}

// 最初に開いたとき棚が空だと何も確かめられないので、自前の短い文章を1つ入れておく。
const SAMPLE = `# ぽちゃ文庫のこと

紙の本を読むとき、指は次のページの端をさわっている。残りがどれだけあるかを、数えずに知っている。画面にはこれが無い。だから残量は数字で補うしかないのだが、ページ数は補いになっていない。読む速さを知らない数字だからだ。

このアプリは、ページを送った間隔からあなたの速さを測る。十ページも読めば、残りが何分かを出せるようになる。「あと四十二ページ」より「あと十八分」のほうが、寝る前に読み続けるかどうかを決められる。

## 紙のこと

画面は発光しているので、紙にはならない。できるのは、発光している感じを減らすところまでだ。

設定（画面の中央をタップ）から、紙の色・紙の目・綴じ側の陰り・インクの濃さを動かせる。強くすれば紙らしくなると思うかもしれないが、実際には文字と地の差が縮まって読みにくくなるだけである。効くのは、効いていると気づかない程度までだ。

> 迷ったら「雰囲気」から選び直せばいい。プリセットは出発点であって、固定ではない。

## 組み方のこと

日本語の小説は縦で書かれ、縦で読まれることを前提に句読点の位置が決まっている。横に流し替えた瞬間、息の切れる場所がずれる。だから縦組みは飾りではなく、もとの形に戻す作業にあたる。

もっとも、すべてを縦にすればいいわけでもない。箇条書きと引用が交互に出てくる文章を縦に組むと、どこを見ればいいかわからなくなる。この文章自体がそうで、だから覚え書きの雰囲気では横組みになる。

## 使いかた

- 画面の左右をタップしてページを送る（縦組みでは左が先へ進む）
- 中央をタップすると、上に目次、下に設定が出る
- 本文を長押しして選ぶと、そのまま抜き書きにできる
- 読み終えたら、いちばん残った一文をひとつだけ選ぶ

この本は見本なので、読み終えたら棚から消してかまわない。
`;

async function addSample() {
  await addBook({ title: 'ぽちゃ文庫のこと', author: '見本', kind: 'md' }, mdToChapters(SAMPLE, 'ぽちゃ文庫のこと'));
  toast('見本を入れました');
  render();
}

// ================================================================ 棚
async function loadBooks() {
  S.all = (await DB.all('books')).sort((a, b) => (b.added || 0) - (a.added || 0));
  S.books = S.all.filter((b) => !isDoc(b));
  S.docs = S.all.filter(isDoc);
  return S.books;
}

async function markOf(id) { return (await DB.get('marks', id)) || { id, ch: 0, off: 0, pct: 0, lastLine: '' }; }

function progressOf(b, m) {
  if (b.manual) {
    const t = Math.max(1, b.manual.total || 1);
    return Math.min(1, (b.manual.cur || 0) / t);
  }
  return m ? (m.pct || 0) : 0;
}

function remainLabel(b, m) {
  if (b.status === 'done') return '読了';
  if (b.manual) {
    const u = b.manual.unit === 'percent' ? '%' : 'p.';
    return u === '%' ? (b.manual.cur || 0) + '%' : 'p.' + (b.manual.cur || 0);
  }
  const left = Math.max(0, (b.chars || 0) * (1 - (m ? m.pct : 0)));
  const mins = Stats.minutesFor(left);
  if (!b.chars) return '';
  return mins >= 60 ? Math.floor(mins / 60) + '時間' + (mins % 60 ? (mins % 60) + '分' : '') : mins + '分';
}

// ================================================================ 画面: ホーム
// 日替わりで同じ並びになるように、日付から決まる値でかき混ぜる。
function dayKey() {
  const d = new Date();
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}
function hash32(s) {
  let x = 2166136261;
  for (const c of String(s)) { x ^= c.codePointAt(0); x = Math.imul(x, 16777619); }
  return (x ^ (x >>> 15)) >>> 0;
}

// 背表紙。題名から色・幅・高さを決めるので、同じ本はいつも同じ姿になる。
// 外側の button は高さを揃えてあり（段を等間隔にするため）、中の span だけが伸び縮みする。
// 色は薄く。天地の罫線と背の陰は CSS 側で、ここで渡す3色から引く。
// hasMark: 読みかけ（しおりがある）かどうか。true なら上の縁にリボンを垂らす（UI2-01）。
function spineHTML(b, hasMark) {
  const h = hash32(b.title || '?') % 360;
  const sat = 15 + (hash32(b.id) % 4) * 4;                  // 15〜27%
  const lit = 84 + (hash32(b.title + '#') % 4) * 2;         // 84〜90%
  const w = 25 + Math.min(20, Math.round((b.chars || 12000) / 9000));
  const ht = 126 + (hash32(b.id) % 4) * 8;   // 126〜150。段の高さ150を超えさせない
  const v = '--base:hsl(' + h + ' ' + sat + '% ' + lit + '%);' +
            '--rule:hsl(' + h + ' ' + (sat + 16) + '% ' + (lit - 32) + '%);' +
            '--edge:hsl(' + h + ' ' + (sat + 8) + '% ' + (lit - 22) + '%);' +
            '--ink:hsl(' + h + ' ' + (sat + 18) + '% 27%)';
  // 縦一列に流すので、入る字数で切る。天地の罫線ぶん（44px）を引いた残りが題名の場所。
  const cap = Math.max(3, Math.floor((ht - 38) / 11.2));
  const t = [...(b.title || '')];
  const label = t.length > cap ? t.slice(0, cap - 1).join('') + '…' : t.join('');
  return '<button class="spine" data-id="' + b.id + '" style="width:' + w + 'px" title="' + esc(b.title) + '">' +
    '<span class="sp' + (hasMark ? ' bm' : '') + '" style="height:' + ht + 'px;' + v + '">' +
    '<span>' + esc(label) + '</span></span></button>';
}

// しおりを全部まとめて読む。1冊ずつ引くと冊数ぶん往復するので。
async function allMarks() {
  const rows = await DB.all('marks');
  return new Map(rows.map((r) => [r.id, r]));
}
const started = (b, m) => (m && m.pct > 0) || (b.manual && b.manual.cur > 0);

// しろくま。動く絵（WebP）を出すが、動きを嫌う設定の端末では静止画に落とす。
function bearHTML(mod) {
  return '<picture><source media="(prefers-reduced-motion: reduce)" srcset="./art/bear.png">' +
    '<img class="bear' + mod + '" src="./art/bear.webp" alt=""></picture>';
}

// 今日の一節の1枚。棚が空でも出す（蔵書と関係なく決まるため）。
function quoteCard(q) {
  return '<button class="quote" id="n-quote">' +
    '<span class="lbl">今日の一節</span>' +
    '<q>' + esc(q.q) + '</q>' +
    '<span class="src">' + esc(q.by) + '『' + esc(q.work) + '』</span>' +
  '</button>';
}

async function renderNow() {
  const el = $('#v-now');
  const q = Quotes.ofDay();
  if (!S.books.length) {
    el.innerHTML = quoteCard(q) + (await syncChip()) +
      '<div class="empty"><b>棚に本がありません</b>' +
      'EPUB・Markdown・テキストを取り込むか、青空文庫から落としてください。</div>' +
      '<div style="display:flex;flex-direction:column;gap:10px;align-items:center">' +
      '<button class="btn primary wide" id="n-add">本を入れる</button>' +
      '<button class="btn wide" id="n-sample">見本を入れて試す</button></div>' +
      bearHTML(' solo');
    $('#n-quote', el).onclick = () => aozoraSheet(q.work);
    $('#n-add', el).onclick = addSheet;
    $('#n-sample', el).onclick = addSample;
    bindSyncChip(el);
    return;
  }

  const reading = S.books.filter((b) => b.status === 'reading');
  const lastId = await DB.setting('lastBook');
  const cur = reading.find((b) => b.id === lastId) || reading[0] || S.books[0];
  const mk = await allMarks();
  const mark = mk.get(cur.id) || { ch: 0, off: 0, pct: 0, lastLine: '' };
  const pct = Math.round(progressOf(cur, mark) * 100);

  // 本棚 — 読みかけを先に、最後に開いた順で。二段に収まるぶんだけ出す（残りは CSS で切る）。
  const touched = (b) => { const m = mk.get(b.id); return (m && m.updated) || b.added || 0; };
  const order = reading.slice()
    .sort((a, b) => (started(b, mk.get(b.id)) ? 1 : 0) - (started(a, mk.get(a.id)) ? 1 : 0)
                 || touched(b) - touched(a))
    .slice(0, 48);
  const opening = reading.filter((b) => started(b, mk.get(b.id))).length;

  const now = new Date();
  const mStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const inM = S.books.filter((b) => b.added >= mStart).length;
  const outM = S.books.filter((b) => b.finished && b.finished >= mStart).length;

  el.innerHTML =
    '<div class="home">' + (await syncChip()) +
      quoteCard(q) +

      '<section class="shelfcase">' +
        // 見出しは実際に並ぶ本（読んでいる棚まるごと）に合わせた言い方にする。
        // 「読みかけ」はそのうち進捗が付いている本だけの数（UI2-01）。
        '<button class="cap" id="n-shelf"><span>読んでいる ' + reading.length + '冊' +
          (opening ? '・読みかけ ' + opening + '冊' : '') + '</span>' +
          '<i class="rail"></i><em class="to">棚へ ▸</em>' + bearHTML('') + '</button>' +
        '<div class="spines">' +
          (order.length ? order.map((b) => spineHTML(b, started(b, mk.get(b.id)))).join('')
            : '<span class="noshelf">読んでいる本はありません。「本棚」から開くとここに並びます</span>') +
        '</div>' +
      '</section>' +

      '<button class="cont" id="n-cont">' +
        '<span class="cv ' + coverClass(cur) + '"></span>' +
        '<span class="ct">' +
          '<span class="lbl">前回の続き · ' + (cur.manual ? '書きとめる' : (mark.pct ? 'つづきから' : 'はじめから')) + '</span>' +
          '<b>' + esc(cur.title) + '</b>' +
          '<span class="meta">' + (cur.author ? esc(cur.author) + ' · ' : '') +
            (pct ? pct + '%' : esc(KINDS[cur.kind] || '')) +
            (remainLabel(cur, mark) && !cur.manual ? ' · 残り ' + remainLabel(cur, mark) : '') + '</span>' +
          '<span class="prog"><i style="width:' + pct + '%"></i></span>' +
        '</span>' +
        '<span class="go" aria-hidden="true">▸</span>' +
      '</button>' +

      '<div class="flow-row">' +
        '<div><b>' + reading.length + '</b><span>読んでいる</span></div>' +
        '<div><b>' + (inM ? '+' + inM : '0') + '</b><span>今月 入った</span></div>' +
        '<div><b>' + (outM ? '−' + outM : '0') + '</b><span>今月 出た</span></div>' +
      '</div>' +
    '</div>';

  // 一節を押したら、その作品へ。棚にあれば開き、無ければ青空文庫で探す。
  $('#n-quote', el).onclick = () => {
    const owned = S.books.find((b) => b.title === q.work);
    if (owned) openBook(owned.id); else aozoraSheet(q.work);
  };
  $('#n-cont', el).onclick = () => (cur.manual ? manualSheet(cur) : openBook(cur.id));
  bindSyncChip(el);
  $('#n-shelf', el).onclick = () => { S.view = 'shelf'; S.shelfTab = 'reading'; S.shelfAuthor = null; remember(); render(); };
  $$('.spine', el).forEach((s) => { s.onclick = () => bookSheet(s.dataset.id); });
}

// ================================================================ 画面: 棚
// 表紙を並べる。書影のない本は、題名と著者を刷った表紙をその場で作る。
// 一覧の1行。表紙は出さず、作品名・著者・状態だけ。
// 著者ごとの付箋の色。見分けやすい12色を、棚の著者を名前順に並べた順で割り当てる
// （12人までは必ず別の色。本が増えて著者が入れ替わらない限り、同じ著者はいつも同じ色）
const AUTHOR_HUES = [8, 210, 42, 150, 280, 186, 330, 95, 245, 25, 120, 300];
let hueMap = new Map(), hueKey = '';
function authorHue(name) {
  const key = S.books.length + ':' + (S.books[0] && S.books[0].id);
  if (key !== hueKey) {
    hueKey = key;
    const names = [...new Set(S.books.map((b) => b.author).filter(Boolean))].sort(ja);
    hueMap = new Map(names.map((n, i) => [n, AUTHOR_HUES[i % AUTHOR_HUES.length]]));
  }
  return hueMap.get(name) ?? 0;
}

function listCell(b, m, picked) {
  const p = Math.round(progressOf(b, m) * 100);
  const on = picked !== null && picked.has(b.id);
  const right = b.stub ? '☁ 開くと落とす' : b.status === 'done' ? '読了'
    : b.status === 'reading' ? (p ? p + '%' : '読んでいる')
    : (remainLabel(b, m) || esc(KINDS[b.kind] || ''));
  return '<button class="bk lr' + (b.status === 'done' ? ' done' : '') + (b.status === 'reading' ? ' rd' : '') + (on ? ' on' : '') +
      '" data-id="' + b.id + '"' + (picked !== null ? ' aria-pressed="' + on + '"' : '') +
      (b.author ? ' style="--au:' + authorHue(b.author) + '"' : '') + '>' +
    (picked !== null ? '<span class="lck" aria-hidden="true">' + (on ? '✓' : '') + '</span>' : '') +
    '<span class="lt"><b>' + esc(b.title) + '</b><span>' + esc(b.author || '著者なし') + '</span></span>' +
    '<span class="lm">' + right + '</span>' +
    (p && b.status !== 'done' ? '<span class="lp"><i style="width:' + p + '%"></i></span>' : '') +
  '</button>';
}

function coverCell(b, m, picked) {
  const p = Math.round(progressOf(b, m) * 100);
  const left = remainLabel(b, m);
  const on = picked !== null && picked.has(b.id);
  return '<button class="bk' + (b.status === 'done' ? ' done' : '') + (on ? ' on' : '') +
      '" data-id="' + b.id + '"' + (picked !== null ? ' aria-pressed="' + on + '"' : '') + '>' +
    '<span class="' + coverClass(b) + '">' +
      '<span class="bt">' + esc(b.title) + '</span>' +
      (b.author ? '<span class="ba">' + esc(b.author) + '</span>' : '') +
      (picked !== null
        ? '<span class="tick" aria-hidden="true">' + (on ? '✓' : '') + '</span>'
        : (b.status === 'done' ? '<span class="chk" aria-hidden="true">✓</span>'
          : b.status === 'reading' ? '<span class="rib" aria-hidden="true"></span>' : '')) +
    '</span>' +
    '<span class="prog"' + (p ? '' : ' hidden') + '><i style="width:' + p + '%"></i></span>' +
    '<span class="bn">' + esc(b.title) + '</span>' +
    '<span class="bs">' + (b.status === 'done' ? '読了' : (left || esc(KINDS[b.kind] || ''))) + '</span>' +
  '</button>';
}

const SORTS = {
  added:    '追加が新しい順',
  title:    '作品名の順',
  author:   '著者名の順',
  progress: '進みが多い順',
  length:   '長い順',
};

const ja = (x, y) => String(x).localeCompare(String(y), 'ja', { numeric: true });

function sortBooks(list, how, mk) {
  const arr = list.slice();
  const au = (b) => b.author || '￿';          // 作家なしは末尾へ
  const pg = (b) => progressOf(b, mk.get(b.id));
  // 作品名は読み（青空文庫の目録から付けたもの）があれば五十音、無ければ文字の順
  const tk = (b) => b.kana || b.title || '';
  if (how === 'title') arr.sort((x, y) => ja(tk(x), tk(y)));
  // 著者は読み（目録の新しい版にある）があれば五十音。同じ著者が読みの有無で離れないよう、名前→読みの表を作る
  else if (how === 'author') {
    const yomi = new Map();
    for (const b of list) if (b.akana && b.author) yomi.set(b.author, b.akana);
    const ak = (b) => yomi.get(b.author) || au(b);
    arr.sort((x, y) => ja(ak(x), ak(y)) || ja(au(x), au(y)) || ja(tk(x), tk(y)));
  }
  else if (how === 'progress') arr.sort((x, y) => pg(y) - pg(x) || (y.added || 0) - (x.added || 0));
  else if (how === 'length') arr.sort((x, y) => (y.chars || 0) - (x.chars || 0));
  else arr.sort((x, y) => (y.added || 0) - (x.added || 0));
  return arr;
}

// 作家ごとの冊数。多い順、同数なら名前順。
function authorCounts(list) {
  const m = new Map();
  for (const b of list) m.set(b.author || '', (m.get(b.author || '') || 0) + 1);
  return [...m.entries()].sort((x, y) => y[1] - x[1] || ja(x[0], y[0]));
}

function groupByAuthor(list) {
  const out = [];
  for (const b of list) {
    const k = b.author || '';
    if (!out.length || out[out.length - 1][0] !== k) out.push([k, []]);
    out[out.length - 1][1].push(b);
  }
  return out;
}

async function renderShelf() {
  const el = $('#v-shelf');
  const mk = await allMarks();
  // 「本棚」は全部。「読んでいる」「読んだ」はその絞り込み。
  const all = S.shelfTab === 'all' ? S.books : S.books.filter((b) => b.status === S.shelfTab);
  const authors = authorCounts(all);
  let list = S.shelfAuthor != null ? all.filter((b) => (b.author || '') === S.shelfAuthor) : all;
  const q = S.shelfQ.trim().toLowerCase();
  if (q) list = list.filter((b) => [b.title, b.author, b.kana, b.akana].join(' ').toLowerCase().includes(q));
  list = sortBooks(list, S.shelfSort, mk);
  // 選んでいる最中に絞り込み・並べ替えを変えても、今の一覧に無い本は選択から外す。
  // 「すべて」・移す・消す・表紙を探す、はすべて今見えている本だけが対象になる（OS2-01）。
  if (S.pick) {
    const visible = new Set(list.map((b) => b.id));
    for (const id of [...S.pick]) if (!visible.has(id)) S.pick.delete(id);
  }
  const picked = S.pick;   // Set か null
  const groups = (S.shelfSort === 'author' && S.shelfAuthor == null && list.length > 1)
    ? groupByAuthor(list) : [[null, list]];

  el.innerHTML =
    // いつも上に出しておく帯：本を入れる・ドライブの本棚・見せ方
    '<div class="shtop">' +
      '<button class="btn primary sm" id="s-add">＋ 本を入れる</button>' +
      '<span class="sp"></span>' +
      '<span class="vsw" role="group" aria-label="見せ方">' +
        '<button id="s-vl" aria-pressed="' + (S.shelfView === 'list') + '" aria-label="一覧">☰</button>' +
        '<button id="s-vg" aria-pressed="' + (S.shelfView === 'grid') + '" aria-label="表紙">▦</button>' +
      '</span>' +
    '</div>' +
    (await syncChip()) +
    '<label class="ssearch"><input type="search" id="s-q" placeholder="作品名・著者で探す" autocomplete="off" value="' + esc(S.shelfQ) + '"></label>' +
    '<div class="seg" id="s-seg">' +
      Object.entries(SHELF_TABS).map(([k, v]) =>
        '<button data-k="' + k + '" aria-pressed="' + (S.shelfTab === k) + '">' + v +
        '<em>' + (k === 'all' ? S.books.length : S.books.filter((b) => b.status === k).length) + '</em></button>').join('') +
    '</div>' +
    (all.length
      ? '<div class="bar">' +
          '<button class="tag" id="s-author"' + (S.shelfAuthor != null ? ' aria-pressed="true"' : '') + '>' +
            (S.shelfAuthor != null ? esc(S.shelfAuthor || '作家なし') : '作家 すべて') + ' ▾</button>' +
          '<button class="tag" id="s-sort">' + SORTS[S.shelfSort] + ' ▾</button>' +
          '<button class="tag" id="s-pick"' + (picked ? ' aria-pressed="true"' : '') + '>' +
            (picked ? 'やめる' : '選ぶ') + '</button>' +
          '<span class="cnt">' + list.length + '冊</span>' +
        '</div>'
      : '') +
    (list.length
      ? groups.map(([name, rows]) =>
          (name !== null
            ? '<div class="ghead">' + esc(name || '作家なし') + '<em>' + rows.length + '冊</em></div>' : '') +
          (S.shelfView === 'grid'
            ? '<div class="grid">' + rows.map((b) => coverCell(b, mk.get(b.id), picked || null)).join('') + '</div>'
            : '<div class="blist">' + rows.map((b) => listCell(b, mk.get(b.id), picked || null)).join('') + '</div>')
        ).join('')
      : '<div class="empty">' +
          (S.shelfAuthor != null
            ? '<b>この作家の本はここにありません</b>作家の絞り込みを外すか、別の作家を選んでください。'
            : S.shelfTab === 'reading'
              ? '<b>読んでいる本はありません</b>「本棚」から本を開くと、ここに並びます。'
              : S.shelfTab === 'done'
                ? '<b>読み終えた本はまだありません</b>'
                : q ? '<b>見つかりません</b>探す文字を変えてください。'
                : '<b>本棚は空です</b>「＋ 本を入れる」から取り込んでください。') +
          '</div>') +
    (picked ? pickBar(picked, list) : '');
  el.classList.toggle('picking', !!picked);   // 帯のぶん下に余白を足す

  $$('#s-seg button', el).forEach((b) => {
    b.onclick = () => {
      // 作家の絞り込みは残したまま、状態の絞り込みだけを替える
      S.shelfTab = b.dataset.k; S.pick = null; remember(); renderShelf();
    };
  });
  if ($('#s-author', el)) $('#s-author', el).onclick = () => authorSheet(authors);
  if ($('#s-sort', el)) $('#s-sort', el).onclick = sortSheet;
  if ($('#s-pick', el)) $('#s-pick', el).onclick = () => {
    S.pick = S.pick ? null : new Set(); renderShelf();
  };
  $$('.bk', el).forEach((r) => {
    r.onclick = () => {
      if (!S.pick) { bookSheet(r.dataset.id); return; }
      if (S.pick.has(r.dataset.id)) S.pick.delete(r.dataset.id); else S.pick.add(r.dataset.id);
      renderShelf();
    };
  });
  $('#s-add', el).onclick = addSheet;
  bindSyncChip(el);
  // 打つたびに一覧を絞る。描き直しても入力欄の位置と字の位置は戻す
  $('#s-q', el).oninput = (ev) => {
    const at = ev.target.selectionStart;
    S.shelfQ = ev.target.value; S.pick = null; renderShelf().then(() => {
      const i = $('#s-q'); if (i) { i.focus(); try { i.setSelectionRange(at, at); } catch {} }
    });
  };
  $('#s-vl', el).onclick = () => { S.shelfView = 'list'; remember(); renderShelf(); };
  $('#s-vg', el).onclick = () => { S.shelfView = 'grid'; remember(); renderShelf(); };
  if (picked) bindPickBar(el, list);
}

function pickBar(picked, list) {
  // 「外す」は本棚に戻すだけ（本は消えない）。本棚の絞り込みでは3つとも出す。
  const moves = Object.entries(MOVE).filter(([k]) => k !== S.shelfTab);
  return '<div class="pickbar">' +
    '<button data-a="all">' + (picked.size >= list.length && list.length ? '解除' : 'すべて') + '</button>' +
    '<span class="n">' + picked.size + '冊</span>' +
    moves.map(([k, v]) => '<button data-a="mv" data-st="' + k + '">' + v + '</button>').join('') +
    '<button data-a="del" class="danger">消す</button>' +
  '</div>';
}

function bindPickBar(el, list) {
  $$('.pickbar button', el).forEach((btn) => {
    btn.onclick = async () => {
      const ids = [...S.pick];
      if (btn.dataset.a === 'all') {
        if (S.pick.size >= list.length) S.pick.clear();
        else for (const b of list) S.pick.add(b.id);
        renderShelf(); return;
      }
      if (!ids.length) { toast('本を選んでください'); return; }
      if (btn.dataset.a === 'mv') return bulkStatus(ids, btn.dataset.st);
      if (btn.dataset.a === 'del') return bulkDelete(ids);
    };
  });
}

async function bulkStatus(ids, st) {
  for (const id of ids) {
    const b = S.books.find((x) => x.id === id);
    if (!b) continue;
    b.status = st;
    if (st === 'done' && !b.finished) b.finished = Date.now();
    if (st !== 'done') b.finished = 0;
    await DB.put('books', b);
  }
  S.pick = new Set();
  await loadBooks();
  render();
  toast(st === 'stack' ? ids.length + '冊を本棚に戻しました' : ids.length + '冊を「' + STATUS[st] + '」に移しました');
}

async function bulkDelete(ids) {
  if (!(await confirmSheet(ids.length + '冊を消しますか',
    '本文も、その本の抜き書きも消えます。元に戻せません。', '消す', true))) return;
  for (const id of ids) {
    for (const n of await Notes.ofBook(id)) await Notes.remove(n.id);
    // sessions（読書時間の記録）はここでは消さない。本を消しても、読んだ事実・
    // 費やした時間は「記録」タブに残す（renderLog は本の有無を見ずに集計している）。
    await removeBook(id);
  }
  S.pick = new Set();
  await loadBooks();
  render();
  toast(ids.length + '冊を消しました');
}

function authorSheet(authors) {
  sheet('<h3>作家で絞る</h3>' +
    '<label class="field"><input type="text" id="a-q" placeholder="作家名" autocomplete="off"></label>' +
    '<div id="a-list"></div>',
    (el) => {
      const q = $('#a-q', el), out = $('#a-list', el);
      const draw = () => {
        const v = q.value.trim();
        const hit = v ? authors.filter(([a]) => a.includes(v)) : authors;
        out.innerHTML =
          '<button class="item" data-all="1"><span class="mark">' + (S.shelfAuthor == null ? '✓' : '·') + '</span>' +
            '<span><b>すべて</b><span>' + authors.reduce((n, x) => n + x[1], 0) + '冊</span></span></button>' +
          (hit.length
            ? hit.slice(0, 200).map(([a, n]) =>
                '<button class="item" data-a="' + esc(a) + '">' +
                '<span class="mark">' + (S.shelfAuthor === a ? '✓' : '·') + '</span>' +
                '<span><b>' + esc(a || '作家なし') + '</b><span>' + n + '冊</span></span></button>').join('')
            : '<div class="empty">見つかりません</div>');
        $$('.item', out).forEach((x) => {
          x.onclick = () => {
            S.shelfAuthor = x.dataset.all ? null : x.dataset.a;
            closeSheet(); renderShelf();
          };
        });
      };
      q.oninput = draw;
      draw();
      q.focus();
    });
}

function sortSheet() {
  sheet('<h3>並べ替え</h3>' +
    Object.entries(SORTS).map(([k, v]) =>
      '<button class="item" data-s="' + k + '"><span class="mark">' + (S.shelfSort === k ? '✓' : '·') + '</span>' +
      '<span><b>' + v + '</b></span></button>').join(''),
    (el) => {
      $$('[data-s]', el).forEach((x) => {
        x.onclick = () => { S.shelfSort = x.dataset.s; remember(); closeSheet(); renderShelf(); };
      });
    });
}

// ================================================================ 画面: 抜き書き
async function renderNotes() {
  const el = $('#v-notes');
  const rows = await Notes.list();
  const tags = await Notes.allTags();
  const rec = await Notes.recall();
  const shown = S.noteTag ? rows.filter((r) => (r.tags || []).includes(S.noteTag)) : rows;

  el.innerHTML =
    (rec ? '<div class="recall"><div class="lbl">' + esc(rec.label) + '</div>' +
      '<q>' + esc(rec.row.quote) + '</q>' +
      '<div class="src">' + esc(rec.row.bookTitle) + (rec.row.chapter ? ' · ' + esc(rec.row.chapter) : '') + '</div></div>' : '') +
    (rows.length
      ? '<div class="h">' + rows.length + '件' + (S.noteTag ? '（#' + esc(S.noteTag) + ' で絞り込み中）' : '') + '</div>' +
        (tags.length ? '<div>' + tags.map(([t, n]) =>
          '<button class="chip" data-t="' + esc(t) + '" aria-pressed="' + (S.noteTag === t) + '">#' + esc(t) + ' ' + n + '</button>').join('') + '</div>' : '') +
        shown.map((r) =>
          '<button class="note" data-id="' + r.id + '">' +
          '<q>' + esc(r.quote) + '</q>' +
          '<span class="src">' + esc(r.bookTitle) + (r.chapter ? ' · ' + esc(r.chapter) : '') + ' · ' + when(r.at) + '</span>' +
          (r.note ? '<span class="me">' + esc(r.note) + '</span>' : '') +
          ((r.tags || []).length ? '<span>' + r.tags.map((t) => '<span class="chip static">#' + esc(t) + '</span>').join('') + '</span>' : '') +
          '</button>').join('') +
        '<div class="actions"><button class="btn" id="n-export">Markdown で書き出す</button></div>'
      : '<div class="empty"><b>まだ抜き書きがありません</b>本文を長押しして選ぶと、そのまま残せます。</div>');

  $$('.chip[data-t]', el).forEach((c) => {
    c.onclick = () => { S.noteTag = S.noteTag === c.dataset.t ? null : c.dataset.t; renderNotes(); };
  });
  $$('.note', el).forEach((n) => { n.onclick = () => noteSheet(rows.find((r) => r.id === n.dataset.id)); });
  if ($('#n-export', el)) $('#n-export', el).onclick = () => exportNotes(shown);
}

function when(t) {
  const d = Math.floor((Date.now() - t) / 86400000);
  if (d <= 0) return '今日';
  if (d === 1) return '昨日';
  if (d < 30) return d + '日前';
  const x = new Date(t);
  return (x.getMonth() + 1) + '月' + x.getDate() + '日';
}

function exportNotes(rows) {
  const md = Notes.toMarkdown(rows, '抜き書き');
  sheet('<h3>書き出し</h3><p style="font-size:12.5px;color:var(--sub);margin:0 0 10px">' +
    'この文章をコピーして、ThinkOS のノートに貼ってください。同じ形式なので読み戻せます。</p>' +
    '<label class="field"><textarea id="ex" readonly style="min-height:200px;font-size:16px"></textarea></label>' +
    '<div class="actions"><button class="btn" id="ex-close">閉じる</button><button class="btn primary" id="ex-copy">コピー</button></div>',
    (el) => {
      $('#ex', el).value = md;
      $('#ex-close', el).onclick = closeSheet;
      $('#ex-copy', el).onclick = async () => {
        try { await navigator.clipboard.writeText(md); toast('コピーしました'); }
        catch { $('#ex', el).select(); toast('選択しました。長押しでコピーしてください'); }
      };
    });
}

function noteSheet(row) {
  if (!row) return;
  sheet('<h3>抜き書き</h3>' +
    '<blockquote style="margin:0 0 14px;padding-left:12px;border-left:2px solid var(--acc);font-size:14px;line-height:1.9">' + esc(row.quote) + '</blockquote>' +
    '<label class="field"><span>自分の反応</span><textarea id="nn"></textarea></label>' +
    '<label class="field"><span>タグ（空白区切り・# は不要）</span><input type="text" id="nt"></label>' +
    '<div class="actions"><button class="btn danger" id="nd">消す</button>' +
    '<button class="btn primary" id="ns">保存</button></div>',
    (el) => {
      $('#nn', el).value = row.note || '';
      $('#nt', el).value = (row.tags || []).join(' ');
      $('#ns', el).onclick = async () => {
        row.note = $('#nn', el).value;
        row.tags = $('#nt', el).value.split(/\s+/).map((t) => t.replace(/^#/, '')).filter(Boolean);
        await Notes.update(row); closeSheet(); renderNotes(); toast('保存しました');
      };
      $('#nd', el).onclick = async () => {
        if (!(await confirmSheet('この抜き書きを消しますか', '元に戻せません。', '消す', true))) return;
        await Notes.remove(row.id); renderNotes(); toast('消しました');
      };
    });
}

// ================================================================ 画面: 記録
async function renderLog() {
  const el = $('#v-log');
  const days = await Stats.daily(28);
  const tot = await Stats.totals();
  const max = Math.max(1, ...days.map((d) => d.ms));
  const today = days[days.length - 1];
  const week = days.slice(-7).reduce((a, d) => a + d.ms, 0);
  const done = S.books.filter((b) => b.status === 'done').length;

  const fmt = (ms) => {
    const m = Math.round(ms / 60000);
    return m >= 60 ? Math.floor(m / 60) + '時間' + (m % 60 ? (m % 60) + '分' : '') : m + '分';
  };

  const noData = days.every((d) => !d.ms);

  el.innerHTML =
    '<div class="stat">' +
      '<div><b>' + fmt(today.ms) + '</b><span>今日</span></div>' +
      '<div><b>' + fmt(week) + '</b><span>この7日</span></div>' +
      '<div><b>' + done + '</b><span>読んだ本</span></div>' +
    '</div>' +
    '<div class="h">この4週間</div>' +
    (noData
      ? '<div class="empty"><b>まだ記録がありません</b>本を開くと、ここに読んだ時間が積み上がります。</div>'
      : '<div class="bars">' + days.map((d) =>
          '<div class="' + (d.ms ? '' : 'zero') + '" style="height:' + Math.max(2, Math.round(d.ms / max * 84)) + 'px" title="' + fmt(d.ms) + '"></div>').join('') + '</div>' +
        '<div class="barlbl"><span>4週間前</span><span>今日</span></div>') +
    '<div class="h">読む速さ</div>' +
    '<div style="color:var(--sub);font-size:13px;line-height:1.85">' +
      (Stats.measured()
        ? '実測 <b style="color:var(--tx)">' + Stats.speed() + '</b> 文字/分（' + Stats.measured() + 'ページ分から）。残り時間はこの値で出しています。'
        : 'まだ測れていません。10ページほど読むと、残り時間が実測の速さに切り替わります（いまは仮の値 ' + Stats.speed() + ' 文字/分）。') +
    '</div>' +
    '<div class="h">合計</div>' +
    '<div style="color:var(--sub);font-size:13px">' + fmt(tot.ms) + ' / ' + tot.n + '回</div>';
}

// ================================================================ 本の詳細・登録
function addSheet() {
  sheet('<h3>本を入れる</h3>' +
    '<button class="item" id="a-lib"><span class="mark">▥</span><span><b>ドライブの本棚を開く</b>' +
      '<span>Google ドライブの本棚フォルダ。押した本をそのまま読む。青空文庫で落とした本もここに入る</span></span></button>' +
    '<button class="item" id="a-folder"><span class="mark">▤</span><span><b>フォルダを開く</b>' +
      '<span>本の入ったフォルダごと。OneDrive の同期フォルダでよい' +
      (Folder.supported() ? '。一度選ぶと覚える' : '（この端末では毎回選び直し）') + '</span></span></button>' +
    '<button class="item" id="a-file"><span class="mark">·</span><span><b>ファイルを選ぶ</b>' +
      '<span>EPUB・青空文庫は本棚、Markdown・テキストは文書に入る</span></span></button>' +
    '<button class="item" id="a-aozora"><span class="mark">青</span><span><b>青空文庫</b>' +
      '<span>目録から探して落とす</span></span></button>' +
    '<button class="item" id="a-more"><span class="mark">⋯</span><span><b>その他</b>' +
      '<span>クラウド・紙の本・見本</span></span></button>',
    (el) => {
      $('#a-lib', el).onclick = libSheet;
      $('#a-folder', el).onclick = folderSheet;
      $('#a-file', el).onclick = () => { closeSheet(); $('#pick').click(); };
      $('#a-aozora', el).onclick = aozoraSheet;
      $('#a-more', el).onclick = addMoreSheet;
    });
}

function addMoreSheet() {
  sheet('<h3>その他</h3>' +
    '<button class="item" id="a-drive"><span class="mark">G</span><span><b>Google ドライブ</b>' +
      '<span>クラウド側を直接たどる。同期フォルダが無い端末向け</span></span></button>' +
    '<button class="item" id="a-od"><span class="mark">OD</span><span><b>OneDrive</b>' +
      '<span>同上。初回だけ Microsoft 側でアプリ登録が要る</span></span></button>' +
    '<button class="item" id="a-manual"><span class="mark">▭</span><span><b>紙・Kindle の本</b>' +
      '<span>本文は開けない。棚に置いて、進みを手で書き込む</span></span></button>' +
    '<button class="item" id="a-sample"><span class="mark">?</span><span><b>見本を入れる</b>' +
      '<span>使い方を書いた短い文章</span></span></button>',
    (el) => {
      $('#a-drive', el).onclick = () => cloudSheet(Drive);
      $('#a-od', el).onclick = () => cloudSheet(OneDrive);
      $('#a-manual', el).onclick = manualNewSheet;
      $('#a-sample', el).onclick = () => { closeSheet(); addSample(); };
    });
}

function manualNewSheet() {
  sheet('<h3>紙・Kindle の本</h3>' +
    '<label class="field"><span>題名</span><input type="text" id="m-t"></label>' +
    '<label class="field"><span>著者</span><input type="text" id="m-a"></label>' +
    '<label class="field"><span>形式</span><select id="m-k"><option value="paper">紙</option><option value="kindle">Kindle</option></select></label>' +
    '<label class="field"><span>進みの単位</span><select id="m-u"><option value="page">ページ</option><option value="percent">％</option></select></label>' +
    '<label class="field"><span>全体（ページ数。％なら 100 のまま）</span><input type="number" id="m-n" value="300" min="1"></label>' +
    '<div class="actions"><button class="btn" id="m-c">やめる</button><button class="btn primary" id="m-s">棚に置く</button></div>',
    (el) => {
      $('#m-c', el).onclick = closeSheet;
      $('#m-u', el).onchange = () => { $('#m-n', el).value = $('#m-u', el).value === 'percent' ? 100 : 300; };
      $('#m-s', el).onclick = async () => {
        const t = $('#m-t', el).value.trim();
        if (!t) { toast('題名を入れてください'); return; }
        const unit = $('#m-u', el).value;
        await addBook({
          title: t, author: $('#m-a', el).value.trim(), kind: $('#m-k', el).value,
          manual: { unit, total: Math.max(1, +$('#m-n', el).value || 1), cur: 0 },
        }, null, 'reading');
        closeSheet(); render(); toast('棚に置きました');
      };
    });
}

function manualSheet(b) {
  const unit = b.manual.unit === 'percent' ? '％' : 'ページ';
  sheet('<h3>' + esc(b.title) + '</h3>' +
    '<label class="field"><span>いま何' + unit + '目か（全 ' + b.manual.total + '）</span>' +
    '<input type="number" id="p-n" value="' + (b.manual.cur || 0) + '" min="0" max="' + b.manual.total + '"></label>' +
    '<div class="actions"><button class="btn" id="p-c">やめる</button><button class="btn primary" id="p-s">書き込む</button></div>',
    (el) => {
      $('#p-c', el).onclick = closeSheet;
      $('#p-s', el).onclick = async () => {
        b.manual.cur = Math.max(0, Math.min(b.manual.total, +$('#p-n', el).value || 0));
        if (b.manual.cur >= b.manual.total && b.status !== 'done') { b.status = 'done'; b.finished = Date.now(); }
        else if (b.manual.cur > 0 && b.status === 'stack') b.status = 'reading';
        await DB.put('books', b); await loadBooks(); closeSheet(); render(); toast('書き込みました');
      };
    });
}

async function bookSheet(id) {
  const b = S.books.find((x) => x.id === id);
  if (!b) return;
  const m = await markOf(id);
  const ns = await Notes.ofBook(id);
  const p = Math.round(progressOf(b, m) * 100);
  sheet('<h3>' + esc(b.title) + '</h3>' +
    '<p style="color:var(--sub);font-size:12.5px;margin:0 0 12px">' +
      (b.author ? esc(b.author) + ' · ' : '') + esc(KINDS[b.kind]) + ' · ' + p + '%' +
      (b.chars ? ' · ' + b.chars.toLocaleString() + '文字' : '') +
      (ns.length ? ' · 抜き書き ' + ns.length + '件' : '') + '</p>' +
    (b.manual
      ? '<button class="item" id="b-manual"><span class="mark">✎</span><span><b>進みを書き込む</b></span></button>'
      : '<button class="item" id="b-open"><span class="mark">▶</span><span><b>' + (m.pct ? '続きから読む' : '読む') + '</b></span></button>') +
    (b.kind === 'md' && !b.manual
      ? '<button class="item" id="b-todoc"><span class="mark">▤</span><span><b>文書に移す</b>' +
        '<span>横書きのまま、1枚の紙のようにスクロールして読む</span></span></button>' : '') +
    Object.entries(MOVE_LONG).filter(([k]) => k !== b.status).map(([k, v]) =>
      '<button class="item" data-st="' + k + '"><span class="mark">·</span><span><b>' + v + '</b></span></button>').join('') +
    '<button class="item" id="b-del"><span class="mark">✕</span><span><b style="color:var(--danger)">棚から消す</b>' +
      '<span>本文も抜き書きも消えます</span></span></button>',
    (el) => {
      // シート→読書画面への遷移。history はここでは戻さず、シートぶんの1階層を
      // そのまま読書画面に差し替える（pushReaderHistory 側で見ている）。
      if ($('#b-open', el)) $('#b-open', el).onclick = () => { dismissSheetDOM(); openBook(id); };
      if ($('#b-manual', el)) $('#b-manual', el).onclick = () => manualSheet(b);
      if ($('#b-todoc', el)) $('#b-todoc', el).onclick = async () => {
        const f = await DB.get('files', b.id);
        b.shelf = 'doc';
        b.snip = f && f.md != null ? MdView.snippet(f.md)
          : plain(((f && f.chapters) || []).map((c) => c.html).join(' ')).replace(/\s+/g, ' ').trim().slice(0, 90);
        await putBookSafe(b); await loadBooks(); closeSheet(); render();
        toast('「文書」に移しました');
      };
      $$('[data-st]', el).forEach((x) => {
        x.onclick = async () => {
          b.status = x.dataset.st;
          if (b.status === 'done' && !b.finished) b.finished = Date.now();
          if (b.status !== 'done') b.finished = 0;
          await DB.put('books', b); await loadBooks(); closeSheet(); render();
        };
      });
      $('#b-del', el).onclick = async () => {
        if (!(await confirmSheet('「' + b.title + '」を消しますか', '本文も、この本の抜き書きも消えます。元に戻せません。', '消す', true))) return;
        for (const n of ns) await Notes.remove(n.id);
        await removeBook(id);
        await loadBooks(); render(); toast('消しました');
      };
    });
}

// ---------------------------------------------------------------- 書き込みの見張り
// DB.put の直前に、その本がまだ棚にあるか確かめる。無ければ書かない。
// 時間の掛かる処理の間に本を消されても、消えた本を書き戻して復活させないため。
async function putBookSafe(b) {
  if (!(await DB.get('books', b.id))) return false;
  await DB.put('books', b);
  return true;
}

// ---------------------------------------------------------------- 表紙探しの後片づけ
// 表紙をネットから探す機能は外した。探して付けた画像と、そのための記録を1回だけ消す
// （容量の節約）。EPUB が元から持っていた表紙は、差し替えていたなら元に戻して残す。
// 前の版では、取り込んだだけの本も「読んでいる」に入っていた（1〜4冊のとき）。
// 開いた形跡のない本は「本棚」に戻す。「積んでいる」も同じ stack なのでそのまま。1回だけ。
async function settleStatus() {
  if (await DB.setting('statusV2')) return;
  const mk = await allMarks();
  const last = await DB.setting('lastBook');
  let n = 0;
  for (const b of S.books) {
    if (b.status !== 'reading' || b.manual || b.id === last) continue;
    const m = mk.get(b.id);
    if (started(b, m) || (m && (m.ch > 0 || m.off > 0))) continue;
    b.status = 'stack';
    await putBookSafe(b);
    n++;
  }
  await DB.setting('statusV2', true);
  if (n) await loadBooks();
}

async function dropFetchedCovers() {
  if (await DB.setting('coversCleared')) return;
  for (const b of await DB.all('books')) {
    if (!('coverUrl' in b || 'coverBy' in b || 'coverAuto' in b || 'coverOrig' in b || 'teihon' in b)) continue;
    if (b.coverOrig) b.cover = b.coverOrig;
    else if (b.coverBy) b.cover = null;
    for (const k of ['coverUrl', 'coverBy', 'coverAuto', 'coverOrig', 'teihon']) delete b[k];
    await putBookSafe(b);
  }
  try { localStorage.removeItem('pocha.coverDay'); localStorage.removeItem('pocha.coverWait'); } catch {}
  await DB.del('settings', 'coverAuto').catch(() => {});
  await DB.setting('coversCleared', true);
}

// ---------------------------------------------------------------- 段落の修復（前の版の本）
// 前の版はテキストの改行を消して、本1冊を1つの段落につないでいた。起動時に1回だけ、
// 取り込み済みの本の段落を切り直す。文字は1字も変えないので、しおり・抜き書きはそのまま。
async function repairParagraphs() {
  const todo = S.books.filter((b) => !b.paraFix && (b.kind === 'aozora' || b.kind === 'txt'));
  let n = 0;
  for (const b of todo) {
    try {
      const f = await DB.get('files', b.id);
      if (!(await DB.get('books', b.id))) continue;      // 途中で消された本は触らない
      if (f && f.chapters) {
        let changed = false;
        const chapters = f.chapters.map((c) => {
          const html = resplitParagraphs(c.html || '');
          if (html !== c.html) changed = true;
          return { ...c, html };
        });
        if (changed) { await DB.put('files', { ...f, chapters }); n++; }
      }
      b.paraFix = 1;
      await putBookSafe(b);
    } catch (e) { console.warn('段落の修復', b.title, e); }
    await new Promise((r) => setTimeout(r, 0));          // 画面を止めない
  }
  if (n) toast('本の改行を直しました（' + n + '冊）');
}

// ================================================================ 青空文庫
function aozoraSheet(preset) {
  sheet('<h3>青空文庫</h3><div id="az"></div>', async (el) => {
    const box = $('#az', el);
    const info = await Aozora.indexInfo();

    if (!info) {
      box.innerHTML = '<p style="color:var(--sub);font-size:13px;line-height:1.85;margin:0 0 12px">' +
        '<b style="color:var(--tx)">先に目録（作品の一覧）だけを入れます。</b>本文は入りません。<br>' +
        '入れたあとは通信なしで検索でき、読みたい作品だけをその都度落とします。</p>' +
        '<div class="actions"><button class="btn primary" id="az-get">目録を入れる</button></div>' +
        '<div id="az-msg" style="font-size:12.5px;color:var(--sub);margin-top:10px;white-space:pre-wrap"></div>';
      $('#az-get', box).onclick = async () => {
        const msg = $('#az-msg', box);
        $('#az-get', box).disabled = true;
        try {
          const n = await Aozora.buildIndex((t) => { msg.textContent = t; });
          toast(n.toLocaleString() + '作品の目録を入れました');
          aozoraSheet();
        } catch (e) {
          msg.innerHTML = e.notBuilt
            ? '<b style="color:var(--danger)">目録がまだ作られていません。</b>\n' +
              'GitHub の Actions で「aozora-index」を一度動かすと作られます。'
            : '<b style="color:var(--danger)">読み込めませんでした。</b>\n' + esc(e.message);
          $('#az-get', box).disabled = false;
        }
      };
      return;
    }

    box.innerHTML =
      '<label class="field"><span>作者名・作品名で探す（目録 ' + info.n.toLocaleString() + '作品）</span>' +
      '<input type="text" id="az-q" placeholder="例: 有島武郎／銀河" autocomplete="off"></label>' +
      '<div id="az-hit"></div>' +
      '<div class="actions" style="margin-top:14px"><button class="btn sm ghost" id="az-re">目録を入れ直す</button></div>';

    const q = $('#az-q', box), hit = $('#az-hit', box);
    let t = null;
    q.oninput = () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        const v = q.value.trim();
        if (!v) { hit.innerHTML = ''; return; }
        const [authors, works] = await Promise.all([Aozora.searchAuthors(v), Aozora.search(v)]);
        if ((!authors || !authors.length) && (!works || !works.length)) {
          hit.innerHTML = '<div class="empty">見つかりません</div>';
          return;
        }
        const shown = works.slice(0, 80);
        hit.innerHTML =
          (authors.length
            ? '<div class="h">作家 ' + authors.length + '人</div>' +
              authors.slice(0, 12).map((a, i) =>
                '<button class="item" data-a="' + i + '"><span class="mark">▸</span><span>' +
                '<b>' + esc(a.author) + '</b><span>' + a.n + '件　まとめて落とせます</span></span></button>').join('')
            : '') +
          (works.length
            ? '<div class="h">作品 ' + works.length + '件' +
              (works.length > shown.length ? '（先頭 ' + shown.length + '件）' : '') + '</div>' +
              shown.map((r, i) =>
                '<button class="item" data-w="' + i + '"><span class="mark">·</span><span>' +
                '<b>' + esc(r.title) + '</b><span>' + esc(r.author) + '</span></span></button>').join('')
            : '');
        $$('[data-a]', hit).forEach((b2) => { b2.onclick = () => aozoraAuthor(authors[+b2.dataset.a].author); });
        $$('[data-w]', hit).forEach((b2) => { b2.onclick = () => aozoraGet(shown[+b2.dataset.w]); });
      }, 200);
    };
    if (preset) { q.value = preset; q.dispatchEvent(new Event('input')); }
    q.focus();
    $('#az-re', box).onclick = async () => { await Aozora.dropIndex(); aozoraSheet(); };
  });
}

// 作家ごとの一覧。ここから全作品をまとめて落とせる。
async function aozoraAuthor(author) {
  const rows = await Aozora.byAuthor(author);
  sheet('<h3>' + esc(author) + '</h3>' +
    '<div style="color:var(--sub);font-size:12.5px;margin-bottom:10px">' + rows.length + '件</div>' +
    '<div class="actions" style="margin:0 0 10px">' +
    '<button class="btn sm primary" id="aa-all">' + rows.length + '件まとめて落とす</button></div>' +
    '<div id="aa-list">' + rows.map((r, i) =>
      '<button class="item" data-i="' + i + '"><span class="mark">·</span><span><b>' + esc(r.title) + '</b>' +
      (r.txt ? '' : '<span>テキスト版なし</span>') + '</span></button>').join('') + '</div>',
    (el) => {
      $$('.item[data-i]', el).forEach((b) => { b.onclick = () => aozoraGet(rows[+b.dataset.i]); });
      $('#aa-all', el).onclick = () => aozoraBulk(rows);
    });
}

// まとめて落とす。
// 青空文庫のサーバーはアプリから直接読めない（CORS）ので、ブラウザに落としてもらう。
// 窓を開くと途中で止められるため、隠しフレームで1件ずつ流す。
async function aozoraBulk(rows) {
  const list = rows.filter((r) => r.txt || r.html);
  if (!list.length) { toast('落とせる版がありません'); return; }

  const ok = await confirmSheet(
    list.length + '件を本棚に入れますか',
    '落として<b>ドライブの本棚</b>に置き、そのまま本棚に入れます。',
    list.length + '件を入れる');
  if (!ok) return;
  if (!(await driveReady(true))) return;

  sheet('<h3>入れています</h3>' +
    '<div id="bk-msg" style="font-size:13px;color:var(--sub);line-height:1.8;min-height:52px"></div>' +
    '<div class="prog" style="margin:10px 0"><i id="bk-bar" style="width:0%"></i></div>');
  const res = await aozoraInstall(list, (i, r) => {
    const m = $('#bk-msg'), b = $('#bk-bar');
    if (m) m.textContent = (i + 1) + ' / ' + list.length + '　' + r.title;
    if (b) b.style.width = Math.round((i + 1) / list.length * 100) + '%';
  });
  render();
  if (!res.fail.length) {
    closeSheet();
    toast(res.n + '冊を本棚に入れました' + (res.put ? '（ドライブの本棚にも置きました）' : ''));
    return;
  }
  toast(res.n + '冊を入れました。' + res.fail.length + '件は取れなかったので、ブラウザで落とします');
  await aozoraFallback(res.fail);
}

// 写しから取れなかったものだけ、前のやり方（ブラウザに落としてもらい、ファイルを選んで入れる）で落とす
async function aozoraFallback(list) {

  // 確認の画面が閉じたあとで、進み具合を出す先を作り直す
  sheet('<h3>落としています</h3>' +
    '<div id="bk-msg" style="font-size:13px;color:var(--sub);line-height:1.8;min-height:52px"></div>' +
    '<div class="prog" style="margin:10px 0"><i id="bk-bar" style="width:0%"></i></div>' +
    '<div class="actions" id="bk-act"></div>');
  const msg = $('#bk-msg'), bar = $('#bk-bar');

  const frames = [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (msg) msg.textContent = (i + 1) + ' / ' + list.length + '　' + r.title;
    if (bar) bar.style.width = Math.round((i + 1) / list.length * 100) + '%';
    const f = document.createElement('iframe');
    f.style.display = 'none';
    f.src = r.txt || r.html;
    document.body.appendChild(f);
    frames.push(f);
    // 役目が済んだ枠は個別に片づける。全部抱えたままにしない。
    setTimeout(() => { f.remove(); }, 8000);
    await new Promise((res) => setTimeout(res, 300));
  }

  if (msg) {
    msg.innerHTML = '<b style="color:var(--tx)">' + list.length + '件を落としました。</b><br>' +
      '「ファイルを選ぶ」で、落ちてきたファイルをまとめて選んでください。';
  }
  const act = $('#bk-act');
  if (act) {
    act.innerHTML = '<button class="btn" id="bk-c">閉じる</button>' +
      '<button class="btn primary" id="bk-pick">ファイルを選ぶ</button>';
    $('#bk-c', act).onclick = closeSheet;
    $('#bk-pick', act).onclick = () => { closeSheet(); $('#pick').click(); };
  }
  toast(list.length + '件を落としました');
}

// 1作品ぶんを落とす。
function aozoraGet(row) {
  const url = row.txt || row.html;
  sheet('<h3>' + esc(row.title) + '</h3>' +
    '<p style="color:var(--sub);font-size:12.5px;margin:0 0 12px">' + esc(row.author) + '</p>' +
    '<p style="color:var(--sub);font-size:13px;line-height:1.85;margin:0 0 12px">' +
    '落として<b style="color:var(--tx)">ドライブの本棚</b>に置き、そのまま本棚に入れます。</p>' +
    '<div class="actions"><button class="btn" id="g-c">閉じる</button>' +
    '<button class="btn primary" id="g-in">本棚に入れる</button></div>' +
    '<div class="actions" style="margin-top:8px"><button class="btn sm ghost" id="g-dl">ブラウザで落とす（うまく入らないとき）</button></div>',
    (el) => {
      $('#g-c', el).onclick = closeSheet;
      $('#g-in', el).onclick = async () => {
        // 落とした本は必ずドライブの本棚に置く。つながらなければ止める（設定の画面か理由が出る）
        if (!(await driveReady(true))) return;
        toast('落としています…');
        const r = await aozoraInstall([row]);
        if (r.n) { closeSheet(); render(); toast(r.put ? 'ドライブの本棚に置いて、本棚に入れました' : '本棚に入れました（ドライブには置けませんでした）'); }
        else toast('落とせませんでした。「ブラウザで落とす」を使ってください');
      };
      $('#g-dl', el).onclick = () => {
        if (!url) { toast('ダウンロード先が目録にありません'); return; }
        window.open(url, '_blank', 'noopener');
      };
    });
}

// ================================================================ ドライブの本棚
// 青空文庫の本は Google ドライブの「本棚フォルダ」に置き、そこから入れる（どの端末でも同じ本が並ぶ）。
// ここから入れたものと、青空文庫・EPUB は「本棚」。それ以外の Markdown・テキストは「文書」。
const LIB_DEFAULT = '13QVgjpOVZqn-0zFWo9hEZwZ_mBc7Ctuf';
const libFolder = async () => (await DB.setting('libFolder')) || LIB_DEFAULT;

// ミュージック（同じサイトのアプリ）で Google ドライブの設定を済ませていれば、そのクライアント ID を借りる。
// 同じサイトなので許可した生成元も同じで、そのまま使える。ミュージックの保存場所が無い端末では何もしない
// （無いのに開くと空の保存場所ができて、ミュージックが壊れるため、先に有無を確かめる）。
async function borrowDriveId() {
  try {
    const dbs = indexedDB.databases ? await indexedDB.databases() : [];
    if (!dbs.some((d) => d.name === 'kbmusic')) return '';
    const db = await new Promise((ok, ng) => {
      const r = indexedDB.open('kbmusic');
      r.onupgradeneeded = () => r.transaction.abort();
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ng(r.error);
    });
    if (!db.objectStoreNames.contains('settings')) { db.close(); return ''; }
    const v = await new Promise((ok) => {
      const g = db.transaction('settings').objectStore('settings').get('driveClientId');
      g.onsuccess = () => ok(g.result); g.onerror = () => ok('');
    });
    db.close();
    return typeof v === 'string' ? v.trim() : '';
  } catch { return ''; }
}
async function driveClientId() {
  let cid = await DB.setting(CID_KEY.drive);
  if (!cid) { cid = await borrowDriveId(); if (cid) await DB.setting(CID_KEY.drive, cid); }
  return cid || '';
}

// ドライブにつなぐ。interactive のときだけ認証の画面を出す（押した操作の中で呼ぶこと）
async function driveReady(interactive) {
  if (Drive.hasToken()) return true;
  if (!interactive) return false;
  const cid = await driveClientId();
  if (!cid) { toast('先に Google ドライブの設定をしてください'); cloudSheet(Drive); return false; }
  try { await Drive.connect(cid); syncSoon(); return true; }
  catch (e) { toast('ドライブにつなげませんでした: ' + e.message); return false; }
}

// ドライブの本棚を開く。pomenote と同じく「開いて、押した本をそのまま読む」形にする。
// 押した本は本棚に入り（入れ直しなら中身だけ新しくなる）、そのまま開く。
async function libSheet() {
  return cloudSheet(Drive, { lib: true });
}

// ---- アプリに入っている本（books/） ---------------------------------------------
// 青空文庫の本（著作権の切れたもの）はアプリと一緒に置いてあり、初めて開いたときに端末へ全部入れる。
// そのあとはネットが無くても全部読める。名前はドライブの本棚と同じ「作品名（著者）.zip」なので、
// ドライブと揃えても二重にならず、読んだ位置はほかの端末とも揃う。
// 自分で消した本は、次に開いたときに入れ直さない（消した名前を覚えておく）。
async function forgetSource(b) {
  if (!b || !b.source) return;
  const gone = (await DB.setting('gone')) || [];
  if (!gone.includes(b.source)) { gone.push(b.source); await DB.setting('gone', gone.slice(-2000)); }
}
async function removeBook(id) {
  await forgetSource(S.all.find((x) => x.id === id));
  await DB.del('files', id); await DB.del('marks', id); await DB.del('books', id);
}

async function installBuiltins() {
  if (S.installing) return;
  let idx;
  try { idx = await (await fetch('books/index.json', { cache: 'no-cache' })).json(); } catch { return; }
  const gone = new Set((await DB.setting('gone')) || []);
  // 作品名と著者は一覧の方を使う（本文の頭から読むと、巻の名前や訳者を著者と取り違えることがある）
  const label = async (b, x) => {
    const kind = x.ndl ? 'ndl' : b.kind;
    if (b.kind === kind && b.title === x.title && b.author === x.author && b.kana === x.kana && b.akana === x.akana) return false;
    Object.assign(b, { kind, title: x.title, author: x.author, kana: x.kana, akana: x.akana });
    return putBookSafe(b);
  };
  // 入れるもの：まだ無い本・名前だけの本・版を差し替えた本（rev）。ドライブから落とした本（src.s がある）は触らない
  const todo = [];
  let fixed = 0;
  for (const x of idx.books || []) {
    if (gone.has(x.file)) continue;
    const b = sameSource(x.file);
    if (!b || b.stub) { todo.push(x); continue; }
    if (!b.src || !(b.src.lib || b.src.p === 'builtin') || b.src.s) continue;
    if ((b.src.rev || 0) < (x.rev || 0)) todo.push(x);
    else if (await label(b, x)) fixed++;
  }
  if (!todo.length) { if (fixed) { await loadBooks(); if (!R.open && !D.open && !P.open) render(); } return; }
  S.installing = true;
  let n = 0;
  const first = todo.length > 10;
  try {
    for (const x of todo) {
      if (first && n % 10 === 0) toast('アプリに入っている本を棚に並べています… ' + (n + 1) + ' / ' + todo.length);
      try {
        const r = await fetch('books/' + encodeURIComponent(x.file));
        if (!r.ok) continue;
        const blob = await r.blob();
        const old = sameSource(x.file);
        if (old && R.open && R.book && R.book.id === old.id) continue;   // 読んでいる最中の本は次の起動で
        const rec = await importBlob(x.file, blob, x.file,
          Object.assign({ p: 'builtin', lib: x.doc ? 0 : 1 }, old && old.src, { rev: x.rev || 0 }));
        const b = S.all.find((y) => y.id === rec.id);
        if (b) await label(b, x);
        n++;
      } catch (e) { console.warn('入れられません', x.file, e); }
    }
  } finally { S.installing = false; }
  await loadBooks();
  if (!R.open && !D.open && !P.open) render();
  if (n) toast('アプリに入っている本 ' + n + '冊を棚に入れました。ネットが無くても読めます');
}

// ドライブにしか無い本（PDF など）は、つながっているあいだに全部落としておく（そのあとはオフラインで読める）
async function prefetchStubs() {
  if (S.prefetching || !Drive.hasToken()) return;
  const stubs = S.all.filter((b) => b.stub && b.src && b.src.p === 'drive');
  if (!stubs.length) return;
  S.prefetching = true;
  let n = 0;
  try {
    for (const b of stubs) {
      if (!Drive.hasToken()) break;
      try {
        await importBlob(b.source, await Drive.download({ id: b.src.id }), b.source, Object.assign({}, b.src));
        n++;
      } catch (e) { console.warn('落とせません', b.source, e); }
    }
  } finally { S.prefetching = false; }
  if (n) { await loadBooks(); if (!R.open && !D.open && !P.open) render(); toast('ドライブの本 ' + n + '件をこの端末に入れました（オフラインで読めます）'); }
}

// ---- どの端末でも同じ本棚（ドライブの本棚フォルダを棚そのものにする） ----------------
// フォルダにある本は、どの端末の棚にも並ぶ（中身はまだ落とさない。初めて開いたときに落とす）。
// 読んだ位置・状態・印・ページ設定・抜き書きは、同じフォルダの「ぽちゃ文庫-記録.json」で持ち合い、
// 新しく読んだ方（更新時刻が後の方）を残す。Google は操作なしにつなげないので、つながっている間に揃える。
const SYNC_NAME = 'ぽちゃ文庫-記録.json';
const kindOfName = (n) => (/\.pdf$/i.test(n) ? 'pdf' : /\.zip$/i.test(n) ? 'aozora' : /\.epub$/i.test(n) ? 'epub' : /\.(md|markdown)$/i.test(n) ? 'md' : 'txt');

async function syncLibrary({ quiet = true } = {}) {
  if (!Drive.hasToken() || S.syncing) return false;
  S.syncing = true;
  try {
    const folder = await libFolder();
    const files = await Drive.list(folder);
    const recF = files.find((f) => f.name === SYNC_NAME);
    let remote = { v: 1, books: {}, notes: [] };
    if (recF) { try { remote = Object.assign(remote, JSON.parse(await (await Drive.download(recF)).text())); } catch {} }
    const mk = await allMarks();
    const byId = new Map(S.all.filter((b) => b.src && b.src.lib && b.src.id).map((b) => [b.src.id, b]));
    let added = 0, changed = 0;

    // フォルダにあって、この端末に無い本は、棚に名前だけ置く
    for (const f of files) {
      if (f.isFolder || f.name === SYNC_NAME || !BOOK_EXT.test(f.name) || byId.has(f.id)) continue;
      const same = S.all.find((b) => b.source === f.name);
      if (same) {   // 前に同じファイルを別の道で入れていた → このファイルとして扱う
        same.src = Object.assign({}, same.src, { p: 'drive', lib: 1, id: f.id, m: (same.src && same.src.m) || f.mtime });
        await putBookSafe(same); byId.set(f.id, same); continue;
      }
      const info = (remote.books || {})[f.id] || {};
      const kind = info.kind || kindOfName(f.name);
      // 記録に無ければファイル名から。青空文庫から落とした本は「作品名（著者）.zip」
      const base = f.name.replace(/\.[^.]+$/, ''), pa = /^(.+?)（([^（）]+)）$/.exec(base);
      const stub = {
        id: DB.uid('b'), title: info.title || (pa ? pa[1] : base), author: info.author || (pa ? pa[2] : ''),
        kind, source: f.name, status: 'stack', added: Date.now(), finished: 0,
        chars: info.chars || 0, chapChars: [], vertical: kind === 'aozora', mood: kind === 'aozora' ? 'wa_v' : 'memo',
        cover: null, manual: null, stub: true, src: { p: 'drive', lib: 1, id: f.id, m: '' },
      };
      await DB.put('books', stub); byId.set(f.id, stub); added++;
    }

    // 読んだ位置・状態・設定：新しく読んだ方を残す
    for (const [id, r] of Object.entries(remote.books || {})) {
      const b = byId.get(id);
      if (!b || !r.mark) continue;
      const lm = mk.get(b.id);
      if ((r.mark.updated || 0) <= ((lm && lm.updated) || 0)) continue;
      await DB.put('marks', Object.assign({}, r.mark, { id: b.id }));
      if (r.status) { b.status = r.status; b.finished = r.finished || 0; }
      if (r.layout) b.layout = r.layout;
      await putBookSafe(b); changed++;
    }
    // 抜き書き：無いものを足す
    const haveN = new Set((await Notes.list()).map((n) => n.id));
    for (const n of remote.notes || []) {
      const b = byId.get(n.driveId);
      if (haveN.has(n.id) || !b) continue;
      const row = Object.assign({}, n, { bookId: b.id, bookTitle: n.bookTitle || b.title });
      delete row.driveId;
      await DB.put('notes', row); changed++;
    }

    // この端末の分を書き戻す（相手の分で、こちらに無い本・抜き書きもそのまま残す）
    await loadBooks();
    const mk2 = await allMarks();
    const out = { v: 1, at: Date.now(), books: {}, notes: [] };
    const toDrive = new Map();
    for (const b of S.all) {
      if (!b.src || !b.src.lib || !b.src.id) continue;
      toDrive.set(b.id, b.src.id);
      const m = mk2.get(b.id), old = (remote.books || {})[b.src.id] || {};
      out.books[b.src.id] = {
        title: b.title, author: b.author, kind: b.kind, chars: b.chars || old.chars || 0,
        status: b.status, finished: b.finished || 0, layout: b.layout || old.layout || null,
        mark: m ? { ch: m.ch || 0, off: m.off || 0, pct: m.pct || 0, y: m.y, pg: m.pg, hl: m.hl, lastLine: m.lastLine || '', updated: m.updated || 0 } : (old.mark || null),
      };
    }
    for (const [id, r] of Object.entries(remote.books || {})) if (!out.books[id]) out.books[id] = r;
    for (const n of await Notes.list()) { const did = toDrive.get(n.bookId); if (did) out.notes.push(Object.assign({}, n, { driveId: did })); }
    const outIds = new Set(out.notes.map((n) => n.id));
    for (const n of remote.notes || []) if (!outIds.has(n.id)) out.notes.push(n);
    await Drive.upload(folder, SYNC_NAME, new Blob([JSON.stringify(out)], { type: 'application/json' }));
    await DB.setting('syncAt', Date.now());
    if (added || changed) { await loadBooks(); if (!R.open && !D.open) render(); }
    setTimeout(() => prefetchStubs(), 500);
    if (!quiet || added || changed) toast('ほかの端末と揃えました' + (added ? '（本 ' + added + '冊が増えました）' : ''));
    return true;
  } catch (e) {
    console.warn('揃えられません', e);
    if (!quiet) toast('ドライブと揃えられませんでした: ' + e.message);
    return false;
  } finally { S.syncing = false; }
}

let syncT = null;
function syncSoon() { clearTimeout(syncT); syncT = setTimeout(() => syncLibrary(), 1500); }

// 揃えた時刻の言い方（「3時間前」）
function agoLabel(t) {
  if (!t) return 'まだ一度も';
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'さっき' : m < 60 ? m + '分前' : m < 1440 ? Math.round(m / 60) + '時間前' : Math.round(m / 1440) + '日前';
}

// 棚・ホームの上に出す「揃える」の一行。つながっていて最近揃えていれば出さない（そのときは裏で揃える）
async function syncChip() {
  const at = (await DB.setting('syncAt')) || 0;
  if (Drive.hasToken()) { if (Date.now() - at > 5 * 60000) syncSoon(); return ''; }
  if (!(await driveClientId())) return '';
  if (Date.now() - at < 30 * 60000) return '';
  return '<button class="syncchip" id="sync-go">☁ ほかの端末と揃える<span>前回 ' + agoLabel(at) + '</span></button>';
}
function bindSyncChip(el) {
  const b = $('#sync-go', el);
  if (b) b.onclick = async () => { if (await driveReady(true)) await syncLibrary({ quiet: false }); render(); };
}

// 名前だけの本（まだ落としていない）を開くとき：ドライブから落として中身を入れる
async function fetchStub(b) {
  if (!(await driveReady(true))) return null;
  toast('ドライブから落としています…');
  try {
    const st = await Drive.stat(b.src.id);
    if (!st) { toast('ドライブの本棚にもうありません'); return null; }
    await importBlob(b.source, await Drive.download({ id: b.src.id }), b.source,
      Object.assign({}, b.src, { m: st.mtime, s: st.size }));
    return S.all.find((x) => x.id === b.id) || null;
  } catch (e) { toast('落とせませんでした: ' + e.message); return null; }
}

// 青空文庫の本を落とす。青空文庫のサーバーはアプリから直接読めない（CORS）ので、
// GitHub にある公式の写し（aozorabunko/aozorabunko）から取る。取れたらドライブの本棚に置いてから入れる。
const mirrorOf = (url) => String(url || '').replace(/^https?:\/\/www\.aozora\.gr\.jp\//, 'https://raw.githubusercontent.com/aozorabunko/aozorabunko/master/');
async function aozoraFetch(row) {
  if (!row.txt) return null;
  try {
    const r = await fetch(mirrorOf(row.txt));
    if (!r.ok) return null;
    const blob = await r.blob();
    return blob.size > 200 ? { blob, name: row.txt.split('/').pop() } : null;
  } catch { return null; }
}

async function aozoraInstall(rows, onStep) {
  const lib = Drive.hasToken() ? await libFolder() : null;
  let n = 0, put = 0;
  const fail = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (onStep) onStep(i, row);
    const got = await aozoraFetch(row);
    if (!got) { fail.push(row); continue; }
    // ドライブでは「作品名（著者）.zip」にする。どの端末でも名前で何の本かわかるように
    const name = (row.title + (row.author ? '（' + row.author + '）' : '')).replace(/[\\/:*?"<>|]/g, '_') + '.zip';
    let ref = { lib: 1 };
    if (lib) {
      try { const f = await Drive.upload(lib, name, got.blob); ref = { p: 'drive', lib: 1, id: f.id, m: f.mtime, s: f.size }; put++; }
      catch (e) { console.warn('ドライブに置けません', e); }
    }
    try { await importBlob(name, got.blob, name, ref); n++; } catch (e) { console.warn(e); fail.push(row); }
  }
  fillKana();
  if (put) syncSoon();
  return { n, put, fail };
}

// 作品名の読み（五十音で並べるため）。青空文庫の目録があれば、題名と著者が一致する本に付ける。
async function fillKana() {
  let rows = null;
  try { rows = await Aozora.index(); } catch {}
  if (!rows || !rows.length) return;
  const m = new Map(rows.map((r) => [r[1] + '\t' + r[3], r]));
  let n = 0;
  for (const b of S.books) {
    const r = (!b.kana || !b.akana) && m.get(b.title + '\t' + (b.author || ''));
    if (!r) continue;
    const k = b.kana || r[2] || '', ak = b.akana || r[9] || '';   // r[9] は著者の読み（目録の新しい版から）
    if (k === (b.kana || '') && ak === (b.akana || '')) continue;
    b.kana = k; b.akana = ak; await putBookSafe(b); n++;
  }
  if (n) await loadBooks();
}

// ================================================================ フォルダを開く
const folderSource = (path) => 'folder:' + path;

async function folderSheet() {
  // この API が無い端末（iOS など）は、一回きりのフォルダ選択に落とす
  if (!Folder.supported()) {
    sheet('<h3>フォルダを開く</h3>' +
      '<p style="color:var(--sub);font-size:13px;line-height:1.85;margin:0 0 12px">' +
      'この端末のブラウザは<b style="color:var(--tx)">フォルダを覚えておけません</b>' +
      '（対応しているのは主に PC の Chrome / Edge と Android の Chrome です）。<br>' +
      '一回きりの選択になるので、取り込むたびにフォルダを選び直してください。</p>' +
      '<div class="actions"><button class="btn" id="f-c">やめる</button>' +
      '<button class="btn primary" id="f-once">フォルダを選ぶ</button></div>',
      (el) => {
        $('#f-c', el).onclick = closeSheet;
        $('#f-once', el).onclick = () => { closeSheet(); $('#pickdir').click(); };
      });
    return;
  }

  const name = await Folder.savedName();
  let handle = await Folder.saved();
  const needPerm = !handle && !!name && (await Folder.needsPermission());

  if (!handle) {
    sheet('<h3>フォルダを開く</h3>' +
      '<p style="color:var(--sub);font-size:13px;line-height:1.85;margin:0 0 12px">' +
      (needPerm
        ? '前に選んだフォルダ（<b style="color:var(--tx)">' + esc(name) + '</b>）への許可が切れています。<br>もう一度許可してください。'
        : '本の入っているフォルダを選んでください。<br>' +
          '<b style="color:var(--tx)">OneDrive の同期フォルダ</b>でも構いません。' +
          'クラウドにつなぐ必要はなく、同期されたファイルをそのまま読みます。<br>' +
          '一度選ぶと覚えるので、次からは選び直さずに中身を確かめられます。<br>' +
          '<span style="font-size:12px">次の名前のフォルダは見に行きません（ポメラと同じ扱い）：' +
          esc(Folder.DEFAULT_EXCLUDE.join('・')) + '、先頭が「.」のもの</span>') +
      '</p>' +
      '<div class="actions"><button class="btn" id="f-c">やめる</button>' +
      '<button class="btn primary" id="f-pick">' + (needPerm ? '許可する' : 'フォルダを選ぶ') + '</button></div>',
      (el) => {
        $('#f-c', el).onclick = closeSheet;
        $('#f-pick', el).onclick = async () => {
          try {
            handle = needPerm ? await Folder.saved({ ask: true }) : await Folder.pickFolder();
            if (!handle) { toast('許可されませんでした'); return; }
            folderList(handle);
          } catch (e) {
            if (e && e.name === 'AbortError') return;   // 選択をやめただけ
            toast('開けませんでした: ' + e.message);
          }
        };
      });
    return;
  }
  folderList(handle);
}

async function folderList(handle) {
  sheet('<h3>' + esc(handle.name) + '</h3><div id="f-body" style="color:var(--sub);font-size:13px">見ています…</div>');
  const el = sheetEl;
  let found;
  try { found = await Folder.scan(handle, (n) => { const b = $('#f-body', el); if (b) b.textContent = n + '件みつかりました…'; }); }
  catch (e) { const b = $('#f-body', el); if (b) b.innerHTML = '<b style="color:var(--danger)">読めませんでした。</b><br>' + esc(e.message); return; }

  const have = new Set(S.all.map((b) => b.source));
  const seen = await Folder.meta();
  const isNew = (f) => !have.has(folderSource(f.path));
  // 取り込み済みでも、PC 側で書き換えられていれば入れ直せるようにする
  const isChanged = (f) => {
    if (isNew(f)) return false;
    const m = seen[f.path];
    return !!m && (m.m !== f.mtime || m.s !== f.size);
  };
  const fresh = found.filter(isNew);
  const changed = found.filter(isChanged);
  const body = $('#f-body', el);
  if (!body) return;

  body.innerHTML =
    '<div style="margin-bottom:10px">本 ' + found.length + '件。' +
      (fresh.length ? '<b style="color:var(--tx)">うち ' + fresh.length + '件が棚にありません。</b>' : 'すべて取り込み済みです。') +
      (changed.length ? '<br><b style="color:var(--tx)">' + changed.length + '件は、あとで書き換えられています。</b>' : '') + '</div>' +
    (fresh.length ? '<div class="actions" style="margin:0 0 8px"><button class="btn sm primary" id="f-all">' +
      '棚にない ' + fresh.length + '件を取り込む</button></div>' : '') +
    (changed.length ? '<div class="actions" style="margin:0 0 8px"><button class="btn sm" id="f-upd">' +
      '書き換えられた ' + changed.length + '件を入れ直す</button></div>' : '') +
    (found.length
      ? found.slice(0, 300).map((f, i) => {
          const got = !isNew(f), chg = isChanged(f);
          const note = chg ? '　書き換えられています' : (got ? '　取り込み済み' : '');
          return '<button class="item" data-i="' + i + '"' + (got && !chg ? ' disabled style="opacity:.4"' : '') + '>' +
            '<span class="mark">' + (chg ? '↻' : got ? '✓' : '·') + '</span><span><b>' + esc(f.name) + '</b>' +
            '<span>' + esc(f.path) + note + '</span></span></button>';
        }).join('')
      : '<div class="empty">本の形式のファイルがありません<br>（EPUB・Markdown・テキスト）</div>') +
    (found.length > 300 ? '<div style="font-size:12px;margin-top:8px">※ 先頭300件だけ出しています</div>' : '') +
    '<div class="actions" style="margin-top:14px">' +
      '<button class="btn sm ghost" id="f-change">フォルダを変える</button>' +
      '<button class="btn sm ghost" id="f-forget">覚えるのをやめる</button></div>' +
    '<div id="f-msg" style="font-size:12px;color:var(--sub);margin-top:10px"></div>';

  const msg = $('#f-msg', el);
  $$('.item[data-i]', body).forEach((b) => {
    b.onclick = () => folderGet([found[+b.dataset.i]], msg, handle);
  });
  if ($('#f-all', body)) $('#f-all', body).onclick = () => folderGet(fresh, msg, handle);
  if ($('#f-upd', body)) $('#f-upd', body).onclick = () => folderGet(changed, msg, handle, true);
  $('#f-change', body).onclick = async () => {
    try { const h = await Folder.pickFolder(); folderList(h); }
    catch (e) { if (e && e.name !== 'AbortError') toast('開けませんでした: ' + e.message); }
  };
  $('#f-forget', body).onclick = async () => {
    await Folder.forget(); closeSheet(); toast('忘れました');
  };
}

async function folderGet(items, msg, handle) {
  let n = 0, nd = 0, nu = 0, err = 0, first = '';
  const done = [];
  for (const f of items) {
    if (msg) msg.textContent = '取り込んでいます… ' + (n + err + 1) + ' / ' + items.length + '：' + f.name;
    try {
      const file = await Folder.read(f);
      const src = folderSource(f.path);
      // 入れ直しは同じ本の中身を入れ替える（読んだ位置・印・抜き書きは残る）
      const r = await importBlob(f.name, file, src, { p: 'folder', path: f.path, m: f.mtime, s: f.size });
      done.push(f); n++; if (r && isDoc(r)) nd++; if (r && r._upd) nu++;
    } catch (e) {
      console.warn(f.path, e); err++;
      if (!first) first = (e && e.message) || String(e);
    }
  }
  if (done.length) await Folder.remember(done);
  if (msg) msg.textContent = n
    ? putLabel(n, nd, nu) + (err ? '（' + err + '件は読めませんでした：' + first.slice(0, 40) + '）' : '')
    : '取り込めませんでした：' + first.slice(0, 60);
  toast(n ? putLabel(n, nd, nu) : '取り込めませんでした');
  render();
  if (handle) folderList(handle);
}

// ================================================================ クラウド（Google ドライブ / OneDrive）
const CID_KEY = { drive: 'driveClientId', onedrive: 'onedriveClientId' };

function cloudSetupSheet(prov, current) {
  sheet('<h3>' + esc(prov.label) + 'の設定</h3>' +
    '<p style="color:var(--sub);font-size:12.5px;line-height:1.85;margin:0 0 12px">' + prov.setupText + '</p>' +
    '<label class="field"><span>クライアント ID</span><input type="text" id="cid" autocomplete="off" spellcheck="false"></label>' +
    '<div class="actions"><button class="btn" id="cid-c">やめる</button>' +
    '<button class="btn primary" id="cid-s">保存してつなぐ</button></div>',
    (el) => {
      $('#cid', el).value = current || '';
      $('#cid-c', el).onclick = closeSheet;
      $('#cid-s', el).onclick = async () => {
        const v = $('#cid', el).value.trim();
        if (!v) { toast('クライアント ID を入れてください'); return; }
        await DB.setting(CID_KEY[prov.key], v);
        cloudSheet(prov);
      };
    });
}

async function cloudSheet(prov, opt = {}) {
  const clientId = prov.key === 'drive' ? await driveClientId() : await DB.setting(CID_KEY[prov.key]);
  if (!clientId) return cloudSetupSheet(prov, '');

  sheet('<h3>' + esc(prov.label) + '</h3><div id="cl" style="color:var(--sub);font-size:13px">つないでいます…</div>');
  const box = () => $('#cl');

  try {
    if (prov.key === 'onedrive') {
      const ok = await prov.resume();
      if (!ok) {
        // 認証画面へ飛ぶ。戻ってきたら boot がこのシートを開き直す
        await DB.setting('cloudReopen', prov.key);
        await prov.connect(clientId);
        return;
      }
    } else {
      await prov.connect(clientId);
    }
  } catch (e) {
    if (!box()) return;
    box().innerHTML = '<b style="color:var(--danger)">つなげませんでした。</b><br>' + esc(e.message) +
      '<div class="actions"><button class="btn sm" id="cl-set">設定をやり直す</button></div>';
    $('#cl-set', box()).onclick = () => cloudSetupSheet(prov, clientId);
    return;
  }
  const top = [{ id: null, name: prov.label }];
  if (opt.lib) top.push({ id: await libFolder(), name: '本棚', lib: true });
  cloudBrowse(prov, top);
}

async function cloudBrowse(prov, stack) {
  const here = stack[stack.length - 1];
  const el = sheetEl;
  if (!el) return;
  const crumb = stack.map((f, i) => '<button class="chip" data-i="' + i + '">' + esc(f.name) + '</button>').join(' ');
  el.innerHTML = '<div class="grab"></div><h3>' + esc(prov.label) + '</h3>' +
    '<div style="margin-bottom:8px">' + crumb +
      (here.lib && here.id ? ' <a class="chip" target="_blank" rel="noopener" href="https://drive.google.com/drive/folders/' +
        encodeURIComponent(here.id) + '">ドライブで見る ↗</a>' : '') + '</div>' +
    '<div id="cl-list" style="color:var(--sub);font-size:13px">読み込んでいます…</div>';

  $$('.chip[data-i]', el).forEach((c) => {
    c.onclick = () => cloudBrowse(prov, stack.slice(0, +c.dataset.i + 1));
  });

  let items;
  try { items = await prov.list(here.id); }
  catch (e) { $('#cl-list', el).innerHTML = '<b style="color:var(--danger)">一覧が取れませんでした。</b><br>' + esc(e.message); return; }

  const books = items.filter((x) => !x.isFolder && BOOK_EXT.test(x.name));
  const lib = !!here.lib;
  const mine = (x) => S.all.find((b) => b.src && b.src.id === x.id);
  const list = $('#cl-list', el);
  list.innerHTML =
    (books.length ? '<div class="actions" style="margin:0 0 6px"><button class="btn sm primary" id="cl-all">' +
      'このフォルダの本を全部取り込む（' + books.length + '）</button></div>' : '') +
    (items.length
      ? items.map((x, i) => {
          const ok = x.isFolder || BOOK_EXT.test(x.name);
          const mb = x.size ? '　' + (x.size / 1048576).toFixed(1) + ' MB' : '';
          const have = !x.isFolder && mine(x);
          return '<button class="item" data-i="' + i + '"' + (ok ? '' : ' disabled style="opacity:.35"') + '>' +
            '<span class="mark">' + (x.isFolder ? '▸' : have ? '✓' : '·') + '</span><span><b>' + esc(x.name) + '</b>' +
            '<span>' + (x.isFolder ? 'フォルダ' : (ok ? (have ? '入っています（押すと開く）' : '本' + mb + '（押すと開く）') : '対応していない形式')) + '</span></span></button>';
        }).join('')
      : '<div class="empty">空です</div>') +
    '<div id="cl-msg" style="font-size:12px;color:var(--sub);margin-top:10px"></div>';

  const msg = $('#cl-msg', el);
  $$('.item[data-i]', list).forEach((b) => {
    b.onclick = async () => {
      const x = items[+b.dataset.i];
      if (x.isFolder) return cloudBrowse(prov, stack.concat([{ id: x.id, name: x.name, lib }]));
      // 押した本を開く。手元に同じ版があればそのまま、無いか古ければ落としてから
      let b0 = mine(x);
      if (!b0 || (x.mtime && b0.src.m !== x.mtime)) {
        msg.textContent = '開いています…';
        await cloudGet(prov, [x], msg, lib);
        b0 = mine(x);
      }
      if (!b0) return;
      dismissSheetDOM();
      if (isDoc(b0)) openDoc(b0.id); else openBook(b0.id);
    };
  });
  if ($('#cl-all', list)) $('#cl-all', list).onclick = () => cloudGet(prov, books, msg, lib);
}

async function cloudGet(prov, items, msg, lib = false) {
  let n = 0, nd = 0, nu = 0, err = 0;
  for (const x of items) {
    if (msg) msg.textContent = '落としています… ' + (n + err + 1) + ' / ' + items.length + '：' + x.name;
    try {
      const blob = await prov.download(x);
      const r = await importBlob(x.name, blob, prov.label + ':' + x.name,
        { p: prov.key, id: x.id, e: x.etag || '', m: x.mtime || '', s: x.size || 0, lib: lib ? 1 : 0 });
      n++; if (r && isDoc(r)) nd++; if (r && r._upd) nu++;
    } catch (e) { console.warn(e); err++; }
  }
  if (msg) msg.textContent = putLabel(n, nd, nu) + (err ? '（' + err + '件は取れませんでした）' : '');
  toast(n ? putLabel(n, nd, nu) : '取り込めませんでした');
  render();
}

// ================================================================ 読書画面
const R = {
  book: null, chapters: [], ch: 0, pager: null,
  open: false, turnAt: 0, saveT: null, selTimer: null,
  off: 0,   // 落ち着いた時点の文字位置。組み直しのときはここへ戻す
  drag: null, dragged: false,
};

function readerEls() {
  return {
    root: $('#reader'), flow: $('#rflow'), page: $('#rpage'), bar: $('#rbar'),
    top: $('#rtop'), bot: $('#rbot'), toc: $('#toc'), chap: $('#r-chap'), left: $('#r-left'), title: $('#r-title'),
  };
}

function applyPaper() {
  const e = readerEls();
  Paper.apply(e.root, S.paper);
  e.root.dataset.style = S.paper.style || 'ja';
  e.flow.dataset.dir = S.paper.dir;
  if (R.pager) R.pager.dir = S.paper.dir;
  if (R.open) Paper.tint(getComputedStyle(e.root).backgroundColor);
}

// ---- 開くときに取り込み元を見て、新しい版なら入れ替える ----------------------
// OneDrive（Microsoft Graph）と、覚えているフォルダ（PC の OneDrive 同期フォルダなど）が対象。
// 待つのは短く。電波が悪い・サインインが切れている・許可が無いときは、手元の版でそのまま開く。
const within = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(null), ms))]);

async function newerSource(r) {
  if (r.p === 'onedrive') {
    if (!navigator.onLine || !(await OneDrive.resume())) return null;
    const st = await OneDrive.stat(r.id);
    if (!st) return null;
    if ((r.e && st.etag === r.e) || (!r.e && st.mtime === r.m && st.size === r.s)) return null;
    return { name: st.name, ref: Object.assign({}, r, { e: st.etag, m: st.mtime, s: st.size }),
      get: () => OneDrive.download({ id: r.id, url: st.url }) };
  }
  if (r.p === 'drive') {
    // ドライブは認証の画面を出さないとつなげない。今つながっているときだけ見る
    if (!navigator.onLine || !Drive.hasToken()) return null;
    const st = await Drive.stat(r.id);
    if (!st || st.mtime === r.m) return null;
    return { name: st.name, ref: Object.assign({}, r, { m: st.mtime, s: st.size }), get: () => Drive.download({ id: r.id }) };
  }
  if (r.p === 'folder') {
    const h = await Folder.getHandle();
    if (!h || !(await Folder.permission(h, false))) return null;
    const file = await Folder.fileAt(h, r.path);
    if (!file || (file.lastModified === r.m && file.size === r.s)) return null;
    return { name: file.name, ref: Object.assign({}, r, { m: file.lastModified, s: file.size }), get: async () => file };
  }
  return null;
}

async function freshen(b) {
  if (!b || !b.src) return b;
  try {
    const hit = await within(newerSource(b.src).catch(() => null), 3000);
    if (!hit) return b;
    toast('「' + b.title + '」の新しい版を取り込んでいます…');
    await importBlob(hit.name, await hit.get(), b.source, hit.ref);
    if (b.src.p === 'folder') await Folder.remember([{ path: b.src.path, mtime: hit.ref.m, size: hit.ref.s }]);
    toast('「' + b.title + '」を新しい版に更新しました');
    return S.all.find((x) => x.id === b.id) || b;
  } catch (e) {
    console.warn('新しい版を確かめられません', e);
    return b;
  }
}

// ---- ページ設定の引き継ぎ（設計案 11） ----------------------------------------
// 設定は本ごとに持つ（b.layout）。初めて開く本には「前回の設定」（直前に開いていた本の設定）を写す。
// 写すのは複製なので、元の本の設定を後で変えても動かない。形式で決まる項目（Markdown と洋書は
// 横組み、洋書の組み方）は写しても上書きしない。
const enBook = (b) => !/[぀-ヿ㐀-鿿]/.test((b.title || '') + (b.author || ''));
const fmtOf = (b) => (b.kind === 'md' ? 'md' : enBook(b) ? 'en' : 'ja');
const FMT_LABEL = { md: 'Markdown', en: '洋書', ja: '和書' };
const horizOnly = (b) => b.kind === 'md' || enBook(b);
const baseMood = (b) => (b.kind === 'md' ? 'memo' : enBook(b) ? 'yo' : (b.mood && Paper.MOODS[b.mood] ? b.mood : 'wa_v'));

function fitLayout(b, s) {
  const o = Object.assign(Paper.defaults(), s);
  if (horizOnly(b)) o.dir = 'h';
  o.style = enBook(b) ? 'en' : 'ja';
  return o;
}

function layoutSummary(s) {
  const fs = s.fs <= 15 ? '小' : s.fs <= 18 ? '中' : s.fs <= 21 ? '大' : '特大';
  return [(Paper.MOODS[s.mood] || {}).label, (Paper.PAPERS[s.paper] || {}).label, '文字 ' + fs, s.dir === 'v' ? '縦' : '横']
    .filter(Boolean).join(' · ');
}

async function pickLayout(b, m) {
  if (b.layout) return { s: fitLayout(b, b.layout), note: null };
  // 前の版から読んでいる本は、その頃の見た目（全体の設定＋この本の雰囲気）を黙って引き継ぐ
  if (m && m.updated) {
    const base = S.legacy || Paper.defaults();
    return { s: fitLayout(b, b.mood && Paper.MOODS[b.mood] ? Paper.moodSettings(b.mood, base) : base), note: null };
  }
  const last = await DB.setting('lastLayout');
  if (last && last.s) {
    const from = S.books.find((x) => x.id === last.from);
    return { s: fitLayout(b, last.s), note: '前回の設定' + (from ? '（「' + from.title + '」で使用）' : '') + 'で開きました' };
  }
  const mood = baseMood(b);
  return { s: fitLayout(b, Paper.moodSettings(mood, Paper.defaults())), note: FMT_LABEL[fmtOf(b)] + 'の既定（' + Paper.MOODS[mood].label + '）で開きました' };
}

// 本の設定と「前回の設定」の両方へ書く（保存ボタンは無い）
function keepLayout(b) {
  if (!b) return;
  b.layout = Object.assign({}, S.paper);
  b.mood = S.paper.mood;
  DB.put('books', b);
  DB.setting('lastLayout', { s: Object.assign({}, S.paper), from: b.id });
}

const layoutDonors = (b) => S.books.filter((x) => x.layout && x.id !== b.id);

function layoutNote(text) {
  let n = $('#rnote');
  if (!n) {
    n = document.createElement('div');
    n.id = 'rnote';
    // 本文のタップ（ページ送り）に届かないようにする
    for (const t of ['click', 'pointerdown', 'pointerup']) n.addEventListener(t, (ev) => ev.stopPropagation());
    $('#stage').appendChild(n);
  }
  n.innerHTML = '<span>' + esc(text) + '</span><span class="rn-a">' +
    (layoutDonors(R.book).length ? '<button id="rn-pick">他の本の設定</button>' : '') +
    '<button id="rn-x">このままでいい</button></span>';
  n.hidden = false;
  if ($('#rn-pick', n)) $('#rn-pick', n).onclick = layoutSheet;
  $('#rn-x', n).onclick = hideLayoutNote;
}
function hideLayoutNote() { const n = $('#rnote'); if (n) n.hidden = true; }

async function layoutSheet() {
  const b = R.book;
  if (!b) return;
  const mk = await allMarks();
  const seen = (x) => (mk.get(x.id) || {}).updated || 0;
  const f = fmtOf(b);
  // 同じ形式（和書・洋書・Markdown）の本を先に、その中は最近開いた順
  const list = layoutDonors(b).sort((x, y) => ((fmtOf(y) === f) - (fmtOf(x) === f)) || seen(y) - seen(x)).slice(0, 40);
  sheet('<h3>他の本の設定</h3>' +
    '<p style="color:var(--sub);font-size:12.5px;margin:0 0 10px">選んだ本の設定をこの本に写します。写すのは複製なので、元の本は変わりません。' +
      (horizOnly(b) ? 'この本は横組みのまま写します。' : '') + '</p>' +
    (list.length ? list.map((x) =>
      '<button class="item" data-id="' + x.id + '"><span class="mark">' + (fmtOf(x) === f ? '·' : '◦') + '</span><span><b>' + esc(x.title) + '</b>' +
      '<span>' + esc(layoutSummary(x.layout)) + (fmtOf(x) === f ? '' : ' · ' + FMT_LABEL[fmtOf(x)]) + '</span></span></button>').join('')
      : '<div class="empty">設定を持っている本がまだありません</div>'),
    (el) => {
      $$('[data-id]', el).forEach((it) => {
        it.onclick = async () => {
          const x = S.books.find((y) => y.id === it.dataset.id);
          if (!x) return;
          S.paper = fitLayout(b, x.layout);
          await commitPaper(true);
          closeSheet(); hideLayoutNote();
          if (!$('#rbot').hidden) buildReadSheet();
          toast('「' + x.title + '」の設定を写しました');
        };
      });
    });
}

// ---- 辞書 -------------------------------------------------------------
// 選んだ所の語と読み。ルビの付いた語を選んだら、そのルビを読みとして出す（本文の読みがいちばん確か）。
function selWord(root) {
  const s = getSelection();
  if (!s || s.isCollapsed || !s.rangeCount) return null;
  const r = s.getRangeAt(0);
  if (!root.contains(r.commonAncestorContainer)) return null;
  const anc = r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentElement : r.commonAncestorContainer;
  const rb = anc && anc.closest('ruby');
  const box = document.createElement('div');
  box.appendChild(rb ? rb.cloneNode(true) : r.cloneContents());
  let reading = '';
  if (box.querySelector('ruby')) {
    const rd = box.cloneNode(true);
    rd.querySelectorAll('rp').forEach((x) => x.remove());
    rd.querySelectorAll('ruby').forEach((x) => { const rt = x.querySelector('rt'); x.replaceWith(rt ? rt.textContent : x.textContent); });
    reading = rd.textContent.replace(/\s+/g, '').trim();
  }
  box.querySelectorAll('rt,rp').forEach((x) => x.remove());
  const word = box.textContent.replace(/\s+/g, ' ').trim();
  return word ? { word, reading: reading !== word ? reading : '' } : null;
}

function dictSheet(w) {
  if (!w || !w.word) return;
  const word = w.word.slice(0, 40);
  sheet('<h3>辞書</h3>' +
    '<div class="dict-w"><b>' + esc(word) + '</b>' + (w.reading ? '<span>' + esc(w.reading) + '<small>本文のルビ</small></span>' : '') + '</div>' +
    '<div class="dict-r" id="dict-r">引いています…</div>' +
    '<div class="dict-l">' + Dict.links(word).map(([label, url]) =>
      '<a class="btn sm" target="_blank" rel="noopener" href="' + esc(url) + '">' + esc(label) + ' ↗</a>').join('') + '</div>',
    async (el) => {
      const r = await Dict.lookup(word);
      const box = $('#dict-r', el);
      if (!box || !el.isConnected) return;
      if (r && r.offline) { box.textContent = '電波がないので引けません。'; return; }
      if (!r) { box.textContent = '見つかりませんでした。下のリンクから探せます。'; return; }
      box.innerHTML = '<div class="dict-t"></div><div class="dict-src">出典：<a target="_blank" rel="noopener"></a></div>';
      $('.dict-t', box).textContent = r.text;
      const a = $('.dict-src a', box);
      a.href = r.url; a.textContent = r.from + '「' + r.title + '」';
    });
}

async function openBook(id) {
  let b = S.books.find((x) => x.id === id);
  if (!b) return;
  if (b.manual) { manualSheet(b); return; }
  if (b.kind === 'pdf') { openPdf(id); return; }
  if (b.stub) { b = await fetchStub(b); if (!b) return; }
  else b = await freshen(b);
  const file = await DB.get('files', id);
  if (!file || !file.chapters) { toast('本文が見つかりません'); return; }

  R.book = b;
  R.chapters = file.chapters;
  const m = await markOf(id);
  R.ch = Math.min(m.ch || 0, R.chapters.length - 1);

  // この本の設定で開く。初めての本には前回の設定を写す（設計案 11）
  const pick = await pickLayout(b, m);
  S.paper = pick.s;
  keepLayout(b);
  applyPaper();

  const e = readerEls();
  e.root.hidden = false;
  R.open = true;
  pushReaderHistory();
  e.title.textContent = b.title;
  R.pager = new Pager(e.page, e.flow);
  R.pager.dir = S.paper.dir;

  await showChapter(R.ch, m.off || 0);
  Stats.begin(b.id);
  R.turnAt = Date.now();
  await DB.setting('lastBook', b.id);
  if (pick.note) layoutNote(pick.note); else hideLayoutNote();
  if (b.status !== 'reading') { b.status = 'reading'; b.finished = 0; await DB.put('books', b); await loadBooks(); }
}

async function showChapter(i, off) {
  const e = readerEls();
  R.ch = Math.min(Math.max(0, i), R.chapters.length - 1);
  R.pager.setHTML(R.chapters[R.ch].html);
  // レイアウトは描画が落ち着いてから測る
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  R.pager.layout();
  if (off) R.pager.go(R.pager.pageOf(off));
  else R.pager.go(0);
  paintFoot();
}

function paintFoot() {
  const e = readerEls();
  const p = R.pager;
  if (!p) return;
  const off = p.offsetAt(p.i);
  R.off = off;
  const before = (R.book.chapChars || []).slice(0, R.ch).reduce((a, b) => a + b, 0);
  const pct = R.book.chars ? Math.min(1, (before + off) / R.book.chars) : (p.i + 1) / p.n;
  e.bar.style.width = (pct * 100).toFixed(1) + '%';
  e.chap.textContent = R.chapters[R.ch].title || ('第' + (R.ch + 1) + '節');
  const leftChars = Math.max(0, p.total - off);
  const mins = Stats.minutesFor(leftChars);
  e.left.textContent = (R.ch < R.chapters.length - 1 ? 'この章' : '終わりまで') + ' あと ' + (mins || 1) + ' 分 · ' + (p.i + 1) + '/' + p.n;
  saveMark(pct, off);
}

function saveMark(pct, off) {
  clearTimeout(R.saveT);
  R.saveT = setTimeout(async () => {
    const p = R.pager;
    if (!p || !R.book) return;
    const to = p.offsetAt(p.i + 1);
    const line = p.text(Math.max(0, to - 70), to).replace(/\s+/g, ' ').trim();
    await DB.put('marks', { id: R.book.id, ch: R.ch, off, pct, lastLine: line, updated: Date.now() });
  }, 500);
}

async function turn(d) {
  const p = R.pager;
  if (!p) return;
  hideLayoutNote();   // 引き継ぎの一行は、ページを送ったら消す
  // 送る前のページの文字数と、掛かった時間から読む速さを測る
  const dt = Date.now() - R.turnAt;
  if (d > 0) {
    const n = p.charsOn(p.i);
    Stats.addPage(n, dt);
    Stats.tickChars(n);
  }
  R.turnAt = Date.now();

  if (d > 0 && p.atEnd) {
    if (R.ch < R.chapters.length - 1) { await showChapter(R.ch + 1, 0); return; }
    finishSheet();
    return;
  }
  if (d < 0 && p.atStart) {
    if (R.ch > 0) {
      await showChapter(R.ch - 1, 0);
      R.pager.go(R.pager.n - 1);
      paintFoot();
    }
    return;
  }
  p.go(p.i + d);
  paintFoot();
}

// DOM・状態を片づけるだけ。history には触らない（popstate から呼ぶ用）。
function closeReaderUI() {
  const e = readerEls();
  const s = Stats.end();
  if (s && R.book) Stats.publishToDesk(R.book.title, s.ms);
  e.root.hidden = true;
  e.top.hidden = e.bot.hidden = e.toc.hidden = true;
  if (TTS.where === 'book') ttsStop();
  R.open = false; R.book = null; R.pager = null;
  hideLayoutNote();
  applyChrome();
  loadBooks().then(render);
  if (Drive.hasToken()) syncSoon();   // 読んだ位置をほかの端末へ
}
// 「棚へ」ボタン・Esc など、ユーザーが読書画面を閉じる操作から呼ぶ。
// 積んだ history をその場で1つ消費する。
function closeReader() {
  if (!R.open) return;
  const st0 = history.state;
  closeReaderUI();
  if (st0 && (st0.layer === 'reader' || st0.layer === 'reader-sheet')) goBack();
}

// 読み終わり
function finishSheet() {
  const b = R.book;
  sheet('<h3>読み終えましたか</h3>' +
    '<p style="color:var(--sub);font-size:13px;line-height:1.8;margin:0 0 4px">' +
    '星はつけません。代わりに、一番残った一文をひとつだけ選びます。</p>' +
    '<div id="f-q"></div>' +
    '<div class="actions"><button class="btn" id="f-no">まだ読む</button>' +
    '<button class="btn primary" id="f-yes">読み終えた</button></div>',
    async (el) => {
      const ns = await Notes.ofBook(b.id);
      const box = $('#f-q', el);
      if (ns.length) {
        box.innerHTML = '<div class="h">この本の抜き書きから</div>' + ns.map((n) =>
          '<button class="item" data-id="' + n.id + '"><span class="mark">·</span><span><b style="font-weight:400;line-height:1.8">' +
          esc(n.quote.slice(0, 70)) + (n.quote.length > 70 ? '…' : '') + '</b></span></button>').join('');
        $$('.item', box).forEach((x) => {
          x.onclick = async () => {
            b.best = x.dataset.id;
            $$('.item', box).forEach((y) => y.style.opacity = y === x ? '1' : '.4');
          };
        });
      } else {
        box.innerHTML = '<p style="color:var(--sub);font-size:12.5px">この本には抜き書きがありません。選ぶものが無いので、このまま閉じます。</p>';
      }
      $('#f-no', el).onclick = closeSheet;
      $('#f-yes', el).onclick = async () => {
        b.status = 'done'; b.finished = Date.now();
        await DB.put('books', b);
        closeSheet(); closeReader(); toast('読了にしました');
      };
    });
}

// --- 目次
function tocOpen() {
  const e = readerEls();
  e.toc.hidden = false;
  e.toc.innerHTML = '<button class="rbtn" id="toc-x" style="margin-bottom:12px">閉じる</button>' +
    R.chapters.map((c, i) =>
      '<button data-i="' + i + '" aria-current="' + (i === R.ch) + '">' + esc(c.title || ('第' + (i + 1) + '節')) +
      '<span class="n">' + ((R.book.chapChars || [])[i] || 0).toLocaleString() + '文字</span></button>').join('');
  $('#toc-x', e.toc).onclick = () => { e.toc.hidden = true; };
  $$('#toc button[data-i]').forEach((b) => {
    b.onclick = async () => { e.toc.hidden = true; hideUI(); await showChapter(+b.dataset.i, 0); };
  });
}

// 指に追従してページをずらす。
// 本文は1本の流れなので、ずらした分だけ隣のページがそのまま見える。
// 離したところで「送る」か「戻す」かを決める。
const DRAG_START = 10;        // これだけ横に動いたらドラッグとみなす
const COMMIT_RATIO = 0.22;    // 版面の何割ずらしたら送るか
const COMMIT_SPEED = 0.45;    // 速く払ったときは、ずれが小さくても送る（px/ms）

function seamAt(dx, W) {
  const e = readerEls();
  const seam = $('#seam');
  if (!seam) return;
  if (!dx) { seam.style.opacity = '0'; return; }
  seam.style.left = (dx > 0 ? dx : W + dx) + 'px';
  seam.style.opacity = Math.min(1, Math.abs(dx) / (W * 0.5)).toFixed(2);
}

function dragStart(ev) {
  if (!R.open || !R.pager) return;
  if (S.paper.anim !== 'turn') return;     // 「めくる」のときだけ指で送る
  if (ev.pointerType === 'mouse' && ev.button !== 0) return;
  if (!$('#rtop').hidden || !$('#toc').hidden) return;      // 操作を出している間は送らない
  const sel = getSelection();
  if (sel && !sel.isCollapsed) return;                      // 文字を選んでいる最中は触らない
  R.drag = { id: ev.pointerId, x0: ev.clientX, y0: ev.clientY, dx: 0, on: false, t: performance.now(), lx: ev.clientX, v: 0 };
}

function dragMove(ev) {
  const d = R.drag;
  if (!d || ev.pointerId !== d.id || !R.pager) return;
  const dx = ev.clientX - d.x0;
  const dy = ev.clientY - d.y0;
  if (!d.on) {
    if (Math.abs(dx) < DRAG_START || Math.abs(dx) < Math.abs(dy) * 1.2) return;
    d.on = true;
    R.dragged = true;
  }
  const now = performance.now();
  const dt = now - d.t;
  if (dt > 0) d.v = (ev.clientX - d.lx) / dt;
  d.t = now; d.lx = ev.clientX;
  d.dx = dx;
  R.pager.drag(dx);
  seamAt(dx, R.pager.W);
  ev.preventDefault();
}

async function dragEnd(ev) {
  const d = R.drag;
  R.drag = null;
  if (!d || !d.on || !R.pager) { if (d) R.dragged = false; return; }
  const W = R.pager.W;
  const far = Math.abs(d.dx) > W * COMMIT_RATIO;
  const fast = Math.abs(d.v) > COMMIT_SPEED;
  seamAt(0, W);
  R.pager.endDrag();

  if (far || fast) {
    // 縦組みは右へ払うと先へ進む（右から左へ読むため）。横組みは逆。
    const fwd = R.pager.dir === 'v' ? d.dx > 0 : d.dx < 0;
    await turn(fwd ? 1 : -1);
    // turn() は端で何もせず返ることがある。そのときずれたままになるので、
    // どの道を通っても最後に正しい位置へ戻す。
    if (R.pager) R.pager.paint();
  } else {
    R.pager.paint();   // 戻す
  }
  setTimeout(() => { R.dragged = false; }, 60);
}

function hideUI() { const e = readerEls(); e.top.hidden = e.bot.hidden = true; }
function toggleUI() {
  const e = readerEls();
  const show = e.top.hidden;
  e.top.hidden = e.bot.hidden = !show;
  // 上の帯（棚へ・目次）を出すときは、引き継ぎの一行を消す（重なって「棚へ」が押せなくなるため）。
  // 他の本の設定は、下のシートの「引き継ぎ」から同じものを出せる
  if (show) { hideLayoutNote(); buildReadSheet(); e.bot.scrollTop = 0; }
}

// ---------------------------------------------------------------- 設定シート（紙）
function buildReadSheet() {
  const e = readerEls();
  const s = S.paper;
  const opts = (id, map, cur) =>
    '<div class="opts" id="' + id + '">' + Object.entries(map).map(([k, v]) =>
      '<button class="rbtn' + (cur === k ? ' on' : '') + '" data-v="' + k + '">' + esc(v.label || v) + '</button>').join('') + '</div>';
  const slider = (key) => {
    const r = Paper.RANGES[key];
    return '<div class="ctl"><label class="lbl" for="sl-' + key + '">' + r.label + '</label>' +
      '<input type="range" id="sl-' + key + '" min="' + r.min + '" max="' + r.max + '" step="' + r.step + '" value="' + s[key] + '">' +
      '<span class="val" id="vl-' + key + '">' + s[key] + '</span></div>';
  };

  const lockH = R.book && horizOnly(R.book);
  e.bot.innerHTML =
    '<div class="ctl"><span class="lbl">引き継ぎ</span><button class="rbtn" id="g-inherit">他の本の設定を使う…</button></div>' +
    '<div class="rsep"></div>' +
    '<div class="ctl"><span class="lbl">雰囲気</span>' + opts('g-mood', Paper.MOODS, s.mood) + '</div>' +
    '<div class="rhint">選ぶと下の値がまとめて動きます。そのあと個別に触れます。</div>' +
    '<div class="rsep"></div>' +
    (lockH
      ? '<div class="ctl"><span class="lbl">組み方</span><span class="rhint" style="margin:0">横組み（' + FMT_LABEL[fmtOf(R.book)] + 'は横組み固定）</span></div>'
      : '<div class="ctl"><span class="lbl">組み方</span>' + opts('g-dir', { v: { label: '縦組み' }, h: { label: '横組み' } }, s.dir) + '</div>') +
    '<div class="ctl"><span class="lbl">書体</span>' + opts('g-fam', Paper.FAMS, s.fam) + '</div>' +
    slider('fs') + slider('lh') + slider('ls') + slider('margin') +
    '<div class="rsep"></div>' +
    '<div class="ctl"><span class="lbl">紙</span>' + opts('g-paper', Paper.PAPERS, s.paper) + '</div>' +
    slider('grain') + slider('fine') + slider('gutter') + slider('ink') +
    '<div class="rhint">紙の目は強くしても読みやすくはなりません。文字と地の差が縮むだけです。効くのは、効いていると気づかない程度までです。' +
      '暗い紙にのせると画面が真っ黒でなくなるので、有機 EL の省電力は効かなくなります。</div>' +
    '<div class="rsep"></div>' +
    '<div class="ctl"><span class="lbl">ページ送り</span>' +
      opts('g-anim', { none: { label: 'なし' }, fade: { label: '薄く' }, turn: { label: 'めくる' } }, s.anim) + '</div>' +
    '<div class="rhint">「めくる」にすると、指で左右にずらせます。' +
      'ずらした分だけ隣のページが見え、離すと送るか戻るかが決まります。</div>' +
    '<div class="ctl" style="gap:8px;padding-top:12px">' +
      '<button class="rbtn" id="g-reset">既定に戻す</button>' +
      '<button class="rbtn" id="g-close">閉じる</button></div>';

  const group = (id, fn) => {
    const g = $('#' + id, e.bot);
    if (!g) return;
    g.onclick = (ev) => {
      const b = ev.target.closest('button');
      if (!b) return;
      $$('button', g).forEach((x) => x.classList.toggle('on', x === b));
      fn(b.dataset.v);
    };
  };

  group('g-mood', async (v) => { S.paper = fitLayout(R.book || {}, Paper.moodSettings(v, S.paper)); await commitPaper(true); buildReadSheet(); });
  group('g-dir', async (v) => { S.paper.dir = v; await commitPaper(true); });
  group('g-fam', async (v) => { S.paper.fam = v; await commitPaper(true); });
  group('g-paper', async (v) => { S.paper.paper = v; await commitPaper(false); });
  group('g-anim', async (v) => { S.paper.anim = v; await commitPaper(false); });

  const RELAYOUT = new Set(['fs', 'lh', 'ls', 'margin']);
  for (const key of Object.keys(Paper.RANGES)) {
    const el = $('#sl-' + key, e.bot);
    if (!el) continue;
    el.oninput = () => {
      S.paper[key] = +el.value;
      $('#vl-' + key, e.bot).textContent = el.value;
      commitPaper(RELAYOUT.has(key));
    };
  }
  $('#g-reset', e.bot).onclick = async () => {
    S.paper = R.book ? fitLayout(R.book, Paper.moodSettings(baseMood(R.book), Paper.defaults())) : Paper.defaults();
    await commitPaper(true); buildReadSheet();
  };
  $('#g-inherit', e.bot).onclick = layoutSheet;
  $('#g-close', e.bot).onclick = hideUI;
}

let relayoutT = null;
async function commitPaper(relayout) {
  // 組み直しが要るときは、見た目を変える前の文字位置を押さえておく。
  // 変えたあとで測ると、もう別の場所を指している。
  const off = R.pager ? R.off : 0;
  applyPaper();
  await DB.setting('paper', S.paper);
  keepLayout(R.book);
  if (!relayout || !R.pager) return;
  clearTimeout(relayoutT);
  relayoutT = setTimeout(() => {
    if (!R.pager) return;
    R.pager.layout();
    R.pager.go(R.pager.pageOf(off));
    paintFoot();
  }, 90);
}

// ---------------------------------------------------------------- 選択 → 抜き書き
function selectionOffsets() {
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  if (!$('#rflow').contains(r.commonAncestorContainer)) return null;
  const text = sel.toString().replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const off = R.pager ? R.pager.offsetOfNode(r.startContainer, r.startOffset) : 0;
  return { text, off };
}

function onSelChange() {
  if (!R.open) return;
  clearTimeout(R.selTimer);
  R.selTimer = setTimeout(() => {
    const s = selectionOffsets();
    $('#selbar').hidden = !s;
    // 選択バーが出るときは、紙の設定・目次を隠す（重なって出ないようにする。UI2-04）
    if (s) { hideUI(); $('#toc').hidden = true; }
  }, 180);
}

function saveSelection() {
  const s = selectionOffsets();
  if (!s) return;
  $('#selbar').hidden = true;
  sheet('<h3>抜き書き</h3>' +
    '<blockquote style="margin:0 0 14px;padding-left:12px;border-left:2px solid var(--acc);font-size:14px;line-height:1.9">' + esc(s.text) + '</blockquote>' +
    '<label class="field"><span>自分の反応（あとで効くのはここ）</span><textarea id="q-n" placeholder="なぜ引いたのか、一行でいい"></textarea></label>' +
    '<label class="field"><span>タグ（空白区切り）</span><input type="text" id="q-t"></label>' +
    '<div class="actions"><button class="btn" id="q-c">やめる</button><button class="btn primary" id="q-s">残す</button></div>',
    (el) => {
      $('#q-c', el).onclick = closeSheet;
      $('#q-s', el).onclick = async () => {
        await Notes.add({
          bookId: R.book.id, bookTitle: R.book.title,
          chapter: R.chapters[R.ch].title, ch: R.ch, off: s.off,
          quote: s.text, note: $('#q-n', el).value,
          tags: $('#q-t', el).value.split(/\s+/).map((t) => t.replace(/^#/, '')).filter(Boolean),
        });
        closeSheet();
        getSelection().removeAllRanges();
        toast('残しました');
      };
      $('#q-n', el).focus();
    });
}

// ---------------------------------------------------------------- アプリ設定
async function gearSheet() {
  const u = await DB.usage();
  const mb = (n) => (n / 1048576).toFixed(0) + ' MB';
  const themes = { sumi: '墨', kiri: '霧', hai: '灰', aitetsu: '藍鉄', kinari: '生成り', hakuji: '白磁', shirokuma: 'しろくま' };
  const accents = { kohaku: '琥珀', sabi: '錆', koke: '苔', fuji: '藤', toki: '鴇', asagi: '浅葱', ai: '藍', karashi: '芥子', kuwa: '桑', mizu: '水色', mono: 'モノクロ' };
  const fonts = { system: 'システム標準', gothic: 'ゴシック', mincho: '明朝', maru: '丸ゴシック' };
  const row = (label, id, map, cur) =>
    '<div class="h">' + label + '</div><div id="' + id + '">' + Object.entries(map).map(([k, v]) =>
      '<button class="chip" data-v="' + k + '" aria-pressed="' + (cur === k) + '">' + v + '</button>').join('') + '</div>';

  sheet('<h3>設定</h3>' +
    row('テーマ（アプリの画面）', 'g-theme', themes, S.chrome.theme) +
    row('アクセント', 'g-accent', accents, S.chrome.accent) +
    row('フォント', 'g-font', fonts, S.chrome.font) +
    '<div class="h">フォルダ</div>' +
    '<div id="g-folder"></div>' +
    '<div class="h">クラウド</div>' +
    '<div id="g-cloud"></div>' +
    '<div class="h">明朝（本文の書体）</div>' +
    '<div id="g-mincho"></div>' +
    '<div class="h">保存</div>' +
    '<div style="color:var(--sub);font-size:12.5px;line-height:1.8">' +
      (u && u.usage != null ? '使用 ' + mb(u.usage) + ' / 空き見込み ' + mb(u.quota || 0) + '<br>' : '') +
      '本の中身はこの端末の中だけに入ります。ブラウザの「サイトデータを削除」を実行すると全部消えます。</div>' +
    '<div class="actions"><button class="btn sm" id="g-persist">保存を固定する</button>' +
    '<button class="btn sm" id="g-export">全部を書き出す</button></div>' +
    '<div class="h">この画面について</div>' +
    '<div style="color:var(--sub);font-size:12.5px;line-height:1.8">ぽちゃ文庫 v0.5 — 端末の中だけで動きます。どこにも送りません。</div>',
    (el) => {
      const bind = (id, key) => {
        $('#' + id, el).onclick = async (ev) => {
          const b = ev.target.closest('button'); if (!b) return;
          S.chrome[key] = b.dataset.v;
          $$('button', $('#' + id, el)).forEach((x) => x.setAttribute('aria-pressed', x === b));
          applyChrome();
          await DB.setting('chrome', S.chrome);
        };
      };
      bind('g-theme', 'theme'); bind('g-accent', 'accent'); bind('g-font', 'font');
      folderPanel($('#g-folder', el));
      cloudPanel($('#g-cloud', el));
      minchoPanel($('#g-mincho', el));
      $('#g-persist', el).onclick = async () => {
        const ok = await DB.persist();
        toast(ok ? '固定しました' : '固定できませんでした（端末の判断です）');
      };
      $('#g-export', el).onclick = async () => {
        const rows = await Notes.list();
        exportNotes(rows);
      };
    });
}

async function folderPanel(box) {
  if (!Folder.supported()) {
    box.innerHTML = '<div style="color:var(--sub);font-size:12.5px;line-height:1.75">' +
      'この端末のブラウザはフォルダを覚えられません（iPhone / iPad など）。' +
      'その都度フォルダを選ぶ形になり、取り込んだ本の複製もできません。</div>';
    return;
  }
  const name = await Folder.savedName();
  const writable = name ? await Folder.canWrite() : false;
  const on = (await DB.setting('mirror')) !== false;

  box.innerHTML = name
    ? '<button class="item" id="fp-open"><span class="mark">▤</span><span><b>' + esc(name) + '</b>' +
        '<span>' + (writable ? '読み書きできます' : '書き込みが許可されていません') + '</span></span></button>' +
      '<button class="item" id="fp-mir"><span class="mark">' + (on ? '●' : '○') + '</span>' +
        '<span><b>取り込んだ本をこのフォルダにも保存する</b>' +
        '<span>OneDrive が同期して、他の端末の「フォルダを開く」に出てきます</span></span></button>' +
      (writable ? '' :
        '<div class="actions"><button class="btn sm primary" id="fp-perm">書き込みを許可する</button></div>')
    : '<div style="color:var(--sub);font-size:12.5px;line-height:1.75;margin-bottom:8px">' +
      'まだフォルダを選んでいません。OneDrive の「書籍」フォルダなどを選ぶと、' +
      '取り込んだ本がそこにも保存され、他の端末と同じ本を読めます。</div>' +
      '<div class="actions"><button class="btn sm primary" id="fp-pick">フォルダを選ぶ</button></div>';

  if ($('#fp-open', box)) $('#fp-open', box).onclick = () => folderSheet();
  if ($('#fp-pick', box)) $('#fp-pick', box).onclick = async () => {
    try { await Folder.pickFolder(); folderPanel(box); toast('選びました'); }
    catch (e) { if (e && e.name !== 'AbortError') toast('開けませんでした: ' + e.message); }
  };
  if ($('#fp-perm', box)) $('#fp-perm', box).onclick = async () => {
    const ok2 = await Folder.canWrite(true);
    toast(ok2 ? '許可されました' : '許可されませんでした');
    folderPanel(box);
  };
  if ($('#fp-mir', box)) $('#fp-mir', box).onclick = async () => {
    await DB.setting('mirror', !on);
    folderPanel(box);
  };
}

async function cloudPanel(box) {
  const rows = [];
  for (const prov of [Drive, OneDrive]) {
    const cid = await DB.setting(CID_KEY[prov.key]);
    const linked = prov.key === 'onedrive' ? await prov.linked() : false;
    const state = !cid ? '未設定' : (prov.key === 'onedrive' ? (linked ? 'つながっています' : 'クライアント ID のみ設定済み') : 'クライアント ID 設定済み');
    rows.push('<button class="item" data-k="' + prov.key + '"><span class="mark">' + (cid ? '●' : '○') + '</span>' +
      '<span><b>' + esc(prov.label) + '</b><span>' + state + '</span></span></button>');
  }
  box.innerHTML = rows.join('') +
    '<div style="color:var(--sub);font-size:12px;line-height:1.7;margin-top:8px">' +
    '読み取り専用でつなぎます。落とした本は端末に保存され、以後はオフラインで読めます。' +
    'クライアント ID と認証の記録はこの端末の中にだけ残ります。</div>';
  $$('.item[data-k]', box).forEach((b) => {
    b.onclick = () => cloudManageSheet(b.dataset.k === 'drive' ? Drive : OneDrive);
  });
}

async function cloudManageSheet(prov) {
  const cid = await DB.setting(CID_KEY[prov.key]);
  const linked = prov.key === 'onedrive' ? await prov.linked() : false;
  sheet('<h3>' + esc(prov.label) + '</h3>' +
    '<button class="item" id="m-open"><span class="mark">▸</span><span><b>フォルダを開いて取り込む</b></span></button>' +
    '<button class="item" id="m-set"><span class="mark">✎</span><span><b>クライアント ID を' + (cid ? '変える' : '入れる') + '</b>' +
      (cid ? '<span style="word-break:break-all">' + esc(cid.slice(0, 44)) + (cid.length > 44 ? '…' : '') + '</span>' : '') + '</span></button>' +
    (linked || prov.key === 'drive'
      ? '<button class="item" id="m-out"><span class="mark">✕</span><span><b style="color:var(--danger)">つなぎを切る</b>' +
        '<span>取り込み済みの本はそのまま残ります</span></span></button>' : ''),
    (el) => {
      $('#m-open', el).onclick = () => cloudSheet(prov);
      $('#m-set', el).onclick = () => cloudSetupSheet(prov, cid || '');
      if ($('#m-out', el)) $('#m-out', el).onclick = async () => {
        await prov.signOut();
        closeSheet(); toast('切りました');
      };
    });
}

// 明朝の取り込み。端末に明朝がある人（iOS など）は落とす必要がない。
async function minchoPanel(box) {
  const have = Font.deviceMincho();
  const got = await Font.info();
  const mb = (n) => (n / 1048576).toFixed(1) + ' MB';

  if (have && !got) {
    box.innerHTML = '<div style="color:var(--sub);font-size:12.5px;line-height:1.8">' +
      'この端末には明朝（' + esc(have) + '）が入っています。<b style="color:var(--tx)">取り込む必要はありません。</b></div>' +
      '<div class="actions"><button class="btn sm ghost" id="mi-get">それでも取り込む</button></div>';
  } else if (got) {
    box.innerHTML = '<div style="color:var(--sub);font-size:12.5px;line-height:1.8">' +
      '取り込み済み（' + mb(got.bytes) + '・' + got.n + '個）。' +
      (got.failed ? '<b style="color:var(--danger)">' + got.failed + '個は落とせませんでした。</b>一部の字がゴシックのまま出ます。' : 'オフラインでも明朝で出ます。') +
      (have ? '<br>この端末には ' + esc(have) + ' もあるので、そちらが優先されます。' : '') + '</div>' +
      '<div class="actions">' + (got.failed ? '<button class="btn sm" id="mi-get">取り直す</button>' : '') +
      '<button class="btn sm ghost" id="mi-del">消す</button></div>';
  } else {
    box.innerHTML = '<div style="color:var(--sub);font-size:12.5px;line-height:1.8">' +
      '<b style="color:var(--tx)">この端末には明朝が入っていません。</b>' +
      'Android の標準はゴシックだけなので、書体で「明朝」を選んでも黙ってゴシックで出ます。<br>' +
      '一度だけ落として端末に置くと、以後はオフラインでも明朝で読めます（約 3.8 MB）。' +
      '必要な字の分だけ読み込むので、表示が重くなることはありません。</div>' +
      '<div class="actions"><button class="btn sm primary" id="mi-get">明朝を取り込む</button></div>';
  }
  box.insertAdjacentHTML('beforeend', '<div id="mi-msg" style="font-size:12px;color:var(--sub);margin-top:8px"></div>');

  const msg = $('#mi-msg', box);
  const get = $('#mi-get', box);
  if (get) get.onclick = async () => {
    get.disabled = true;
    try {
      const r = await Font.download((s2) => { msg.textContent = s2; });
      toast('明朝を取り込みました（' + mb(r.bytes) + '）');
      minchoPanel(box);
    } catch (e) {
      msg.innerHTML = '<b style="color:var(--danger)">取り込めませんでした。</b>' + esc(e.message) +
        '<br>回線を確かめてやり直してください。他の機能には影響しません。';
      get.disabled = false;
    }
  };
  const del = $('#mi-del', box);
  if (del) del.onclick = async () => {
    if (!(await confirmSheet('取り込んだ明朝を消しますか', '読むのに支障はありません。書体はゴシックで出るようになります。', '消す', true))) return;
    await Font.remove();
    toast('消しました。次に開き直すと外れます');
    minchoPanel(box);
  };
}

// ================================================================ 読み上げ
// pomenote と同じ読み上げ（js/speech.js）。端末の音声合成で、文ごとに読む。
// 本の読書画面と文書のどちらでも使う。読んでいる文に薄く印を付け、ページ（スクロール）もついていく。
// 文字を選んでいれば、その文から読み始める。選んでいなければ、いま見ているところから。
const TTS = { on: false, where: '', idx: null, wake: null };
const ttsReader = Speech.createReader({
  onSentence: (item) => ttsFollow(item),
  onState: (st) => ttsState(st),
});

function ttsPrefs() {
  let v = null;
  try { v = JSON.parse(localStorage.getItem('pocha.tts') || 'null'); } catch {}
  return Object.assign({ rate: 1, style: 'standard', voice: '' }, v || {});
}
function ttsSave(p) { try { localStorage.setItem('pocha.tts', JSON.stringify(p)); } catch {} }
const ttsOpts = (p) => ({ rate: p.rate, voiceURI: p.voice, style: Speech.styleOf(p.style) });

// 本文の文字の並びを作る。ルビの読みは位置に数えず、読み上げるときだけ本文の文字と差し替える。
// コードの塊・プロパティは読まない。段落ごとに区切りを持つ（見出しの後で文がつながらないように）。
function ttsIndex(root, nodes) {
  if (!nodes) {
    nodes = [];
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: (t) => (!t.nodeValue || t.parentElement.closest('rt,rp,pre,.props,.pdfpg,script,style')
        ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
    });
    let at = 0;
    for (let t = w.nextNode(); t; t = w.nextNode()) { nodes.push({ node: t, start: at, len: t.nodeValue.length }); at += t.nodeValue.length; }
  }
  const text = nodes.map((n) => n.node.nodeValue).join('');
  const BLOCK = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,td,th,dt,dd,figcaption,.callout-title,div';
  const blocks = [], ruby = new Map();
  for (const n of nodes) {
    const el = n.node.parentElement;
    const blk = el.closest(BLOCK) || root;
    const last = blocks[blocks.length - 1];
    if (last && last.el === blk) last.e = n.start + n.len;
    else blocks.push({ el: blk, s: n.start, e: n.start + n.len });
    const rb = el.closest('ruby');
    if (rb) {
      const r = ruby.get(rb) || { s: n.start, e: n.start, reading: [...rb.querySelectorAll('rt')].map((x) => x.textContent).join('') };
      r.e = n.start + n.len; ruby.set(rb, r);
    }
  }
  return { root, nodes, text, blocks, ruby: [...ruby.values()].filter((r) => r.reading) };
}

// 読み上げる文：ルビの付いた所は読みに差し替える
function ttsSay(ix, s, e, calm) {
  let out = '', at = s;
  for (const r of ix.ruby) {
    if (r.e <= s || r.s >= e) continue;
    out += ix.text.slice(at, Math.max(at, r.s)) + r.reading;
    at = Math.max(at, r.e);
  }
  return Speech.toSpeech(out + ix.text.slice(at, e), { calm });
}

function ttsQueue(ix, from) {
  const st = Speech.styleOf(ttsPrefs().style);
  const q = [];
  for (const b of ix.blocks) {
    if (b.e <= from) continue;
    const items = Speech.sentences(ix.text, Math.max(b.s, from), b.e, { splitComma: st.commaGap > 0, calm: st.calm });
    if (!items.length) continue;
    items[items.length - 1].kind = 'para';
    for (const it of items) { it.say = ttsSay(ix, it.start, it.end, st.calm); if (/[\p{L}\p{N}]/u.test(it.say)) q.push(it); }
  }
  return q;
}

// 文字位置 → 範囲
function ttsRange(ix, s, e) {
  const find = (off) => {
    let lo = 0, hi = ix.nodes.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (ix.nodes[m].start <= off) lo = m; else hi = m - 1; }
    const n = ix.nodes[lo];
    return n ? { node: n.node, idx: Math.max(0, Math.min(n.len, off - n.start)) } : null;
  };
  const a = find(s), b = find(Math.max(s, e - 1));
  if (!a || !b) return null;
  const r = document.createRange();
  try { r.setStart(a.node, a.idx); r.setEnd(b.node, Math.min(b.node.nodeValue.length, b.idx + 1)); } catch { return null; }
  return r;
}

// 選んでいる所の位置（無ければ null）
function ttsSelFrom(ix) {
  const s = getSelection();
  if (!s || s.isCollapsed || !s.rangeCount || !ix.root.contains(s.anchorNode)) return null;
  const r = s.getRangeAt(0);
  const n = ix.nodes.find((x) => x.node === r.startContainer);
  return n ? n.start + r.startOffset : null;
}

async function ttsStart(where) {
  if (!Speech.supported()) { toast('この端末（ブラウザ）は読み上げに対応していません'); return; }
  let ix, from;
  if (where === 'book') {
    if (!R.pager) return;
    ix = ttsIndex($('#rflow'), R.pager.nodes);
    from = ttsSelFrom(ix) ?? R.pager.offsetAt(R.pager.i);
  } else {
    const body = $('#d-body');
    ix = ttsIndex(body);
    from = ttsSelFrom(ix);
    if (from == null) {   // いま見えている最初の段落から
      const top = $('#d-view').getBoundingClientRect();
      const b = ix.blocks.find((x) => { const r = x.el.getBoundingClientRect(); return r.bottom > top.top + 4 && r.right > top.left && r.left < top.right; });
      from = b ? b.s : 0;
    }
  }
  const q = ttsQueue(ix, from);
  if (!q.length) { toast('読み上げる文がありません'); return; }
  getSelection().removeAllRanges();
  if (!Speech.japaneseVoices().length) toast('日本語の声が見つからないときは、端末の設定「テキスト読み上げ」で日本語を入れてください', 5000);
  Object.assign(TTS, { on: true, where, idx: ix });
  ttsBar();
  ttsReader.start(q, ttsOpts(ttsPrefs()));
}

function ttsStop() {
  if (!TTS.on) return;
  TTS.on = false;
  ttsReader.stop();
  ttsMark(null);
  const b = $('#ttsbar'); if (b) b.remove();
}

function ttsMark(range) {
  if (!window.CSS || !CSS.highlights) return;   // 印を付けられない端末では、ページの追従だけ
  if (range) CSS.highlights.set('tts', new Highlight(range)); else CSS.highlights.delete('tts');
}

// 読んでいる文の所へページ（スクロール）を合わせる
function ttsFollow(item) {
  const ix = TTS.idx;
  if (!ix) return;
  const r = ttsRange(ix, item.start, item.end);
  ttsMark(r);
  if (TTS.where === 'book' && R.pager) {
    const pg = R.pager.pageOf(item.start);
    if (pg !== R.pager.i) { R.pager.go(pg); R.off = R.pager.offsetAt(pg); paintFoot(); }
  } else if (TTS.where === 'doc' && r) {
    const box = r.getBoundingClientRect(), e = docEls();
    if (D.mode === 'page') {
      const x = box.left - e.body.getBoundingClientRect().left;
      const pg = Math.floor((x + 2) / D.step);
      if (pg !== D.page) goDocPage(pg);
    } else {
      const v = e.scroll.getBoundingClientRect();
      if (box.top < v.top + 40 || box.bottom > v.bottom - 90) e.scroll.scrollBy({ top: box.top - v.top - v.height * 0.3, behavior: 'smooth' });
    }
  }
  const lab = $('#tts-play'); if (lab) lab.textContent = '❚❚';
}

async function ttsState(st) {
  const play = $('#tts-play');
  if (play) play.textContent = st === 'play' ? '❚❚' : '▶';
  // 読んでいるあいだは画面を消さない（消えると止まる端末が多い）
  try {
    if (st === 'play' && navigator.wakeLock && !TTS.wake) TTS.wake = await navigator.wakeLock.request('screen');
    if (st !== 'play' && TTS.wake) { TTS.wake.release(); TTS.wake = null; }
  } catch {}
  if (st !== 'end' || !TTS.on) return;
  // 本は次の章へ続ける。文書は最後で止める
  if (TTS.where === 'book' && R.chapters && R.ch < R.chapters.length - 1) {
    await showChapter(R.ch + 1, 0);
    const ix = ttsIndex($('#rflow'), R.pager.nodes);
    TTS.idx = ix;
    const q = ttsQueue(ix, 0);
    if (q.length) { ttsReader.start(q, ttsOpts(ttsPrefs())); return; }
  }
  toast('最後まで読み上げました');
  ttsStop();
}

// 読み上げ中の帯：前の文・止める/続ける・次の文・速さ・声の調子・声・終わる
function ttsBar() {
  let bar = $('#ttsbar');
  if (bar) bar.remove();
  const p = ttsPrefs();
  const voices = Speech.japaneseVoices();
  bar = document.createElement('div');
  bar.id = 'ttsbar';
  bar.innerHTML =
    '<div class="tts-row">' +
      '<button id="tts-prev" aria-label="前の文">⏮</button>' +
      '<button id="tts-play" aria-label="止める・続ける">❚❚</button>' +
      '<button id="tts-next" aria-label="次の文">⏭</button>' +
      '<button id="tts-rate" aria-label="速さ">×' + p.rate.toFixed(1) + '</button>' +
      '<button id="tts-stop" aria-label="読み上げを終わる">■ 終わる</button>' +
    '</div>' +
    '<div class="tts-row">' +
      '<select id="tts-style" aria-label="声の調子">' + Object.entries(Speech.VOICE_STYLES).map(([k, s]) =>
        '<option value="' + k + '"' + (p.style === k ? ' selected' : '') + '>' + esc(s.short) + '</option>').join('') + '</select>' +
      (voices.length > 1 ? '<select id="tts-voice" aria-label="声"><option value="">声：おまかせ</option>' + voices.map((v) =>
        '<option value="' + esc(v.voiceURI) + '"' + (p.voice === v.voiceURI ? ' selected' : '') + '>' + esc(v.name) + '</option>').join('') + '</select>' : '') +
    '</div>';
  for (const t of ['click', 'pointerdown', 'pointerup']) bar.addEventListener(t, (ev) => ev.stopPropagation());
  document.body.appendChild(bar);
  $('#tts-prev').onclick = () => ttsReader.skip(-1);
  $('#tts-next').onclick = () => ttsReader.skip(1);
  $('#tts-play').onclick = () => (ttsReader.state.playing ? ttsReader.pause() : ttsReader.resume());
  $('#tts-stop').onclick = ttsStop;
  const RATES = [0.8, 1, 1.2, 1.5, 2];
  $('#tts-rate').onclick = (ev) => {
    const q = ttsPrefs();
    q.rate = RATES[(RATES.indexOf(q.rate) + 1) % RATES.length] || 1;
    ttsSave(q); ev.target.textContent = '×' + q.rate.toFixed(1);
    ttsReader.configure(ttsOpts(q));
  };
  $('#tts-style').onchange = (ev) => {
    // 調子が変わると区切り方も変わるので、いま読んでいる文から組み直す
    const q = ttsPrefs(); q.style = ev.target.value; ttsSave(q);
    const cur = ttsReader.state.queue[ttsReader.state.index];
    const nq = ttsQueue(TTS.idx, cur ? cur.start : 0);
    if (nq.length) ttsReader.start(nq, ttsOpts(q));
  };
  if ($('#tts-voice')) $('#tts-voice').onchange = (ev) => { const q = ttsPrefs(); q.voice = ev.target.value; ttsSave(q); ttsReader.configure(ttsOpts(q)); };
}

// ================================================================ PDF
// ページをそのまま描く画面。「テキスト」で、取り出した文字を文書の画面で読む（印・読み上げ・辞書が使える）。
const P = { open: false, doc: null, pdf: null, zoom: 1, obs: null, saveT: null, page: 0, base: null };
function pdfEls() {
  return { root: $('#pdfv'), scroll: $('#p-scroll'), pages: $('#p-pages'), title: $('#p-title'), no: $('#p-no') };
}

async function openPdf(id, opt = {}) {
  let b = S.all.find((x) => x.id === id);
  if (!b) return;
  if (b.stub) { b = await fetchStub(b); if (!b) return; }
  else if (!opt.swap) b = await freshen(b);
  const f = await DB.get('files', id);
  if (!f || !f.pdf) { toast('本文が見つかりません'); return; }
  toast('PDF を開いています…');
  let pdf;
  try { pdf = await PdfView.open(f.pdf); }
  catch (e) { console.warn(e); toast('PDF を開けませんでした: ' + (e.message || e)); return; }
  const e = pdfEls();
  const m = await markOf(id);
  P.doc = b; P.pdf = pdf; P.page = Math.min(pdf.numPages - 1, m.pg || 0);
  e.title.textContent = b.title;
  const first = !P.open && !opt.swap;
  P.open = true;
  e.root.hidden = false;
  if (first) pushReaderHistory();
  Paper.tint(getComputedStyle(e.root).backgroundColor);
  await pdfLayout();
  pdfGo(P.page);
  const t = $('#toast'); if (t) t.hidden = true;
  if (b.pages !== pdf.numPages || !isDoc(b) && b.status !== 'reading') {
    b.pages = pdf.numPages;
    if (!isDoc(b) && b.status !== 'reading') { b.status = 'reading'; b.finished = 0; }
  }
  b.opened = Date.now();
  await putBookSafe(b);
}

// ページの枠を先に全部並べ、見えそうなページだけ描く（遠くなったら絵を捨てて、メモリを食わない）
async function pdfLayout() {
  const e = pdfEls();
  if (P.obs) P.obs.disconnect();
  const first = await P.pdf.getPage(1);
  P.base = first.getViewport({ scale: 1 });
  const W = Math.min(e.scroll.clientWidth - 16, 1100) * P.zoom;
  const H = W * P.base.height / P.base.width;
  e.pages.innerHTML = Array.from({ length: P.pdf.numPages }, (_, i) =>
    '<div class="ppg" data-i="' + i + '" style="width:' + W + 'px;height:' + H + 'px"><canvas></canvas><span>' + (i + 1) + '</span></div>').join('');
  P.obs = new IntersectionObserver((ents) => {
    for (const en of ents) {
      const box = en.target;
      if (en.isIntersecting) pdfDraw(box);
      else if (box.dataset.drawn) { const c = box.querySelector('canvas'); c.width = c.height = 0; delete box.dataset.drawn; }
    }
  }, { root: e.scroll, rootMargin: '800px 0px' });
  $$('.ppg', e.pages).forEach((x) => P.obs.observe(x));
}

async function pdfDraw(box) {
  if (box.dataset.drawn || !P.pdf) return;
  box.dataset.drawn = '1';
  const page = await P.pdf.getPage(+box.dataset.i + 1);
  const vp1 = page.getViewport({ scale: 1 });
  const cssW = box.clientWidth;
  box.style.height = (cssW * vp1.height / vp1.width) + 'px';   // ページごとの大きさに合わせ直す
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  const vp = page.getViewport({ scale: cssW / vp1.width * dpr });
  const c = box.querySelector('canvas');
  c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
  try { await page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise; }
  catch (err) { console.warn('ページを描けません', err); delete box.dataset.drawn; }
}

function pdfGo(i) {
  const e = pdfEls();
  const box = $('.ppg[data-i="' + i + '"]', e.pages);
  if (box) e.scroll.scrollTop = box.offsetTop - 8;
  pdfNo();
}

// いま見ているページ（画面の上から3分の1にかかっているもの）
function pdfNo() {
  const e = pdfEls();
  if (!P.pdf) return;
  const y = e.scroll.scrollTop + e.scroll.clientHeight / 3;
  let i = 0;
  for (const box of $$('.ppg', e.pages)) { if (box.offsetTop <= y) i = +box.dataset.i; else break; }
  P.page = i;
  e.no.textContent = (i + 1) + ' / ' + P.pdf.numPages;
}

function pdfSave() {
  if (!P.doc || !P.pdf) return;
  const id = P.doc.id, pg = P.page, n = P.pdf.numPages;
  const y = n > 1 ? pg / (n - 1) : 1;
  return DB.get('marks', id).then((old) => DB.put('marks', Object.assign({ id, ch: 0, off: 0 }, old || {}, { pg, pct: y, updated: Date.now() })));
}

function closePdfUI(keep) {
  if (!P.open) return;
  pdfSave();
  const e = pdfEls();
  if (P.obs) P.obs.disconnect();
  e.root.hidden = true;
  e.pages.innerHTML = '';
  if (P.pdf) P.pdf.destroy();
  P.open = false; P.pdf = null; P.doc = null;
  if (!keep) { applyChrome(); loadBooks().then(render); if (Drive.hasToken()) syncSoon(); }
}
function closePdf() {
  if (!P.open) return;
  const st0 = history.state;
  closePdfUI();
  if (st0 && (st0.layer === 'reader' || st0.layer === 'reader-sheet')) goBack();
}

// 「テキスト」：文字を取り出して文書の画面で読む。取り出した結果は覚えておく（次からはすぐ）
async function pdfToText() {
  const b = P.doc;
  if (!b) return;
  const f = await DB.get('files', b.id);
  if (!f.chapters) {
    toast('文字を取り出しています…');
    let html = '';
    try { html = await PdfView.toHTML(P.pdf, (i, n) => { const t = $('#toast'); if (t && !t.hidden) t.textContent = '文字を取り出しています… ' + i + ' / ' + n; }); }
    catch (e) { toast('取り出せませんでした: ' + (e.message || e)); return; }
    if (!html) { toast('この PDF には文字が入っていません（画像だけ）。テキストにはできません'); return; }
    f.chapters = [{ title: b.title, html }];
    await DB.put('files', f);
    b.chars = plain(html).length;
    await putBookSafe(b);
  }
  closePdfUI(true);
  await loadBooks();
  openDoc(b.id, { swap: true });
}

function bindPdfView() {
  const e = pdfEls();
  $('#p-close').onclick = closePdf;
  $('#p-text').onclick = pdfToText;
  const zoom = (d) => {
    const at = P.page;
    P.zoom = Math.max(1, Math.min(3, Math.round((P.zoom + d) * 2) / 2));
    pdfLayout().then(() => pdfGo(at));
  };
  $('#p-zin').onclick = () => zoom(0.5);
  $('#p-zout').onclick = () => zoom(-0.5);
  e.scroll.addEventListener('scroll', () => {
    pdfNo();
    clearTimeout(P.saveT);
    P.saveT = setTimeout(pdfSave, 700);
  }, { passive: true });
  let rsT = null;
  addEventListener('resize', () => {
    if (!P.open) return;
    clearTimeout(rsT);
    const at = P.page;
    rsT = setTimeout(() => pdfLayout().then(() => pdfGo(at)), 200);
  });
}

// ================================================================ 文書
// 本ではない Markdown の置き場。表紙は出さず、題名と書き出しの一覧にする。
// 開くと横書きの1枚の紙（#doc）。ページはめくらず、スクロールで読む。

// 置き場所の名前（フォルダから入れたものはそのフォルダ、クラウドからはその名前）
function docFolder(d) {
  const src = d.source || '';
  if (src.startsWith('folder:')) return src.slice(7).split('/').slice(0, -1).join(' / ');
  const m = /^([^:/\\]{2,20}):/.exec(src);
  return m ? m[1] : '';
}
const docMin = (d) => Math.max(1, Math.round((d.chars || 0) / 600));
const docWhen = (t) => { const d = new Date(t || 0); return (d.getMonth() + 1) + '/' + d.getDate(); };
const byName = (a, b) => a.title.localeCompare(b.title, 'ja', { numeric: true });

function sortDocs(list, mk) {
  const seen = (d) => { const m = mk.get(d.id); return Math.max((m && m.updated) || 0, d.opened || 0) || d.added || 0; };
  const out = list.slice();
  if (S.docSort === 'title') return out.sort(byName);
  if (S.docSort === 'added') return out.sort((a, b) => (b.added || 0) - (a.added || 0));
  if (S.docSort === 'folder') return out.sort((a, b) => docFolder(a).localeCompare(docFolder(b), 'ja') || byName(a, b));
  return out.sort((a, b) => seen(b) - seen(a));
}

async function renderDocs() {
  const el = $('#v-docs');
  el.innerHTML =
    (S.docs.length
      ? '<label class="dsearch"><input type="search" id="d-q" placeholder="題名・フォルダ・書き出しで絞る" autocomplete="off" value="' + esc(S.docQ) + '"></label>' +
        '<div class="bar"><button class="tag" id="d-sort">' + DOC_SORTS[S.docSort] + ' ▾</button><span class="cnt" id="d-cnt"></span></div>'
      : '') +
    '<div id="d-list"></div>' +
    '<div class="actions" style="margin-top:20px"><button class="btn primary" id="d-add">＋ 文書を入れる</button></div>';
  if ($('#d-q', el)) $('#d-q', el).oninput = (e) => { S.docQ = e.target.value; drawDocList(); };
  if ($('#d-sort', el)) $('#d-sort', el).onclick = docSortSheet;
  $('#d-add', el).onclick = addSheet;
  await drawDocList();
}

// 絞り込みの文字を打つたびに、一覧だけ描き直す（入力欄は描き直さないので打ち続けられる）
async function drawDocList() {
  const box = $('#d-list');
  if (!box) return;
  const mk = await allMarks();
  const q = S.docQ.trim().toLowerCase();
  const hit = q ? S.docs.filter((d) => (d.title + ' ' + docFolder(d) + ' ' + (d.snip || '')).toLowerCase().includes(q)) : S.docs;
  const list = sortDocs(hit, mk);
  if ($('#d-cnt')) $('#d-cnt').textContent = list.length + '件';
  if (!S.docs.length) {
    box.innerHTML = '<div class="empty"><b>文書はまだありません</b>Markdown（.md）を入れると、本ではなく文書としてここに並びます。' +
      '覚え書き・調べもの・分析のメモ向け。長いもの（5万字以上）は本として棚に入ります。</div>';
    return;
  }
  if (!list.length) { box.innerHTML = '<div class="empty"><b>見つかりません</b>絞り込みの文字を変えてください。</div>'; return; }
  const row = (d) => {
    const m = mk.get(d.id);
    const p = m && m.y ? Math.round(m.y * 100) : 0;
    const meta = [S.docSort === 'folder' ? '' : docFolder(d),
      d.kind === 'pdf' ? 'PDF' + (d.pages ? ' · ' + d.pages + 'ページ' : '') : (d.chars || 0).toLocaleString() + '字',
      d.kind === 'pdf' ? '' : '約' + docMin(d) + '分',
      p >= 98 ? '読了' : (p ? p + '%まで' : ''), m && m.hl && m.hl.length ? '印' + m.hl.length : '', docWhen(Math.max((m && m.updated) || 0, d.opened || 0) || d.added)].filter(Boolean);
    return '<div class="drow" data-id="' + d.id + '">' +
      '<button class="dmain"><b>' + esc(d.title) + '</b>' +
        (d.snip ? '<span class="dsn">' + esc(d.snip) + '</span>' : '') +
        '<span class="dmeta">' + esc(meta.join(' · ')) + '</span>' +
        (p ? '<span class="prog"><i style="width:' + Math.min(100, p) + '%"></i></span>' : '') +
      '</button>' +
      '<button class="dmore" aria-label="この文書の操作">⋯</button></div>';
  };
  let html = '';
  if (S.docSort === 'folder') {
    let cur = null;
    for (const d of list) {
      const f = docFolder(d);
      if (f !== cur) { html += '<div class="ghead">' + esc(f || 'フォルダなし') + '</div>'; cur = f; }
      html += row(d);
    }
  } else html = list.map(row).join('');
  box.innerHTML = html;
  $$('.drow', box).forEach((r) => {
    $('.dmain', r).onclick = () => openDoc(r.dataset.id);
    $('.dmore', r).onclick = () => docSheet(r.dataset.id);
  });
}

function docSortSheet() {
  sheet('<h3>並べ替え</h3>' + Object.entries(DOC_SORTS).map(([k, v]) =>
    '<button class="item" data-s="' + k + '"><span class="mark">' + (S.docSort === k ? '✓' : '·') + '</span><span><b>' + v + '</b></span></button>').join(''),
    (el) => {
      $$('[data-s]', el).forEach((x) => {
        x.onclick = () => { S.docSort = x.dataset.s; remember(); closeSheet(); renderDocs(); };
      });
    });
}

async function docSheet(id) {
  const d = S.docs.find((x) => x.id === id);
  if (!d) return;
  const ns = await Notes.ofBook(id);
  sheet('<h3>' + esc(d.title) + '</h3>' +
    '<p style="color:var(--sub);font-size:12.5px;margin:0 0 12px">' +
      esc([docFolder(d), (d.chars || 0).toLocaleString() + '字', ns.length ? '抜き書き ' + ns.length + '件' : ''].filter(Boolean).join(' · ')) + '</p>' +
    '<button class="item" id="ds-open"><span class="mark">▶</span><span><b>読む</b></span></button>' +
    '<button class="item" id="ds-book"><span class="mark">▥</span><span><b>本として棚に移す</b>' +
      '<span>小説などはこちら。ページをめくって読む（引いた印は消える）</span></span></button>' +
    '<button class="item" id="ds-del"><span class="mark">✕</span><span><b style="color:var(--danger)">消す</b>' +
      '<span>この文書と、その抜き書きが消えます</span></span></button>',
    (el) => {
      $('#ds-open', el).onclick = () => { dismissSheetDOM(); openDoc(id); };
      $('#ds-book', el).onclick = async () => {
        const f = (await DB.get('files', id)) || { id };
        if (!f.chapters) { f.chapters = mdToChapters(f.md || '', d.title); await DB.put('files', f); }
        const counts = chapChars(f.chapters);
        Object.assign(d, { chapChars: counts, chars: counts.reduce((a, c) => a + c, 0), mood: 'memo', vertical: false, status: 'stack', paraFix: 1 });
        delete d.shelf;
        await DB.del('marks', id);   // スクロールの位置は、ページの位置としては使えない
        await putBookSafe(d); await loadBooks(); closeSheet(); render();
        toast('本として棚に移しました');
      };
      $('#ds-del', el).onclick = async () => {
        if (!(await confirmSheet('「' + d.title + '」を消しますか', '本文も、この文書の抜き書きも消えます。元に戻せません。', '消す', true))) return;
        for (const n of ns) await Notes.remove(n.id);
        await removeBook(id);
        await loadBooks(); render(); toast('消しました');
      };
    });
}

// ---- 文書を読む画面 -------------------------------------------------
// 紙の文書のように読む。上に題名と日付の柱、本文は明朝（欧文は Times 系）の両端揃え。
// 読み方は2つ：スクロール（1枚の長い紙）／めくる（ページ。幅があれば2段組み、下にページ番号）。
// 選んだ文字に蛍光ペン（黄・桃）か青ペンの線を引ける。印にはメモを付けられる。
const D = { open: false, doc: null, md: null, html: '', hl: [], saveT: null, sel: '', selHead: '', selHl: null, page: 0, pages: 1, step: 1, mode: 'scroll' };
function docEls() {
  return {
    root: $('#doc'), body: $('#d-body'), scroll: $('#d-scroll'), view: $('#d-view'), bar: $('#d-bar'),
    title: $('#d-title'), sel: $('#d-sel'), foot: $('#d-foot'), mtitle: $('#d-mtitle'), mdate: $('#d-mdate'),
  };
}

// 見え方は端末ごと（localStorage）。読み方を選んでいなければ、幅のある画面（タブレット）はめくる、スマホはスクロール。
const DOC_LOOK = { paper: 'paper', fs: 17, fam: 'serif', mode: '' };
function docLook() {
  let v = null;
  try { v = JSON.parse(localStorage.getItem('pocha.doc') || 'null'); } catch {}
  const l = Object.assign({}, DOC_LOOK, v || {});
  if (!l.mode) l.mode = innerWidth >= 700 ? 'page' : 'scroll';
  return l;
}
function applyDocLook(l) {
  const e = docEls();
  e.root.dataset.paper = l.paper;
  e.root.dataset.fam = l.fam;
  e.root.dataset.mode = D.mode = l.mode;
  e.root.style.setProperty('--dfs', l.fs + 'px');
}
function tintDoc() {
  const e = docEls();
  Paper.tint(getComputedStyle(D.mode === 'page' || e.root.dataset.chrome === 'off' ? e.scroll : $('.dtop', e.root)).backgroundColor);
}

// 本文を描いて、印を引く（印を足した・消したときもここから描き直す）
function paintDoc() {
  const e = docEls();
  e.body.innerHTML = D.md != null ? MdView.render(D.md) : MdView.sanitize(D.html);
  MdView.decorate(e.body);
  MdView.paintHl(e.body, D.hl);
}

// 今どこまで読んだか（0〜1）
function docRatio() {
  const e = docEls();
  if (D.mode === 'page') return D.pages > 1 ? D.page / (D.pages - 1) : 1;
  const max = e.scroll.scrollHeight - e.scroll.clientHeight;
  return max > 0 ? Math.min(1, e.scroll.scrollTop / max) : 1;
}

// めくるときのページ割り。CSS の段組みで横に流し、1ページぶん（幅＋段間）ずつ送る。
function layoutDoc(ratio) {
  const e = docEls(), b = e.body;
  if (D.mode !== 'page') {
    b.style.height = b.style.columnCount = b.style.columnGap = b.style.transform = '';
    e.foot.textContent = '';
    requestAnimationFrame(() => {
      e.scroll.scrollTop = (ratio || 0) * Math.max(0, e.scroll.scrollHeight - e.scroll.clientHeight);
      paintDocBar();
    });
    return;
  }
  const W = e.view.clientWidth, H = e.view.clientHeight;
  const two = W >= 640;
  const G = two ? 48 : 40;
  b.style.height = H + 'px';
  b.style.columnCount = two ? 2 : 1;
  b.style.columnGap = G + 'px';
  D.step = W + G;
  D.pages = Math.max(1, Math.round((b.scrollWidth + G) / D.step));
  goDocPage(Math.round((ratio || 0) * (D.pages - 1)), true);
}

function goDocPage(i, quiet) {
  const e = docEls();
  D.page = Math.max(0, Math.min(D.pages - 1, i));
  e.body.style.transform = 'translateX(' + (-D.page * D.step) + 'px)';
  e.foot.textContent = (D.page + 1) + ' / ' + D.pages;
  paintDocBar();
  if (!quiet) { clearTimeout(D.saveT); D.saveT = setTimeout(saveDocPos, 600); }
}

// 見出しなどの要素へ飛ぶ（どちらの読み方でも）
function docJump(el) {
  if (!el) return;
  const e = docEls();
  if (D.mode === 'page') {
    const x = el.getBoundingClientRect().left - e.body.getBoundingClientRect().left;
    goDocPage(Math.floor((x + 2) / D.step));
  } else {
    e.scroll.scrollTo({ top: el.getBoundingClientRect().top - e.scroll.getBoundingClientRect().top + e.scroll.scrollTop - 12, behavior: 'smooth' });
  }
}

async function openDoc(id, opt = {}) {
  let d = S.all.find((x) => x.id === id);
  if (!d) return;
  // PDF はまずページの画面で開く。文字で読むのは、そこから「テキスト」を押したとき（swap）
  if (d.kind === 'pdf' && !opt.swap) { openPdf(id); return; }
  if (!opt.swap) d = await freshen(d);
  const file = await DB.get('files', id);
  if (!file) { toast('本文が見つかりません'); return; }
  if (D.open) await saveDocPos();          // 文書の中のリンクから別の文書へ
  const e = docEls();
  const m = await markOf(id);
  D.doc = d;
  D.md = file.md != null ? file.md : null;
  D.html = D.md == null ? (file.chapters || []).map((c) => c.html).join('') : '';
  D.hl = Array.isArray(m.hl) ? m.hl : [];
  e.title.textContent = e.mtitle.textContent = d.title;
  const day = new Date(d.added || Date.now());
  e.mdate.textContent = (D.md && MdView.docDate(D.md)) ||
    day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0');
  e.sel.hidden = true; D.sel = ''; D.selHl = null;
  const first = !D.open && !opt.swap;
  D.open = true;
  e.root.hidden = false;
  $('#d-pdf').hidden = d.kind !== 'pdf';
  applyDocLook(docLook());
  e.root.dataset.chrome = D.mode === 'page' ? 'off' : 'on';
  paintDoc();
  if (first) pushReaderHistory();
  tintDoc();
  // 書体の読み込みが後から終わると行の高さが変わるので、そのときは割り直す
  if (document.fonts && document.fonts.status !== 'loaded') {
    document.fonts.ready.then(() => { if (D.open && D.doc === d) layoutDoc(docRatio()); });
  }
  requestAnimationFrame(() => {
    layoutDoc(opt.heading ? 0 : (m.y || 0));
    if (opt.heading) {
      const h = MdView.headings(e.body).find((x) => x.text.includes(opt.heading));
      if (h) requestAnimationFrame(() => docJump($('#' + h.id, e.body)));
    }
  });
  d.opened = Date.now();
  await putBookSafe(d);
}

function paintDocBar() {
  docEls().bar.style.width = Math.round(docRatio() * 100) + '%';
}

function saveDocPos() {
  if (!D.doc) return;
  clearTimeout(D.saveT);
  const y = docRatio(), id = D.doc.id, hl = D.hl;
  // PDF のページの位置（pg）などは残したまま、文書の位置と印だけ書く
  return DB.get('marks', id).then((old) => DB.put('marks', Object.assign({}, old || {}, { id, ch: 0, off: 0, pct: y, y, hl, lastLine: '', updated: Date.now() })));
}

// DOM・状態を片づけるだけ。history には触らない（popstate から呼ぶ用）。
function closeDocUI() {
  if (!D.open) return;
  if (TTS.where === 'doc') ttsStop();
  saveDocPos();
  const e = docEls();
  e.root.hidden = true;
  e.body.innerHTML = '';
  e.body.style.transform = '';
  D.open = false; D.doc = null; D.sel = ''; D.hl = [];
  applyChrome();
  loadBooks().then(render);
}
// 「戻る」ボタン・Esc から。積んだ history をその場で1つ消費する。
function closeDoc() {
  if (!D.open) return;
  const st0 = history.state;
  closeDocUI();
  if (st0 && (st0.layer === 'reader' || st0.layer === 'reader-sheet')) goBack();
}

function docTocSheet() {
  const e = docEls();
  const hs = MdView.headings(e.body);
  const marks = D.hl.length;
  sheet('<h3>目次</h3>' + (hs.length
    ? hs.map((h) => '<button class="item toc-l' + Math.min(h.lv, 4) + '" data-h="' + h.id + '"><span class="mark">·</span><span><b>' + esc(h.text) + '</b></span></button>').join('')
    : '<div class="empty">見出しがありません</div>') +
    (marks ? '<div class="h">引いた印</div>' + D.hl.map((h) =>
      '<button class="item" data-m="' + h.id + '"><span class="mark"><i class="sw sw-' + (h.c || 'y') + '"></i></span><span><b style="font-weight:400">' +
      esc(h.t.slice(0, 60)) + (h.t.length > 60 ? '…' : '') + '</b>' + (h.memo ? '<span>✎ ' + esc(h.memo.slice(0, 50)) + '</span>' : '') + '</span></button>').join('') : ''),
    (el) => {
      $$('[data-h]', el).forEach((x) => { x.onclick = () => { closeSheet(); docJump($('#' + x.dataset.h, e.body)); }; });
      $$('[data-m]', el).forEach((x) => { x.onclick = () => { closeSheet(); docJump($('mark[data-hl="' + x.dataset.m + '"]', e.body)); }; });
    });
}

function docLookSheet() {
  const l = docLook();
  const seg = (key, opts) => '<div class="seg dlk" data-k="' + key + '">' + opts.map(([v, label]) =>
    '<button data-v="' + v + '" aria-pressed="' + (String(l[key]) === String(v)) + '">' + label + '</button>').join('') + '</div>';
  sheet('<h3>見え方</h3>' +
    '<div class="h">読み方</div>' + seg('mode', [['page', 'めくる'], ['scroll', 'スクロール']]) +
    '<div class="h">紙</div>' + seg('paper', [['paper', '紙'], ['sepia', 'セピア'], ['dark', '黒'], ['app', 'アプリと同じ']]) +
    '<div class="h">文字の大きさ</div>' + seg('fs', [[15, '小'], [17, '中'], [19, '大'], [22, '特大']]) +
    '<div class="h">書体</div>' + seg('fam', [['serif', '明朝'], ['sans', 'ゴシック']]),
    (el) => {
      $$('.dlk button', el).forEach((b) => {
        b.onclick = () => {
          const key = b.parentElement.dataset.k;
          const now = docLook();
          now[key] = key === 'fs' ? +b.dataset.v : b.dataset.v;
          try { localStorage.setItem('pocha.doc', JSON.stringify(now)); } catch {}
          $$('button', b.parentElement).forEach((x) => x.setAttribute('aria-pressed', x === b));
          // 読み方・文字の大きさを変えても、読んでいた所を保つ
          const y = docRatio();
          applyDocLook(now);
          docEls().root.dataset.chrome = 'on';
          tintDoc();
          requestAnimationFrame(() => layoutDoc(y));
        };
      });
    });
}

// 見出しの下にある文を抜き書きしたとき、どの見出しの下かを控える
function docHeadingOf(node) {
  const body = docEls().body;
  let n = node && node.nodeType === 3 ? node.parentElement : node;
  while (n && n.parentElement !== body) n = n.parentElement;
  for (; n; n = n.previousElementSibling) if (/^H[1-4]$/.test(n.tagName)) return n.textContent.trim();
  return '';
}

// 印を足す・変える・消したあと。描き直して、今のページに戻す。
async function refreshHl() {
  const y = docRatio();
  const page = D.page;
  paintDoc();
  if (D.mode === 'page') { layoutDoc(y); goDocPage(page, true); } else paintDocBar();
  await saveDocPos();
}

function hlSheet(id) {
  const h = D.hl.find((x) => x.id === id);
  if (!h) return;
  const sw = (c, label) => '<button data-c="' + c + '" aria-pressed="' + ((h.c || 'y') === c) + '"><i class="sw sw-' + c + '"></i> ' + label + '</button>';
  sheet('<h3>引いた印</h3>' +
    '<p class="hlq">' + esc(h.t.slice(0, 200)) + (h.t.length > 200 ? '…' : '') + '</p>' +
    '<div class="seg hlc">' + sw('y', '黄') + sw('p', '桃') + sw('b', '青ペン') + '</div>' +
    '<label class="field"><span>メモ（余白の書き込み）</span><textarea id="hl-memo" rows="3" placeholder="例：企画に使えるか？">' + esc(h.memo || '') + '</textarea></label>' +
    '<div class="actions"><button class="btn" id="hl-note">抜き書きにする</button><button class="btn danger" id="hl-del">消す</button><button class="btn primary" id="hl-ok">閉じる</button></div>',
    (el) => {
      $$('.hlc button', el).forEach((b) => {
        b.onclick = async () => {
          h.c = b.dataset.c;
          $$('.hlc button', el).forEach((x) => x.setAttribute('aria-pressed', x === b));
          await refreshHl();
        };
      });
      const keepMemo = async () => {
        const v = $('#hl-memo', el).value.trim();
        if (v === (h.memo || '')) return;
        h.memo = v;
        await refreshHl();
      };
      $('#hl-ok', el).onclick = async () => { await keepMemo(); closeSheet(); };
      $('#hl-note', el).onclick = async () => {
        await keepMemo();
        const el0 = $('mark[data-hl="' + h.id + '"]', docEls().body);
        await Notes.add({ bookId: D.doc.id, bookTitle: D.doc.title, chapter: el0 ? docHeadingOf(el0) : '', quote: h.t, note: h.memo || '' });
        closeSheet(); toast('抜き書きにしました');
      };
      $('#hl-del', el).onclick = async () => {
        D.hl = D.hl.filter((x) => x !== h);
        closeSheet(); await refreshHl(); toast('印を消しました');
      };
    });
}

function bindDocView() {
  const e = docEls();
  $('#d-close').onclick = closeDoc;
  $('#d-toc').onclick = docTocSheet;
  $('#d-look').onclick = docLookSheet;
  $('#d-pdf').onclick = async () => {   // 文字で読んでいる PDF を、ページの画面に戻す
    const id = D.doc && D.doc.id;
    if (!id) return;
    if (TTS.where === 'doc') ttsStop();
    await saveDocPos();
    const e2 = docEls();
    e2.root.hidden = true; e2.body.innerHTML = ''; e2.body.style.transform = '';
    D.open = false; D.doc = null; D.hl = [];
    openPdf(id, { swap: true });
  };
  $('#d-tts').onclick = () => (TTS.on && TTS.where === 'doc' ? ttsStop() : ttsStart('doc'));
  e.scroll.addEventListener('scroll', () => {
    if (D.mode === 'page') { if (e.scroll.scrollTop) e.scroll.scrollTop = 0; return; }
    paintDocBar();
    clearTimeout(D.saveT);
    D.saveT = setTimeout(saveDocPos, 600);
  }, { passive: true });

  // めくる：左右の3分の1を押す／横に払う。真ん中で上の帯を出し入れ。
  // 文字を選んでいる最中の押下は、選択を消すだけでページは送らない。
  let down = null;
  e.view.addEventListener('pointerdown', (ev) => {
    const s = getSelection();
    down = { x: ev.clientX, y: ev.clientY, sel: !!(s && !s.isCollapsed), t: Date.now() };
  });
  e.view.addEventListener('pointerup', (ev) => {
    if (!down || D.mode !== 'page') return;
    const dx = ev.clientX - down.x, dy = ev.clientY - down.y;
    if (!down.sel && Math.abs(dx) > 50 && Math.abs(dy) < 60 && Date.now() - down.t < 700) {
      down.swiped = true;
      goDocPage(D.page + (dx < 0 ? 1 : -1));
    }
  });
  e.view.addEventListener('click', (ev) => {
    const d0 = down; down = null;
    if (!D.open || (d0 && (d0.sel || d0.swiped))) return;
    const s = getSelection();
    if (s && !s.isCollapsed) return;
    if (ev.target.closest('a[data-note], a[href]')) return;
    const m = ev.target.closest('mark.hl');
    if (m) { hlSheet(m.dataset.hl); return; }
    if (D.mode !== 'page') return;
    const r = e.view.getBoundingClientRect();
    const x = (ev.clientX - r.left) / r.width;
    if (x < 1 / 3) goDocPage(D.page - 1);
    else if (x > 2 / 3) goDocPage(D.page + 1);
    else { e.root.dataset.chrome = e.root.dataset.chrome === 'off' ? 'on' : 'off'; tintDoc(); }
  });

  // 文書の中のリンク。[[ノート]] は同じ名前の文書を開く。#見出し はその見出しへ
  e.body.addEventListener('click', (ev) => {
    const a = ev.target.closest('a[data-note]');
    if (!a) return;
    ev.preventDefault();
    const name = a.dataset.note, head = a.dataset.heading;
    if (!name) {
      const h = MdView.headings(e.body).find((x) => x.text.includes(head));
      if (h) docJump($('#' + h.id, e.body));
      return;
    }
    const low = name.toLowerCase();
    const hit = S.docs.find((d) => d.title.toLowerCase() === low) ||
      S.docs.find((d) => (d.source || '').toLowerCase().endsWith('/' + low + '.md'));
    if (hit) openDoc(hit.id, { heading: head });
    else toast('「' + name + '」は文書にありません');
  });

  // 文字を選ぶと、蛍光ペンと抜き書きの帯を出す。押したときには選択が消えている端末があるので、選んだ時点で控える
  document.addEventListener('selectionchange', () => {
    if (!D.open) return;
    const s = getSelection();
    const ok = s && !s.isCollapsed && s.rangeCount && e.body.contains(s.anchorNode) && e.body.contains(s.focusNode);
    const t = ok ? s.toString().trim() : '';
    if (t) {
      D.sel = t;
      D.selHead = docHeadingOf(s.anchorNode);
      D.selHl = MdView.rangeToHl(e.body, s.getRangeAt(0));
      D.selWord = selWord(e.body);
    }
    e.sel.hidden = !t;
  });
  $$('button', e.sel).forEach((b) => b.addEventListener('pointerdown', (ev) => ev.preventDefault()));   // 押した瞬間に選択を消さない
  $$('[data-c]', e.sel).forEach((b) => {
    b.onclick = async () => {
      if (!D.selHl || !D.selHl.t.trim()) return;
      D.hl.push({ id: DB.uid('h'), t: D.selHl.t, pre: D.selHl.pre, c: b.dataset.c, at: Date.now() });
      getSelection().removeAllRanges();
      e.sel.hidden = true; D.sel = ''; D.selHl = null;
      await refreshHl();
    };
  });
  $('#d-dict').onclick = () => dictSheet(D.selWord);
  $('#d-note').onclick = async () => {
    if (!D.sel || !D.doc) return;
    await Notes.add({ bookId: D.doc.id, bookTitle: D.doc.title, chapter: D.selHead || '', quote: D.sel });
    getSelection().removeAllRanges();
    e.sel.hidden = true; D.sel = '';
    toast('抜き書きにしました');
  };

  // 回転・幅の変化でページを割り直す
  let rsT = null;
  addEventListener('resize', () => {
    if (!D.open) return;
    clearTimeout(rsT);
    const y = docRatio();
    rsT = setTimeout(() => layoutDoc(y), 200);
  });
  document.addEventListener('keydown', (ev) => {
    if (!D.open || sheetEl || D.mode !== 'page') return;
    if (ev.key === 'ArrowRight' || ev.key === 'PageDown' || ev.key === ' ') { ev.preventDefault(); goDocPage(D.page + 1); }
    if (ev.key === 'ArrowLeft' || ev.key === 'PageUp') { ev.preventDefault(); goDocPage(D.page - 1); }
  });
}

// 前の版では Markdown も本として棚に入っていた。短いもの（文書向き）を一度だけ「文書」へ移す。
// 見本（使い方の文章）と、紙・Kindle は動かさない。
async function classifyDocs() {
  if (await DB.setting('docsV1')) return 0;
  let n = 0;
  for (const b of S.books) {
    if (b.kind !== 'md' || b.manual || b.author === '見本' || (b.chars || 0) >= DOC_MAX) continue;
    const f = await DB.get('files', b.id);
    b.shelf = 'doc';
    b.snip = plain(((f && f.chapters) || []).map((c) => c.html).join(' ')).replace(/\s+/g, ' ').trim().slice(0, 90);
    await putBookSafe(b);
    n++;
  }
  await DB.setting('docsV1', true);
  if (n) await loadBooks();
  return n;
}

// ---------------------------------------------------------------- 画面切替
// 下に引っ張って更新したときに、見ていた画面へ戻ってくるようにする。
// 端末ごとの見た目の話なので localStorage に置く。読めない環境でも困らない。
const VIEWS = ['now', 'shelf', 'docs', 'notes', 'log'];
function remember() {
  // 見ていた画面は、引っ張って更新したとき（同じ起動のあいだ）だけ戻す。アプリを開き直したらホーム。
  try { sessionStorage.setItem('pocha.v', S.view); } catch {}
  try { localStorage.setItem('pocha.view', 'now/' + S.shelfTab + '/' + S.shelfSort + '/' + S.docSort + '/' + S.shelfView); } catch {}
}
function recallView() {
  let v = '';
  try { v = localStorage.getItem('pocha.view') || ''; } catch {}
  const [, tab, sort, dsort, sview] = v.split('/');
  let view = '';
  try { view = sessionStorage.getItem('pocha.v') || ''; } catch {}
  if (VIEWS.includes(view)) S.view = view;
  if (sview === 'grid' || sview === 'list') S.shelfView = sview;
  if (SHELF_TABS[tab]) S.shelfTab = tab;
  if (SORTS[sort]) S.shelfSort = sort;
  if (DOC_SORTS[dsort]) S.docSort = dsort;
}

function render() {
  $('#v-now').hidden = S.view !== 'now';
  $('#v-shelf').hidden = S.view !== 'shelf';
  $('#v-notes').hidden = S.view !== 'notes';
  $('#v-log').hidden = S.view !== 'log';
  $('#v-docs').hidden = S.view !== 'docs';
  $('#btn-search').hidden = true;   // 棚の中に検索欄を置いたので、上の虫めがねは使わない
  $('#top-title').textContent = { now: 'ぽちゃ文庫', shelf: '棚', docs: '文書', notes: '抜き書き', log: '記録' }[S.view];
  $$('#tabs button').forEach((b) => b.setAttribute('aria-current', b.dataset.view === S.view));
  ({ now: renderNow, shelf: renderShelf, docs: renderDocs, notes: renderNotes, log: renderLog })[S.view]();
}

function searchSheet() {
  sheet('<h3>棚を探す</h3><label class="field"><input type="text" id="sq" placeholder="題名・著者" autocomplete="off"></label><div id="sr"></div>',
    (el) => {
      const q = $('#sq', el), out = $('#sr', el);
      q.oninput = () => {
        const v = q.value.trim();
        if (!v) { out.innerHTML = ''; return; }
        const hit = S.books.filter((b) => (b.title + ' ' + (b.author || '')).includes(v)).slice(0, 30);
        out.innerHTML = hit.length ? hit.map((b) =>
          '<button class="item" data-id="' + b.id + '"><span class="mark">·</span><span><b>' + esc(b.title) + '</b>' +
          '<span>' + esc(b.author || '') + ' · ' + STATUS[b.status] + '</span></span></button>').join('')
          : '<div class="empty">見つかりません</div>';
        // シート→シートの差し替え。history を戻さず、そのまま次のシートに繋げる。
        $$('.item', out).forEach((x) => { x.onclick = () => { dismissSheetDOM(); bookSheet(x.dataset.id); }; });
      };
      q.focus();
    });
}

// ---------------------------------------------------------------- 起動
async function boot() {
  await DB.open();
  const chrome = await DB.setting('chrome');
  if (chrome) Object.assign(S.chrome, chrome);
  const paper = await DB.setting('paper');
  if (paper) S.paper = Object.assign(Paper.defaults(), paper);
  S.legacy = Object.assign({}, S.paper);   // 前の版の「全体で1つ」の設定。前から読んでいる本を開くときに使う
  // 前回の設定がまだ無ければ、前の版の設定と最後に開いた本から作る
  if (!(await DB.setting('lastLayout')) && paper) await DB.setting('lastLayout', { s: S.legacy, from: await DB.setting('lastBook') });
  applyChrome();
  Font.install().catch(() => {});
  await Stats.load();
  await loadBooks();
  await classifyDocs();
  await settleStatus();
  recallView();
  render();

  bindDocView();
  bindPdfView();
  $$('#tabs button').forEach((b) => {
    b.onclick = () => { S.view = b.dataset.view; remember(); render(); };
  });
  $('#btn-gear').onclick = gearSheet;
  $('#btn-search').onclick = searchSheet;
  // input を空にするのは取り込みが終わってから。先に空にすると
  // ファイルの参照が外れて、2件目以降が NotReadableError で読めなくなる。
  $('#pick').onchange = async (e) => {
    const files = [...e.target.files];
    try { await importFiles(files); } finally { e.target.value = ''; }
  };
  $('#pickdir').onchange = async (e) => {
    const files = [...e.target.files].filter((f) => Folder.BOOK_EXT.test(f.name));
    if (!files.length) { e.target.value = ''; toast('本の形式のファイルがありませんでした'); return; }
    try { await importFiles(files); } finally { e.target.value = ''; }
  };

  // 読書画面
  // .zones のボタンは pointer-events:none にして本文（#rflow）にタップ／
  // ドラッグを通す（長押し選択のため）。ページ送りの判定は #stage の
  // click 側で、x 座標から a/ui/b の帯を割り出してやる。
  const uiOpen = () => !$('#rtop').hidden || !$('#toc').hidden;
  const stage = $('#stage');
  const onStageTap = async (ev) => {
    if (!R.open || !R.pager) return;
    if (ev.target.closest('#rtop,#rbot,#toc,#selbar')) return;   // 操作 UI の上のタップはそちらに任せる
    if (R.dragged) return;                                       // 指でずらした直後のタップは送らない
    // 選択を解くためのタップでは送らない。押した瞬間に選択は消えるので、
    // click の時点ではなく pointerdown の時点で選んでいたかを見る。
    if (selAtDown || getSelection().toString()) { selAtDown = false; return; }
    const r = stage.getBoundingClientRect();
    const x = ev.clientX - r.left;
    const which = x < r.width / 3 ? 'a' : x > (r.width * 2 / 3) ? 'b' : 'ui';
    if (which === 'ui') {
      if (!$('#toc').hidden) { $('#toc').hidden = true; hideUI(); return; }
      toggleUI();
      return;
    }
    // 操作を出している間は、どこを触っても片づけるだけ。送らない。
    if (uiOpen()) { $('#toc').hidden = true; hideUI(); return; }
    // 縦組みは右から左へ進むので、左のタップが「次」になる
    const fwd = S.paper.dir === 'v' ? (which === 'a') : (which === 'b');
    await turn(fwd ? 1 : -1);
  };
  let selAtDown = false;
  stage.addEventListener('pointerdown', () => { selAtDown = !!getSelection().toString(); }, true);
  stage.addEventListener('click', onStageTap);
  stage.addEventListener('pointerdown', dragStart);
  stage.addEventListener('pointermove', dragMove, { passive: false });
  stage.addEventListener('pointerup', dragEnd);
  stage.addEventListener('pointercancel', dragEnd);
  $('#r-close').onclick = closeReader;
  $('#r-toc').onclick = tocOpen;
  $('#sel-note').onclick = saveSelection;
  $('#r-tts').onclick = () => { hideUI(); ttsStart('book'); };
  $('#sel-tts').onclick = () => { $('#selbar').hidden = true; ttsStart('book'); };
  $('#sel-dict').onclick = () => { const w = selWord($('#rflow')); if (w) { $('#selbar').hidden = true; dictSheet(w); } };
  $('#sel-cancel').onclick = () => { getSelection().removeAllRanges(); $('#selbar').hidden = true; };
  document.addEventListener('selectionchange', onSelChange);

  document.addEventListener('keydown', (e) => {
    if (D.open && e.key === 'Escape' && !sheetEl) { closeDoc(); return; }
    if (P.open && e.key === 'Escape' && !sheetEl) { closePdf(); return; }
    if (!R.open) return;
    if (e.key === 'Escape') { if (!$('#toc').hidden) { $('#toc').hidden = true; return; } if (!$('#rtop').hidden) { hideUI(); return; } closeReader(); }
    if (e.key === 'ArrowLeft') turn(S.paper.dir === 'v' ? 1 : -1);
    if (e.key === 'ArrowRight') turn(S.paper.dir === 'v' ? -1 : 1);
    if (e.key === ' ') { e.preventDefault(); turn(1); }
  });

  let rsT = null;
  addEventListener('resize', () => {
    if (!R.open || !R.pager) return;
    clearTimeout(rsT);
    const off = R.pager.offsetAt(R.pager.i);
    rsT = setTimeout(() => { R.pager.layout(); R.pager.go(R.pager.pageOf(off)); paintFoot(); }, 160);
  });

  document.addEventListener('visibilitychange', () => {
    // 隠れたら、そこまでの読書時間を区切りとして sessions に保存しておく
    // （iOS でバックグラウンドのまま OS に落とされても、この分は消えない）。
    // 戻ってきたら resume するだけで、id は同じまま計り直す。end() や
    // pagehide と合わせても、同じ id を上書きするだけなので二重には数えない。
    if (document.hidden) { Stats.checkpoint(); R.turnAt = Date.now(); if (Drive.hasToken()) syncLibrary(); }
    else { Stats.resume(); R.turnAt = Date.now(); }
  });
  addEventListener('pagehide', () => { const s = Stats.end(); if (s && R.book) Stats.publishToDesk(R.book.title, s.ms); });

  // 前の版で取り込んだ本の段落を切り直す（1回だけ。済んだ本は paraFix で飛ばす）
  setTimeout(() => repairParagraphs(), 1500);
  setTimeout(() => fillKana().catch(() => {}), 2500);
  setTimeout(() => installBuiltins().catch((e) => console.warn('同梱の本', e)), 800);
  dropFetchedCovers().catch((e) => console.warn('表紙の後片づけ', e));

  // Android の「戻る」など、こちらから history.back() を呼ばずに届く popstate。
  // 「今の history.state に対して、開いたままなのはおかしいもの」だけを閉じる。
  // history 操作はしない（ブラウザがもう動かしたあとに届くイベントのため）。
  addEventListener('popstate', (ev) => {
    const layer = ev.state && ev.state.layer;
    if (selfBack > 0) {
      // 自分で戻したぶん。画面はもう閉じてある。ただし back() は非同期なので、
      // 閉じた直後に次のシート（確認→進捗など）が開いていると、その分の履歴が
      // 今の戻しで消えている。開いている物に合わせて積み直す。
      selfBack--;
      if (sheetEl && layer !== 'sheet' && layer !== 'reader-sheet') {
        history.pushState({ layer: (R.open || D.open || P.open) ? 'reader-sheet' : 'sheet' }, '');
      } else if (!sheetEl && (R.open || D.open || P.open) && layer !== 'reader') {
        history.pushState({ layer: 'reader' }, '');
      }
      return;
    }
    if (sheetEl && layer !== 'sheet' && layer !== 'reader-sheet') dismissSheetDOM();
    if (R.open && layer !== 'reader' && layer !== 'reader-sheet') closeReaderUI();
    if (D.open && layer !== 'reader' && layer !== 'reader-sheet') closeDocUI();
    if (P.open && layer !== 'reader' && layer !== 'reader-sheet') closePdfUI();
  });

  // OneDrive の認証から戻ってきていたら受け取って、開いていたシートを開き直す
  try {
    const r = await OneDrive.finishSignIn();
    if (r) {
      const reopen = await DB.setting('cloudReopen');
      await DB.del('settings', 'cloudReopen');
      if (r.ok) { toast('OneDrive につながりました'); if (reopen === 'onedrive') cloudSheet(OneDrive); }
      else toast('OneDrive につなげませんでした: ' + r.message);
    }
  } catch (e) { console.warn(e); }

  await importFromShare();

  DB.persist();
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
}

boot();
