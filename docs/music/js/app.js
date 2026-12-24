// 画面まわりと全体の制御。
import * as db from './db.js';
import { readTags, readDuration, readDurationFast } from './tags.js';
import * as P from './player.js';
import { smartOrder } from './shuffle.js';
import * as drive from './drive.js';
import * as art from './art.js';

const APP_VERSION = '1.10.0';

/* ============================ 見た目（テーマ・アクセント・フォント） ============================
   色は CSS 変数を通して body[data-theme] / body[data-accent] / body[data-font] で切り替える。
   ここに持つ表は、ダイアログの見本（実際の配色）を出すためのもの。 */
const THEMES = [
  { id: 'sumi', name: '墨', bg: '#0b0b0d', surface: '#1c1c21', tx: '#f2f2f4' },
  { id: 'kiri', name: '霧', bg: '#16181c', surface: '#272b31', tx: '#e3e6ea' },
  { id: 'hai', name: '灰', bg: '#1a1a1a', surface: '#2b2b2b', tx: '#ededed' },
  { id: 'aitetsu', name: '藍鉄', bg: '#0e1319', surface: '#1d252f', tx: '#e6ebf1' },
  { id: 'kinari', name: '生成り', bg: '#f5f3ef', surface: '#ebe7e0', tx: '#26231f' },
  { id: 'hakuji', name: '白磁', bg: '#ffffff', surface: '#f3f3f5', tx: '#17171a' },
];
const ACCENTS = [
  { id: 'kohaku', name: '琥珀', c: '#d79a5f' },
  { id: 'sabi', name: '錆', c: '#c1705a' },
  { id: 'koke', name: '苔', c: '#839472' },
  { id: 'fuji', name: '藤', c: '#9b8fc2' },
  { id: 'toki', name: '鴇', c: '#cd8f9a' },
  { id: 'asagi', name: '浅葱', c: '#6f9ba3' },
  { id: 'ai', name: '藍', c: '#7f90b4' },
  { id: 'karashi', name: '芥子', c: '#bda55f' },
  { id: 'kuwa', name: '桑', c: '#a9808f' },
  { id: 'mono', name: 'モノクロ', c: null },
];
const FONTS = [
  { id: 'system', name: 'システム標準', family: '-apple-system, "Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", Roboto, sans-serif' },
  { id: 'gothic', name: 'ゴシック', family: '"Noto Sans JP", "Hiragino Kaku Gothic ProN", "Yu Gothic", Meiryo, sans-serif' },
  { id: 'mincho', name: '明朝', family: '"Noto Serif JP", "Hiragino Mincho ProN", "Yu Mincho", YuMincho, serif' },
  { id: 'maru', name: '丸ゴシック', family: '"Hiragino Maru Gothic ProN", "M PLUS Rounded 1c", "Noto Sans JP", sans-serif' },
];

function applyAppearance() {
  const theme = db.setting('theme', 'sumi');
  const accent = db.setting('accent', 'kohaku');
  const font = db.setting('font', 'system');
  // <html> と <body> の両方に印を付ける。<html> に無いと、スクロールして
  // body の箱（画面1枚分）を超えたところで既定の色が見えてしまう。
  for (const el of [document.documentElement, document.body]) {
    el.dataset.theme = theme;
    el.dataset.accent = accent;
    el.dataset.font = font;
  }
  // Android の通知バーの色をテーマに合わせる
  const t = THEMES.find((x) => x.id === theme) || THEMES[0];
  if (db.setting('themeBg', null) !== t.bg) db.setSetting('themeBg', t.bg); // sw.js が manifest の色に使う
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.setAttribute('content', t.bg);
  const cs = document.querySelector('meta[name=color-scheme]');
  if (cs) cs.setAttribute('content', t.id === 'kinari' || t.id === 'hakuji' ? 'light' : 'dark');
  // アプリアイコン（favicon / ホーム画面用）をテーマ・アクセントに合わせて作り直す。
  // 描画は少し重いので、画面の表示は待たせない（失敗しても既存の PNG のままになるだけ）。
  updateAppIcon().catch(() => {});
}

/* ============================ アプリアイコンをテーマ・アクセントに合わせて作る ============================
   ホーム画面に追加済みの PWA のアイコンは、追加した時点で端末に焼き付いてしまい、
   manifest.json や <link> の差し替えだけでは変わらない。変わるのは、
   manifest が指す URL の「中身」が変わったとき（Service Worker がその URL への
   リクエストに応答するときに差し替える）。ここではその中身（PNG の Blob）を作る。 */

// #rrggbb / rgb(r,g,b) のどちらでも [r,g,b] に変換する
function parseColorToRgb(str) {
  str = String(str || '').trim();
  let m = str.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (m) {
    let hex = m[1];
    if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
    const num = parseInt(hex, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }
  m = str.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return [0, 0, 0];
}
function rgbToHex([r, g, b]) {
  const h = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${h(r)}${h(g)}${h(b)}`;
}
function relLuminance([r, g, b]) {
  const f = (c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  const [rl, gl, bl] = [f(r), f(g), f(b)];
  return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
}
function contrastOfRgb(a, b) {
  const la = relLuminance(a);
  const lb = relLuminance(b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
}
function mixRgb(a, b, t) {
  return [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t);
}

// 明るいテーマに明るいアクセントだと音符の色が下地に沈むので、
// コントラスト比が 3.0 未満の間は tx（文字色）の方へ 10% ずつ混ぜて補正する。
function ensureIconContrast(noteRgb, bgRgb, txRgb) {
  let cur = noteRgb;
  for (let i = 0; i < 10 && contrastOfRgb(cur, bgRgb) < 3.0; i++) {
    cur = mixRgb(noteRgb, txRgb, (i + 1) * 0.1);
  }
  return cur;
}

// index.html の SVG スプライトにある #i-note の形をそのまま使う（アプリ内アイコンと形を揃える）
function getNotePathAndViewBox() {
  const sym = document.querySelector('#i-note');
  let viewBox = [0, 0, 24, 24];
  let d = null;
  if (sym) {
    const vbAttr = sym.getAttribute('viewBox');
    if (vbAttr) {
      const parts = vbAttr.trim().split(/\s+/).map(Number);
      if (parts.length === 4 && parts.every((n) => Number.isFinite(n))) viewBox = parts;
    }
    const path = sym.querySelector('path');
    if (path) d = path.getAttribute('d');
  }
  return { d, viewBox };
}

// canvas に描いて PNG の Blob を返す
// 音符の形が viewBox いっぱいに描かれているとは限らないので、実際に塗られる範囲
// （インクの外接矩形）を一度だけ測っておく。これを使わないと、アイコンの中で
// 音符が小さく見えたり、中心からずれて見えたりする。
let noteInkCache = null;
function measureNoteInk(d, viewBox) {
  if (noteInkCache) return noteInkCache;
  const M = 160;
  const [vx, vy, vw, vh] = viewBox;
  const sc = M / Math.max(vw, vh);
  const c = document.createElement('canvas');
  c.width = M;
  c.height = M;
  const x = c.getContext('2d');
  x.save();
  x.scale(sc, sc);
  x.translate(-vx, -vy);
  x.fillStyle = '#000';
  x.fill(new Path2D(d));
  x.restore();
  const data = x.getImageData(0, 0, M, M).data;
  let minX = M, minY = M, maxX = -1, maxY = -1;
  for (let py = 0; py < M; py++) {
    for (let px = 0; px < M; px++) {
      if (data[(py * M + px) * 4 + 3] > 10) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }
  if (maxX < 0) return (noteInkCache = { x: vx, y: vy, w: vw, h: vh }); // 測れなければ viewBox のまま
  noteInkCache = {
    x: vx + minX / sc,
    y: vy + minY / sc,
    w: (maxX - minX + 1) / sc,
    h: (maxY - minY + 1) / sc,
  };
  return noteInkCache;
}

async function makeIconBlob(size, { bg, note, maskable }) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  if (maskable) {
    // maskable は外周が切り落とされる前提なので、角丸なしで全面を塗る
    ctx.fillRect(0, 0, size, size);
  } else {
    const r = size * 0.22;
    ctx.beginPath();
    ctx.moveTo(r, 0);
    ctx.lineTo(size - r, 0);
    ctx.arcTo(size, 0, size, r, r);
    ctx.lineTo(size, size - r);
    ctx.arcTo(size, size, size - r, size, r);
    ctx.lineTo(r, size);
    ctx.arcTo(0, size, 0, size - r, r);
    ctx.lineTo(0, r);
    ctx.arcTo(0, 0, r, 0, r);
    ctx.closePath();
    ctx.fill();
  }

  const { d, viewBox } = getNotePathAndViewBox();
  if (d) {
    // 実際に塗られる範囲で合わせる。maskable は外周が切り落とされるので小さめに。
    const ink = measureNoteInk(d, viewBox);
    const target = size * (maskable ? 0.36 : 0.46);
    const scale = target / Math.max(ink.w, ink.h);
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.scale(scale, scale);
    ctx.translate(-(ink.x + ink.w / 2), -(ink.y + ink.h / 2));
    ctx.fillStyle = note;
    ctx.fill(new Path2D(d));
    ctx.restore();
  }

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'));
}

// 生成した Blob から object URL を作って <link> と設定画面の見本に反映する。前の URL は revoke する。
const iconObjectUrls = { icon192: null, icon512: null };
function setIconLinks(icon192Blob, icon512Blob) {
  if (icon192Blob) {
    const prev = iconObjectUrls.icon192;
    iconObjectUrls.icon192 = URL.createObjectURL(icon192Blob);
    const link = document.getElementById('favicon');
    if (link) link.href = iconObjectUrls.icon192;
    if (prev) URL.revokeObjectURL(prev);
  }
  if (icon512Blob) {
    const prev = iconObjectUrls.icon512;
    iconObjectUrls.icon512 = URL.createObjectURL(icon512Blob);
    const link = document.getElementById('appleIcon');
    if (link) link.href = iconObjectUrls.icon512;
    if (prev) URL.revokeObjectURL(prev);
  }
  const preview = document.getElementById('iconPreview');
  if (preview && iconObjectUrls.icon192) preview.src = iconObjectUrls.icon192;
}

// いま効いているテーマ・アクセントに合わせてアイコンを作り直す（同じ色なら作り直さない）
async function updateAppIcon() {
  const cs = getComputedStyle(document.documentElement);
  const bgRgb = parseColorToRgb(cs.getPropertyValue('--bg'));
  const txRgb = parseColorToRgb(cs.getPropertyValue('--tx'));
  let noteRgb = parseColorToRgb(cs.getPropertyValue('--acc'));
  noteRgb = ensureIconContrast(noteRgb, bgRgb, txRgb);
  const bg = rgbToHex(bgRgb);
  const note = rgbToHex(noteRgb);
  const key = `${bg}|${note}`;

  let icon192 = null;
  let icon512 = null;
  if (db.setting('iconKey', null) === key) {
    const cached192 = db.setting('icon192', null);
    const cached512 = db.setting('icon512', null);
    if (cached192 instanceof Blob && cached192.size > 0 && cached512 instanceof Blob && cached512.size > 0) {
      icon192 = cached192;
      icon512 = cached512;
    }
  }

  if (!icon192 || !icon512) {
    const [b192, b512, bMask] = await Promise.all([
      makeIconBlob(192, { bg, note, maskable: false }),
      makeIconBlob(512, { bg, note, maskable: false }),
      makeIconBlob(512, { bg, note, maskable: true }),
    ]);
    await Promise.all([
      db.setSetting('icon192', b192),
      db.setSetting('icon512', b512),
      db.setSetting('iconMask512', bMask),
      db.setSetting('iconKey', key),
    ]);
    icon192 = b192;
    icon512 = b512;
  }

  setIconLinks(icon192, icon512);
}

/* ---- ホーム画面へのインストール ----
   Chrome は条件を満たすと beforeinstallprompt をくれるので、それを取っておいて
   設定画面のボタンから出せるようにする。iPhone はこのイベントが無いので手順を案内する。 */
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e;
  if (document.querySelector('#sheetSettings.open')) renderSettings();
});
window.addEventListener('appinstalled', () => {
  installPrompt = null;
  toast('ホーム画面に追加しました');
  if (document.querySelector('#sheetSettings.open')) renderSettings();
});

function isStandalone() {
  return window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
}

/* ============================ 小道具 ============================ */
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2));
const norm = (s) => String(s || '').trim().normalize('NFKC').toLowerCase();
const collator = new Intl.Collator('ja'); // 数千曲を並べ替えるので、都度 localeCompare より速い比較器を使う
const jcmp = (a, b) => collator.compare(String(a || ''), String(b || ''));
const NONE_FOLDER = '__none__'; // フォルダなしの曲をまとめるキー

function fmtTime(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const s = Math.floor(sec % 60);
  const m = Math.floor(sec / 60) % 60;
  const h = Math.floor(sec / 3600);
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}` : `${m}:${String(s).padStart(2, '0')}`;
}
function fmtLong(sec) {
  const m = Math.round((sec || 0) / 60);
  if (m < 60) return `${m}分`;
  return `${Math.floor(m / 60)}時間${m % 60}分`;
}
function fmtSize(b) {
  if (!b) return '0 B';
  const u = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(u.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  return (b / Math.pow(1024, i)).toFixed(i ? 1 : 0) + ' ' + u[i];
}

let toastTimer;
function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}

/* ---- 戻る操作のスタック（Android の戻るボタンにも対応） ---- */
const navStack = [];
function pushNav(close) {
  navStack.push(close);
  history.pushState({ n: navStack.length }, '');
}
function popNav() {
  if (navStack.length) history.back();
}
window.addEventListener('popstate', () => {
  const close = navStack.pop();
  if (close) close();
});

function openSheet(id) {
  const s = $('#' + id);
  s.classList.add('open');
  pushNav(() => s.classList.remove('open'));
}

/* ---- ダイアログ ---- */
function openDialog(html, onmount) {
  $('#dialog').innerHTML = html;
  $('#dialogWrap').hidden = false;
  pushNav(() => {
    $('#dialogWrap').hidden = true;
    $('#dialog').innerHTML = '';
  });
  if (onmount) onmount($('#dialog'));
}
const closeDialog = () => popNav();

function menuDialog(title, options) {
  const anyIcon = options.some((o) => o.icon); // 1つでもアイコンがあれば、無いものにも同じ幅の余白を取って揃える
  const html =
    (title ? `<h3>${esc(title)}</h3>` : '') +
    options
      .map((o, i) => `<div class="opt${o.danger ? ' danger' : ''}${o.sel ? ' sel' : ''}" data-i="${i}">${o.icon ? `<svg><use href="#i-${o.icon}"/></svg>` : anyIcon ? '<svg aria-hidden="true"></svg>' : ''}<span>${esc(o.label)}</span></div>`)
      .join('');
  openDialog(html, (root) => {
    root.querySelectorAll('.opt').forEach((n) =>
      n.addEventListener('click', () => {
        const o = options[+n.dataset.i];
        closeDialog();
        setTimeout(() => o.run && o.run(), 60);
      })
    );
  });
}

function promptDialog(title, value, placeholder) {
  return new Promise((resolve) => {
    let done = false;
    openDialog(
      `<h3>${esc(title)}</h3><div class="pad"><input id="pv" type="text" value="${esc(value || '')}" placeholder="${esc(placeholder || '')}"></div>
       <div class="actions"><button class="btn ghost" id="pc">キャンセル</button><button class="btn primary" id="po">OK</button></div>`,
      (root) => {
        const input = $('#pv', root);
        setTimeout(() => input.focus(), 80);
        const ok = () => {
          if (done) return;
          done = true;
          const v = input.value.trim();
          closeDialog();
          resolve(v || null);
        };
        $('#po', root).onclick = ok;
        input.onkeydown = (e) => e.key === 'Enter' && ok();
        $('#pc', root).onclick = () => {
          if (done) return;
          done = true;
          closeDialog();
          resolve(null);
        };
      }
    );
  });
}

function confirmDialog(title, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    let done = false;
    openDialog(
      `<h3>${esc(title)}</h3><div class="actions"><button class="btn ghost" id="cc">キャンセル</button><button class="btn ${danger ? 'danger' : 'primary'}" id="co">${esc(okLabel)}</button></div>`,
      (root) => {
        $('#co', root).onclick = () => {
          if (done) return;
          done = true;
          closeDialog();
          resolve(true);
        };
        $('#cc', root).onclick = () => {
          if (done) return;
          done = true;
          closeDialog();
          resolve(false);
        };
      }
    );
  });
}

/* ---- 進捗表示 ----
   画面全体を覆うパネル。ドライブのフォルダ走査やジャケットの一括取得など、
   短時間で終わる処理で使う。曲の取り込みはこちらを使わず #importBar（下の帯）を使う。 */
let progCancelled = false;
function showProgress(text) {
  progCancelled = false;
  $('#progress').hidden = false;
  setProgress(0, text);
}
function setProgress(ratio, text) {
  $('#progBar').style.width = Math.max(0, Math.min(1, ratio)) * 100 + '%';
  if (text != null) $('#progText').textContent = text;
}
const hideProgress = () => ($('#progress').hidden = true);

/* ---- 取り込みの帯 ----
   画面を塞がずに、ミニプレーヤーの上（無ければ画面下）に出る細い帯。
   取り込み中も他の画面操作ができるよう、こちらは #progress のパネルを使わない。 */
let importRunning = false; // 二重に取り込みが走らないようにするガード
function showImportBar(text) {
  progCancelled = false;
  importRunning = true;
  $('#importBar').hidden = false;
  setImportBar(0, text);
}
function setImportBar(ratio, text) {
  $('#importBarFill').style.width = Math.max(0, Math.min(1, ratio)) * 100 + '%';
  if (text != null) $('#importText').textContent = text;
}
function hideImportBar() {
  importRunning = false;
  $('#importBar').hidden = true;
}

/* ============================ 状態 ============================ */
const state = {
  tracks: [],
  byId: new Map(),
  playlists: [],
  routes: [{ name: 'songs' }],
  query: '',
  searchOpen: false,
  base: [],   // シャッフル前の並び
  queue: [],  // 実際の再生順（トラックID）
  qi: -1,
  shuffle: false,
  repeat: 'off', // off | all | one
  objectUrl: null,
  ctxLabel: '',
  selectMode: false, // 複数選択モード
  selectKind: 'song', // 'song' | 'folder' … 選択中の対象の種類
  selected: new Set(), // 選択中のID（selectKind が 'song' なら曲ID、'folder' ならフォルダキー）
};

const route = () => state.routes[state.routes.length - 1];

/* ---- ジャケットの Object URL キャッシュ ---- */
const artUrls = new Map();
async function artUrl(id) {
  if (!id) return null;
  if (artUrls.has(id)) return artUrls.get(id);
  const blob = await db.get('art', id);
  const url = blob ? URL.createObjectURL(blob) : null;
  artUrls.set(id, url);
  return url;
}
function dropArtUrl(id) {
  const u = artUrls.get(id);
  if (u) URL.revokeObjectURL(u);
  artUrls.delete(id);
}

/* ============================ ライブラリ ============================ */
function albumKeyOf(t) {
  const album = String(t.album || '').trim();
  const who = String(t.albumArtist || t.artist || '').trim();
  return album ? 'a:' + norm(who) + '|' + norm(album) : '';
}

async function loadLibrary() {
  state.tracks = await db.getAll('tracks');
  state.tracks.sort((a, b) => jcmp(a.title, b.title));
  state.byId = new Map(state.tracks.map((t) => [t.id, t]));
  state.playlists = await db.getAll('playlists');
  state.playlists.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
}

/* ---- ライブラリの間引き更新 ----
   取り込み中、まとめ書きが済むたびに一覧へ反映したいが、毎回全再描画すると重いし、
   複数選択モード・ダイアログ・シートが開いているときに再描画すると操作の邪魔になる。
   そこで「反映したい」という予約だけ立てておき、都合のよいタイミングでまとめて反映する。 */
let libRefreshQueued = false;
let lastLibRefresh = 0;
const LIB_REFRESH_GAP = 2000; // これより短い間隔では再描画しない

function uiBusyForRefresh() {
  return state.selectMode || !$('#dialogWrap').hidden || !!document.querySelector('.sheet.open');
}

function queueLibraryRefresh() {
  libRefreshQueued = true;
  tryFlushLibraryRefresh();
}

function tryFlushLibraryRefresh() {
  if (!libRefreshQueued) return;
  if (uiBusyForRefresh()) return; // 操作中は見送る。後で（次のまとめ書きや定期リトライで）また試す
  if (Date.now() - lastLibRefresh < LIB_REFRESH_GAP) return;
  libRefreshQueued = false;
  lastLibRefresh = Date.now();
  sortTracksIfNeeded();
  render();
}

/* ---- 取り込み中の一覧更新 ----
   以前はまとめ書きのたびに loadLibrary()（＝全曲を読み直し）していたが、
   これは曲数に比例して重くなり、数千曲では取り込みが進まなくなる。
   書いた中身は手元にあるので、追加分だけを足す。並べ替えは描画の直前にまとめて行う。 */
let tracksDirty = false;

function appendTracksToState(tracks) {
  let n = 0;
  for (const t of tracks) {
    if (state.byId.has(t.id)) continue;
    state.byId.set(t.id, t);
    state.tracks.push(t);
    n++;
  }
  if (n) tracksDirty = true;
}

function sortTracksIfNeeded() {
  if (!tracksDirty) return;
  tracksDirty = false;
  state.tracks.sort((a, b) => jcmp(a.title, b.title));
}

function groupAlbums(tracks = state.tracks) {
  const m = new Map();
  for (const t of tracks) {
    const key = t.albumKey || 'x:' + t.id;
    if (!m.has(key)) {
      m.set(key, {
        key,
        album: t.album || '不明なアルバム',
        artist: t.albumArtist || t.artist || '不明なアーティスト',
        artId: t.artId,
        tracks: [],
      });
    }
    const g = m.get(key);
    g.tracks.push(t);
    if (!g.artId && t.artId) g.artId = t.artId;
  }
  const list = [...m.values()];
  list.forEach((g) => g.tracks.sort((a, b) => (a.trackNo || 999) - (b.trackNo || 999) || jcmp(a.title, b.title)));
  list.sort((a, b) => jcmp(a.artist, b.artist) || jcmp(a.album, b.album));
  return list;
}

function groupArtists(tracks = state.tracks) {
  const m = new Map();
  for (const t of tracks) {
    const key = norm(t.artist || '') || 'unknown';
    if (!m.has(key)) m.set(key, { key, name: t.artist || '不明なアーティスト', tracks: [], albums: new Set() });
    const g = m.get(key);
    g.tracks.push(t);
    if (t.albumKey) g.albums.add(t.albumKey);
  }
  const list = [...m.values()];
  list.sort((a, b) => jcmp(a.name, b.name));
  return list;
}

function filtered() {
  const q = norm(state.query);
  if (!q) return state.tracks;
  return state.tracks.filter(
    (t) => norm(t.title).includes(q) || norm(t.artist).includes(q) || norm(t.album).includes(q) || foldersOf(t).some((f) => norm(f).includes(q))
  );
}

// フォルダのフルパス（末尾の名前 / それより上位のパス）に分ける
function folderNameParts(folder) {
  const parts = String(folder || '').split('/').filter(Boolean);
  const name = parts.pop() || folder || '';
  return { name, parent: parts.join('/') };
}

/* ---- 1曲が複数のフォルダに属せるようにするための小さな道具 ----
   同じ曲を複数のフォルダから取り込んだとき（被り曲として弾く代わりに）曲を1つに保ちつつ
   フォルダだけ複数持たせる。t.folder / t.folderKey は「先頭の1件」を指す形のまま残し、
   folders を持たない既存の曲データもそのまま動くようにする。 */
function foldersOf(t) {
  if (Array.isArray(t.folders) && t.folders.length) return t.folders;
  if (t.folder) return [t.folder];
  return [];
}

function setFolders(t, list) {
  const seen = new Set();
  const clean = [];
  for (const f of list) {
    const s = String(f || '').trim();
    if (!s) continue;
    const k = norm(s);
    if (seen.has(k)) continue;
    seen.add(k);
    clean.push(s);
  }
  t.folders = clean;
  t.folder = clean[0] || '';
  t.folderKey = norm(t.folder);
  return t;
}

// フォルダごとに曲をまとめる。1曲が複数のフォルダに属していれば、その全部に出す。
// フォルダを持たない曲（foldersOf が空）だけ「未分類」にまとめる。
function groupFolders(tracks = state.tracks) {
  const m = new Map();
  for (const t of tracks) {
    const folders = foldersOf(t);
    if (!folders.length) {
      if (!m.has(NONE_FOLDER)) m.set(NONE_FOLDER, { key: NONE_FOLDER, folder: '', tracks: [] });
      m.get(NONE_FOLDER).tracks.push(t);
      continue;
    }
    for (const folder of folders) {
      const key = norm(folder);
      if (!m.has(key)) m.set(key, { key, folder, tracks: [] });
      m.get(key).tracks.push(t);
    }
  }
  const list = [...m.values()];
  list.forEach((g) => g.tracks.sort((a, b) => String(a.fileName || '').localeCompare(String(b.fileName || ''), 'ja', { numeric: true })));
  // フルパス昇順。未分類は最後。
  list.sort((a, b) => (a.key === NONE_FOLDER ? 1 : b.key === NONE_FOLDER ? -1 : jcmp(a.folder, b.folder)));
  return list;
}

/* ============================ フォルダの階層表示 ============================
   フォルダのフルパス（"/" 区切り）をそのまま木として辿れるようにする。
   データの持ち方（t.folders の配列）は変えず、表示のときだけ木として解釈する。 */

// groupFolders() から未分類を除いた「実フォルダ」だけの一覧（キーは常にフルパス文字列）
function buildFolderGroups(tracks = state.tracks) {
  return groupFolders(tracks).filter((g) => g.key !== NONE_FOLDER);
}

// 複数フォルダの実パスに共通する先頭セグメントを返す。
// どの実フォルダも空文字にならないよう、全部が一致してもフォルダ自身の深さの1つ手前で止める。
function commonFolderPrefixSegs(paths) {
  if (!paths.length) return [];
  const segLists = paths.map((p) => String(p).split('/').filter(Boolean));
  const minLen = Math.min(...segLists.map((s) => s.length));
  let n = 0;
  while (n < minLen && segLists.every((s) => s[n] === segLists[0][n])) n++;
  if (n >= minLen) n = minLen - 1;
  return segLists[0].slice(0, n);
}

// フォルダタブの最初の画面に出す「見えない根っこ」のパス。共通の先頭部分をここに吸収する。
function folderRootPath(tracks = state.tracks) {
  const groups = buildFolderGroups(tracks);
  return commonFolderPrefixSegs(groups.map((g) => g.folder)).join('/');
}

// 一覧に出すときの見え方に合わせて、共通の先頭部分を落としたパスにする。
// （フォルダタブが "English" と出しているものを、ダイアログでは "SD/Music/English" と
//   呼んでいると別物に見えてしまうので、表示は揃えておく）
function folderDisplayPath(path, tracks = state.tracks) {
  const root = folderRootPath(tracks);
  if (root && path.startsWith(root + '/')) return path.slice(root.length + 1);
  return path;
}

// 与えたグループ配列（buildFolderGroups の結果）から、重複を除いた曲だけを取り出す
function uniqueTracksFromGroups(groups) {
  const seen = new Set();
  const result = [];
  for (const g of groups) for (const t of g.tracks) { if (!seen.has(t.id)) { seen.add(t.id); result.push(t); } }
  return result;
}

// path 直下の子フォルダ一覧。子ごとに「子フォルダの数」と「配下すべて（孫を含む）のユニークな曲」を添える。
// path === '' のときは根っこ（folderRootPath の返り値）として扱う。
function folderChildNames(path, groups) {
  const prefix = path ? path + '/' : '';
  const names = []; // 一度出てきた順に集めて、最後に名前順へ並べ替える
  const seen = new Set();
  for (const g of groups) {
    const f = g.folder;
    if (f === path) continue; // 直下の曲。子フォルダではない
    if (path && !f.startsWith(prefix)) continue;
    const rest = path ? f.slice(prefix.length) : f;
    const name = rest.split('/')[0];
    if (!name || seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }
  names.sort(jcmp);
  return names;
}

function folderChildren(path, groups) {
  return folderChildNames(path, groups).map((name) => {
    const childPath = path ? `${path}/${name}` : name;
    return {
      name,
      path: childPath,
      // 孫より下まで数えに行かないよう、子の数は名前だけ数える
      childCount: folderChildNames(childPath, groups).length,
      tracks: folderSubtreeTracks(childPath, groups),
    };
  });
}

// path 自身に属す曲だけ（子フォルダの曲は含まない）
function folderDirectTracks(path, groups) {
  const g = groups.find((x) => x.folder === path);
  return g ? g.tracks : [];
}

// path とその配下すべての曲（子フォルダの中身も含む・重複なし）。
// フォルダパス順（直下→子フォルダ名順）に並ぶ。
function folderSubtreeTracks(path, groups) {
  if (!path) return [];
  const prefix = path + '/';
  const sub = groups.filter((g) => g.folder === path || g.folder.startsWith(prefix));
  return uniqueTracksFromGroups(sub);
}

// folder が key 自身か、key の配下（子孫）かどうか
function folderIsUnder(folder, key) {
  return folder === key || folder.startsWith(key + '/');
}

function builtinPlaylist(key) {
  const ts = state.tracks;
  if (key === 'fav') return { name: 'お気に入り', tracks: ts.filter((t) => t.favorite).sort((a, b) => jcmp(a.title, b.title)) };
  if (key === 'recent') return { name: '最近追加した曲', tracks: [...ts].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)).slice(0, 100) };
  if (key === 'top') return { name: 'よく聴く曲', tracks: ts.filter((t) => t.playCount).sort((a, b) => b.playCount - a.playCount).slice(0, 100) };
  if (key === 'played') return { name: '最近再生した曲', tracks: ts.filter((t) => t.lastPlayed).sort((a, b) => b.lastPlayed - a.lastPlayed).slice(0, 100) };
  return null;
}

/* ============================ 一覧の並べ替え ============================
   フォルダ詳細・曲タブ・アルバム詳細・アーティスト詳細・プレイリスト詳細で共通して使う。
   画面に出す並びと currentListTracks()（＝再生キューの元）の並びは、必ずこの sortTracks() 経由で
   揃える。保存は画面ごとに別の設定キーへ、さらに画面内の対象（フォルダキーなど）ごとに覚える。 */
const SORT_LABELS = {
  filename: 'ファイル名順',
  title: '曲名順',
  artist: 'アーティスト順',
  album: 'アルバム順',
  track: 'トラック番号順',
  playCount: '再生回数順',
  lastPlayed: '最近再生した順',
  addedAt: '追加した順',
  duration: '長さ順',
  custom: '登録順',
  favoritedAt: 'お気に入りにした順',
};
const SORT_KEYS = ['filename', 'title', 'artist', 'album', 'track', 'playCount', 'lastPlayed', 'addedAt', 'duration'];
// 選び直したとき、その項目にとって「既定の向き」にする（再生回数・再生日時・追加日は新しい/多い方が先）
const SORT_DEFAULT_DESC = { playCount: true, lastPlayed: true, addedAt: true, favoritedAt: true };

// 画面ごとの設定キー・並べ替え候補・初期値（＝今までの挙動）
const SORT_SCREENS = {
  folder: { store: 'sortByFolder', keys: SORT_KEYS, def: { by: 'filename', desc: false } },
  songs: { store: 'sortBySongs', keys: SORT_KEYS, def: { by: 'title', desc: false } },
  album: { store: 'sortByAlbum', keys: SORT_KEYS, def: { by: 'track', desc: false } },
  artist: { store: 'sortByArtist', keys: SORT_KEYS, def: { by: 'title', desc: false } },
  // プレイリストだけ「登録順」を持つ。既定はそれ＝並べ替えを足さない（今まで通りの並び）
  playlist: { store: 'sortByPlaylist', keys: ['custom', ...SORT_KEYS], def: { by: 'custom', desc: false } },
  // お気に入りだけ「お気に入りにした順」を持つ。既定は今までどおり曲名順
  favorites: { store: 'sortByFavorites', keys: ['favoritedAt', ...SORT_KEYS], def: { by: 'title', desc: false } },
};

// お気に入りは「お気に入り」タブとプレイリスト一覧の「お気に入り」の2か所から開ける。
// 並び順が食い違わないよう、どちらも同じ設定を使う
function sortSlot(screen, key) {
  if (screen === 'playlist' && key === 'fav') return ['favorites', 'all'];
  return [screen, key];
}

function getSortState(screen, instKey) {
  const conf = SORT_SCREENS[screen];
  const map = db.setting(conf.store, {});
  return (map && map[instKey]) || conf.def;
}

function setSortState(screen, instKey, val) {
  const conf = SORT_SCREENS[screen];
  const map = { ...db.setting(conf.store, {}) };
  map[instKey] = val;
  db.setSetting(conf.store, map);
}

function sortLabel(st) {
  return `${SORT_LABELS[st.by] || st.by}${st.by === 'custom' ? '' : st.desc ? ' ↓' : ' ↑'}`;
}

// 並べ替え本体。tracks は書き換えず、並べ替えた新しい配列を返す。
// custom（登録順）は渡された順のまま。lastPlayed は未再生（0）を向きに関わらず常に最後に置く。
function sortTracks(tracks, by, desc) {
  if (!by || by === 'custom') return tracks.slice();
  const dir = desc ? -1 : 1;
  const cmpMap = {
    filename: (a, b) => dir * String(a.fileName || '').localeCompare(String(b.fileName || ''), 'ja', { numeric: true }),
    title: (a, b) => dir * jcmp(a.title, b.title),
    artist: (a, b) => dir * jcmp(a.artist, b.artist) || jcmp(a.title, b.title),
    album: (a, b) => dir * jcmp(a.album, b.album) || (a.trackNo || 999) - (b.trackNo || 999) || jcmp(a.title, b.title),
    track: (a, b) => dir * ((a.trackNo || 999) - (b.trackNo || 999)) || jcmp(a.title, b.title),
    playCount: (a, b) => dir * ((a.playCount || 0) - (b.playCount || 0)) || jcmp(a.title, b.title),
    addedAt: (a, b) => dir * ((a.addedAt || 0) - (b.addedAt || 0)),
    duration: (a, b) => dir * ((a.duration || 0) - (b.duration || 0)),
    // 日時の無い曲（この機能より前にお気に入りにした曲）は、向きに関わらず最後に曲名順で置く
    favoritedAt: (a, b) => {
      const av = a.favoritedAt || 0, bv = b.favoritedAt || 0;
      if (!av && !bv) return jcmp(a.title, b.title);
      if (!av) return 1;
      if (!bv) return -1;
      return dir * (av - bv);
    },
    lastPlayed: (a, b) => {
      const av = a.lastPlayed || 0, bv = b.lastPlayed || 0;
      if (!av && !bv) return jcmp(a.title, b.title);
      if (!av) return 1; // 未再生は常に最後
      if (!bv) return -1;
      return dir * (av - bv);
    },
  };
  const cmp = cmpMap[by];
  if (!cmp) return tracks.slice();
  return tracks.slice().sort(cmp);
}

// 並べ替えメニューを開く。同じ項目をもう一度選ぶと昇順/降順が反転する。
function openSortDialog(screen, instKey) {
  const conf = SORT_SCREENS[screen];
  if (!conf) return;
  const st = getSortState(screen, instKey);
  const opts = conf.keys.map((by) => {
    const active = st.by === by;
    return {
      label: SORT_LABELS[by] + (active && by !== 'custom' ? (st.desc ? ' ↓' : ' ↑') : ''),
      sel: active,
      run: () => {
        const desc = active ? !st.desc : by === 'custom' ? false : !!SORT_DEFAULT_DESC[by];
        setSortState(screen, instKey, { by, desc });
        render();
      },
    };
  });
  menuDialog('並べ替え', opts);
}

/* ============================ タブ（並び替え・表示/非表示） ============================
   db.setting('tabs', [{ id, on }, …]) に順序＋表示可否を保存する。
   保存済み設定に無いタブ（アプリ更新で増えた新タブ）は末尾に表示ONで自動的に足す。 */
const TAB_LABELS = { songs: '曲', albums: 'アルバム', artists: 'アーティスト', folders: 'フォルダ', playlists: 'プレイリスト', favorites: 'お気に入り' };
const DEFAULT_TABS = Object.keys(TAB_LABELS).map((id) => ({ id, on: true }));

function getTabs() {
  const saved = db.setting('tabs', null);
  const list = Array.isArray(saved) && saved.length ? saved.filter((t) => t && TAB_LABELS[t.id]).map((t) => ({ id: t.id, on: !!t.on })) : [];
  const have = new Set(list.map((t) => t.id));
  for (const d of DEFAULT_TABS) if (!have.has(d.id)) list.push({ id: d.id, on: true }); // 新しいタブは末尾にON追加
  return list;
}
const visibleTabs = () => getTabs().filter((t) => t.on);

function renderTabsNav() {
  $('#tabs').innerHTML = visibleTabs()
    .map((t) => `<button data-tab="${t.id}">${esc(TAB_LABELS[t.id])}</button>`)
    .join('');
}

/* ============================ 画面描画 ============================ */
const view = $('#view');

function render() {
  const r = route();
  const isRoot = state.routes.length === 1;
  $('#btnBack').hidden = isRoot;
  $('#tabs').hidden = !isRoot;
  $('#btnSearch').hidden = !isRoot;
  $('#searchWrap').hidden = !(isRoot && state.searchOpen);
  view.innerHTML = '';

  if (isRoot) {
    $('#mainTitle').textContent = 'ミュージック';
    renderTabsNav();
    [...$('#tabs').children].forEach((b) => b.classList.toggle('on', b.dataset.tab === r.name));
    const onTab = $('#tabs .on');
    if (onTab) onTab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    syncTabsFade();
    if (r.name === 'songs') renderSongs();
    else if (r.name === 'albums') renderAlbums();
    else if (r.name === 'artists') renderArtists();
    else if (r.name === 'folders') renderFolders();
    else if (r.name === 'favorites') renderFavorites();
    else renderPlaylists();
  } else if (r.name === 'album') renderAlbumDetail(r.key);
  else if (r.name === 'artist') renderArtistDetail(r.key);
  else if (r.name === 'folder') renderFolderDetail(r.key);
  else if (r.name === 'playlist') renderPlaylistDetail(r.key);
  syncSelectUI();
}

function pushRoute(r) {
  if (state.selectMode) {
    // 選択モード中に画面遷移が起きるときは、まず選択を解除してから遷移する
    exitSelectMode();
    setTimeout(() => pushRoute(r), 0);
    return;
  }
  state.routes.push(r);
  pushNav(() => {
    state.routes.pop();
    render();
  });
  render();
}

function emptyState(msg) {
  return `<div class="empty">${msg}</div>`;
}

function songRowHTML(t, i, opts = {}) {
  const sub = [t.artist, t.album].filter(Boolean).join(' · ');
  // 描き直すたび（タブ切り替え・検索・並べ替え・削除）に再生中の強調が消えないよう、ここで付ける
  const playing = state.qi >= 0 && state.queue[state.qi] === t.id ? ' playing' : '';
  return `<div class="row${playing}" data-act="play" data-id="${t.id}" data-i="${i}">
    <div class="chk"><svg><use href="#i-check"/></svg></div>
    ${opts.num ? `<div class="num">${t.trackNo || i + 1}</div>` : ''}
    <div class="txt"><div class="t">${esc(t.title)}</div><div class="s">${esc(sub || '不明')}${t.duration ? ' · ' + fmtTime(t.duration) : ''}</div></div>
    ${t.favorite ? '<svg style="width:14px;height:14px;color:var(--acc);flex:none"><use href="#i-heart"/></svg>' : ''}
    <button class="icon" data-act="menu" data-id="${t.id}"><svg><use href="#i-more"/></svg></button>
  </div>`;
}

// 大量の曲でも固まらないように少しずつ描く
function mountChunked(container, items, makeHTML, chunk = 120, after) {
  let n = 0;
  const step = () => {
    const part = items.slice(n, n + chunk);
    if (!part.length) return;
    const frag = document.createElement('div');
    frag.innerHTML = part.map((it, i) => makeHTML(it, n + i)).join('');
    while (frag.firstChild) container.appendChild(frag.firstChild);
    n += part.length;
    if (after) after(container);
    if (n < items.length) {
      const s = document.createElement('div');
      s.style.height = '1px';
      container.appendChild(s);
      const io = new IntersectionObserver((e) => {
        if (e[0].isIntersecting) {
          io.disconnect();
          s.remove();
          step();
        }
      });
      io.observe(s);
    }
  };
  step();
}

async function fillArt(container) {
  const imgs = container.querySelectorAll('img[data-art]:not([data-done])');
  for (const img of imgs) {
    img.dataset.done = '1';
    const u = await artUrl(img.dataset.art);
    if (u) img.src = u;
  }
}

function playContext(tracks, index, label) {
  playList(tracks.map((t) => t.id), index, label);
}

function renderSongs() {
  const list = filtered();
  if (!list.length) {
    view.innerHTML = state.query
      ? emptyState('見つかりませんでした')
      : emptyState('まだ曲がありません。<br>右上の設定から、端末や microSD の曲、<br>または Google ドライブの曲を取り込んでください。');
    return;
  }
  const st = getSortState('songs', 'all');
  const sorted = sortTracks(list, st.by, st.desc);
  const head = document.createElement('div');
  head.className = 'detail-actions';
  head.style.padding = '10px 14px';
  head.innerHTML = `<button class="btn" data-act="playall">すべて再生</button><button class="btn" data-act="shuffleall">シャッフル再生</button><button class="btn" data-act="sort" data-screen="songs" data-instkey="all">並び: ${esc(sortLabel(st))}</button><span class="muted" style="align-self:center;font-size:12px">${list.length} 曲</span>`;
  view.appendChild(head);
  const box = document.createElement('div');
  view.appendChild(box);
  mountChunked(box, sorted, (t, i) => songRowHTML(t, i), 120, syncSelectUI);
  box.dataset.ctx = 'songs';
}

// 「アルバム」タブで、曲数がこれ未満のアルバムを一覧から外して隠す（フォルダ側では見える）。
// 除外中でもトグルで全部表示に切り替えられる（状態は保存しない＝タブを出入りすると元に戻る）。
let albumsShowAll = false;

function renderAlbums() {
  const all = groupAlbums(filtered());
  const minTracks = +db.setting('minAlbumTracks', 5) || 1;
  const groups = albumsShowAll || minTracks <= 1 ? all : all.filter((g) => g.tracks.length >= minTracks);
  const hidden = all.length - groups.length;
  if (!groups.length) {
    view.innerHTML = emptyState(state.query ? '見つかりませんでした' : 'アルバムがありません。<br>曲を取り込むと、タグのアルバム名ごとにここへ並びます。');
    if (hidden) view.innerHTML += `<div class="albums-note" data-act="albumsShowAll">${hidden}枚のアルバムを非表示（${minTracks - 1}曲以下）</div>`;
    return;
  }
  const grid = document.createElement('div');
  grid.className = 'grid';
  view.appendChild(grid);
  mountChunked(
    grid,
    groups,
    (g) => `<div class="card" data-act="album" data-key="${esc(g.key)}">
      <div class="cover"><img data-art="${esc(g.artId || '')}" alt=""><svg class="ph"><use href="#i-note"/></svg></div>
      <div class="t">${esc(g.album)}</div><div class="s">${esc(g.artist)} · ${g.tracks.length}曲</div>
    </div>`,
    30,
    fillArt
  );
  if (hidden) {
    const note = document.createElement('div');
    note.className = 'albums-note';
    note.dataset.act = 'albumsShowAll';
    note.textContent = albumsShowAll ? '非表示のアルバムも含めて表示中（タップで元に戻す）' : `${hidden}枚のアルバムを非表示（${minTracks - 1}曲以下）`;
    view.appendChild(note);
  }
}

function renderArtists() {
  const groups = groupArtists(filtered());
  if (!groups.length) return (view.innerHTML = emptyState(state.query ? '見つかりませんでした' : 'アーティストがいません。<br>曲を取り込むと、タグのアーティストごとにここへ並びます。'));
  const box = document.createElement('div');
  view.appendChild(box);
  mountChunked(
    box,
    groups,
    (g) => `<div class="row" data-act="artist" data-key="${esc(g.key)}">
      <div class="txt"><div class="t">${esc(g.name)}</div><div class="s">${g.albums.size ? g.albums.size + 'アルバム · ' : ''}${g.tracks.length}曲</div></div>
    </div>`
  );
}

// フォルダ1行分のHTML。none:true のとき「未分類」行、それ以外は階層上の1ノード
// （{ name, path, childCount, tracks }。key は path、無ければ NONE_FOLDER を使う）。
function folderRowHTML(g) {
  const key = g.none ? NONE_FOLDER : g.path;
  const sub = g.none ? `${g.tracks.length}曲` : [g.childCount ? `子フォルダ${g.childCount}個` : '', `${g.tracks.length}曲`].filter(Boolean).join(' · ');
  return `<div class="row" data-act="folder" data-key="${esc(key)}" data-id="${esc(key)}">
    <div class="chk"><svg><use href="#i-check"/></svg></div>
    <div class="txt"><div class="t">${esc(g.name)}</div><div class="s">${esc(sub)}</div></div>
    <button class="icon" data-act="foldermenu" data-key="${esc(key)}"><svg><use href="#i-more"/></svg></button>
  </div>`;
}

function renderFolders() {
  const list = filtered();
  const groups = buildFolderGroups(list);
  const noneGroup = groupFolders(list).find((g) => g.key === NONE_FOLDER);
  const rootPath = folderRootPath(list);
  const children = folderChildren(rootPath, groups);
  const noneTracks = noneGroup ? noneGroup.tracks : [];
  if (!children.length && !noneTracks.length) {
    view.innerHTML = emptyState(
      state.query
        ? '見つかりませんでした'
        : 'フォルダの情報がありません。<br>設定の「フォルダごと取り込む」から取り込むと、フォルダ構成のまま分類されます。'
    );
    return;
  }
  const rows = children.slice();
  if (noneTracks.length) rows.push({ name: '未分類', childCount: 0, tracks: noneTracks, none: true });
  const box = document.createElement('div');
  view.appendChild(box);
  mountChunked(box, rows, (g) => folderRowHTML(g), 120, syncSelectUI);
}

function renderFavorites() {
  const st = getSortState('favorites', 'all');
  const tracks = sortTracks(builtinPlaylist('fav').tracks, st.by, st.desc);
  if (!tracks.length) {
    view.innerHTML = emptyState('お気に入りに追加した曲がここに並びます。<br>曲のメニューからハートで追加できます。');
    return;
  }
  const head = document.createElement('div');
  head.className = 'detail-actions';
  head.style.padding = '10px 14px';
  head.innerHTML = `<button class="btn" data-act="playall">すべて再生</button><button class="btn" data-act="shuffleall">シャッフル再生</button><button class="btn" data-act="sort" data-screen="favorites" data-instkey="all">並び: ${esc(sortLabel(st))}</button><span class="muted" style="align-self:center;font-size:12px">${tracks.length} 曲</span>`;
  view.appendChild(head);
  const box = document.createElement('div');
  view.appendChild(box);
  mountChunked(box, tracks, (t, i) => songRowHTML(t, i), 120, syncSelectUI);
}

function renderPlaylists() {
  const built = [
    { key: 'fav', name: 'お気に入り', n: state.tracks.filter((t) => t.favorite).length },
    { key: 'recent', name: '最近追加した曲', n: Math.min(100, state.tracks.length) },
    { key: 'played', name: '最近再生した曲', n: state.tracks.filter((t) => t.lastPlayed).length },
    { key: 'top', name: 'よく聴く曲', n: state.tracks.filter((t) => t.playCount).length },
  ];
  let html = built
    .map((b) => `<div class="row" data-act="playlist" data-key="${b.key}"><div class="txt"><div class="t">${b.name}</div><div class="s">${b.n} 曲</div></div></div>`)
    .join('');
  html += `<div class="sectitle">自分のプレイリスト</div>`;
  html += `<div class="row" data-act="newpl"><div class="txt"><div class="t" style="color:var(--acc)">＋ 新しいプレイリスト</div></div></div>`;
  html += state.playlists
    .map(
      (p) => `<div class="row" data-act="playlist" data-key="${esc(p.id)}">
        <div class="txt"><div class="t">${esc(p.name)}</div><div class="s">${p.trackIds.length} 曲</div></div>
        <button class="icon" data-act="plmenu" data-key="${esc(p.id)}"><svg><use href="#i-more"/></svg></button>
      </div>`
    )
    .join('');
  view.innerHTML = html;
}

function renderAlbumDetail(key) {
  const g = groupAlbums().find((x) => x.key === key);
  if (!g) return (view.innerHTML = emptyState('アルバムが見つかりません'));
  $('#mainTitle').textContent = g.album;
  const total = g.tracks.reduce((s, t) => s + (t.duration || 0), 0);
  const st = getSortState('album', key);
  const tracks = sortTracks(g.tracks, st.by, st.desc);
  view.innerHTML = `
    <div class="detail-head">
      <div class="cover"><img data-art="${esc(g.artId || '')}" alt=""><svg class="ph"><use href="#i-note"/></svg></div>
      <div><h2>${esc(g.album)}</h2><div class="s">${esc(g.artist)}<br>${g.tracks.length}曲 · ${fmtLong(total)}</div></div>
    </div>
    <div class="detail-actions">
      <button class="btn primary" data-act="playall">再生</button>
      <button class="btn" data-act="shuffleall">シャッフル</button>
      <button class="btn" data-act="findart" data-key="${esc(key)}">ジャケット</button>
      <button class="btn" data-act="sort" data-screen="album" data-instkey="${esc(key)}">並び: ${esc(sortLabel(st))}</button>
      <button class="btn" data-act="albummenu" data-key="${esc(key)}">…</button>
    </div>
    <div id="albumTracks">${tracks.map((t, i) => songRowHTML(t, i, { num: true })).join('')}</div>`;
  fillArt(view);
  view.dataset.ctx = JSON.stringify({ type: 'album', key });
}

function renderArtistDetail(key) {
  const g = groupArtists().find((x) => x.key === key);
  if (!g) return (view.innerHTML = emptyState('アーティストが見つかりません'));
  $('#mainTitle').textContent = g.name;
  const albums = groupAlbums(g.tracks);
  const st = getSortState('artist', key);
  const tracks = sortTracks(g.tracks, st.by, st.desc);
  let html = `<div class="detail-actions" style="padding:14px">
      <button class="btn primary" data-act="playall">再生</button>
      <button class="btn" data-act="shuffleall">シャッフル</button>
      <button class="btn" data-act="sort" data-screen="artist" data-instkey="${esc(key)}">並び: ${esc(sortLabel(st))}</button>
      <span class="muted" style="align-self:center;font-size:12px">${g.tracks.length}曲</span>
    </div>`;
  if (albums.length > 1) {
    html += `<div class="sectitle">アルバム</div><div class="grid">` +
      albums
        .map(
          (a) => `<div class="card" data-act="album" data-key="${esc(a.key)}">
        <div class="cover"><img data-art="${esc(a.artId || '')}" alt=""><svg class="ph"><use href="#i-note"/></svg></div>
        <div class="t">${esc(a.album)}</div><div class="s">${a.tracks.length}曲</div></div>`
        )
        .join('') + `</div>`;
  }
  html += `<div class="sectitle">曲</div>` + tracks.map((t, i) => songRowHTML(t, i)).join('');
  view.innerHTML = html;
  fillArt(view);
  view.dataset.ctx = JSON.stringify({ type: 'artist', key });
}

function renderFolderDetail(key) {
  if (key === NONE_FOLDER) {
    const g = groupFolders().find((x) => x.key === NONE_FOLDER);
    if (!g) return (view.innerHTML = emptyState('フォルダが見つかりません'));
    $('#mainTitle').textContent = '未分類';
    const total = g.tracks.reduce((s, t) => s + (t.duration || 0), 0);
    const st = getSortState('folder', key);
    const tracks = sortTracks(g.tracks, st.by, st.desc);
    view.innerHTML = `
      <div class="detail-actions" style="padding:14px">
        <button class="btn primary" data-act="playall">再生</button>
        <button class="btn" data-act="shuffleall">シャッフル</button>
        <button class="btn" data-act="sort" data-screen="folder" data-instkey="${esc(key)}">並び: ${esc(sortLabel(st))}</button>
        ${g.tracks.length ? `<button class="btn" data-act="folderAlbum" data-key="${esc(key)}">このフォルダをアルバムにする</button>` : ''}
        <span class="muted" style="align-self:center;font-size:12px">${g.tracks.length}曲 · ${fmtLong(total)}</span>
      </div>
      ${tracks.length ? tracks.map((t, i) => songRowHTML(t, i)).join('') : emptyState('曲がありません')}`;
    view.dataset.ctx = JSON.stringify({ type: 'folder', key });
    return;
  }

  const groups = buildFolderGroups();
  if (!groups.some((g) => folderIsUnder(g.folder, key))) return (view.innerHTML = emptyState('フォルダが見つかりません'));
  const { name } = folderNameParts(key);
  $('#mainTitle').textContent = name;
  const children = folderChildren(key, groups);
  const directTracks = folderDirectTracks(key, groups);
  const subtree = folderSubtreeTracks(key, groups);
  const st = getSortState('folder', key);
  const sortedDirect = sortTracks(directTracks, st.by, st.desc);
  const total = subtree.reduce((s, t) => s + (t.duration || 0), 0);
  let html = `
    <div class="detail-actions" style="padding:14px">
      <button class="btn primary" data-act="playall">再生</button>
      <button class="btn" data-act="shuffleall">シャッフル</button>
      <button class="btn" data-act="sort" data-screen="folder" data-instkey="${esc(key)}">並び: ${esc(sortLabel(st))}</button>
      ${subtree.length ? `<button class="btn" data-act="folderAlbum" data-key="${esc(key)}">このフォルダをアルバムにする</button>` : ''}
      <span class="muted" style="align-self:center;font-size:12px">${subtree.length}曲 · ${fmtLong(total)}</span>
    </div>`;
  if (children.length) html += `<div class="sectitle">フォルダ</div>` + children.map((g) => folderRowHTML(g)).join('');
  html += `<div class="sectitle">曲</div>` + (sortedDirect.length ? sortedDirect.map((t, i) => songRowHTML(t, i)).join('') : emptyState('このフォルダに直接ある曲はありません'));
  view.innerHTML = html;
  view.dataset.ctx = JSON.stringify({ type: 'folder', key });
}

function renderPlaylistDetail(key) {
  const b = builtinPlaylist(key);
  const pl = b ? null : state.playlists.find((p) => p.id === key);
  if (!b && !pl) return (view.innerHTML = emptyState('プレイリストが見つかりません'));
  const name = b ? b.name : pl.name;
  const base = b ? b.tracks : pl.trackIds.map((id) => state.byId.get(id)).filter(Boolean);
  const [sortScreen, sortKey] = sortSlot('playlist', key);
  const st = getSortState(sortScreen, sortKey);
  const tracks = sortTracks(base, st.by, st.desc);
  $('#mainTitle').textContent = name;
  const total = tracks.reduce((s, t) => s + (t.duration || 0), 0);
  view.innerHTML = `
    <div class="detail-actions" style="padding:14px">
      <button class="btn primary" data-act="playall">再生</button>
      <button class="btn" data-act="shuffleall">シャッフル</button>
      <button class="btn" data-act="sort" data-screen="${sortScreen}" data-instkey="${esc(sortKey)}">並び: ${esc(sortLabel(st))}</button>
      ${pl ? `<button class="btn" data-act="plmenu" data-key="${esc(pl.id)}">…</button>` : ''}
      <span class="muted" style="align-self:center;font-size:12px">${tracks.length}曲 · ${fmtLong(total)}</span>
    </div>
    ${tracks.length ? tracks.map((t, i) => songRowHTML(t, i, { num: !!pl })).join('') : emptyState('曲がありません')}`;
  view.dataset.ctx = JSON.stringify({ type: 'playlist', key });
}

// いま画面に出ている曲の並び（再生の文脈）を取り出す。並べ替えの設定もここで反映するので、
// 画面の見た目と再生キューの並びは常に一致する。
function currentListTracks() {
  const r = route();
  if (r.name === 'album') {
    const g = groupAlbums().find((x) => x.key === r.key);
    if (!g) return { tracks: [], label: '' };
    const st = getSortState('album', r.key);
    return { tracks: sortTracks(g.tracks, st.by, st.desc), label: g.album };
  }
  if (r.name === 'artist') {
    const g = groupArtists().find((x) => x.key === r.key);
    if (!g) return { tracks: [], label: '' };
    const st = getSortState('artist', r.key);
    return { tracks: sortTracks(g.tracks, st.by, st.desc), label: g.name };
  }
  if (r.name === 'folder') {
    const st = getSortState('folder', r.key);
    if (r.key === NONE_FOLDER) {
      const g = groupFolders().find((x) => x.key === NONE_FOLDER);
      if (!g) return { tracks: [], label: '' };
      return { tracks: sortTracks(g.tracks, st.by, st.desc), label: '未分類' };
    }
    const subtree = folderSubtreeTracks(r.key, buildFolderGroups());
    return { tracks: sortTracks(subtree, st.by, st.desc), label: folderNameParts(r.key).name };
  }
  if (r.name === 'playlist') {
    const b = builtinPlaylist(r.key);
    const pl = b ? null : state.playlists.find((p) => p.id === r.key);
    const base = b ? b.tracks : pl ? pl.trackIds.map((id) => state.byId.get(id)).filter(Boolean) : [];
    const name = b ? b.name : pl ? pl.name : '';
    const st = getSortState(...sortSlot('playlist', r.key));
    return { tracks: sortTracks(base, st.by, st.desc), label: name };
  }
  if (r.name === 'favorites') {
    const b = builtinPlaylist('fav');
    const st = getSortState('favorites', 'all');
    return { tracks: sortTracks(b.tracks, st.by, st.desc), label: b.name };
  }
  const st = getSortState('songs', 'all');
  return { tracks: sortTracks(filtered(), st.by, st.desc), label: state.query ? '検索結果' : 'すべての曲' };
}

/* ============================ 再生 ============================ */
const audio = P.audio;

// firstId を先頭に固定してシャッフルする。prevId は、その前に鳴っていた曲（一周して混ぜ直すとき用）
function shuffled(ids, firstId, prevId) {
  const tracks = ids.filter((id) => id !== firstId).map((id) => state.byId.get(id) || { id });
  const rest = smartOrder(tracks, state.byId.get(firstId || prevId) || null);
  return firstId ? [firstId, ...rest] : rest;
}

function playList(ids, index, label) {
  if (!ids.length) return;
  skipStreak = 0; // 手動で始め直したら、連続失敗の数え直し
  nextPrefetch = null;
  state.base = ids.slice();
  state.ctxLabel = label || '';
  if (state.shuffle) {
    state.queue = shuffled(ids, ids[index]);
    state.qi = 0;
  } else {
    state.queue = ids.slice();
    state.qi = index;
  }
  loadCurrent(true);
}

/* ---- 曲の切り替えを途切れさせないための仕掛け ----
   曲送りで音が止まる原因は、次の曲を鳴らすまでの「無音の間」が長いこと。
   端末はその隙間でオーディオの再生権を手放してしまう。そこで
   ・次の曲のデータを先に読んでおく（prefetchNext）
   ・画面の更新より先に鳴らす（ジャケットの読み込みを待たない）
   ・鳴らし損ねたら一度やり直し、それでも駄目なら次の曲へ送る
   の3つで隙間を詰め、止まったままにならないようにする。 */
/* ---- 再生の記録 ----
   実機でだけ起きる停止の原因を後から追えるよう、直近の出来事を控えておく。
   設定の「再生の記録を見る」で読める。端末の中だけに置き、どこにも送らない。 */
const playLog = [];
let plogSaveTimer = 0;
function plog(msg) {
  const t = new Date();
  const hh = String(t.getHours()).padStart(2, '0');
  const mm = String(t.getMinutes()).padStart(2, '0');
  const ss = String(t.getSeconds()).padStart(2, '0');
  playLog.push(`${hh}:${mm}:${ss} ${msg}`);
  if (playLog.length > 200) playLog.shift();
  // reload されても証拠が消えないよう、1秒だけまとめて設定に控えておく
  clearTimeout(plogSaveTimer);
  plogSaveTimer = setTimeout(() => {
    db.setSetting('playLog', playLog.slice());
  }, 1000);
}

// 「意図としては再生中である」フラグ。自分たちが止めたときや外部に止められたときは false にし、
// 再生が始まったら true に戻す。watchdog はこれを見て「止まったまま」を検知する。
let wantPlaying = false;
// 直近で一時停止になった時刻。曲が付いたまま長く放置されているかどうかの判定に使う
let lastPausedAt = 0;
// 直近で 'play' イベントが来た時刻。起動直後の waiting をノイズとして無視するために使う
let lastPlayStartAt = 0;

// ---- 外部要因の pause から自動で再開する仕掛け ----
let autoResumeTrackId = null; // 何曲目に対しての試行回数か
let autoResumeCount = 0; // 今の曲で自動再開を試みた回数（曲の途中なら最大2回、切り替え直後なら最大4回）
let autoResumeTimer = 0;
let lastAutoResumeSuccessAt = 0; // 直前に自動再開が成功した時刻
let lastLoadAt = 0; // loadCurrent() で曲を読み込んだ時刻（切り替え直後の pause かどうかの判定に使う）
let autoResumeGaveUpAt = 0; // 自動再開を諦めた時刻。画面に戻ったときに一度だけ再開を試みるために使う
let switchModeTrackId = null; // 「曲の切り替え直後」と判定した曲。位置が進むまでこの判定を保つ

// 自分たちの都合で止めるときは、理由をログに残しつつ P.pauseWith を通す。
// audio が既に一時停止中なら pause() は何もしない（'pause' イベントが飛ばない）ので、
// その場合はここで直接ログに残し、理由を空に戻す（あとで来る無関係な pause に
// この理由が誤って使われないように）。
function pauseWith(reason) {
  wantPlaying = false;
  autoResumeGaveUpAt = 0; // 自分の意図で止めたので、画面復帰時の自動再開はもう働かせない
  const alreadyPaused = audio.paused;
  P.pauseWith(reason);
  if (alreadyPaused) {
    plog(`一時停止［${reason}］（既に停止中）`);
    P.takePauseReason();
  }
}

let nextPrefetch = null; // { id, blob }
let skipStreak = 0; // 連続で再生に失敗した回数。無限に飛ばし続けないための歯止め

// ---- 見張り（watchdog）用の状態 ----
let stalledCount = 0; // 今の曲での 'stalled' の回数
let waitingCount = 0; // 今の曲での 'waiting' の回数
let endedStuckSince = 0; // wantPlaying なのに paused && ended のまま、が続き始めた時刻
let stallSince = 0; // 今の曲で currentTime が進まなくなった（と見なした）時刻
let stallLastTime = -1; // 直前に見た currentTime
let stallTrackId = null; // 見張り対象の曲
let stallRetryDone = false; // 同じ曲で立て直しを試みたか（1回だけ許す）

async function prefetchNext() {
  const id = state.queue[state.qi + 1];
  if (!id) {
    nextPrefetch = null;
    return;
  }
  if (nextPrefetch && nextPrefetch.id === id) return;
  try {
    const blob = await db.get('blobs', id);
    if (blob) nextPrefetch = { id, blob };
  } catch {}
}

// 'ok' | 'blocked'（端末に再生を止められた）| 'failed'（その曲が鳴らせない）
async function tryPlay() {
  let last = null;
  for (let i = 0; i < 3; i++) {
    try {
      // resumeContext() が詰まって帰ってこない端末があるので、300ms で見切りをつける
      await Promise.race([P.resumeContext(), new Promise((r) => setTimeout(r, 300))]);
      await audio.play();
      plog('再生開始' + (i ? `（${i + 1}回目で成功）` : '') + ` ctx=${P.contextState()} eq=${P.eqEnabled() ? 'オン' : 'オフ'}`);
      return 'ok';
    } catch (e) {
      last = e;
      plog(`再生できず: ${e && e.name}｜${(e && e.message) || ''}`.slice(0, 120));
      if (e && e.name === 'NotAllowedError') return 'blocked';
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  return last && last.name === 'NotAllowedError' ? 'blocked' : 'failed';
}

// 再生できなかった曲でキューを止めない。次の曲へ送る（連続失敗が続くときだけ停止）
function skipAfterFailure() {
  skipStreak++;
  if (skipStreak > 5) {
    skipStreak = 0;
    pauseWith('再生失敗が続いた');
    toast('続けて再生できなかったので止めました');
    return;
  }
  if (state.qi < state.queue.length - 1 || state.repeat === 'all') next(false, '再生失敗');
  else pauseWith('キューの最後');
}

// 外部要因（端末・他アプリ）で pause された直後に、条件が揃っていれば再生を試みる。
// wasWanted は、外部 pause が来る直前の wantPlaying の値（=直前まで再生する意図があったか）。
//
// 曲が切り替わった直後・位置0秒での連続 pause は、実機ログから分かった端末側のクセであって
// 電話などの「本物の要求」ではない。曲の途中で止められる場合（電話など）とは判定を分け、
// 前者はより粘り、「再開できた直後にまた止められたら諦める」の判定を適用しない。
const SWITCH_RESUME_DELAYS = [900, 2000, 4000, 8000];
const SWITCH_RESUME_MAX = SWITCH_RESUME_DELAYS.length;
const MIDTRACK_RESUME_MAX = 2;
const MIDTRACK_RESUME_DELAY = 900;

function maybeAutoResume(wasWanted) {
  if (!wasWanted) return; // そもそも再生する意図が無かった（もう止まっていた）
  if (audio.ended) return;
  if (audio.readyState < 3) return; // データがまだ無い＝読み込み待ちで止まっただけ
  if (state.qi < 0) return; // 再生セッションが無い
  if (!db.setting('autoResume', true)) return; // 設定でオフ

  const id = state.queue[state.qi];
  if (autoResumeTrackId !== id) {
    autoResumeTrackId = id;
    autoResumeCount = 0;
    lastAutoResumeSuccessAt = 0;
  }

  // 曲の切り替え直後（位置がほぼ0秒・読み込んでからまだ間もない）かどうか。
  // 待ち時間を延ばしながら何度も試すと、3回目以降は読み込みから4秒を過ぎてしまう。
  // そこで一度この判定に入ったら、位置が進むまでは同じ曲では判定を保つ
  // （症状は「位置0秒のまま先に進まない」ことなので、位置が動いたら普通の再生とみなす）。
  // 再開のたびに少しずつ位置が進むので（記録では 1秒→2秒）、一度この判定に入った曲は 8秒までは保つ。
  // 前はここで 1.5秒を越えた途端に「曲の途中」扱いになり、2回で諦めていた
  const isSwitchPause =
    (audio.currentTime < 1.5 && Date.now() - lastLoadAt < 4000) || (switchModeTrackId === id && audio.currentTime < 8);
  if (isSwitchPause) switchModeTrackId = id;
  const maxAttempts = isSwitchPause ? SWITCH_RESUME_MAX : MIDTRACK_RESUME_MAX;

  if (!isSwitchPause) {
    // 再開できた直後にまた外部で止められた＝本物（電話・他アプリの音声）と判断し、以後は試さない。
    // 位置0秒での連続 pause はまさに切り替え直後の症状なので、この判定は曲の途中のときだけ使う。
    if (lastAutoResumeSuccessAt && Date.now() - lastAutoResumeSuccessAt < 5000) {
      autoResumeCount = maxAttempts;
      plog('再開してもすぐ止められたので、外部の要求と判断して諦める');
      autoResumeGaveUpAt = Date.now();
      P.stopKeepAlive();
      return;
    }
  }

  if (autoResumeCount >= maxAttempts) {
    // 同じ曲での試行が上限に達した。どちらの判定で諦めたか分かるようにログを分ける
    plog(
      isSwitchPause
        ? `曲の切り替え直後の再開を${maxAttempts}回試みても止められたので諦める`
        : '外部の要求と判断して諦める'
    );
    autoResumeGaveUpAt = Date.now();
    P.stopKeepAlive();
    return;
  }

  autoResumeCount++;
  const trackAtAttempt = id;
  const n = autoResumeCount;
  plog(
    (isSwitchPause ? '曲の切り替え直後に止められた。再開を試みる（' : '外部で止まったので再開を試みる（') +
      n +
      '回目）'
  );
  clearTimeout(autoResumeTimer);
  const delay = isSwitchPause ? SWITCH_RESUME_DELAYS[n - 1] : MIDTRACK_RESUME_DELAY;
  autoResumeTimer = setTimeout(async () => {
    if (state.queue[state.qi] !== trackAtAttempt) return; // その間に曲が変わった
    if (wantPlaying || !audio.paused) return; // 既に別経路で再生が戻っている
    const res = await tryPlay();
    if (res === 'ok') {
      lastAutoResumeSuccessAt = Date.now();
      plog('再開できた');
    } else if (res === 'blocked') {
      plog('端末に再生を止められているため再開しない');
    }
  }, delay);
}

async function loadCurrent(autoplay, seekTo = 0) {
  const id = state.queue[state.qi];
  const t = state.byId.get(id);
  if (!t) return;
  plog(`読み込み ${state.qi + 1}/${state.queue.length}「${t.title}」`);
  // 曲が変わったので、直前の曲についての stalled/waiting/stall の見張り状態を仕切り直す
  stalledCount = 0;
  waitingCount = 0;
  stallSince = Date.now();
  stallLastTime = -1;
  stallRetryDone = false;
  stallTrackId = id;
  // 自動再開の試行回数も曲ごとに数え直す
  clearTimeout(autoResumeTimer);
  autoResumeTrackId = id;
  autoResumeCount = 0;
  lastAutoResumeSuccessAt = 0;

  // 先読みしてあればそれを使う（ここでデータベースを待たずに済む）
  let blob = nextPrefetch && nextPrefetch.id === id ? nextPrefetch.blob : null;
  nextPrefetch = null;
  if (!blob) {
    try {
      blob = await db.get('blobs', id);
    } catch {}
  }
  if (!blob) {
    toast(`「${t.title}」のファイルが見つかりません`);
    if (autoplay) skipAfterFailure();
    return;
  }

  // 音源を差し替える前に、分かっている範囲（曲名・アーティスト・アルバム）だけ端末へ伝える。
  // ジャケットは間に合わないので null のまま。あとの updateNowUI() が画像つきで上書きする
  updateMediaSession(t, null);
  lastLoadAt = Date.now();
  switchModeTrackId = null;

  const prevUrl = state.objectUrl;
  state.objectUrl = URL.createObjectURL(blob);
  audio.src = state.objectUrl;
  // 直前の URL は、要素が新しい src に切り替わってから捨てる。
  // 先に捨てると再生中の資源を取り上げることになり、エラーの元になる
  if (prevUrl) setTimeout(() => URL.revokeObjectURL(prevUrl), 1000);
  try {
    audio.currentTime = 0;
  } catch {}
  if (seekTo) {
    audio.addEventListener('loadedmetadata', () => { try { audio.currentTime = seekTo; } catch {} }, { once: true });
  }

  if (autoplay) {
    P.quietUnplugGuard(); // 切り替え直後の出力の揺れでイヤホン判定が誤爆しないように
    // 画面の更新（ジャケットの読み出し）より先に鳴らす。曲間の無音を最短にするため
    const res = await tryPlay();
    if (res !== 'ok') {
      await updateNowUI(t);
      // 端末に止められた場合は、曲を飛ばしても同じことの繰り返しになる。
      // その曲を読み込んだまま待機し、再生ボタンで続けられるようにする。
      if (res === 'blocked') {
        plog('端末に再生を止められたため、この曲で待機');
        toast('端末に再生を止められました。再生ボタンで続けられます');
        syncControls();
        return;
      }
      skipAfterFailure();
      return;
    }
    skipStreak = 0;
    t.playCount = (t.playCount || 0) + 1;
    t.lastPlayed = Date.now();
    db.put('tracks', t);
  }
  await updateNowUI(t);
  savePlayback();
  prefetchNext(); // 次の曲を裏で読んでおく
}

function currentTrack() {
  return state.byId.get(state.queue[state.qi]) || null;
}

async function updateNowUI(t) {
  $('#mini').hidden = false;
  $('#miniTitle').textContent = t.title;
  $('#miniSub').textContent = [t.artist, t.album].filter(Boolean).join(' · ');
  $('#nowTitle').textContent = t.title;
  $('#nowSub').textContent = [t.artist, t.album].filter(Boolean).join(' · ');
  $('#nowFrom').textContent = state.ctxLabel || '再生中';
  $('#tFav').classList.toggle('on', !!t.favorite);
  $('#durTime').textContent = fmtTime(t.duration || 0);

  const u = await artUrl(t.artId);
  const mini = $('#miniArt');
  const now = $('#nowArt');
  if (u) {
    mini.src = u;
    now.src = u;
  } else {
    mini.removeAttribute('src');
    now.removeAttribute('src');
  }
  updateMediaSession(t, u);
  highlightPlaying();
}

function highlightPlaying() {
  const id = state.queue[state.qi];
  document.querySelectorAll('#view .row[data-id]').forEach((n) => n.classList.toggle('playing', n.dataset.id === id));
}

function updateMediaSession(t, artUrlStr) {
  if (!('mediaSession' in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: t.title,
      artist: t.artist || '',
      album: t.album || '',
      artwork: artUrlStr ? [{ src: artUrlStr, sizes: '512x512' }] : [],
    });
  } catch {}
}

function setupMediaSession() {
  if (!('mediaSession' in navigator)) return;
  const set = (a, fn) => {
    try {
      navigator.mediaSession.setActionHandler(a, fn);
    } catch {}
  };
  set('play', () => togglePlay(true));
  set('pause', () => togglePlay(false));
  set('previoustrack', () => prev('通知/システム'));
  set('nexttrack', () => next(false, '通知/システム'));
  set('seekbackward', (d) => (audio.currentTime = Math.max(0, audio.currentTime - (d.seekOffset || 10))));
  set('seekforward', (d) => (audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + (d.seekOffset || 10))));
  set('seekto', (d) => {
    if (d.fastSeek && audio.fastSeek) audio.fastSeek(d.seekTime);
    else audio.currentTime = d.seekTime;
  });
  // Android は音声フォーカスを失ったときや通知が消えたときにも stop を送ってくることがある。
  // ここで再生セッションごと畳むと、勝手に止まったように見えるので一時停止に留める。
  set('stop', () => {
    pauseWith('通知/システムの stop');
  });
}

async function togglePlay(force) {
  const want = force === undefined ? audio.paused : force;
  if (want) {
    if (state.qi < 0) {
      const { tracks, label } = currentListTracks();
      if (tracks.length) return playContext(tracks, 0, label);
      return;
    }
    await P.resumeContext();
    audio.play().catch(() => toast('再生できませんでした'));
  } else pauseWith('ユーザー操作');
}

function next(auto = false, why = 'UI') {
  if (!state.queue.length) return;
  plog(auto ? '次の曲へ（自動）' : `次の曲へ［${why}］`);
  if (auto && P.consumeTrackEndSleep()) {
    pauseWith('スリープタイマー（曲の終わり）');
    toast('スリープタイマーで停止しました');
    return;
  }
  if (state.qi < state.queue.length - 1) {
    state.qi++;
    loadCurrent(true);
  } else if (state.repeat === 'all') {
    if (state.shuffle) state.queue = shuffled(state.base, null, state.queue[state.qi]);
    state.qi = 0;
    loadCurrent(true);
  } else {
    pauseWith('キューの最後');
    audio.currentTime = 0;
  }
}

// 曲が終わったときの分岐（スリープ／1曲リピート／次へ）。
// 通常は 'ended' イベントから呼ぶが、そのイベント自体を取りこぼしたときは
// watchdog がここを直接呼んで立て直す。
function onEnded() {
  // 「この曲の終わりで停止」は、1曲リピートより先に見る。
  // 後ろに置くと、リピート中は曲が終わっても判定に到達せずタイマーが効かない。
  if (P.consumeTrackEndSleep()) {
    pauseWith('スリープタイマー（曲の終わり）');
    toast('スリープタイマーで停止しました');
    return;
  }
  if (state.repeat === 'one') {
    audio.currentTime = 0;
    audio.play().catch(() => {});
    return;
  }
  next(true);
  scheduleUpdateCheck();
}

function prev(why = 'UI') {
  plog(`前の曲へ［${why}］`);
  if (audio.currentTime > 3) {
    audio.currentTime = 0;
    return;
  }
  if (state.qi > 0) {
    state.qi--;
    loadCurrent(true);
  } else audio.currentTime = 0;
}

// ■ 再生を終わらせる。一時停止と違って、頭に戻して表示も通知も片付ける。
function stopPlayback() {
  pauseWith('■で終了');
  try {
    audio.currentTime = 0;
  } catch {}
  audio.removeAttribute('src');
  audio.load(); // これでメディア通知が消える
  if (state.objectUrl) {
    URL.revokeObjectURL(state.objectUrl);
    state.objectUrl = null;
  }
  state.queue = [];
  state.base = [];
  state.qi = -1;
  state.ctxLabel = '';

  P.cancelSleep();
  nextPrefetch = null;
  skipStreak = 0;
  clearTimeout(saveTimer);
  db.setSetting('lastPlayback', null); // 次に開いたときは何も鳴っていない状態から

  $('#mini').hidden = true;
  if ($('#sheetNow').classList.contains('open')) popNav();

  if ('mediaSession' in navigator) {
    try {
      navigator.mediaSession.playbackState = 'none';
      navigator.mediaSession.metadata = null;
    } catch {}
  }
  $('#miniBar').firstElementChild.style.width = '0';
  highlightPlaying();
  syncControls();
  applyUpdateIfPossible();
}

function toggleShuffle() {
  state.shuffle = !state.shuffle;
  const cur = state.queue[state.qi];
  if (state.shuffle) {
    state.queue = shuffled(state.base.length ? state.base : state.queue, cur);
    state.qi = 0;
  } else {
    if (state.base.length) {
      state.queue = state.base.slice();
      state.qi = Math.max(0, state.queue.indexOf(cur));
    }
  }
  db.setSetting('shuffle', state.shuffle);
  syncControls();
}

/* 1曲リピートはブラウザ本体の loop に任せる。
   「終わったら JS で頭に戻して play() し直す」を毎周やると、端末によっては数周で
   オーディオの再生権を失って止まることがある。loop なら再生が途切れない。
   ただし「この曲の終わりで停止」を仕掛けているときは、終わりを検知する必要があるので loop は使わない。 */
function syncLoopFlag() {
  audio.loop = state.repeat === 'one' && P.sleepState().mode !== 'trackEnd';
}

function cycleRepeat() {
  state.repeat = state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
  db.setSetting('repeat', state.repeat);
  syncLoopFlag();
  syncControls();
}

function syncControls() {
  $('#btnShuffle').classList.toggle('on', state.shuffle);
  const rb = $('#btnRepeat');
  syncLoopFlag();
  rb.classList.toggle('on', state.repeat !== 'off');
  rb.querySelector('use').setAttribute('href', state.repeat === 'one' ? '#i-repeat1' : '#i-repeat');
  const playing = !audio.paused;
  $('#btnPlay').querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
  $('#miniPlay').querySelector('use').setAttribute('href', playing ? '#i-pause' : '#i-play');
  $('#tSpeed').querySelector('span').textContent = audio.playbackRate.toFixed(audio.playbackRate % 1 === 0 ? 1 : 2) + 'x';
  $('#tEq').classList.toggle('on', P.eqEnabled());
  $('#tTimer').classList.toggle('on', P.sleepState().mode !== 'off');
}

let seeking = false;
function syncTime() {
  const d = audio.duration || currentTrack()?.duration || 0;
  const c = audio.currentTime || 0;
  if (!seeking) $('#seek').value = d ? Math.round((c / d) * 1000) : 0;
  $('#curTime').textContent = fmtTime(c);
  $('#durTime').textContent = fmtTime(d);
  $('#miniBar').firstElementChild.style.width = d ? (c / d) * 100 + '%' : '0';
  if ('mediaSession' in navigator && navigator.mediaSession.setPositionState && d) {
    try {
      navigator.mediaSession.setPositionState({ duration: d, position: Math.min(c, d), playbackRate: audio.playbackRate });
    } catch {}
  }
}

let saveTimer = 0;
function savePlayback() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    db.setSetting('lastPlayback', {
      ids: state.queue,
      base: state.base,
      i: state.qi,
      id: state.queue[state.qi] || null, // 番号だけだと、曲を消したあとに別の曲で復元してしまう
      pos: audio.currentTime || 0,
      label: state.ctxLabel,
    });
  }, 400);
}

/* ============================ 曲メニュー ============================ */
function trackMenu(id) {
  const t = state.byId.get(id);
  if (!t) return;
  menuDialog(t.title, [
    { label: '再生', icon: 'play', run: () => playSingle(t) },
    { label: '選択する', run: () => enterSelectMode(id) },
    { label: '次に再生', icon: 'queue', run: () => insertNext(t.id) },
    { label: 'キューの最後に追加', icon: 'plus', run: () => { state.queue.push(t.id); state.base.push(t.id); toast('キューに追加しました'); } },
    { label: t.favorite ? 'お気に入りから外す' : 'お気に入りに追加', icon: 'heart', run: () => toggleFav(t) },
    { label: 'プレイリストに追加', icon: 'plus', run: () => addToPlaylistDialog([t.id]) },
    { label: '曲の情報', icon: 'note', run: () => trackInfo(t) },
    { label: '端末から削除', icon: 'trash', danger: true, run: () => deleteTracks([t.id], t.title) },
  ]);
}

function playSingle(t) {
  const { tracks, label } = currentListTracks();
  const i = tracks.findIndex((x) => x.id === t.id);
  if (i >= 0) playContext(tracks, i, label);
  else playList([t.id], 0, '');
}

function insertNext(id) {
  if (state.qi < 0) return playList([id], 0, '');
  state.queue.splice(state.qi + 1, 0, id);
  toast('次に再生します');
}

async function toggleFav(t) {
  t.favorite = !t.favorite;
  t.favoritedAt = t.favorite ? Date.now() : 0; // 「お気に入りにした順」で並べるため
  await db.put('tracks', t);
  if (currentTrack() && currentTrack().id === t.id) $('#tFav').classList.toggle('on', !!t.favorite);
  toast(t.favorite ? 'お気に入りに追加しました' : 'お気に入りから外しました');
  render();
}

function trackInfo(t) {
  const folders = foldersOf(t);
  const rows = [
    ['曲名', t.title],
    ['アーティスト', t.artist || '—'],
    ['アルバム', t.album || '—'],
    ['年', t.year || '—'],
    ['フォルダ', folders.length ? folders.join('\n') : '—'],
    ['長さ', fmtTime(t.duration || 0)],
    ['サイズ', fmtSize(t.size)],
    ['形式', t.mime || '—'],
    ['ファイル名', t.fileName || '—'],
    ['取り込み元', t.source === 'drive' ? 'Google ドライブ' : '端末'],
    ['再生回数', String(t.playCount || 0)],
  ];
  openDialog(
    `<h3>曲の情報</h3><div class="pad" style="font-size:13px;line-height:2">` +
      rows.map(([k, v]) => `<div style="display:flex;gap:10px"><span class="muted" style="width:6.5em;flex:none">${k}</span><span style="word-break:break-all;white-space:pre-line">${esc(v)}</span></div>`).join('') +
      `</div><div class="actions"><button class="btn full" id="ic">閉じる</button></div>`,
    (root) => ($('#ic', root).onclick = closeDialog)
  );
}

// 実際の削除処理（確認ダイアログは呼び出し側で済ませておくこと）。
// キュー・シャッフル前配列・プレイリストからも取り除いた上でライブラリを読み直す。
// キューから曲を取り除き、再生位置（state.qi）を合わせ直す。
// 単に filter するだけだと、再生中の曲より前を消したときに qi が後ろへずれ、
// 次の曲を飛ばしたり、別の曲を「再生中」と表示したりしていた。
function removeFromQueue(set) {
  const hadSession = state.qi >= 0;
  const curId = state.queue[state.qi];
  const curDeleted = hadSession && set.has(curId);
  const keptBefore = hadSession ? state.queue.slice(0, state.qi).filter((x) => !set.has(x)).length : 0;
  if (curDeleted) pauseWith('曲を削除');
  state.queue = state.queue.filter((x) => !set.has(x));
  state.base = state.base.filter((x) => !set.has(x));
  if (!hadSession) return;
  if (!state.queue.length) {
    stopPlayback();
    return;
  }
  if (!curDeleted) {
    state.qi = state.queue.indexOf(curId);
    savePlayback();
    return;
  }
  // 再生中の曲そのものが消えた: 次に来るはずだった曲を読み込んで待機する
  state.qi = Math.min(keptBefore, state.queue.length - 1);
  loadCurrent(false);
}

async function deleteTracksConfirmed(ids) {
  if (!ids.length) return;
  await db.deleteTracks(ids);
  const set = new Set(ids);
  removeFromQueue(set);
  for (const pl of state.playlists) {
    const before = pl.trackIds.length;
    pl.trackIds = pl.trackIds.filter((x) => !set.has(x));
    if (pl.trackIds.length !== before) await db.put('playlists', pl);
  }
  await loadLibrary();
  render();
}

async function deleteTracks(ids, name) {
  const ok = await confirmDialog(ids.length === 1 ? `「${name}」を端末から削除しますか？` : `${ids.length}曲を端末から削除しますか？`, '削除', true);
  if (!ok) return;
  await deleteTracksConfirmed(ids);
  toast('削除しました');
}

/* ============================ 複数選択 ============================ */
// kind: 'song'（曲一覧・アルバム/アーティスト/フォルダ/プレイリスト詳細の曲行）
//     | 'folder'（フォルダ一覧のフォルダ行）
function enterSelectMode(id, kind = 'song') {
  state.selectMode = true;
  state.selectKind = kind;
  state.selected = new Set(id ? [id] : []);
  pushNav(() => {
    state.selectMode = false;
    state.selectKind = 'song';
    state.selected = new Set();
    syncSelectUI();
  });
  syncSelectUI();
}

function exitSelectMode() {
  if (state.selectMode) popNav(); // pushNav で登録した後始末（上の関数）を戻る操作として実行する
}

function toggleSelect(id) {
  if (state.selected.has(id)) state.selected.delete(id);
  else state.selected.add(id);
  if (state.selected.size === 0) {
    exitSelectMode();
    return;
  }
  syncSelectUI();
}

// 選択モードの見た目（上部バー・下部アクションバー・各行のチェック）をまとめて同期する。
// render() の最後や、選択の増減のたびに呼ぶ。選択モードでないときはただ後片付けするだけ。
function syncSelectUI() {
  const folderMode = state.selectMode && state.selectKind === 'folder';
  document.body.classList.toggle('select-mode', state.selectMode);
  $('#topbar').hidden = state.selectMode;
  $('#topbarSelect').hidden = !state.selectMode;
  $('#selectBar').hidden = !state.selectMode || folderMode;
  $('#selectBarFolder').hidden = !folderMode;
  if (state.selectMode) $('#selTitle').textContent = folderMode ? `${state.selected.size}個のフォルダを選択中` : `${state.selected.size}曲を選択中`;
  document.querySelectorAll('#view .row[data-id]').forEach((row) => {
    row.classList.toggle('sel', state.selected.has(row.dataset.id));
  });
}

/* ---- 曲IDの配列を、指定したアルバム名にまとめる共通処理 ----
   選択モードの「アルバムにまとめる」、アルバム詳細の「アルバム名を変える」「別のアルバムに統合」、
   フォルダ詳細の「このフォルダをアルバムにする」は、すべてここを通る。
   albumArtist を渡したときだけ選択曲の albumArtist を上書きする（渡さなければ曲ごとの値のまま）。 */
async function moveTracksToAlbum(ids, albumName, albumArtist) {
  const name = String(albumName || '').trim();
  if (!name) return null;
  const targets = ids.map((id) => state.byId.get(id)).filter(Boolean);
  if (!targets.length) return null;

  // albumKey はアーティスト名込みで作られるので、まとめる曲のアルバムアーティストを
  // 揃えないと「同じアルバム名なのに別アルバム」になってしまう。
  if (albumArtist === undefined) {
    const artists = [...new Set(targets.map((t) => String(t.albumArtist || t.artist || '').trim()).filter(Boolean))];
    albumArtist = artists.length === 1 ? artists[0] : artists.length === 0 ? '' : 'さまざまなアーティスト';
  }
  for (const t of targets) {
    t.album = name;
    t.albumArtist = albumArtist;
  }
  const oldArtIds = targets.map((t) => t.artId);
  for (const t of targets) t.albumKey = albumKeyOf(t);
  const newKey = targets[0].albumKey; // 通常は全曲が同じアルバム名・アーティストになるので同じキーになる

  // ジャケットの引き継ぎ: 移動先にまだ無ければ、選択曲のどれかが持っているものをコピーする
  if (newKey && !(await db.has('art', newKey))) {
    for (const oldId of oldArtIds) {
      if (oldId && oldId !== newKey && (await db.has('art', oldId))) {
        const blob = await db.get('art', oldId);
        if (blob) {
          await db.put('art', blob, newKey);
          dropArtUrl(newKey);
        }
        break;
      }
    }
  }

  for (const t of targets) {
    t.artId = t.albumKey || null;
    await db.put('tracks', t);
  }

  await loadLibrary();
  render();
  const cur = currentTrack();
  if (cur && targets.some((t) => t.id === cur.id)) updateNowUI(state.byId.get(cur.id));
  return { name, count: targets.length };
}

async function runMoveToAlbum(ids, name, albumArtist) {
  const res = await moveTracksToAlbum(ids, name, albumArtist);
  if (!res) return;
  exitSelectMode(); // 用が済んだら選択モードから抜ける（選択中はタブが隠れているため）
  toast(`${res.count}曲を「${res.name}」にまとめました`);
}

// 「アルバムにまとめる」「別のアルバムに統合」共通のダイアログ。既存アルバムから選ぶか、新しい名前を入力する。
function chooseAlbumDialog(ids, { title = 'アルバムにまとめる', excludeKey } = {}) {
  const groups = groupAlbums().filter((g) => g.key !== excludeKey);
  const opts = [
    {
      label: '＋ 新しいアルバム名を入力',
      icon: 'plus',
      run: async () => {
        const name = await promptDialog('アルバム名', '', '例）青の記録');
        if (!name) return;
        await runMoveToAlbum(ids, name, undefined);
      },
    },
    ...groups.map((g) => ({
      label: `${g.album}（${g.artist}・${g.tracks.length}曲）`,
      // 統合先の曲も対象に含めることで、両者のアルバムアーティストが必ず揃う
      run: () => runMoveToAlbum([...new Set([...ids, ...g.tracks.map((t) => t.id)])], g.album, undefined),
    })),
  ];
  menuDialog(title, opts);
}

async function folderToAlbum(folderKey) {
  let tracks, initial;
  if (folderKey === NONE_FOLDER) {
    const g = groupFolders().find((x) => x.key === NONE_FOLDER);
    tracks = g ? g.tracks : [];
    initial = '';
  } else {
    tracks = folderSubtreeTracks(folderKey, buildFolderGroups());
    initial = folderNameParts(folderKey).name;
  }
  if (!tracks.length) return;
  const name = await promptDialog('アルバム名', initial, '例）青の記録');
  if (!name) return;
  await runMoveToAlbum(tracks.map((t) => t.id), name, undefined);
}

function folderMenu(key) {
  if (key === NONE_FOLDER) {
    const g = groupFolders().find((x) => x.key === NONE_FOLDER);
    if (!g) return;
    menuDialog('未分類', [
      { label: '選択する', run: () => enterSelectMode(key, 'folder') },
      { label: 'プレイリストに追加', icon: 'plus', run: () => addToPlaylistDialog(g.tracks.map((t) => t.id)) },
      ...(g.tracks.length ? [{ label: 'アルバムにする', icon: 'note', run: () => folderToAlbum(key) }] : []),
    ]);
    return;
  }
  const groups = buildFolderGroups();
  if (!groups.some((g) => folderIsUnder(g.folder, key))) return;
  const tracks = folderSubtreeTracks(key, groups);
  const { name } = folderNameParts(key);
  menuDialog(name, [
    { label: '選択する', run: () => enterSelectMode(key, 'folder') },
    { label: 'プレイリストに追加', icon: 'plus', run: () => addToPlaylistDialog(tracks.map((t) => t.id)) },
    ...(tracks.length ? [{ label: 'アルバムにする', icon: 'note', run: () => folderToAlbum(key) }] : []),
  ]);
}

// 選んだフォルダ（複数可）の配下すべての曲をまとめて取り出す（重複なし）。
function folderTracksFromKeys(keys) {
  const groups = buildFolderGroups();
  const noneGroup = keys.includes(NONE_FOLDER) ? groupFolders().find((g) => g.key === NONE_FOLDER) : null;
  const seen = new Set();
  const result = [];
  const add = (list) => {
    for (const t of list) { if (!seen.has(t.id)) { seen.add(t.id); result.push(t); } }
  };
  for (const key of keys) {
    if (key === NONE_FOLDER) continue;
    add(folderSubtreeTracks(key, groups));
  }
  if (noneGroup) add(noneGroup.tracks);
  return result;
}

// 選んだフォルダ（複数可・配下も含む）を親の下にまとめる。
// nested=true（既定）: 選んだフォルダの末尾の名前を残したまま、親の子として入れ子にする（例: English/Vocaloid）。
//   選んだフォルダの配下（孫フォルダ）もそのまま構造を保って一緒に移る（例: English/Vocaloid/Old）。
// nested=false: 中身を混ぜて、対象の曲をすべて親フォルダ直下にする（元の名前は残らない）。
// その曲が他にも持っているフォルダ（複数所属）は setFolders で選んだ分だけ差し替え、他は壊さない。
async function mergeFoldersInto(keys, parentName, nested = true) {
  const name = String(parentName || '').trim();
  if (!name) return null;
  const realKeys = keys.filter((k) => k !== NONE_FOLDER);
  const noneSelected = keys.includes(NONE_FOLDER);
  const tracks = folderTracksFromKeys(keys);
  if (!tracks.length) return null;

  // f（曲が持つフォルダの1つ）が選んだキーのどれかの配下（自身を含む）にあれば、その新しい行き先を返す。
  // 無関係なら null（差し替えない）。
  const targetFor = (f) => {
    const k = realKeys.find((k) => folderIsUnder(f, k));
    if (!k) return null;
    if (!nested) return name;
    const leaf = folderNameParts(k).name;
    const rest = f === k ? '' : f.slice(k.length + 1);
    return rest ? `${name}/${leaf}/${rest}` : `${name}/${leaf}`;
  };

  for (const t of tracks) {
    const cur = foldersOf(t);
    let changed = false;
    let newList = cur.map((f) => {
      const to = targetFor(f);
      if (to === null) return f;
      changed = true;
      return to;
    });
    if (!cur.length && noneSelected) {
      // 未分類（フォルダなし）から選ばれた曲は、置き換える対象が無いので新しい名前を足す
      newList = [name];
      changed = true;
    }
    if (!changed) continue;
    setFolders(t, newList);
    await db.put('tracks', t);
  }
  await loadLibrary();
  render();
  return { name, count: tracks.length, nested };
}

async function runMergeFolders(keys, folderName, nested = true) {
  const res = await mergeFoldersInto(keys, folderName, nested);
  if (!res) return;
  exitSelectMode();
  const shown = folderDisplayPath(res.name);
  toast(nested ? `${res.count}曲を「${shown}」の下にまとめました` : `${res.count}曲を「${shown}」にまとめました`);
}

// 入れ子にするか、中身を混ぜるかを選ばせる小さな確認ダイアログ。
function askMergeMode(keys, name) {
  menuDialog(`「${folderDisplayPath(name)}」にまとめる`, [
    { label: '入れ子にする（元のフォルダ名を残す）', sel: true, run: () => runMergeFolders(keys, name, true) },
    { label: '中身を混ぜてまとめる（フォルダ名は残らない）', run: () => runMergeFolders(keys, name, false) },
  ]);
}

// 「1つのフォルダにまとめる」ダイアログ。既存フォルダから選ぶか、新しい名前を入力する。
// 選んだ後、入れ子にするか中身を混ぜるかを askMergeMode で確認する。
function mergeFoldersDialog(keys) {
  const groups = buildFolderGroups();
  const realKeys = keys.filter((k) => k !== NONE_FOLDER);
  const selectedGroups = groups.filter((g) => realKeys.includes(g.folder));
  const firstNamed = selectedGroups[0];
  // 統合先の候補から、選んだフォルダ自身とその配下（自分の子に自分を入れることになる）は外す
  const others = groups.filter((g) => !realKeys.some((k) => folderIsUnder(g.folder, k)));
  const opts = [
    {
      label: '新しいフォルダ名を入力',
      icon: 'plus',
      run: async () => {
        const name = await promptDialog('フォルダ名', firstNamed ? folderNameParts(firstNamed.folder).name : '', '例）お気に入り');
        if (!name) return;
        // promptDialog を閉じた直後の history.back() とダイアログの再オープンが競合しないよう、
        // 一呼吸置いてから次のダイアログを開く（menuDialog 自身のクリック処理と同じ考え方）
        setTimeout(() => askMergeMode(keys, name), 60);
      },
    },
    ...others.map((g) => ({
      label: `${folderDisplayPath(g.folder)}（${g.tracks.length}曲）`,
      run: () => askMergeMode(keys, g.folder),
    })),
  ];
  menuDialog('1つのフォルダにまとめる', opts);
}

async function folderSelectionToAlbumDialog(keys) {
  const tracks = folderTracksFromKeys(keys);
  if (!tracks.length) return;
  const realKeys = keys.filter((k) => k !== NONE_FOLDER);
  const initial = realKeys.length ? folderNameParts(realKeys[0]).name : '';
  const name = await promptDialog('アルバム名', initial, '例）青の記録');
  if (!name) return;
  await runMoveToAlbum(tracks.map((t) => t.id), name, undefined);
}

// 選んだフォルダ（配下の子フォルダも含む）を削除する。曲がそのフォルダにしか属していなければ
// 曲ごと削除するが、他のフォルダにも属している曲は消さず、選んだフォルダから外すだけにする。
async function folderDeleteSelection(keys) {
  const realKeys = keys.filter((k) => k !== NONE_FOLDER);
  const tracks = folderTracksFromKeys(keys);
  if (!tracks.length) return;
  const toDelete = [];
  const toUnlink = []; // { t, remaining }
  for (const t of tracks) {
    const remaining = foldersOf(t).filter((f) => !realKeys.some((k) => folderIsUnder(f, k)));
    if (remaining.length) toUnlink.push({ t, remaining });
    else toDelete.push(t);
  }
  let msg;
  if (toDelete.length && toUnlink.length) msg = `${toDelete.length}曲を削除し、${toUnlink.length}曲はフォルダから外します`;
  else if (toDelete.length) msg = `${toDelete.length}曲を端末から削除しますか？`;
  else msg = `${toUnlink.length}曲を、このフォルダから外します`;
  const ok = await confirmDialog(msg, toDelete.length ? '削除' : '外す', !!toDelete.length);
  if (!ok) return;

  for (const { t, remaining } of toUnlink) {
    setFolders(t, remaining);
    await db.put('tracks', t);
  }
  if (toDelete.length) await deleteTracksConfirmed(toDelete.map((t) => t.id));
  else {
    await loadLibrary();
    render();
  }
  toast(
    toDelete.length && toUnlink.length
      ? `${toDelete.length}曲を削除し、${toUnlink.length}曲をフォルダから外しました`
      : toDelete.length
      ? '削除しました'
      : 'フォルダから外しました'
  );
  exitSelectMode();
}

async function moveTracksArtist(ids, name) {
  const targets = ids.map((id) => state.byId.get(id)).filter(Boolean);
  for (const t of targets) {
    const oldKey = t.albumKey;
    t.artist = name;
    t.artistKey = norm(name);
    t.albumKey = albumKeyOf(t);
    if (t.artId === oldKey && t.artId !== t.albumKey) t.artId = t.albumKey || null;
    await db.put('tracks', t);
  }
  await loadLibrary();
  render();
  const cur = currentTrack();
  if (cur && targets.some((t) => t.id === cur.id)) updateNowUI(state.byId.get(cur.id));
}

async function renameArtistDialog(ids) {
  const first = state.byId.get(ids[0]);
  const name = await promptDialog('アーティスト名', first ? first.artist : '', '例）新しい名前');
  if (!name) return;
  await moveTracksArtist(ids, name);
  exitSelectMode();
  toast(`${ids.length}曲のアーティストを「${name}」に変更しました`);
}

/* ============================ プレイリスト ============================ */
async function newPlaylist(withTracks = []) {
  const name = await promptDialog('プレイリスト名', '', '例）お気に入り2026');
  if (!name) return null;
  const pl = { id: uid(), name, trackIds: withTracks.slice(), createdAt: Date.now(), updatedAt: Date.now() };
  await db.put('playlists', pl);
  await loadLibrary();
  render();
  toast(`「${name}」を作成しました`);
  return pl;
}

function addToPlaylistDialog(ids) {
  const opts = [
    { label: '＋ 新しいプレイリストを作る', icon: 'plus', run: () => newPlaylist(ids) },
    ...state.playlists.map((p) => ({
      label: `${p.name}（${p.trackIds.length}）`,
      run: async () => {
        const set = new Set(p.trackIds);
        const add = ids.filter((i) => !set.has(i));
        p.trackIds.push(...add);
        p.updatedAt = Date.now();
        await db.put('playlists', p);
        await loadLibrary();
        render();
        toast(add.length ? `${add.length}曲を追加しました` : '追加済みでした');
      },
    })),
  ];
  menuDialog('プレイリストに追加', opts);
}

function playlistMenu(id) {
  const pl = state.playlists.find((p) => p.id === id);
  if (!pl) return;
  menuDialog(pl.name, [
    { label: '再生', icon: 'play', run: () => { const ts = pl.trackIds.map((i) => state.byId.get(i)).filter(Boolean); playContext(ts, 0, pl.name); } },
    {
      label: '名前を変える',
      run: async () => {
        const n = await promptDialog('プレイリスト名', pl.name);
        if (!n) return;
        pl.name = n;
        pl.updatedAt = Date.now();
        await db.put('playlists', pl);
        await loadLibrary();
        render();
      },
    },
    {
      label: 'プレイリストを削除',
      icon: 'trash',
      danger: true,
      run: async () => {
        if (!(await confirmDialog(`「${pl.name}」を削除しますか？（曲は残ります）`, '削除', true))) return;
        await db.del('playlists', pl.id);
        await loadLibrary();
        if (route().name === 'playlist' && route().key === pl.id) popNav();
        else render();
        toast('削除しました');
      },
    },
  ]);
}

/* ============================ 取り込み ============================ */
function fingerprint(name, size) {
  return `${name}|${size}`;
}

// webkitRelativePath からフォルダのフルパスを取り出す（個別選択やドライブ取り込みでは空文字）
// 例: "Music/邦楽/青の記録/01.mp3" → "Music/邦楽/青の記録"
function folderOfPath(relPath) {
  if (!relPath) return '';
  const parts = String(relPath).split('/');
  parts.pop(); // ファイル名を除く
  return parts.join('/');
}

const IMPORT_CONCURRENCY = 4; // 同時に処理するファイル数
const IMPORT_BATCH_SIZE = 15; // このトラック数ごとに1トランザクションでまとめて書く

/* ---- 取り込み中の通知 ----
   ページ自体がバックグラウンドで凍結されることがあるので、Service Worker の登録経由で出す
   （new Notification() は Android では使えない）。通知が使えない環境では黙って諦める。 */
const IMPORT_NOTIF_TAG = 'import-progress';
let lastImportNotifAt = 0;
const IMPORT_NOTIF_GAP = 1000; // 進捗通知の更新間隔（間引き）

function importNotifyEnabled() {
  return db.setting('importNotify', true);
}

// 許可も拒否もされていなければ尋ねる。取り込みはユーザー操作から始まるので呼んでよい。
// 拒否されている・API が無い場合は何もせず false を返す（呼び出し側はアプリ内の帯だけで進める）。
async function ensureNotifyPermission() {
  if (!importNotifyEnabled()) return false;
  if (typeof Notification === 'undefined') return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

async function swRegistration() {
  if (!('serviceWorker' in navigator)) return null;
  try {
    return (await navigator.serviceWorker.getRegistration()) || null;
  } catch {
    return null;
  }
}

async function showAppNotification(title, opts) {
  if (!importNotifyEnabled()) return;
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const reg = await swRegistration();
  if (!reg) return;
  try {
    await reg.showNotification(title, opts);
  } catch (e) {
    console.warn('通知を表示できませんでした', e);
  }
}

// 進捗通知の更新は1秒に1回程度に間引く（毎曲更新すると重い）
function updateImportNotification(done, total) {
  const now = Date.now();
  if (now - lastImportNotifAt < IMPORT_NOTIF_GAP) return;
  lastImportNotifAt = now;
  showAppNotification('取り込み中', {
    tag: IMPORT_NOTIF_TAG,
    body: `${done} / ${total} 曲`,
    silent: true,
    renotify: false,
    requireInteraction: true,
  });
}

async function closeImportNotification() {
  const reg = await swRegistration();
  if (!reg) return;
  try {
    const list = await reg.getNotifications({ tag: IMPORT_NOTIF_TAG });
    list.forEach((n) => n.close());
  } catch {}
}

async function finishImportNotification(title, body) {
  await closeImportNotification();
  await showAppNotification(title, { body, requireInteraction: false, silent: false, renotify: false });
}

async function importFiles(files, source = 'local') {
  const list = [...files].filter((f) => f.type.startsWith('audio/') || /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus|m4b)$/i.test(f.name));
  if (!list.length) {
    toast('音声ファイルが見つかりませんでした');
    return;
  }
  if (importRunning) {
    // 取り込み中に同じフォルダをもう一度取り込もうとした場合などのガード。二重に走らせない。
    toast('取り込み中です');
    return;
  }
  // ここで同期的に確定させる。この下のどこかで最初に await を挟むと、ほぼ同時に呼ばれた
  // 2つの呼び出しが両方とも上のガードを通り抜けてしまう（await の前まではどちらも同期的に進むため）。
  importRunning = true;
  try {
    if (!(await confirmEnoughSpace(list))) return;
    await importFilesInner(list, source);
  } finally {
    importRunning = false; // 正常終了時は hideImportBar() で既に false になっているが、例外時の保険として必ず解放する
  }
}

/* ============================ 被り曲の判定 ============================
   同じ曲が二重に入るのを防ぐ。判断材料は2つ。
   1. 曲名・アーティストが同じで、長さもほぼ同じ → 同じ曲とみなす（別ファイルでも弾ける）
   2. ファイルサイズが同じものがあるときだけ、中身の指紋（先頭と末尾のハッシュ）を比べる
      → ファイル名が違うだけの複製を弾ける。全体を読まないので軽い */

function metaKeyOf(t) {
  return norm(t.title) + '|' + norm(t.artist);
}

// 先頭と末尾の 64KB だけを読んで指紋を作る（ファイル全体は読まない）
async function contentSig(blob) {
  if (!crypto.subtle) return null;
  const n = Math.min(65536, blob.size);
  const head = new Uint8Array(await blob.slice(0, n).arrayBuffer());
  const tail = new Uint8Array(await blob.slice(Math.max(0, blob.size - n)).arrayBuffer());
  const buf = new Uint8Array(head.length + tail.length);
  buf.set(head, 0);
  buf.set(tail, head.length);
  const dig = new Uint8Array(await crypto.subtle.digest('SHA-256', buf));
  return blob.size + ':' + Array.from(dig.slice(0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
}

// 既存の曲の指紋は、必要になったときだけ作って覚えておく（サイズが一致したときしか呼ばれない）。
// この取り込みで入れたばかりでまだ DB に書けていない曲は、手元の File から読む。
async function sigOfTrack(t, runFiles) {
  if (t.sig) return t.sig;
  try {
    const hint = runFiles && runFiles.get(t.id);
    const blob = hint || (await db.get('blobs', t.id));
    if (!blob) return null;
    t.sig = await contentSig(blob);
    if (t.sig && !hint) await db.put('tracks', t); // 既に保存済みの曲なら覚えさせておく
    return t.sig;
  } catch {
    return null;
  }
}

// 取り込み中に使う索引をまとめて作る。被り曲を検出したとき「どの曲の被りか」を
// 引けるよう、値は曲そのもの（配列・Map）を持たせる。
function buildDupIndex(tracks) {
  const byMeta = new Map(); // 「曲名|アーティスト」→ 曲の一覧（長さで絞り込む）
  const bySize = new Map(); // サイズ → その大きさの曲
  const sigs = new Map(); // 指紋 → 曲
  for (const t of tracks) {
    const mk = metaKeyOf(t);
    if (!byMeta.has(mk)) byMeta.set(mk, []);
    byMeta.get(mk).push(t);
    if (t.size) {
      if (!bySize.has(t.size)) bySize.set(t.size, []);
      bySize.get(t.size).push(t);
    }
    if (t.sig) sigs.set(t.sig, t);
  }
  return { byMeta, bySize, sigs };
}

// 長さは端末やタグの違いで数秒ずれることがあるので、少し幅を持たせる。
// 見つかった曲（無ければ null）を返す。
function findSameSongTrack(tracks, d) {
  return tracks.find((x) => Math.abs((x.duration || 0) - (d || 0)) <= 2) || null;
}

// 取り込みは SD の曲を端末内にコピーするので、ライブラリが大きいと保存上限に当たる。
// 始める前に数字を出して確かめてもらう（見積もれないときは黙って進める）。
async function confirmEnoughSpace(list) {
  const need = list.reduce((n, f) => n + (f.size || 0), 0);
  const est = await db.estimate();
  if (!est || !est.quota) return true;
  const free = est.quota - (est.usage || 0);
  if (need < free * 0.9) return true;
  return confirmDialog(
    `選んだ曲は ${fmtSize(need)} ですが、このアプリに残っている空きは ${fmtSize(free)} です。` +
      `途中で容量が尽きると、そこまでの曲だけが取り込まれます。このまま続けますか？`,
    '続ける'
  );
}

async function importFilesInner(list, source) {
  const startCount = state.tracks.length; // 実際に増えた曲数は、最後に数え直して求める
  const known = new Set(state.tracks.map((t) => t.fp));
  const fpIndex = new Map(state.tracks.map((t) => [t.fp, t])); // fp → 曲（被り曲にフォルダを足すため）
  const dupSkip = db.setting('dupSkip', true); // 被り曲を自動で飛ばすか
  const dup = buildDupIndex(state.tracks);
  const runFiles = new Map(); // この取り込みで入れた曲の id → File（指紋を作るときの読み元）
  let dupped = 0;
  // 被り曲として飛ばしたファイルにフォルダ情報があり、既存の曲がまだそのフォルダを
  // 持っていなければ、曲を増やす代わりにそのフォルダを既存の曲へ足す（フォルダごと消える不具合の対策）。
  let folderAdded = 0; // フォルダを足した件数（トーストに出す）
  const touchedFolderTracks = new Map(); // id → 曲（フォルダを足したので、まとめて最後に保存する）
  const pendingFolderByFp = new Map(); // fp → まだ曲オブジェクトが無いうちに来たフォルダの一覧（同時実行のすき間を埋める）
  function addFolderIfMissing(target, relPath) {
    if (!target) return;
    const folder = folderOfPath(relPath || '');
    if (!folder) return;
    const cur = foldersOf(target);
    if (cur.some((x) => norm(x) === norm(folder))) return; // 既に持っているフォルダなら何もしない
    setFolders(target, [...cur, folder]);
    touchedFolderTracks.set(target.id, target);
    folderAdded++;
  }
  // ジャケットの既存キーは取り込み開始時に1回だけまとめて取得しておく（1曲ごとに db.has() を呼ばない）
  const existingArt = new Set(await db.getAllKeys('art'));
  let added = 0,
    skipped = 0,
    done = 0;
  let importFailure = null; // 書き込みに失敗したらここに入れて、以降のバッチを試さない
  const total = list.length;
  showImportBar(`取り込み中 0 / ${total}`);
  // 許可を尋ねるが、取り込み自体はそれを待たずに始める
  // （requestPermission() は環境によっては解決が遅れることがあり、取り込みを止めたくない）。
  let notifyOn = false;
  ensureNotifyPermission()
    .then((v) => (notifyOn = v))
    .catch(() => {});

  // 取り込み中、選択モードやダイアログでライブラリの再読み込みが見送られたままにならないよう、
  // 定期的にリトライする（実際の反映は queueLibraryRefresh 側の間引き・busy 判定に従う）
  const refreshRetryTimer = setInterval(tryFlushLibraryRefresh, 700);

  const pending = []; // まだ DB に書いていない { track, blob, art }
  let flushChain = Promise.resolve(); // まとめ書きは重ならないよう直列に鎖でつなぐ
  const flushBatch = (items) => {
    flushChain = flushChain
      .then(() => (importFailure ? null : db.addTracks(items)))
      .then(() => {
        if (importFailure) return;
        appendTracksToState(items.map((it) => it.track)); // 追加分だけ手元に足す（全件読み直しはしない）
        queueLibraryRefresh();
      })
      .catch((e) => {
        // 保存容量が尽きた場合など。黙って握りつぶすと「曲が欠けたのに成功に見える」ので、ここで止める
        importFailure = e;
        progCancelled = true;
        console.error('まとめ書き失敗', e);
      });
    return flushChain;
  };
  const maybeFlush = (force = false) => {
    if (!pending.length) return Promise.resolve();
    if (!force && pending.length < IMPORT_BATCH_SIZE) return Promise.resolve();
    const items = pending.splice(0, pending.length);
    return flushBatch(items);
  };

  let nextIndex = 0;
  const bump = (f) => {
    done++;
    setImportBar(done / total, `取り込み中 ${done} / ${total}`);
    if (notifyOn) updateImportNotification(done, total);
  };

  async function worker() {
    while (true) {
      if (progCancelled) return;
      const i = nextIndex++;
      if (i >= total) return;
      const f = list[i];
      const fp = f.driveId ? 'drive:' + f.driveId : fingerprint(f.name, f.size);
      if (known.has(fp)) {
        skipped++;
        const target = fpIndex.get(fp);
        if (target) addFolderIfMissing(target, f.webkitRelativePath || '');
        else {
          // 同じ fp の曲がこの取り込みの中で今まさに作られている途中（並行実行のすき間）。
          // 曲オブジェクトができたときにまとめて足す。
          if (!pendingFolderByFp.has(fp)) pendingFolderByFp.set(fp, []);
          pendingFolderByFp.get(fp).push(f.webkitRelativePath || '');
        }
        bump(f);
        continue;
      }
      known.add(fp); // 同期的に確保するので、同時実行でも二重取り込みにならない
      try {
        const tags = await readTags(f);
        let duration = await readDurationFast(f);
        if (!duration) duration = await readDuration(f); // ヘッダから求まらなかったときだけ <audio> にフォールバック

        if (dupSkip) {
          // 1) 曲名・アーティスト・長さがほぼ同じなら、同じ曲とみなす
          const mk = norm(tags.title || f.name) + '|' + norm(tags.artist || '');
          const seen = dup.byMeta.get(mk);
          const metaMatch = seen && findSameSongTrack(seen, duration);
          if (metaMatch) {
            dupped++;
            addFolderIfMissing(metaMatch, f.webkitRelativePath || '');
            bump(f);
            continue;
          }
          // 2) 同じサイズの曲があるときだけ、中身の指紋を比べる（無ければ読まない）
          const sameSize = dup.bySize.get(f.size);
          if (sameSize && sameSize.length) {
            const sig = await contentSig(f);
            if (sig) {
              let match = dup.sigs.get(sig) || null;
              if (!match) {
                for (const other of sameSize) {
                  if ((await sigOfTrack(other, runFiles)) === sig) {
                    dup.sigs.set(sig, other);
                    match = other;
                    break;
                  }
                }
              }
              if (match) {
                dupped++;
                addFolderIfMissing(match, f.webkitRelativePath || '');
                bump(f);
                continue;
              }
            }
          }
        }
        const id = uid();
        const folder = folderOfPath(f.webkitRelativePath || '');
        const track = {
          id,
          fp,
          title: tags.title || f.name,
          artist: tags.artist || '',
          album: tags.album || '',
          albumArtist: tags.albumArtist || '',
          trackNo: tags.trackNo || 0,
          year: tags.year || '',
          genre: tags.genre || '',
          duration,
          size: f.size,
          mime: f.type || '',
          fileName: f.name,
          folder,
          folderKey: norm(folder),
          source,
          driveId: f.driveId || null,
          addedAt: Date.now(),
          playCount: 0,
          lastPlayed: 0,
          favorite: false,
          artId: null,
        };
        track.albumKey = albumKeyOf(track);
        track.artistKey = norm(track.artist);
        track.artId = track.albumKey || 'track:' + id;
        if (dupSkip) {
          // 同じ取り込みの中でも二重に入らないよう、その場で索引に足す
          const mk = metaKeyOf(track);
          if (!dup.byMeta.has(mk)) dup.byMeta.set(mk, []);
          dup.byMeta.get(mk).push(track);
          if (!dup.bySize.has(track.size)) dup.bySize.set(track.size, []);
          dup.bySize.get(track.size).push(track);
          runFiles.set(track.id, f); // 同じサイズの曲が後から来たとき、ここから指紋を作る
        }
        // 同じ fp の曲を待っていた「同時実行のすき間」の分があれば、ここでフォルダを足す
        fpIndex.set(track.fp, track);
        const waitingFolders = pendingFolderByFp.get(track.fp);
        if (waitingFolders) {
          for (const relPath of waitingFolders) addFolderIfMissing(track, relPath);
          pendingFolderByFp.delete(track.fp);
        }
        let artBlob = null;
        if (tags.picture && !existingArt.has(track.artId)) {
          artBlob = tags.picture;
          existingArt.add(track.artId); // 同じ取り込み内で同アルバムの2曲目以降は重ねて書かない
        }
        // 元ファイルを消したり SD を抜いても再生できるよう、file.slice() で参照を確定させて保存する
        // （実験で確認済み: File/Blob は IndexedDB に入れた時点で内容が保存され、元ファイル削除後も読み出せる。
        //   arrayBuffer() でファイル全体を JS メモリにコピーする必要はない）
        const stored = f.slice(0, f.size, f.type || 'audio/mpeg');
        pending.push({ track, blob: stored, art: artBlob });
        added++;
        await maybeFlush(false);
      } catch (e) {
        console.error('取り込み失敗', f.name, e);
      }
      bump(f);
    }
  }

  const workers = Array.from({ length: Math.min(IMPORT_CONCURRENCY, total) }, () => worker());
  await Promise.all(workers);
  await maybeFlush(true);
  await flushChain;
  clearInterval(refreshRetryTimer);

  // 被り曲にフォルダを足した分は、ここでまとめて保存する（同じ曲を複数回さわっても最終状態を1回で書く）
  if (touchedFolderTracks.size) {
    for (const t of touchedFolderTracks.values()) {
      try {
        await db.put('tracks', t);
      } catch (e) {
        console.error('フォルダの追加を保存できませんでした', e);
      }
    }
  }

  hideImportBar();
  await loadLibrary(); // 取り込みが終わったところで一度だけ整合を取る
  render();
  added = Math.max(0, state.tracks.length - startCount); // 書けなかった分を含めない実数

  const failed = !!importFailure;
  const quotaFull = failed && /quota|storage/i.test(`${importFailure.name || ''} ${importFailure.message || ''}`);
  const cancelled = progCancelled && !failed;
  let summary;
  if (quotaFull) summary = `端末の空き容量が足りず中断しました（${added}曲を追加）`;
  else if (failed) summary = `保存に失敗して中断しました（${added}曲を追加）`;
  else if (cancelled) summary = `中止しました（${added}曲を追加）`;
  else {
    const notes = [];
    if (skipped) notes.push(`${skipped}曲は取り込み済み`);
    if (dupped) notes.push(`${dupped}曲は同じ曲のため飛ばしました`);
    if (folderAdded) notes.push(`${folderAdded}曲に別のフォルダを追加`);
    summary = `${added}曲を追加${notes.length ? `（${notes.join('・')}）` : ''}`;
  }

  toast(failed || cancelled ? `${summary}。同じフォルダを選び直すと、残りだけが追加されます` : summary, 6000);
  finishImportNotification(failed ? '取り込みを中断しました' : cancelled ? '取り込みを中止しました' : '取り込み完了', summary);

  // 取り込み直後の自動ジャケット取得は、対象が多いと延々と続いて「終わらない」ように見えるので控える
  if (added && !failed && db.setting('autoArt', true)) fetchMissingArt(true, 40);
}

/* ---- ジャケットをネットから探す ---- */
async function fetchMissingArt(silent = false, maxTargets = 0) {
  if (!navigator.onLine) {
    if (!silent) toast('オフラインです');
    return;
  }
  // 既存のジャケットは1回だけまとめて取得する（アルバムごとに db.has() を呼ぶと数百枚で重くなる）
  const haveArt = new Set(await db.getAllKeys('art'));
  const targets = groupAlbums().filter((g) => g.album && g.album !== '不明なアルバム' && !(g.artId && haveArt.has(g.artId)));
  if (!targets.length) {
    if (!silent) toast('不足しているジャケットはありません');
    return;
  }
  // 自動実行で対象が多すぎるときは走らせない。1枚ずつネットに問い合わせるので、
  // 数百枚あると延々と続き「終わらない」ように見えてしまう。
  if (maxTargets && targets.length > maxTargets) {
    toast(`ジャケット未設定が${targets.length}枚あります。設定から「まとめて取得」で取り込めます`, 6000);
    return;
  }
  // 自動実行のときは画面を塞がず、裏でゆっくり探す
  if (silent) toast(`ジャケットを探しています（${targets.length}件）`);
  else showProgress('ジャケットを探しています…');
  let got = 0;
  for (let i = 0; i < targets.length; i++) {
    if (!silent && progCancelled) break;
    const g = targets[i];
    if (!silent) setProgress(i / targets.length, `${i + 1} / ${targets.length}\n${g.album}`);
    try {
      const blob = await art.autoFind(g.album, g.artist);
      if (blob) {
        await db.put('art', blob, g.key);
        dropArtUrl(g.key);
        for (const t of g.tracks) {
          if (t.artId !== g.key) {
            t.artId = g.key;
            await db.put('tracks', t);
          }
        }
        got++;
      }
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!silent) hideProgress();
  await loadLibrary();
  render();
  if (got) toast(`${got}件のジャケットを設定しました`);
  else if (!silent) toast('ジャケットは見つかりませんでした');
}

async function findArtDialog(albumKey) {
  const g = groupAlbums().find((x) => x.key === albumKey);
  if (!g) return;
  const run = async (term) => {
    openDialog(`<h3>ジャケットを探す</h3><div class="pad muted">検索中…</div>`);
    let results = [];
    try {
      results = await art.search(term);
    } catch (e) {
      closeDialog();
      toast(e.message || '検索できませんでした');
      return;
    }
    const html =
      `<h3>ジャケットを選ぶ</h3>
       <div class="pad"><input id="at" type="text" value="${esc(term)}"></div>
       <div class="actions"><button class="btn" id="ar">この言葉で再検索</button></div>` +
      (results.length
        ? `<div class="art-grid">${results
            .map((r, i) => `<button data-i="${i}"><img src="${esc(r.thumb)}" alt=""><div class="cap">${esc(r.album)}<br>${esc(r.artist)}</div></button>`)
            .join('')}</div>`
        : `<div class="pad muted">見つかりませんでした</div>`) +
      `<div class="actions"><button class="btn ghost full" id="ax">閉じる</button></div>`;
    closeDialog();
    setTimeout(() => {
      openDialog(html, (root) => {
        $('#ax', root).onclick = closeDialog;
        $('#ar', root).onclick = () => {
          const v = $('#at', root).value.trim();
          closeDialog();
          setTimeout(() => run(v), 80);
        };
        root.querySelectorAll('.art-grid button').forEach((b) =>
          b.addEventListener('click', async () => {
            const r = results[+b.dataset.i];
            closeDialog();
            try {
              toast('取得中…');
              const blob = await art.fetchImage(r.url);
              await db.put('art', blob, g.key);
              dropArtUrl(g.key);
              for (const t of g.tracks) {
                t.artId = g.key;
                await db.put('tracks', t);
              }
              await loadLibrary();
              render();
              const cur = currentTrack();
              if (cur && g.tracks.some((t) => t.id === cur.id)) updateNowUI(state.byId.get(cur.id));
              toast('ジャケットを設定しました');
            } catch (e) {
              toast(e.message || '画像を取得できませんでした');
            }
          })
        );
      });
    }, 60);
  };
  run(`${g.artist} ${g.album}`.trim());
}

/* ============================ Google ドライブ ============================ */
const driveState = { path: [], items: [], busy: false };

function openDriveSheet() {
  openSheet('sheetDrive');
  renderDrive();
}

function renderDrive() {
  const body = $('#driveBody');
  const clientId = db.setting('driveClientId', '');
  if (!drive.hasToken()) {
    body.innerHTML = `
      <div class="sec">Google ドライブに接続</div>
      <div class="field">
        <div class="s muted" style="font-size:12px;line-height:1.8;margin-bottom:8px">
          自分の Google Cloud で作った OAuth クライアントID（ウェブアプリ）を貼り付けてください。<br>
          手順は README.md に書いてあります。
        </div>
        <input id="cid" type="text" placeholder="xxxxxxx.apps.googleusercontent.com" value="${esc(clientId)}">
      </div>
      <div class="field"><button class="btn primary full" id="connect">接続する</button></div>
      <div class="sec">ヒント</div>
      <div class="item"><div class="txt"><div class="s">曲はダウンロードして端末に保存されます。取り込んだあとはオフラインでも再生できます。</div></div></div>`;
    $('#connect').onclick = async () => {
      const id = $('#cid').value.trim();
      if (!id) return toast('クライアントIDを入力してください');
      await db.setSetting('driveClientId', id);
      try {
        toast('Google の画面を開きます…');
        await drive.authorize(id);
        driveState.path = [{ id: 'root', name: 'マイドライブ' }];
        await loadDriveFolder();
      } catch (e) {
        toast(e.message || '接続できませんでした');
      }
    };
    return;
  }
  const crumbs = driveState.path.map((p, i) => `<span data-crumb="${i}" style="color:${i === driveState.path.length - 1 ? 'var(--tx)' : 'var(--acc)'}">${esc(p.name)}</span>`).join('<span class="muted"> / </span>');
  const folders = driveState.items.filter((f) => f.mimeType === 'application/vnd.google-apps.folder');
  const audios = driveState.items.filter((f) => drive.isAudio(f));
  body.innerHTML = `
    <div class="sec" id="crumbs" style="line-height:1.9">${crumbs}</div>
    <div class="detail-actions">
      <button class="btn primary" id="importFolder">このフォルダを取り込む</button>
      <button class="btn" id="signout">切断</button>
    </div>
    ${folders.map((f) => `<div class="item" data-folder="${esc(f.id)}" data-name="${esc(f.name)}"><svg style="color:var(--sub)"><use href="#i-folder"/></svg><div class="txt"><div class="t">${esc(f.name)}</div></div></div>`).join('')}
    ${audios.map((f) => `<div class="item" data-file="${esc(f.id)}" data-name="${esc(f.name)}"><svg style="color:var(--sub)"><use href="#i-note"/></svg><div class="txt"><div class="t">${esc(f.name)}</div><div class="s">${f.size ? fmtSize(+f.size) : ''}</div></div></div>`).join('')}
    ${!folders.length && !audios.length ? emptyState('このフォルダには音声ファイルがありません') : ''}`;

  body.querySelectorAll('[data-crumb]').forEach((n) =>
    n.addEventListener('click', () => {
      driveState.path = driveState.path.slice(0, +n.dataset.crumb + 1);
      loadDriveFolder();
    })
  );
  body.querySelectorAll('[data-folder]').forEach((n) =>
    n.addEventListener('click', () => {
      driveState.path.push({ id: n.dataset.folder, name: n.dataset.name });
      loadDriveFolder();
    })
  );
  body.querySelectorAll('[data-file]').forEach((n) =>
    n.addEventListener('click', async () => {
      const f = driveState.items.find((x) => x.id === n.dataset.file);
      await importFromDrive([f]);
    })
  );
  $('#signout').onclick = () => {
    drive.signOut();
    driveState.items = [];
    renderDrive();
  };
  $('#importFolder').onclick = async () => {
    const cur = driveState.path[driveState.path.length - 1];
    showProgress('フォルダの中を調べています…');
    try {
      const files = await drive.collectAudio(cur.id, (n) => setProgress(0, `${n} 曲みつかりました…`));
      hideProgress();
      if (!files.length) return toast('音声ファイルがありませんでした');
      if (await confirmDialog(`${files.length}曲を取り込みますか？`, '取り込む')) await importFromDrive(files);
    } catch (e) {
      hideProgress();
      toast(e.message || '読み取れませんでした');
    }
  };
}

async function loadDriveFolder() {
  const cur = driveState.path[driveState.path.length - 1];
  $('#driveTitle').textContent = cur.name;
  showProgress('読み込み中…');
  try {
    driveState.items = await drive.listChildren(cur.id);
  } catch (e) {
    toast(e.message || '読み取れませんでした');
    driveState.items = [];
  }
  hideProgress();
  renderDrive();
}

async function importFromDrive(files) {
  const known = new Set(state.tracks.map((t) => t.fp));
  const todo = files.filter((f) => !known.has('drive:' + f.id));
  if (!todo.length) {
    toast('すべて取り込み済みです');
    return;
  }
  showProgress('ダウンロード中…');
  const blobs = [];
  for (let i = 0; i < todo.length; i++) {
    if (progCancelled) break;
    const f = todo[i];
    setProgress(i / todo.length, `${i + 1} / ${todo.length}\n${f.name}`);
    try {
      const blob = await drive.download(f.id);
      const file = new File([blob], f.name, { type: blob.type || f.mimeType || 'audio/mpeg' });
      file.driveId = f.id;
      blobs.push(file);
    } catch (e) {
      console.error('ダウンロード失敗', f.name, e);
    }
  }
  hideProgress();
  if (blobs.length) await importFiles(blobs, 'drive');
}

/* ============================ 設定画面 ============================ */
async function renderSettings() {
  const body = $('#settingsBody');
  const est = await db.estimate();
  const used = est ? fmtSize(est.usage || 0) : '—';
  const quota = est && est.quota ? fmtSize(est.quota) : '—';
  const persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : false;
  const unplug = db.setting('unplug', 'pause');
  const autoResume = db.setting('autoResume', true);
  const dupSkip = db.setting('dupSkip', true);
  const autoArt = db.setting('autoArt', true);
  const importNotify = db.setting('importNotify', true);
  const minAlbumTracks = +db.setting('minAlbumTracks', 5) || 5;
  const totalSize = state.tracks.reduce((s, t) => s + (t.size || 0), 0);

  const installed = isStandalone();
  const installSub = installed
    ? 'ホーム画面のアイコンから起動しています'
    : installPrompt
    ? 'タップするとホーム画面に追加できます'
    : '追加のしかたを表示します';

  const themeNow = THEMES.find((x) => x.id === db.setting('theme', 'sumi')) || THEMES[0];
  const accentNow = ACCENTS.find((x) => x.id === db.setting('accent', 'kohaku')) || ACCENTS[0];
  const fontNow = FONTS.find((x) => x.id === db.setting('font', 'system')) || FONTS[0];

  body.innerHTML = `
    <div class="sec">見た目</div>
    <div class="item" data-act="theme"><div class="txt"><div class="t">テーマ</div>
      <div class="s">${esc(themeNow.name)}</div></div><span class="sw-dot"></span></div>
    <div class="item" data-act="accent"><div class="txt"><div class="t">アクセントカラー</div>
      <div class="s">${esc(accentNow.name)}</div></div><span class="sw-dot acc"></span></div>
    <div class="item" data-act="font"><div class="txt"><div class="t">フォント</div>
      <div class="s">${esc(fontNow.name)}・端末に無い書体は標準で表示されます</div></div></div>
    <div class="item" data-act="appicon"><div class="txt">
      <div class="t">アプリのアイコン</div>
      <div class="s">テーマとアクセントに合わせて作られます。ホーム画面のアイコンをいま変えるには、
      いったん外してもう一度追加してください</div></div>
      <img class="icon-preview" id="iconPreview" alt=""></div>

    <div class="sec">アプリとして使う</div>
    <div class="item" data-act="install"><svg style="color:${installed ? 'var(--acc)' : 'var(--sub)'}"><use href="#i-install"/></svg>
      <div class="txt"><div class="t">${installed ? 'インストール済み' : 'ホーム画面に追加'}</div><div class="s">${installSub}</div></div></div>

    <div class="sec">曲を取り込む</div>
    <div class="item" data-act="pickFiles"><svg style="color:var(--sub)"><use href="#i-note"/></svg>
      <div class="txt"><div class="t">端末・microSD から選ぶ</div><div class="s">ファイルを選んでアプリ内に保存します</div></div></div>
    <div class="item" data-act="pickDir"><svg style="color:var(--sub)"><use href="#i-folder"/></svg>
      <div class="txt"><div class="t">フォルダごと取り込む</div><div class="s">端末によっては使えないことがあります</div></div></div>
    <div class="item" data-act="drive"><svg style="color:var(--sub)"><use href="#i-cloud"/></svg>
      <div class="txt"><div class="t">Google ドライブから取り込む</div><div class="s">初回だけクライアントIDの設定が必要です</div></div></div>
    <div class="item" data-act="toggleImportNotify"><div class="txt"><div class="t">取り込みの進捗を通知に出す</div><div class="s">ホーム画面に追加していると、通知欄でも進み具合を確認できます</div></div>
      <div class="switch ${importNotify ? 'on' : ''}"></div></div>
    <div class="item" data-act="toggleDupSkip"><div class="txt"><div class="t">同じ曲は取り込まない</div><div class="s">曲名・アーティスト・長さが同じもの、中身が同じファイルを飛ばします</div></div>
      <div class="switch ${dupSkip ? 'on' : ''}"></div></div>
    <div class="item" data-act="findDups"><svg style="color:var(--sub)"><use href="#i-trash"/></svg>
      <div class="txt"><div class="t">重複した曲を探す</div><div class="s">すでに入っている被りを見つけて、1曲だけ残して片づけます</div></div></div>

    <div class="sec">アルバム・タブ</div>
    <div class="item"><div class="txt"><div class="t">アルバムとして扱う最小曲数</div><div class="s">これより少ない曲数のアルバムは「アルバム」タブに出さず、フォルダ側でまとめて見られます</div></div>
      <select data-act="minAlbumTracks">${[1, 2, 3, 4, 5, 6].map((n) => `<option value="${n}" ${minAlbumTracks === n ? 'selected' : ''}>${n}曲</option>`).join('')}</select></div>
    <div class="item" data-act="tabs"><svg style="color:var(--sub)"><use href="#i-folder"/></svg>
      <div class="txt"><div class="t">タブの並びと表示</div><div class="s">表示するタブや、並ぶ順番を変更します</div></div></div>

    <div class="sec">ジャケット</div>
    <div class="item" data-act="toggleArt"><div class="txt"><div class="t">取り込んだら自動で探す</div><div class="s">タグに画像がない曲だけ、ネットから検索します</div></div>
      <div class="switch ${autoArt ? 'on' : ''}"></div></div>
    <div class="item" data-act="fetchArt"><div class="txt"><div class="t">足りないジャケットをまとめて取得</div></div><svg style="color:var(--sub)"><use href="#i-img"/></svg></div>

    <div class="sec">再生</div>
    <div class="item"><div class="txt"><div class="t">イヤホンが外れたとき</div><div class="s">端末が自動で止める場合もあります</div></div>
      <select data-act="unplug">
        <option value="pause" ${unplug === 'pause' ? 'selected' : ''}>停止する</option>
        <option value="mute" ${unplug === 'mute' ? 'selected' : ''}>消音する</option>
        <option value="off" ${unplug === 'off' ? 'selected' : ''}>何もしない</option>
      </select></div>
    <div class="item" data-act="toggleAutoResume"><div class="txt"><div class="t">外部で止まったら再開する</div><div class="s">端末や他のアプリに止められたとき、一度だけ再生し直します</div></div>
      <div class="switch ${autoResume ? 'on' : ''}"></div></div>
    <div class="item" data-act="eq"><div class="txt"><div class="t">イコライザ</div><div class="s">${P.eqEnabled() ? 'オン' : 'オフ'}</div></div><svg style="color:var(--sub)"><use href="#i-eq"/></svg></div>
    <div class="item" data-act="playLog"><div class="txt"><div class="t">再生の記録を見る</div><div class="s">勝手に止まったときに、直前に何が起きたかを確かめられます</div></div></div>

    <div class="sec">保存</div>
    <div class="item"><div class="txt"><div class="t">曲のデータ</div><div class="s">${state.tracks.length}曲 / ${fmtSize(totalSize)}</div></div></div>
    <div class="item"><div class="txt"><div class="t">アプリの使用容量</div><div class="s">${used} / 上限のめやす ${quota}</div></div></div>
    <div class="item" data-act="persist"><div class="txt"><div class="t">保存を固定する</div><div class="s">${persisted ? '有効（端末の空き不足でも消されにくい）' : '無効（タップして有効化）'}</div></div></div>
    <div class="item" data-act="wipe"><div class="txt"><div class="t" style="color:var(--danger)">ライブラリを全部消す</div><div class="s">曲・ジャケット・プレイリストをすべて削除します</div></div></div>

    <div class="sec">このアプリ</div>
    <div class="item"><div class="txt"><div class="t">バージョン</div><div class="s">${APP_VERSION}${navigator.onLine ? '' : ' · オフライン'}</div></div></div>`;

  // 見本のアイコン（生成済みなら反映。まだなら updateAppIcon() が終わり次第 #iconPreview に反映される）
  const iconPreviewEl = $('#iconPreview', body);
  if (iconPreviewEl && iconObjectUrls.icon192) iconPreviewEl.src = iconObjectUrls.icon192;

  body.querySelectorAll('[data-act]').forEach((n) => {
    const act = n.dataset.act;
    if (act === 'appicon') return; // 見本を出すだけ。タップしても何もしない（他の data-act に巻き込まれない）
    if (act === 'unplug') {
      n.onchange = () => db.setSetting('unplug', n.value);
      return;
    }
    if (act === 'minAlbumTracks') {
      n.onchange = async () => {
        await db.setSetting('minAlbumTracks', +n.value);
        albumsShowAll = false;
        render();
      };
      return;
    }
    n.onclick = async () => {
      if (act === 'playLog') showPlayLog();
      else if (act === 'theme') openThemeDialog();
      else if (act === 'accent') openAccentDialog();
      else if (act === 'font') openFontDialog();
      else if (act === 'install') await installFlow();
      else if (act === 'pickFiles') $('#filePick').click();
      else if (act === 'pickDir') $('#dirPick').click();
      else if (act === 'drive') openDriveSheet();
      else if (act === 'tabs') {
        openSheet('sheetTabs');
        renderTabsSettings();
      }
      else if (act === 'toggleArt') {
        await db.setSetting('autoArt', !db.setting('autoArt', true));
        renderSettings();
      } else if (act === 'toggleAutoResume') {
        await db.setSetting('autoResume', !db.setting('autoResume', true));
        renderSettings();
      } else if (act === 'toggleImportNotify') {
        await db.setSetting('importNotify', !db.setting('importNotify', true));
        renderSettings();
      } else if (act === 'toggleDupSkip') {
        await db.setSetting('dupSkip', !db.setting('dupSkip', true));
        renderSettings();
      } else if (act === 'findDups') await findDuplicatesDialog();
      else if (act === 'fetchArt') await fetchMissingArt();
      else if (act === 'eq') openEq();
      else if (act === 'persist') {
        const ok = await db.persist();
        toast(ok ? '保存を固定しました' : '端末が対応していないか、拒否されました');
        renderSettings();
      } else if (act === 'wipe') {
        if (!(await confirmDialog('本当にすべて削除しますか？この操作は戻せません。', '全部消す', true))) return;
        pauseWith('データを全部削除');
        await db.clear('tracks');
        await db.clear('blobs');
        await db.clear('art');
        await db.clear('playlists');
        artUrls.forEach((u) => u && URL.revokeObjectURL(u));
        artUrls.clear();
        state.queue = [];
        state.base = [];
        state.qi = -1;
        $('#mini').hidden = true;
        await db.setSetting('lastPlayback', null);
        await loadLibrary();
        render();
        renderSettings();
        toast('削除しました');
      }
    };
  });
}

/* ---- テーマ選択ダイアログ（実際の配色の小さな見本を並べる） ---- */
function openThemeDialog() {
  const current = db.setting('theme', 'sumi');
  const html =
    `<h3>テーマ</h3>` +
    THEMES.map((t) => {
      const sel = t.id === current;
      return `<div class="theme-opt${sel ? ' sel' : ''}" data-id="${t.id}">
        <span class="swatch"><span style="background:${t.bg}"></span><span style="background:${t.surface}"></span><span style="background:${t.tx}"></span></span>
        <span class="name">${esc(t.name)}</span>
        ${sel ? '<svg><use href="#i-check"/></svg>' : ''}
      </div>`;
    }).join('');
  openDialog(html, (root) => {
    root.querySelectorAll('.theme-opt').forEach((n) => {
      n.addEventListener('click', async () => {
        await db.setSetting('theme', n.dataset.id);
        applyAppearance();
        closeDialog();
        renderSettings();
      });
    });
  });
}

/* ---- アクセント選択ダイアログ（丸をグリッドで並べる） ---- */
function openAccentDialog() {
  const current = db.setting('accent', 'kohaku');
  const html =
    `<h3>アクセントカラー</h3><div class="acc-grid">` +
    ACCENTS.map((a) => {
      const sel = a.id === current;
      const bg = a.c ? a.c : 'var(--tx)';
      return `<div class="acc-opt${sel ? ' sel' : ''}" data-id="${a.id}">
        <span class="dot" style="background:${bg}">${sel ? '<svg><use href="#i-check"/></svg>' : ''}</span>
        <span class="label">${esc(a.name)}</span>
      </div>`;
    }).join('') +
    `</div>`;
  openDialog(html, (root) => {
    root.querySelectorAll('.acc-opt').forEach((n) => {
      n.addEventListener('click', async () => {
        await db.setSetting('accent', n.dataset.id);
        applyAppearance();
        closeDialog();
        renderSettings();
      });
    });
  });
}

/* ---- フォント選択ダイアログ（各項目をその書体で見せる） ----
   menuDialog は esc() でラベルを通すだけなので、見本を出すためにここで自前で組む。 */
function openFontDialog() {
  const current = db.setting('font', 'system');
  const html =
    `<h3>フォント</h3>` +
    FONTS.map((f) => {
      const sel = f.id === current;
      return `<div class="font-opt${sel ? ' sel' : ''}" data-id="${f.id}">
        <span class="sample" style="font-family:${f.family}">${esc(f.name)}：あのイーハトーヴォ Aa</span>
      </div>`;
    }).join('') +
    `<div class="pad"><div class="note">端末に無い書体を選ぶと、標準の書体で表示されることがあります。</div></div>`;
  openDialog(html, (root) => {
    root.querySelectorAll('.font-opt').forEach((n) => {
      n.addEventListener('click', async () => {
        await db.setSetting('font', n.dataset.id);
        applyAppearance();
        closeDialog();
        renderSettings();
      });
    });
  });
}

/* ============================ タブの並びと表示 ============================ */
function renderTabsSettings() {
  const body = $('#tabsBody');
  const tabs = getTabs();
  body.innerHTML =
    `<div class="sec">タップで表示・非表示、▲▼で並び替えます</div>` +
    tabs
      .map(
        (t, i) => `<div class="item">
      <div class="txt"><div class="t">${esc(TAB_LABELS[t.id])}</div></div>
      <button class="icon" data-act="tabUp" data-i="${i}" ${i === 0 ? 'disabled' : ''}><svg style="transform:rotate(180deg)"><use href="#i-down"/></svg></button>
      <button class="icon" data-act="tabDown" data-i="${i}" ${i === tabs.length - 1 ? 'disabled' : ''}><svg><use href="#i-down"/></svg></button>
      <div class="switch ${t.on ? 'on' : ''}" data-act="tabToggle" data-i="${i}" style="margin-left:4px"></div>
    </div>`
      )
      .join('');

  body.querySelectorAll('[data-act]').forEach((n) => {
    n.onclick = async () => {
      const i = +n.dataset.i;
      const act = n.dataset.act;
      const list = getTabs();
      if (act === 'tabUp') {
        if (i <= 0) return;
        [list[i - 1], list[i]] = [list[i], list[i - 1]];
      } else if (act === 'tabDown') {
        if (i >= list.length - 1) return;
        [list[i + 1], list[i]] = [list[i], list[i + 1]];
      } else if (act === 'tabToggle') {
        const willOn = !list[i].on;
        if (!willOn && list.filter((t) => t.on).length <= 1) {
          toast('最低1つはタブを表示してください');
          return;
        }
        list[i].on = willOn;
      } else return;

      await db.setSetting('tabs', list);
      renderTabsSettings();
      // いま見ているタブが非表示になったら、先頭の表示タブに切り替える
      if (state.routes.length === 1) {
        const vis = list.filter((t) => t.on);
        if (!vis.some((t) => t.id === route().name)) state.routes = [{ name: vis[0] ? vis[0].id : 'songs' }];
      }
      render();
    };
  });
}

async function installFlow() {
  if (isStandalone()) {
    toast('すでにホーム画面のアイコンから起動しています');
    return;
  }
  if (installPrompt) {
    const p = installPrompt;
    installPrompt = null;
    try {
      p.prompt();
      const { outcome } = await p.userChoice;
      if (outcome !== 'accepted') {
        installPrompt = p; // 断られたらまた出せるように戻す
        toast('追加をやめました');
      }
    } catch {
      installPrompt = p;
    }
    renderSettings();
    return;
  }

  // イベントが来ない環境（iPhone や、アプリ内ブラウザなど）向けの案内
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const inApp = /(FBAN|FBAV|Instagram|Line\/|Twitter|MicroMessenger)/i.test(ua);
  const swOk = !!navigator.serviceWorker.controller;

  const steps = ios
    ? `<b>Safari</b> でこのページを開き<br>
       1. 下（または上）の <b>共有ボタン</b>（□に↑）をタップ<br>
       2. メニューを下にたどって <b>「ホーム画面に追加」</b><br>
       3. 追加されたアイコンから起動する<br><br>
       ※ Chrome アプリではなく Safari で開く必要があります。`
    : `<b>Chrome</b> でこのページを開き<br>
       1. 右上の <b>⋮</b>（メニュー）をタップ<br>
       2. <b>「アプリをインストール」</b> または <b>「ホーム画面に追加」</b><br>
       3. 追加されたアイコンから起動する`;

  const warn = inApp
    ? `<div style="color:var(--acc);margin-bottom:10px">いまアプリ内ブラウザで開いています。メニューから「ブラウザで開く」を選んでから、もう一度お試しください。</div>`
    : !swOk
    ? `<div style="color:var(--acc);margin-bottom:10px">オフライン用の準備がまだ終わっていません。ページを一度再読み込みしてから、もう一度お試しください。</div>`
    : '';

  const diag = await installDiagnostics();

  openDialog(
    `<h3>ホーム画面に追加する</h3>
     <div class="pad" style="font-size:13px;line-height:1.9">
       ${warn}${steps}
     </div>
     <div class="pad">
       <button class="btn full" id="indiag">うまくいかないときの状態を見る</button>
     </div>
     <div class="pad" id="indiagbody" hidden style="font-size:11.5px;line-height:1.8">
       ${diag
         .map(([k, v]) => `<div style="display:flex;gap:8px"><span class="muted" style="width:8.5em;flex:none">${esc(k)}</span><span style="word-break:break-all">${esc(v)}</span></div>`)
         .join('')}
     </div>
     <div class="actions"><button class="btn full" id="insc">閉じる</button></div>`,
    (root) => {
      $('#insc', root).onclick = closeDialog;
      $('#indiag', root).onclick = () => {
        const b = $('#indiagbody', root);
        b.hidden = !b.hidden;
      };
    }
  );
}

// インストールできないときに、どこで引っかかっているかを見るための情報
// 直近の再生まわりの出来事を並べて見せる。原因の切り分け用。
function showPlayLog() {
  const lines = playLog.length ? playLog.slice().reverse() : ['まだ記録がありません'];
  openDialog(
    `<h3>再生の記録（新しい順）</h3>
     <div class="pad" style="font-size:11.5px;line-height:1.9;word-break:break-all">
       ${lines.map((l) => `<div>${esc(l)}</div>`).join('')}
     </div>
     <div class="actions"><button class="btn ghost" id="plClear">記録を消す</button><button class="btn" id="plClose">閉じる</button></div>`,
    (root) => {
      $('#plClose', root).onclick = closeDialog;
      $('#plClear', root).onclick = () => {
        playLog.length = 0;
        clearTimeout(plogSaveTimer);
        db.setSetting('playLog', []);
        closeDialog();
        toast('記録を消しました');
      };
    }
  );
}

async function installDiagnostics() {
  const ua = navigator.userAgent;
  const rows = [];
  rows.push(['表示モード', isStandalone() ? 'アプリとして起動中' : 'ブラウザのタブ']);

  let reg = null;
  try {
    reg = await navigator.serviceWorker.getRegistration();
  } catch {}
  rows.push([
    'オフライン準備',
    navigator.serviceWorker.controller ? '完了（このページを制御中）' : reg ? '登録済み・未制御（再読み込みで有効）' : '未登録',
  ]);

  try {
    const r = await fetch('manifest.json', { cache: 'no-store' });
    if (r.ok) {
      const m = await r.json();
      const icons = m.icons || [];
      const big = icons.filter((i) => String(i.type || '').includes('png') && parseInt(i.sizes, 10) >= 192);
      rows.push(['manifest', '読み込みOK']);
      rows.push(['アイコン', `${icons.length}件 / 192px以上のPNG ${big.length}件`]);
    } else {
      rows.push(['manifest', 'エラー ' + r.status]);
    }
  } catch {
    rows.push(['manifest', '取得できません']);
  }

  rows.push(['インストール要求', installPrompt ? '受け取り済み' : 'まだ来ていない']);
  const inApp = /(FBAN|FBAV|Instagram|Line\/|Twitter|MicroMessenger)/i.test(ua);
  rows.push(['ブラウザ', inApp ? 'アプリ内ブラウザ' : /CriOS/.test(ua) ? 'iOS版Chrome' : /Chrome\//.test(ua) ? 'Chrome系' : 'その他']);
  rows.push(['アプリ版', APP_VERSION]);
  rows.push(['UA', ua]);
  return rows;
}

// すでに取り込んである曲の中から被りを探して片づける。
// 残すのは「お気に入り > ファイルが大きい（音質が良いことが多い） > 先に入れた」の順。
async function findDuplicatesDialog() {
  const groups = new Map();
  for (const t of state.tracks) {
    const mk = metaKeyOf(t);
    if (!groups.has(mk)) groups.set(mk, []);
    groups.get(mk).push(t);
  }
  const dupSets = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    // 長さが近いものだけを1組とみなす
    const rest = list.slice().sort((a, b) => (a.duration || 0) - (b.duration || 0));
    let cur = [rest[0]];
    for (let i = 1; i < rest.length; i++) {
      if (Math.abs((rest[i].duration || 0) - (cur[cur.length - 1].duration || 0)) <= 2) cur.push(rest[i]);
      else {
        if (cur.length > 1) dupSets.push(cur);
        cur = [rest[i]];
      }
    }
    if (cur.length > 1) dupSets.push(cur);
  }

  if (!dupSets.length) {
    toast('重複した曲は見つかりませんでした');
    return;
  }
  const extra = dupSets.reduce((n, g) => n + g.length - 1, 0);
  const sample = dupSets
    .slice(0, 8)
    .map((g) => `<div style="display:flex;gap:8px"><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(g[0].title)}</span><span class="muted">${g.length}件</span></div>`)
    .join('');

  openDialog(
    `<h3>重複した曲</h3>
     <div class="pad" style="font-size:13px;line-height:1.9">
       ${dupSets.length}組・あわせて${extra}曲が余分に入っています。<br>
       <span class="muted" style="font-size:11.5px">各組で1曲だけ残します。お気に入り、次にファイルが大きいものを優先して残します。プレイリストからも取り除かれます。</span>
       <div style="margin-top:10px;font-size:12px">${sample}${dupSets.length > 8 ? '<div class="muted">…ほか</div>' : ''}</div>
     </div>
     <div class="actions"><button class="btn ghost" id="dupNo">閉じる</button><button class="btn danger" id="dupGo">${extra}曲を削除</button></div>`,
    (root) => {
      $('#dupNo', root).onclick = closeDialog;
      $('#dupGo', root).onclick = async () => {
        closeDialog();
        const remove = [];
        for (const g of dupSets) {
          const sorted = g.slice().sort((a, b) => (b.favorite ? 1 : 0) - (a.favorite ? 1 : 0) || (b.size || 0) - (a.size || 0) || (a.addedAt || 0) - (b.addedAt || 0));
          remove.push(...sorted.slice(1).map((t) => t.id));
        }
        await db.deleteTracks(remove);
        const set = new Set(remove);
        removeFromQueue(set);
        for (const pl of state.playlists) {
          const before = pl.trackIds.length;
          pl.trackIds = pl.trackIds.filter((x) => !set.has(x));
          if (pl.trackIds.length !== before) await db.put('playlists', pl);
        }
        await loadLibrary();
        render();
        renderSettings();
        toast(`${remove.length}曲の重複を削除しました`);
      };
    }
  );
}

/* ============================ イコライザ ============================ */
let eqPreset = '—';

function openEq() {
  openSheet('sheetEq');
  renderEq();
}

function renderEq() {
  const body = $('#eqBody');
  const on = P.eqEnabled();
  const gains = P.getEqGains();
  body.innerHTML = `
    <div class="item" data-act="toggle"><div class="txt"><div class="t">イコライザ</div><div class="s">オフのほうが安定して鳴ります</div></div>
      <div class="switch ${on ? 'on' : ''}"></div></div>
    <div class="item"><div class="txt"><div class="t">プリセット</div></div>
      <select id="preset">${['—', ...Object.keys(P.EQ_PRESETS)].map((k) => `<option${k === eqPreset ? ' selected' : ''}>${k}</option>`).join('')}</select></div>
    <div class="eq-wrap" style="${on ? '' : 'opacity:.4;pointer-events:none'}">
      ${P.EQ_BANDS.map(
        (hz, i) => `<div class="eq-band">
          <div class="v" id="v${i}">${gains[i] > 0 ? '+' : ''}${gains[i]}</div>
          <input type="range" min="-12" max="12" step="1" value="${gains[i]}" data-band="${i}">
          <div class="hz">${hz >= 1000 ? hz / 1000 + 'k' : hz}Hz</div>
        </div>`
      ).join('')}
    </div>
    <div class="field"><button class="btn full" id="eqReset">フラットに戻す</button></div>
    <div class="sec">再生速度</div>
    <div class="item"><div class="txt"><div class="t">速度</div><div class="s" id="rateLabel">${audio.playbackRate.toFixed(2)}x</div></div></div>
    <div class="field"><input id="rate" type="range" min="50" max="200" step="5" value="${Math.round(audio.playbackRate * 100)}"></div>`;

  body.querySelector('[data-act="toggle"]').onclick = async () => {
    P.setEqEnabled(!P.eqEnabled());
    await db.setSetting('eqOn', P.eqEnabled());
    syncControls();
    renderEq();
  };
  body.querySelectorAll('input[data-band]').forEach((s) => {
    s.oninput = () => {
      const i = +s.dataset.band;
      const v = +s.value;
      $('#v' + i, body).textContent = (v > 0 ? '+' : '') + v;
      P.setEqGain(i, v);
      if (eqPreset !== '—') {
        eqPreset = '—';
        $('#preset', body).value = '—';
      }
    };
  });
  $('#preset', body).onchange = (e) => {
    const p = P.EQ_PRESETS[e.target.value];
    if (!p) return;
    eqPreset = e.target.value;
    P.setEqGains(p);
    renderEq();
  };
  $('#eqReset', body).onclick = () => {
    eqPreset = 'フラット';
    P.setEqGains([0, 0, 0, 0, 0]);
    renderEq();
  };
  $('#rate', body).oninput = (e) => {
    const r = +e.target.value / 100;
    P.setRate(r);
    $('#rateLabel', body).textContent = r.toFixed(2) + 'x';
    db.setSetting('rate', r);
    syncControls();
  };
}

function syncTabsFade() {
  const el = $('#tabs');
  el.classList.toggle('fade-l', el.scrollLeft > 2);
  el.classList.toggle('fade-r', el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
}

/* ---- タブと Android の戻るボタン ----
   いちばん左のタブを「ホーム」とする。ほかのタブに移ったら戻る操作を1つだけ積み、
   戻るボタンでホームのタブへ帰る。ホームで戻るとアプリを閉じる（Android の普通の作法）。
   これまではどのタブからでも戻る一発でアプリが閉じていた。 */
let tabNavActive = false;
let tabNavCloser = null;
function homeTabId() {
  const v = visibleTabs();
  return v[0] ? v[0].id : 'songs';
}
function switchTab(id) {
  const home = homeTabId();
  if (id === home) {
    // 積んである「ホームへ戻る」がいちばん上にあればそれを消化する（中でホームへ切り替わる）。
    // 上に検索などが積まれているときは、そちらを壊さないよう画面だけ切り替える
    if (tabNavActive && navStack[navStack.length - 1] === tabNavCloser) popNav();
    else {
      state.routes = [{ name: id }];
      render();
    }
    return;
  }
  state.routes = [{ name: id }];
  if (!tabNavActive) {
    tabNavActive = true;
    tabNavCloser = () => {
      tabNavActive = false;
      tabNavCloser = null;
      state.routes = [{ name: homeTabId() }];
      render();
    };
    pushNav(tabNavCloser);
  }
  render();
}

// 検索欄も戻るボタンで閉じられるようにする（これまでは検索中に戻るとアプリが閉じていた）
function closeSearchNow() {
  state.searchOpen = false;
  $('#q').value = '';
  state.query = '';
  render();
}

/* ============================ イベント配線 ============================ */
function wire() {
  // タブ
  $('#tabs').addEventListener('scroll', syncTabsFade, { passive: true });
  window.addEventListener('resize', syncTabsFade);
  $('#tabs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tab]');
    if (!b) return;
    const go = () => switchTab(b.dataset.tab);
    if (state.selectMode) {
      exitSelectMode();
      setTimeout(go, 0); // 選択解除（popNav の非同期な後始末）を待ってから切り替える
    } else go();
  });

  $('#btnBack').onclick = () => popNav();
  $('#btnSettings').onclick = () => {
    openSheet('sheetSettings');
    renderSettings();
  };
  $('#btnSearch').onclick = () => {
    if (state.searchOpen) {
      popNav(); // 積んである「検索を閉じる」を消化する
      return;
    }
    state.searchOpen = true;
    pushNav(closeSearchNow);
    render();
    $('#q').focus();
  };
  let qTimer;
  $('#q').addEventListener('input', (e) => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      state.query = e.target.value;
      render();
    }, 180);
  });

  // 行の長押しで複数選択モードに入る（タッチ・マウス両対応）。曲行・フォルダ行の両方に対応する。
  const lp = { timer: 0, id: null, kind: 'song', moved: false, x: 0, y: 0, suppressClick: false };
  const cancelLongPress = () => { clearTimeout(lp.timer); lp.timer = 0; };
  view.addEventListener('pointerdown', (e) => {
    const row = e.target.closest('.row[data-id]');
    if (!row) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    lp.id = row.dataset.id;
    lp.kind = row.dataset.act === 'folder' ? 'folder' : 'song';
    lp.moved = false;
    lp.x = e.clientX;
    lp.y = e.clientY;
    cancelLongPress();
    lp.timer = setTimeout(() => {
      lp.timer = 0;
      if (lp.moved) return;
      lp.suppressClick = true;
      if (state.selectMode) {
        if (state.selectKind === lp.kind) toggleSelect(lp.id);
      } else enterSelectMode(lp.id, lp.kind);
    }, 500);
  });
  view.addEventListener('pointermove', (e) => {
    if (!lp.timer) return;
    if (Math.abs(e.clientX - lp.x) > 8 || Math.abs(e.clientY - lp.y) > 8) cancelLongPress();
  });
  view.addEventListener('pointerup', cancelLongPress);
  view.addEventListener('pointercancel', cancelLongPress);
  view.addEventListener('pointerleave', cancelLongPress, true);

  // 複数選択モードの上部バー・下部アクションバー
  $('#btnSelClose').onclick = () => exitSelectMode();
  $('#btnSelAll').onclick = () => {
    if (state.selectKind === 'folder') {
      // 階層のどの深さで選択モードに入っても、いま画面に出ているフォルダ行だけを全選択する
      const keys = [...document.querySelectorAll('#view .row[data-act="folder"][data-id]')].map((r) => r.dataset.id);
      state.selected = new Set(keys);
    } else {
      const { tracks } = currentListTracks();
      state.selected = new Set(tracks.map((t) => t.id));
    }
    syncSelectUI();
  };
  $('#selectBar').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const ids = [...state.selected];
    if (!ids.length) return;
    const act = b.dataset.act;
    if (act === 'selAlbum') chooseAlbumDialog(ids);
    else if (act === 'selArtist') renameArtistDialog(ids);
    else if (act === 'selPlaylist') addToPlaylistDialog(ids);
    else if (act === 'selDelete') {
      deleteTracks(ids, `${ids.length}曲`).then(() => {
        state.selected = new Set([...state.selected].filter((id) => state.byId.has(id)));
        if (state.selected.size === 0) exitSelectMode();
        else syncSelectUI();
      });
    }
  });

  // 複数選択モード（フォルダ）の操作バー
  $('#selectBarFolder').addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const keys = [...state.selected];
    if (!keys.length) return;
    const act = b.dataset.act;
    if (act === 'selFolderMerge') mergeFoldersDialog(keys);
    else if (act === 'selFolderAlbum') folderSelectionToAlbumDialog(keys);
    else if (act === 'selFolderPlaylist') addToPlaylistDialog(folderTracksFromKeys(keys).map((t) => t.id));
    else if (act === 'selFolderDelete') folderDeleteSelection(keys);
  });

  // 一覧のタップ
  view.addEventListener('click', (e) => {
    const n = e.target.closest('[data-act]');
    if (!n) return;
    const act = n.dataset.act;
    if (act === 'play') {
      if (lp.suppressClick) { lp.suppressClick = false; return; } // 長押しで選択モードに入った直後のクリックは無視
      // フォルダ詳細では子フォルダ行と曲行が同じ画面に混ざるので、フォルダを選択中は曲行に反応しない
      if (state.selectMode) { if (state.selectKind !== 'folder') toggleSelect(n.dataset.id); return; }
      const { tracks, label } = currentListTracks();
      const i = tracks.findIndex((t) => t.id === n.dataset.id);
      playContext(tracks, i < 0 ? 0 : i, label);
    } else if (act === 'menu') trackMenu(n.dataset.id);
    else if (act === 'album') pushRoute({ name: 'album', key: n.dataset.key });
    else if (act === 'artist') pushRoute({ name: 'artist', key: n.dataset.key });
    else if (act === 'folder') {
      if (lp.suppressClick) { lp.suppressClick = false; return; }
      // 曲を選択中のときは、混ざって出ているフォルダ行のタップでは移動しない
      if (state.selectMode) { if (state.selectKind === 'folder') toggleSelect(n.dataset.key); return; }
      pushRoute({ name: 'folder', key: n.dataset.key });
    }
    else if (act === 'foldermenu') folderMenu(n.dataset.key);
    else if (act === 'playlist') pushRoute({ name: 'playlist', key: n.dataset.key });
    else if (act === 'plmenu') playlistMenu(n.dataset.key);
    else if (act === 'newpl') newPlaylist();
    else if (act === 'findart') findArtDialog(n.dataset.key);
    else if (act === 'albummenu') albumMenu(n.dataset.key);
    else if (act === 'folderAlbum') folderToAlbum(n.dataset.key);
    else if (act === 'albumsShowAll') { albumsShowAll = !albumsShowAll; render(); }
    else if (act === 'sort') openSortDialog(n.dataset.screen, n.dataset.instkey);
    else if (act === 'playall') {
      const { tracks, label } = currentListTracks();
      playContext(tracks, 0, label);
    } else if (act === 'shuffleall') {
      const { tracks, label } = currentListTracks();
      if (!tracks.length) return;
      if (!state.shuffle) toggleShuffle();
      // 元の並びのまま渡す（混ぜたものを渡すと、シャッフルを切っても元の順に戻らない）。
      // 1曲目だけここで選び、残りは playList が混ぜる
      const ids = tracks.map((t) => t.id);
      playList(ids, ids.indexOf(shuffled(ids)[0]), label);
    }
  });

  // ミニプレーヤー
  $('#mini').addEventListener('click', (e) => {
    if (e.target.closest('#miniPlay')) return togglePlay();
    if (e.target.closest('#miniNext')) return next(false, 'UI');
    if (e.target.closest('#miniStop')) return stopPlayback();
    openSheet('sheetNow');
  });

  // 再生中画面
  $('#btnPlay').onclick = () => togglePlay();
  $('#btnNext').onclick = () => next(false, 'UI');
  $('#btnPrev').onclick = () => prev('UI');
  $('#btnShuffle').onclick = toggleShuffle;
  $('#btnRepeat').onclick = cycleRepeat;
  $('#nowQueue').onclick = showQueue;
  $('#nowStop').onclick = stopPlayback;
  document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => popNav()));
  $('#dialogWrap').querySelector('.backdrop').onclick = () => closeDialog();

  const seek = $('#seek');
  seek.addEventListener('input', () => {
    seeking = true;
    const d = audio.duration || 0;
    $('#curTime').textContent = fmtTime((seek.value / 1000) * d);
  });
  seek.addEventListener('change', () => {
    const d = audio.duration || 0;
    if (d) audio.currentTime = (seek.value / 1000) * d;
    seeking = false;
  });

  $('#tSpeed').onclick = speedDialog;
  $('#tEq').onclick = openEq;
  $('#tFav').onclick = () => {
    const t = currentTrack();
    if (t) toggleFav(t);
  };
  $('#tAdd').onclick = () => {
    const t = currentTrack();
    if (t) addToPlaylistDialog([t.id]);
  };
  $('#tTimer').onclick = timerDialog;
  $('#tVol').onclick = () => {
    const w = $('#volWrap');
    w.hidden = !w.hidden;
  };
  $('#vol').addEventListener('input', (e) => {
    P.setVolume(e.target.value / 100);
    db.setSetting('volume', e.target.value / 100);
  });

  // ファイル選択
  $('#filePick').addEventListener('change', (e) => {
    importFiles(e.target.files);
    e.target.value = '';
  });
  $('#dirPick').addEventListener('change', (e) => {
    importFiles(e.target.files);
    e.target.value = '';
  });
  $('#progCancel').onclick = () => {
    progCancelled = true;
    toast('中止しています…');
  };
  $('#importCancel').onclick = () => {
    progCancelled = true;
    toast('中止しています…');
  };

  // audio のイベント
  let kaLogged = false;
  audio.addEventListener('play', () => {
    P.clearPauseReason(); // 前の一時停止の理由が残っていたら捨てる（次の外部要因の pause に付かないように）
    P.startKeepAlive().then((ok) => {
      if (kaLogged && ok) return;
      kaLogged = true;
      plog(ok ? '無音の見張り役を開始（曲の切り替えで再生が途切れないように）' : '無音の見張り役を起動できなかった');
    });
    wantPlaying = true;
    lastPausedAt = 0;
    lastPlayStartAt = Date.now();
    syncControls();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = 'playing';
  });
  audio.addEventListener('pause', () => {
    const reason = P.takePauseReason();
    const wasEnded = audio.ended;
    if (wasEnded) {
      // 曲の終わりで自然に paused になったとき。true のままにしておき、
      // 直後の 'ended' （か、それを取りこぼしたときの watchdog）に後の判断を任せる。
      plog(`曲の終わり（位置 ${Math.round(audio.currentTime)}秒）`);
    } else {
      const wasWanted = wantPlaying;
      const why = reason || '外部（端末・他アプリ・イヤホン）';
      plog(
        `一時停止［${why}］（位置 ${Math.round(audio.currentTime)}秒/全体 ${Math.round(audio.duration || 0)}秒 · 見張り=${P.keepAliveState()} · 画面${
          document.visibilityState === 'visible' ? '表' : '裏'
        } · ready=${audio.readyState} · net=${audio.networkState}）`
      );
      // 自分たちの都合の pause は pauseWith() の時点で既に false にしてある。
      // ここに来るのは理由なし＝外部要因なので、意図が続いていることにはしない
      // （電話や他アプリの音声フォーカス奪取と喧嘩しないため）。
      wantPlaying = false;
      if (!reason) maybeAutoResume(wasWanted);
    }
    lastPausedAt = Date.now();
    syncControls();
    savePlayback();
    // 曲の自然な終わりでは 'playing' のままにしておく。ここで 'paused' に落とすと、
    // 曲が変わるたびに端末へ「停止した」→「再生中」のちらつきが伝わり、
    // 端末側が音声フォーカスを手放すきっかけになりうる。
    if (!wasEnded && 'mediaSession' in navigator) navigator.mediaSession.playbackState = 'paused';
    scheduleUpdateCheck();
  });
  audio.addEventListener('ended', () => {
    plog('曲が終わった');
    onEnded();
  });
  audio.addEventListener('stalled', () => {
    stalledCount++;
    if (stalledCount <= 2) plog('stalled（読み込みが詰まった）');
  });
  audio.addEventListener('waiting', () => {
    waitingCount++;
    // 毎曲の先頭で必ず出る waiting はローカル再生でも普通に起きるノイズなので、
    // 再生開始から1秒以内のものは記録しない
    if (waitingCount <= 2 && Date.now() - lastPlayStartAt >= 1000) plog('waiting（データ待ち）');
  });
  let tick = 0;
  audio.addEventListener('ratechange', syncTime);
  audio.addEventListener('timeupdate', () => {
    syncTime();
    if (Date.now() - tick > 5000) {
      tick = Date.now();
      savePlayback();
    }
  });
  audio.addEventListener('loadedmetadata', async () => {
    const t = currentTrack();
    if (t && (!t.duration || Math.abs(t.duration - audio.duration) > 1) && isFinite(audio.duration)) {
      t.duration = audio.duration;
      await db.put('tracks', t);
    }
    syncTime();
  });
  audio.addEventListener('error', () => {
    if (!audio.src) return; // 停止時に src を外したときは無視
    const code = audio.error && audio.error.code;
    plog(`再生エラー code=${code}`);
    // 本当に読めない・デコードできない場合だけ次へ送る。
    // 差し替えの一瞬に出る空振りのエラーで曲を飛ばさないようにする。
    if (code !== 3 && code !== 4) return;
    const t = currentTrack();
    toast(t ? `「${t.title}」は再生できませんでした` : 'この曲は再生できませんでした');
    skipAfterFailure();
  });

  P.onChange((type) => {
    if (type === 'sleep') syncControls();
    if (type === 'unplug') toast('イヤホンが外れたので止めました');
    if (type === 'unplug') plog('イヤホン判定で停止した');
  });

  window.addEventListener('online', () => toast('オンラインになりました', 1400));
}

function speedDialog() {
  const rates = [0.75, 0.9, 1.0, 1.1, 1.25, 1.5, 2.0];
  menuDialog(
    '再生速度',
    rates.map((r) => ({
      label: r.toFixed(2) + 'x',
      sel: Math.abs(audio.playbackRate - r) < 0.001,
      run: () => {
        P.setRate(r);
        db.setSetting('rate', r);
        syncControls();
      },
    }))
  );
}

function timerDialog() {
  const s = P.sleepState();
  const opts = [
    ...[5, 10, 15, 30, 45, 60, 90].map((m) => ({ label: `${m}分後に停止`, run: () => { P.sleepAfterMinutes(m); toast(`${m}分後に停止します`); } })),
    { label: 'この曲の終わりで停止', sel: s.mode === 'trackEnd', run: () => { P.sleepAfterTrack(); toast('この曲の終わりで停止します'); } },
  ];
  if (s.mode !== 'off') opts.push({ label: 'タイマーを解除', danger: true, run: () => { P.cancelSleep(); toast('タイマーを解除しました'); } });
  const title = s.mode === 'time' ? `あと ${fmtTime(s.remain / 1000)}` : s.mode === 'trackEnd' ? 'この曲の終わりで停止' : 'スリープタイマー';
  menuDialog(title, opts);
}

function showQueue() {
  const items = state.queue.map((id) => state.byId.get(id)).filter(Boolean);
  const html =
    `<h3>再生キュー（${items.length}曲）</h3>` +
    items
      .map((t, i) => `<div class="opt${i === state.qi ? ' sel' : ''}" data-i="${i}"><span>${i + 1}. ${esc(t.title)}<br><span class="muted" style="font-size:11px">${esc(t.artist || '')}</span></span></div>`)
      .join('') +
    `<div class="actions"><button class="btn ghost full" id="qc">閉じる</button></div>`;
  openDialog(html, (root) => {
    $('#qc', root).onclick = closeDialog;
    root.querySelectorAll('.opt[data-i]').forEach((n) =>
      n.addEventListener('click', () => {
        state.qi = +n.dataset.i;
        closeDialog();
        loadCurrent(true);
      })
    );
    const sel = root.querySelector('.opt.sel');
    if (sel) sel.scrollIntoView({ block: 'center' });
  });
}

function albumMenu(key) {
  const g = groupAlbums().find((x) => x.key === key);
  if (!g) return;
  menuDialog(g.album, [
    { label: 'プレイリストに追加', icon: 'plus', run: () => addToPlaylistDialog(g.tracks.map((t) => t.id)) },
    {
      label: 'アルバム名を変える',
      run: async () => {
        const name = await promptDialog('アルバム名', g.album);
        if (!name) return;
        await runMoveToAlbum(g.tracks.map((t) => t.id), name, undefined);
      },
    },
    {
      label: '別のアルバムに統合',
      run: () => chooseAlbumDialog(g.tracks.map((t) => t.id), { title: '別のアルバムに統合', excludeKey: g.key }),
    },
    { label: 'ジャケットを探す', icon: 'img', run: () => findArtDialog(key) },
    {
      label: 'ジャケットを消す',
      run: async () => {
        await db.del('art', g.key);
        dropArtUrl(g.key);
        render();
        toast('消しました');
      },
    },
    { label: 'このアルバムを削除', icon: 'trash', danger: true, run: () => deleteTracks(g.tracks.map((t) => t.id), g.album) },
  ]);
}

/* ============================ バックグラウンド更新 ============================ */
// 新しい版が来ても、再生中やダイアログ表示中に急に切り替わると困るので、
// 安全なタイミングになるまで保留してから location.reload() する。
let swReg = null;
let updatePending = false; // 新しい版が来ていて、適用待ち
let updateReloading = false; // 二重に reload しないためのガード
let lastUpdateCheck = 0;
const UPDATE_CHECK_VISIBLE_GAP = 5 * 60 * 1000; // 表示に戻ったとき、前回確認から5分以上なら確認する
const UPDATE_CHECK_INTERVAL = 60 * 60 * 1000; // 開いている間は60分ごとに確認する

// 再生セッション中（曲が読み込まれている間）を「一時停止しただけ」で reload すると、
// 通知が消えてイヤホン/通知から再開できなくなり「止まった」ように見える。
// なので再生セッションがある間は原則 reload しない。無セッション（■で終えた/何も鳴らしていない）
// のときだけ即適用する。例外は、画面が表示中のまま長時間（10分以上）一時停止が続いた場合。
const UPDATE_IDLE_PAUSE_MS = 10 * 60 * 1000;

// いま新しい版を適用してよい状態か（再生中でなく、シート／ダイアログ／進捗表示も出ていない）
function canApplyUpdateNow() {
  if (!audio.paused) return false;
  if (state.qi >= 0) {
    const idleLongEnough = lastPausedAt && Date.now() - lastPausedAt >= UPDATE_IDLE_PAUSE_MS;
    if (!(document.visibilityState === 'visible' && idleLongEnough)) return false;
  }
  if (document.querySelector('.sheet.open')) return false;
  if (!$('#dialogWrap').hidden) return false;
  if (!$('#progress').hidden) return false;
  if (importRunning) return false; // 取り込み中に reload すると取り込みが止まってしまう
  return true;
}

// 保留中の更新があり、かつ今が安全なタイミングなら適用する
function applyUpdateIfPossible() {
  if (!updatePending || updateReloading) return;
  if (!canApplyUpdateNow()) return;
  updateReloading = true;
  sessionStorage.setItem('kbmusic-updated', '1'); // 次の起動時に一度だけ知らせる
  plog('更新のため再読み込み');
  clearTimeout(plogSaveTimer);
  // 再生の記録が reload で消えないよう、書き込みが終わってから reload する
  db.setSetting('playLog', playLog.slice()).finally(() => location.reload());
}

// 曲が次へ切り替わる一瞬は audio.paused が true になるため、そこで更新を適用すると
// アルバム再生の途中で music が止まってしまう。少し置いてから状態を見直す。
let updateSettleTimer = 0;
function scheduleUpdateCheck() {
  if (!updatePending || updateReloading) return;
  clearTimeout(updateSettleTimer);
  updateSettleTimer = setTimeout(applyUpdateIfPossible, 1500);
}

function checkForUpdate() {
  lastUpdateCheck = Date.now();
  if (swReg) swReg.update().catch(() => {});
}

/* ============================ 見張り（watchdog） ============================ */
// 「意図としては再生中」なのに実際は進んでいない状態を、3秒おきに見つけて立て直す。
// タイマーは画面が裏に回ると間引かれることがあるが、それでも止まったままよりまし。
const WATCHDOG_INTERVAL = 3000;
const ENDED_STUCK_MS = 3000; // ended の取りこぼしと見なすまでの時間
const STALL_MS = 8000; // currentTime が動いていないと見なすまでの時間

async function watchdogTick() {
  applyUpdateIfPossible(); // 表示中のまま長く一時停止していたら、ここで保留中の更新を適用する

  // 1. ended イベントの取りこぼし: paused かつ ended のまま、再生する意図だけが残っている
  if (wantPlaying && audio.paused && audio.ended) {
    if (!endedStuckSince) endedStuckSince = Date.now();
    else if (Date.now() - endedStuckSince >= ENDED_STUCK_MS) {
      endedStuckSince = 0;
      plog('endedの取りこぼしを検知、立て直す');
      onEnded();
    }
    return;
  }
  endedStuckSince = 0;

  // 2. 再生中のはずなのに currentTime が進んでいない（stall）
  if (wantPlaying && !audio.paused && audio.readyState >= 2) {
    const id = state.queue[state.qi];
    if (id !== stallTrackId) {
      stallTrackId = id;
      stallLastTime = audio.currentTime;
      stallSince = Date.now();
      stallRetryDone = false;
      return;
    }
    if (Math.abs(audio.currentTime - stallLastTime) >= 0.05) {
      stallLastTime = audio.currentTime;
      stallSince = Date.now();
      return;
    }
    if (Date.now() - stallSince < STALL_MS) return;
    if (!stallRetryDone) {
      stallRetryDone = true;
      stallSince = Date.now();
      plog('再生が進んでいない（stall）。立て直しを試みる');
      const pos = audio.currentTime;
      try {
        // load() が勝手に pause を出すかは端末次第なので、こちらから理由付きで止めてから読み直す
        P.pauseWith('立て直しのため読み直し', { keep: true });
        audio.load();
        audio.addEventListener(
          'loadedmetadata',
          () => {
            try {
              audio.currentTime = pos;
            } catch {}
          },
          { once: true }
        );
        await tryPlay();
      } catch {}
    } else {
      pauseWith('立て直し失敗');
    }
  } else {
    stallTrackId = null;
  }
}

/* ============================ 起動 ============================ */
async function restorePlayback() {
  const last = db.setting('lastPlayback', null);
  if (!last || !last.ids || !last.ids.length) return;
  const ids = last.ids.filter((id) => state.byId.has(id));
  if (!ids.length) return;
  state.queue = ids;
  state.base = (last.base || ids).filter((id) => state.byId.has(id));
  // 保存時の曲が残っていればそれを、消えていれば近い位置の曲を頭から
  const at = last.id ? ids.indexOf(last.id) : -1;
  state.qi = at >= 0 ? at : Math.min(Math.max(0, last.i || 0), ids.length - 1);
  state.ctxLabel = last.label || '';
  await loadCurrent(false, at >= 0 || !last.id ? last.pos || 0 : 0);
}

async function init() {
  history.replaceState({ n: 0 }, '');
  await db.loadSettings();
  applyAppearance();

  // reload をまたいで消えないよう、保存してあった再生の記録を読み戻す
  const savedLog = db.setting('playLog', []);
  if (Array.isArray(savedLog) && savedLog.length) playLog.push(...savedLog);
  const eqLabel = db.setting('eqOn', false) ? 'オン' : 'オフ';
  plog((sessionStorage.getItem('kbmusic-updated') ? '起動（更新後・eq=' : '起動（eq=') + eqLabel + '）');

  state.shuffle = db.setting('shuffle', false);
  state.repeat = db.setting('repeat', 'off');
  P.setRate(db.setting('rate', 1));
  P.setVolume(db.setting('volume', 1));
  $('#vol').value = Math.round(db.setting('volume', 1) * 100);
  if (db.setting('eqOn', false)) P.setEqEnabled(true);
  P.setupUnplugGuard(() => db.setting('unplug', 'pause'), plog);

  // 起動時はいちばん左のタブを開く。並びは設定の「タブの並びと表示」で変えられるので、
  // 左端に置いたものが「アプリを開いて最初に出る画面」になる。
  const vis = visibleTabs();
  state.routes = [{ name: vis[0] ? vis[0].id : 'songs' }];

  wire();
  setupMediaSession();
  setInterval(watchdogTick, WATCHDOG_INTERVAL);

  await loadLibrary();
  render();
  syncControls();
  await restorePlayback();
  db.persist();

  if (sessionStorage.getItem('kbmusic-updated')) {
    sessionStorage.removeItem('kbmusic-updated');
    toast('新しい版に更新しました');
  }

  setupServiceWorker();
}

// 新しい版を入れたとき、古いキャッシュを掴んだままにならないよう、裏で確認して安全なときに切り替える
async function setupServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const hadController = !!navigator.serviceWorker.controller;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || updateReloading) return; // 初回登録時は入れ替えではないので何もしない
    updatePending = true;
    applyUpdateIfPossible(); // 今すぐ適用できなければ保留し、あとで再生終了・停止・表示復帰時に再判定する
  });

  try {
    swReg = await navigator.serviceWorker.register('sw.js');
    checkForUpdate(); // 起動時に1回確認
  } catch (e) {
    console.warn('Service Worker を登録できませんでした', e);
  }

  document.addEventListener('visibilitychange', () => {
    const visible = document.visibilityState === 'visible';
    // 再生セッションがあるときだけ記録する（無いときまで記録すると記録が溢れる）
    if (state.qi >= 0) plog('画面' + (visible ? '表' : '裏') + 'になった');
    if (!visible) return;
    // 裏で自動再開を諦めたままだと、画面を開くまで無音が続く。
    // ユーザーが自分で止めていない（pauseWith() で autoResumeGaveUpAt はクリアされる）
    // ことと、諦めてから10分以内であることを確かめたうえで、一度だけ再開を試みる
    if (
      autoResumeGaveUpAt &&
      Date.now() - autoResumeGaveUpAt < 10 * 60 * 1000 &&
      audio.paused &&
      state.qi >= 0 &&
      !audio.ended &&
      db.setting('autoResume', true)
    ) {
      autoResumeGaveUpAt = 0;
      plog('画面に戻ったので、止まっていた再生を再開する');
      tryPlay();
    }
    applyUpdateIfPossible();
    if (Date.now() - lastUpdateCheck > UPDATE_CHECK_VISIBLE_GAP) checkForUpdate();
  });

  // 端末の省電力機能などでページごと凍結されたとき（Page Lifecycle API）
  document.addEventListener('freeze', () => {
    plog('ページが凍結された（端末の省電力）');
  });
  document.addEventListener('resume', () => {
    plog('ページの凍結が解けた');
  });

  setInterval(checkForUpdate, UPDATE_CHECK_INTERVAL);
}

init();
