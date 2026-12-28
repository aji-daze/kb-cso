import { CATS, TERMS1 } from './data/terms1.js';
import { TERMS2 } from './data/terms2.js';
import { TERMS3 } from './data/terms3.js';
import { SOURCES } from './data/sources.js';
import { AUTHORS, REGIONS } from './data/authors.js';
import { ERAS } from './data/eras.js';
import { FIXES as FIXES1 } from './data/fixes.js';
import { FIXES2 } from './data/fixes2.js';
import { BOOK, PARTS } from './data/book.js';
import { PLOTS, WORKS } from './data/plots.js';
import { DETAIL } from './data/authors2.js';
import { REFS } from './data/refs.js';
import { BOOKS } from './data/books.js';
import { fold } from './kanji.js';
import { CLASSICS, MANUALS } from './data/classics.js';
import { PRIZES, PRIZE_TIPS, PRIZE_READ, PRIZE_NOT, PRIZE_DATE, PRIZE_AVG } from './data/prizes.js';
import { METRICS } from './data/metrics.js';
import { measure, points, proof, LABELS } from './measure.js';
import * as S from './store.js';
import * as N from './notes.js';

const $ = (s) => document.querySelector(s), main = $('#main');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const TERMS = CATS.flatMap(([c]) => [...TERMS1, ...TERMS2, ...TERMS3].filter((t) => t.c === c));
const FIXES = [...FIXES2, ...FIXES1];
const byId = (a) => Object.fromEntries(a.map((x) => [x.id, x]));
const T = byId(TERMS), AU = byId(AUTHORS), F = byId(FIXES), B = byId(BOOK), P = byId(PLOTS), W = byId(WORKS), CAT = Object.fromEntries(CATS);
const NAV = [['book', '教科書'], ['terms', '技法'], ['plots', 'プロット'], ['authors', '作家'], ['eras', '流れ'], ['fix', '逆引き'], ['prize', '新人賞'], ['measure', '計測'], ['drill', '練習'], ['my', '帳面'], ['refs', '文献'], ['notes', '資料室']];
const pref = (k, v) => { try { if (v === undefined) return localStorage.getItem('gihou:' + k) ?? ''; localStorage.setItem('gihou:' + k, v); } catch { return ''; } };
const date = (t) => new Date(t).toLocaleDateString('ja-JP', { year: 'numeric', month: 'numeric', day: 'numeric' });
const len = (s) => s.replace(/\s/g, '').length;
let toastT; const toast = (s) => { const e = $('#toast'); e.textContent = s; e.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => e.classList.remove('on'), 2400); };

/* ---------- 部品 ---------- */
const src = (k) => { const [w, a, tr] = SOURCES[k]; return `${esc(a)}『${esc(w)}』${tr ? `（${esc(tr)}）` : ''}`; };
const isEn = (k) => SOURCES[k][3].startsWith('en:');
const quote = ([k, body, why, tr]) => `<figure class="q">${isEn(k) ? `<blockquote class="en" lang="en">${esc(body.replace(/_/g, ''))}</blockquote><p class="ja">${esc(tr)}</p>` : `<blockquote class="tate" tabindex="0">${esc(body)}</blockquote>`}<figcaption>${src(k)}<b>${esc(why)}</b></figcaption></figure>`;
const termLinks = (ids) => `<div class="tags">${ids.map((i) => `<a href="#t-${i}">${esc(T[i].n)}</a>`).join('')}</div>`;
const st = (id) => S.get('t-' + id) || {};
const mark = (id) => [st(id).fav && '栞', st(id).done && '習得'].filter(Boolean).join('・');
const two = (open, side, body) => `<div class="wrap two${open ? ' open' : ''}"><div class="side">${side}</div><article class="body">${body}</article></div>`;
const pn = (list, i, p) => `<div class="pn">${list[i - 1] ? `<a href="#${p}-${list[i - 1].id}">前：${esc(list[i - 1].n)}</a>` : '<span></span>'}${list[i + 1] ? `<a href="#${p}-${list[i + 1].id}">次：${esc(list[i + 1].n)}</a>` : ''}</div>`;

const steps = (l) => `<ol class="steps">${l.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>`;
const beats = (l) => `<dl class="beats">${l.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join('')}</dl>`;
const refItem = (x) => `<div class="item"><h3><a href="${esc(x.u)}" target="_blank" rel="noopener">${esc(x.t)}</a></h3><p class="sub">${esc(x.a)}　${esc(x.j)}　${esc(x.y)}${x.n ? `　<a href="${esc(x.n)}" target="_blank" rel="noopener">国立国会図書館で見る</a>` : ''}</p>${x.k ? `<p>${esc(x.k)}</p>` : ''}${x.b ? '<p class="sub">本文の主要部分も読んだ。</p>' : ''}</div>`;
const ndl = (w) => 'https://ndlsearch.ndl.go.jp/search?cs=bib&f-ht=ndl&keyword=' + encodeURIComponent(w);
const ndlLink = (w) => `<p style="margin-top:14px"><a href="${esc(ndl(w))}" target="_blank" rel="noopener">国立国会図書館で「${esc(w)}」を探す</a></p>`;
const bookItem = (x) => `<div class="item"><h3><a href="${esc(x.n)}" target="_blank" rel="noopener">${esc(x.t)}</a></h3><p class="sub">${esc(x.a)}　${esc(x.j)}　${esc(x.y)}　請求記号 ${esc(x.c)}</p></div>`;
const koma = (x) => `https://dl.ndl.go.jp/pid/${MANUALS[x.b].p}/1/${x.m}`;
const classicItem = (x) => { const m = MANUALS[x.b]; return `<div class="item classic" id="k-${x.id}"><h3>${esc(x.h)}</h3><blockquote>${esc(x.q)}</blockquote><p class="sub">${esc(m.a)}『${esc(m.t)}』${esc(m.y)}　<a href="${koma(x)}" target="_blank" rel="noopener">原本の画像 ${x.m}コマ</a></p><p>${esc(x.k)}</p><p><b>使い方</b>　${esc(x.u)}</p></div>`; };
const classics = (key) => { const l = CLASSICS.filter((x) => x.r.includes(key)); return l.length ? `<h2>先人の教え</h2>${l.map(classicItem).join('')}` : ''; };
const refs = (key, w) => { const l = REFS.filter((x) => x.r.includes(key)), k = BOOKS.filter((x) => x.r.includes(key)); return classics(key) + (l.length ? `<h2>研究文献</h2>${l.map(refItem).join('')}` : '') + (k.length ? `<h2>国立国会図書館にある本</h2>${k.map(bookItem).join('')}` : '') + (w ? ndlLink(w) : ''); };
/* 資料室 */
const nKey = (n, i, j) => `n-${n.id}-${i}${j === undefined ? '' : '-' + j}`;
const nOpen = new Set();
const nBody = (n, i, j) => { const e = n.secs[i].items[j]; return N.html(e.b); };
const nItem = (n, i, j) => { const e = n.secs[i].items[j], k = nKey(n, i, j), o = nOpen.has(k); return `<details class="nd note" data-nk="${k}"${o ? ' open' : ''}><summary><span>${esc(e.h)}</span><small>${esc([e.s, e.g].filter(Boolean).join('　'))}</small></summary><div>${o ? nBody(n, i, j) : ''}</div></details>`; };
// 教科書の章と、資料室の技術論の見出しの対応
const NOTE_FOR = { seed: ['ジャンル技法'], question: ['テーマ・思想'], system: ['異化・象徴'], causality: ['構成・プロット'], character: ['人物造形'], love: ['人物造形'], viewpoint: ['語り・視点'], structure: ['構成・プロット'], info: ['説明と情報提示'], scene: ['描写'], opening: ['冒頭'], middle: ['構成・プロット'], ending: ['結末'], dialogue: ['会話・方言'], description: ['描写', 'リアリティ'], style: ['文体・比喩'], ideas: ['テーマ・思想'], order: ['推敲・修業'], proof: ['推敲・修業'], feedback: ['批評・読み方'], finish: ['文学賞・出版業界', '題名・装丁'] };
const noteFor = (id) => { const w = NOTE_FOR[id] || [], l = nAll((e) => w.includes(e.h)); return l.length ? `<h2>三角猫の技術論</h2>${l.map(([n, i, j]) => nItem(n, i, j)).join('')}` : ''; };
const nAll = (fn) => N.list().flatMap((n) => n.secs.flatMap((s, i) => s.items.map((e, j) => [n, i, j, e]).filter((x) => fn(x[3]))));
const noteHits = (a) => { const f = a.n.replace(/[・=＝\s]/g, ''), last = a.n.split(/[・=＝\s]/).pop(); return nAll((e) => { if (!e.s) return false; const h = e.h.split('『')[0].replace(/[・=＝\s]/g, ''); return h && (h.includes(f) || (last !== a.n && h.endsWith(last))); }); };
const noteForm = () => `<form data-form="note"><input id="note-file" type="file" multiple required aria-label="資料のファイル"><button class="main" style="margin-top:10px">資料を取り込む</button></form>`;
const weak = () => S.all('p-').sort((a, b) => (a.o ?? 99) - (b.o ?? 99));
const chap = (id) => S.get('b-' + id) || {};

/* ---------- 画面 ---------- */
const V = {};
V.home = () => {
  const pool = TERMS.flatMap((t) => t.q.filter((q) => !isEn(q[0]) && q[1].length > 24 && q[1].length < 92).map((q) => [t, q]));
  const now = new Date(), day = Math.floor((now - now.getTimezoneOffset() * 6e4) / 864e5), [t, q] = pool[(day * 37) % pool.length];
  const favs = TERMS.filter((x) => st(x.id).fav), done = TERMS.filter((x) => st(x.id).done).length;
  return `<div class="hero"><div class="wrap"><div><h1>${esc(t.n)}</h1><p>${esc(t.d)}</p><p>${esc(q[2])}</p><a class="btn" href="#t-${t.id}">この技法を読む</a></div>
  <div><blockquote class="tate" tabindex="0">${esc(q[1])}</blockquote><small>今日の一節　${src(q[0])}</small></div></div></div>
  ${weak().length ? `<section class="tone"><div class="wrap"><h2>自作の弱点</h2><div class="links">${weak().map((x) => `<a href="#p-${x.id.slice(2)}">${esc(x.n)}<span>${x.done ? '済' : esc(x.work)}</span></a>`).join('')}</div></div></section>` : ''}
  <section><div class="wrap"><h2>教科書を順に読む</h2><div class="links">${BOOK.map((b, i) => `<a href="#b-${b.id}">${i + 1}　${esc(b.n)}<span>${chap(b.id).done ? '済' : ''}</span></a>`).join('')}</div></div></section>
  <section class="tone"><div class="wrap"><h2>書いていて困ったら</h2><div class="links">${FIXES.map((f) => `<a href="#f-${f.id}">${esc(f.n)}</a>`).join('')}</div></div></section>
  <section><div class="wrap"><h2>技法を分類から引く</h2><div class="links">${CATS.map(([c, n]) => `<a href="#c-${c}">${n}<span>${TERMS.filter((x) => x.c === c).length}項目</span></a>`).join('')}</div>
  <p class="sub" style="margin-top:16px">全${TERMS.length}項目のうち習得${done}</p></div></section>
  ${N.list().length ? `<section class="tone"><div class="wrap"><h2>資料室</h2><div class="links">${nDocs().slice(0, 2).flatMap((n) => n.secs.map((s, i) => [n, i, s]).filter(([, , s]) => s.items.length)).map(([n, i, s]) => `<a href="#${nKey(n, i)}">${esc(s.h)}<span>${s.items.length}</span></a>`).join('')}</div></div></section>` : ''}
  ${favs.length ? `<section><div class="wrap"><h2>栞をはさんだ技法</h2>${termLinks(favs.map((x) => x.id))}</div></section>` : ''}`;
};
V.book = (id) => {
  const b = B[id] || BOOK[0], i = BOOK.indexOf(b);
  return two(!!id, PARTS.map((p, k) => `<h3>${esc(p)}</h3>${BOOK.filter((x) => x.p === k).map((x) => `<a href="#b-${x.id}"${x === b ? ' aria-current="true"' : ''}>${BOOK.indexOf(x) + 1}　${esc(x.n)}<span>${chap(x.id).done ? '済' : ''}</span></a>`).join('')}`).join(''),
  `<a class="back" href="#book">目次へ戻る</a><p class="sub">${esc(PARTS[b.p])}　第${i + 1}章</p><h1>${esc(b.n)}</h1><p class="lead">${esc(b.d)}</p>${b.s.map(([h, t]) => `<h2>${esc(h)}</h2><p>${esc(t)}</p>`).join('')}
  <h2>手順</h2>${steps(b.k)}<div class="task"><h2>演習</h2><p>${esc(b.x)}</p></div><h2>使う技法</h2>${termLinks(b.r)}
  <h2>この章が効く困りごと</h2><div class="tags">${b.f.map((f) => `<a href="#f-${f}">${esc(F[f].n)}</a>`).join('')}</div>${noteFor(b.id)}${b.id === 'finish' ? prizeLink() : ''}${refs('b-' + b.id)}
  <div class="row" style="margin-top:24px"><button data-act="chap" data-id="${b.id}" aria-pressed="${!!chap(b.id).done}">読んで演習を終えた</button></div>${pn(BOOK, i, 'b')}`);
};
V.plots = (id) => {
  const w = W[id], x = w || P[id] || PLOTS[0], l = w ? WORKS : PLOTS, i = l.indexOf(x), li = (a) => a.map((y) => `<a href="#s-${y.id}"${y === x ? ' aria-current="true"' : ''}>${esc(y.n)}${y.a ? `<span>${esc(y.a)}</span>` : ''}</a>`).join('');
  return two(!!id, `<h3>筋の型</h3>${li(PLOTS)}<h3>作品の解剖</h3>${li(WORKS)}`, `<a class="back" href="#plots">一覧へ戻る</a>` + (w ? `<p class="sub">作品の解剖　${esc(w.a)}　結末に触れる</p><h1>${esc(w.n)}</h1><p class="lead">${esc(w.d)}</p><h2>骨組み</h2>${beats(w.b)}<h2>仕掛け</h2>${steps(w.k)}<div class="task"><h2>自作で使うなら</h2><p>${esc(w.u)}</p></div>`
    : `<p class="sub">筋の型</p><h1>${esc(x.n)}</h1><p class="lead">${esc(x.d)}</p><h2>読ませる力</h2><p>${esc(x.m)}</p><h2>段取り</h2>${beats(x.b)}<h2>例</h2><p>${esc(x.w)}</p><h2>崩し方</h2><p>${esc(x.v)}</p><h2>失敗の形</h2><p>${esc(x.x)}</p><div class="task"><h2>課題</h2><p>${esc(x.p)}</p></div><h2>使う技法</h2>${termLinks(x.r)}`) + refs('s-' + x.id) + pn(l, i, 's'));
};
// 文字に起こした全文が資料室にあれば、そこへの入口を出す
const fullText = (b) => { const m = MANUALS[b], t = m.t.replace(/^泡鳴全集.*/, '泡鳴全集第十巻'), n = N.list().find((x) => x.n.startsWith(m.a) && x.n.includes(t)); if (!n) return ''; const i = n.secs.findIndex((s) => s.h !== 'はじめに' && (s.items.length || s.b.some((y) => y.trim()))); return `<p><a href="#${nKey(n, Math.max(0, i))}">全文を読む</a>　<span class="sub">機械の読み取りで、校正していない</span></p>`; };
V.refs = () => `<div class="wrap" style="padding-block:28px 60px"><h1>文献</h1><form data-form="ndl" style="margin-top:18px"><input id="ndl-q" required aria-label="国立国会図書館で探す言葉" placeholder="国立国会図書館で探す言葉"><button class="main" style="margin-top:10px">国立国会図書館で探す</button></form><h2 style="margin-top:34px">先人の小説作法</h2><p class="sub" style="margin-top:8px">${CLASSICS.length}件。国立国会図書館デジタルコレクションの原本を文字に起こし、本文を読んで抜き出した。すべて著作権の切れた本。「使い方」は原著の主張ではなく、この辞典が付けた。</p>${Object.keys(MANUALS).map((b) => [b, CLASSICS.filter((x) => x.b === b)]).filter(([, l]) => l.length).map(([b, l]) => `<h2 style="margin-top:34px">${esc(MANUALS[b].a)}『${esc(MANUALS[b].t)}』${esc(MANUALS[b].y)}</h2>${fullText(b)}${l.map(classicItem).join('')}`).join('')}<h2 style="margin-top:44px">研究論文</h2><p class="sub" style="margin-top:8px">${REFS.length}件。題名を押すと CiNii Research の書誌が開く（通信が必要）。要点は抄録から書いた。「→」の後は論文の主張ではなく、この辞典が付けた使い方。要点のないものは、書誌だけを確かめた。</p>${[...new Set(REFS.map((x) => x.g))].map((g) => `<h2 style="margin-top:34px">${esc(g)}</h2>${REFS.filter((x) => x.g === g).map(refItem).join('')}`).join('')}<h2 style="margin-top:44px">国立国会図書館にある本</h2><p class="sub">${BOOKS.length}冊。書誌だけを写した。中身は読んでいない。題名を押すと所蔵の頁が開く。</p>${[...new Set(BOOKS.map((x) => x.g))].map((g) => `<h2 style="margin-top:34px">${esc(g)}</h2>${BOOKS.filter((x) => x.g === g).map(bookItem).join('')}`).join('')}</div>`;
const out = (u, t) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`;
const left = (x) => Math.round((Date.parse(x.end + 'T00:00:00Z') - Date.UTC(new Date().getFullYear(), new Date().getMonth(), new Date().getDate())) / 864e5);
const due = (x) => { const d = left(x); return x.st !== '募集中' ? '締切済み' : d > 0 ? `あと${d}日` : d ? '締切済み' : '今日が締切'; };
const prizeLink = () => `<h2>新人賞の規定と傾向</h2><div class="tags"><a href="#entry">応募の準備</a><a href="#prize">六つの賞をまたぐ対策</a>${PRIZES.map((x) => `<a href="#g-${x.id}">${esc(x.n)}</a>`).join('')}</div>`;
V.prize = (id) => {
  const x = PRIZES.find((y) => y.id === id), side = `<a href="#entry">応募の準備<span>判定と記録</span></a><a href="#prize"${x ? '' : ' aria-current="true"'}>賞をまたぐ対策</a>${PRIZES.map((y) => `<a href="#g-${y.id}"${y === x ? ' aria-current="true"' : ''}>${esc(y.n)}<span>${due(y)}</span></a>`).join('')}`;
  if (!x) return two(false, side, `<h1>純文学の新人賞</h1><p class="lead">賞に合わせて書くためではなく、出せない原稿を出さないために使う。</p><p class="sub">${PRIZE_DATE}に調べた。応募の前に、必ず公式の要項を読む。</p>
  <p><a href="#entry">自作をどの賞に出せるかを判定する。AIの使用も記録する</a></p>
  <h2>枚数と締切</h2><dl class="beats">${PRIZES.map((y) => `<div><dt><a href="#g-${y.id}">${esc(y.n)}</a></dt><dd>${y.min}〜${y.max}枚　${esc(y.no)}　${date(y.end + 'T00:00:00')}　${due(y)}</dd></div>`).join('')}</dl>
  <h2>規定と結果から言えること</h2>${PRIZE_TIPS.filter((t) => t.k === 'fact').map(tip).join('')}
  <h2>推測</h2><p class="sub">この辞典が、紹介された選評から組み立てた。件数が少なく、外れることがある。</p>${PRIZE_TIPS.filter((t) => t.k === 'guess').map(tip).join('')}
  <h2>選評の読み方</h2>${steps(PRIZE_READ)}<h2>選評が載っている号</h2>${beats(PRIZES.map((y) => [y.n, y.read]))}
  <h2>分からなかったこと</h2><ul class="dots">${PRIZE_NOT.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
  <h2>つながる頁</h2><div class="tags"><a href="#b-finish">完成させて応募する</a><a href="#f-prize">賞を意識して書けなくなる</a><a href="#measure">仕上げ点検</a></div>`);
  const sum = x.past.reduce((a, p) => a + p[1], 0), won = x.past.reduce((a, p) => a + p[2], 0);
  return two(true, side, `<a class="back" href="#prize">一覧へ戻る</a><p class="sub">${esc(x.by)}　${esc(x.no)}　${esc(x.st)}</p><h1>${esc(x.n)}</h1><p class="lead">${x.min}〜${x.max}枚。${x.st === '募集中' ? due(x) : '次の募集を待つ'}。</p>
  <h2>規定</h2><p class="sub">${PRIZE_DATE}に、${x.lv === 'official' ? '公式ページを読んで確かめた' : '公募の情報サイトを読んで確かめた。主催者のページは読めなかった'}。</p>${beats(x.rule)}
  <h2>選考委員</h2><p>${esc(x.judge)}</p>${x.msg ? `<h2>委員が応募者に求めたこと</h2><p class="sub">公式ページの言葉を短くまとめた。</p>${beats(x.msg)}` : ''}
  <h2>直近3回の結果</h2>${beats(x.past.map(([n, c, , w]) => [n, `応募${c}篇　${w}`]))}<p>3回の合計で、${sum}篇から${won}作。${x.avg ? `受賞作の長さは平均でおよそ${x.avg}枚という${out(PRIZE_AVG, '個人の集計')}がある。` : ''}</p>
  <h2>評価された点と注文</h2><p class="sub">選評の原文ではなく、公式の発表と紹介記事を短くまとめたもの。原文は${esc(x.read)}などに載る。</p>${x.say.map(([w, t, u]) => `<div class="item"><h3>${esc(w)}</h3><p>${esc(t)}</p><p class="sub">${u ? out(u, '紹介元') : '検索の要約で見ただけで、載っている頁は確かめられていない。'}</p></div>`).join('')}
  <h2>推測と対策</h2><ul class="dots">${x.think.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>
  <h2>確かめる先</h2><div class="tags">${x.u.map(([n, u]) => out(u, n)).join('')}</div>${pn(PRIZES, PRIZES.indexOf(x), 'g')}`);
};
// 応募の準備。作品の状態を各賞の規定と突き合わせる
const PUB = { none: '未発表', net: 'ネットに載せた', doujin: '同人誌に載せた', self: '自費出版した' };
const STEP = ['着想', '調べもの', '構成', '講評', '推敲', '誤字の確認', '翻訳', 'その他'];
const judge = (x, w) => {
  const no = [], ask = [];
  if (w.len < x.min) no.push(`${x.min - w.len}枚足りない`); else if (w.len > x.max) no.push(`${w.len - x.max}枚多い`);
  const see = (k, t) => { const v = x.ng[k]; if (v === 1) no.push(`${t}作品は対象外`); else ask.push(typeof v === 'string' ? `${t}作品は、${v}` : `${t}作品の扱いが要項に明記されていない`); };
  if (w.pub !== 'none') see(w.pub, PUB[w.pub]);
  if (w.sent === x.id) ask.push('同じ賞に出したことがある。再応募の扱いは要項に明記されていない'); else if (w.sent) see('other', '他の新人賞に出した');
  return { no, ask, k: no.length ? 2 : ask.length ? 1 : 0 };
};
const aiText = (l) => {
  if (!l.length) return '';
  const by = {}; for (const x of l) (by[x.step] ??= new Set()).add(x.tool);
  const used = l.filter((x) => x.in);
  return `執筆にあたり、生成AIを次の用途に使用した。${Object.entries(by).map(([k, v]) => `${k}（${[...v].join('、')}）`).join('、')}。${used.length ? `出力した文章の一部を本文に使用した（${[...new Set(used.map((x) => x.step))].join('、')}）。` : '出力した文章は本文に使用していない。'}`;
};
const useOf = (l, w) => l.filter((x) => !x.work || x.work === w.id);
V.entry = () => {
  const l = S.all('r-'), u = S.all('u-').sort((a, b) => b.day.localeCompare(a.day)), t = new Date(), now = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  const order = [...PRIZES].sort((a, b) => (due(a) === '締切済み') - (due(b) === '締切済み') || a.end.localeCompare(b.end));
  return `<div class="wrap note" style="padding-block:28px 60px"><p class="sub"><a href="#prize">新人賞</a></p><h1>応募の準備</h1><p class="sub">${PRIZE_DATE}に調べた規定で判定する。送る前に、必ず公式の要項を読む。書いたことは${globalThis.claude?.use ? '自分だけの保存領域に入る' : 'この端末の中だけに残る'}。</p>
  ${l.map((w) => { const a = aiText(useOf(u, w)); return `<section class="entry"><h2>${esc(w.n)}</h2><p class="sub">${w.len}枚　${PUB[w.pub]}　${w.sent ? `${esc(PRIZES.find((x) => x.id === w.sent)?.n || '他の新人賞')}に応募済み` : 'まだ応募していない'}</p><dl class="beats">${order.map((x) => { const j = judge(x, w), end = due(x) === '締切済み'; return `<div><dt><a href="#g-${x.id}">${esc(x.n)}</a></dt><dd><b>${end ? '募集していない' : ['出せる', '要確認', '出せない'][j.k]}</b>　${end ? (j.k === 2 ? '前回の規定でも出せない。' : '次の要項を待つ。') : due(x) + '。'}${[...j.no, ...j.ask].map((y) => esc(y) + '。').join('')}${!end && j.k < 2 && a && x.ai ? esc(x.ai) + '。' : ''}</dd></div>`; }).join('')}</dl>
  ${a ? `<h3>略歴に書くAI使用の下書き</h3><p>${esc(a)}</p><div class="row"><button data-act="aicopy" data-id="${w.id}">下書きを写す</button></div>` : ''}<div class="row" style="margin-top:12px"><button data-act="del" data-id="${w.id}">消す</button></div></section>`; }).join('')}
  <h2>作品を足す</h2><p class="sub">同じ題で入れると、前の内容を置き換える。</p><form data-form="entry" class="fields"><label>題<input id="en-n" required></label><label>400字詰めの枚数<input id="en-len" type="number" inputmode="numeric" min="1" max="2000" required></label><label>発表の状態<select id="en-pub">${Object.entries(PUB).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label><label>応募したことのある新人賞<select id="en-sent"><option value="">ない</option>${PRIZES.map((x) => `<option value="${x.id}">${esc(x.n)}</option>`).join('')}<option value="x">この6賞以外の新人賞</option></select></label><button class="main">判定する</button></form>
  <h2>AIの使用を記録する</h2><p class="sub">文藝賞と文學界新人賞は略歴への明記を求め、群像新人文学賞は最終候補の段階で確認する。講評だけの利用が明記の対象かは、要項の文面からは決まらない。</p>
  <form data-form="aiuse" class="fields"><label>日付<input id="ai-day" type="date" value="${now}" required></label><label>道具<input id="ai-tool" value="${esc(pref('aitool') || 'Claude')}" required></label><label>工程<select id="ai-step">${STEP.map((x) => `<option>${x}</option>`).join('')}</select></label><label>頼んだこと<input id="ai-ask" required placeholder="第二章の講評"></label><label>AIの書いた文が本文に入ったか<select id="ai-in"><option value="">入っていない</option><option value="1">入った</option></select></label>${l.length ? `<label>作品<select id="ai-work"><option value="">作品を決めない</option>${l.map((w) => `<option value="${w.id}">${esc(w.n)}</option>`).join('')}</select></label>` : ''}<button class="main">記録する</button></form>
  ${u.length ? `<h2>使用の記録　${u.length}</h2>${u.map((x) => `<div class="item"><h3>${esc(x.day)}　${esc(x.step)}</h3><p>${esc(x.ask)}</p><p class="sub">${esc(x.tool)}　本文に${x.in ? '入った' : '入っていない'}${x.work && S.get(x.work) ? '　' + esc(S.get(x.work).n) : ''}</p><div class="row"><button data-act="del" data-id="${x.id}">消す</button></div></div>`).join('')}` : ''}</div>`;
};
const tip = (t) => `<div class="item"><h3>${esc(t.h)}</h3><p>${esc(t.t)}</p><ul class="dots">${t.f.map((y) => `<li>${esc(y)}</li>`).join('')}</ul>${t.u ? `<p class="sub">${out(t.u, '紹介元')}</p>` : ''}</div>`;
const nWords = () => fold(pref('nq') || '').split(/[\s　]+/).filter(Boolean);
const nPick = (n, si) => { const s = n.secs[si], k = s.items.some((x) => x.k === +pref('nstar')) ? +pref('nstar') : 0, w = nWords(); return s.items.map((x, j) => [x, j]).filter(([x]) => (!k || x.k === k) && w.every((y) => x.f.includes(y))); };
const nList = (n, si) => { const hit = nPick(n, si), more = +pref('nmore') || 60; return `<p class="sub" role="status">${hit.length}項目。見出しを押すと、その場で開く。</p>${hit.slice(0, more).map(([, j]) => nItem(n, si, j)).join('')}${hit.length > more ? `<button data-act="nmore" style="margin-top:18px">続きを出す（残り${hit.length - more}）</button>` : ''}`; };
const nDocs = () => { const c = (n) => n.secs.reduce((a, s) => a + s.items.length, 0); return [...N.list()].sort((a, b) => c(b) - c(a)); };
V.notes = (id) => {
  const l = nDocs(), st = N.state ? `<p class="sub" role="status">${esc(N.state)}</p>` : '', here = !!globalThis.claude?.use;
  const put = `<h2>資料を足す</h2><p class="sub">Markdown（.md）か文字だけのファイル。${here ? '自分だけの保存領域に入り、Claude で開く他の端末でも読める。' : 'この端末の中だけに入る。'}同じ題の資料は置き換わる。</p>${noteForm()}`;
  if (!l.length) return `<div class="wrap" style="padding-block:28px 60px"><h1>資料室</h1>${st}${here ? '' : `<p style="margin-top:12px">三角猫の小説評と技術ノート、先人の小説作法12冊の全文は、アプリに同梱してある。鍵つきのリンクを一度開くと入る。リンクか鍵を下に貼ってもよい。</p><form data-form="shelf"><input id="shelf-key" required autocomplete="off" aria-label="リンクか鍵" placeholder="リンクか鍵"><button class="main" style="margin-top:10px">同梱の資料を開く</button></form>`}${put}</div>`;
  const at = (x) => { const [a, b, c] = (x || '').split('-'), n = l.find((y) => y.id === a); return n?.secs[b] ? [n, +b, c] : null; };
  const first = () => { const n = l.find((x) => /技術編/.test(x.n)) || l[0]; return [n, Math.max(0, n.secs.findIndex((s) => /テーマ別/.test(s.h)))]; };
  const [n, si, ei] = at(id) || at(pref('nlast')) || first(), s = n.secs[si], e = s.items[ei]; pref('nlast', n.id + '-' + si);
  const side = l.map((x) => `<h3>${esc(x.n)}</h3>${x.secs.map((c, i) => `<a href="#${nKey(x, i)}"${x === n && i === si ? ' aria-current="true"' : ''}>${esc(c.h)}<span>${c.items.length || ''}</span></a>`).join('')}`).join('');
  const jump = `<select id="nsec" class="narrow" aria-label="読む項目">${l.map((x) => `<optgroup label="${esc(x.n)}">${x.secs.map((c, i) => `<option value="${nKey(x, i)}"${x === n && i === si ? ' selected' : ''}>${esc(c.h)}${c.items.length ? `（${c.items.length}）` : ''}</option>`).join('')}</optgroup>`).join('')}</select>`;
  if (e) return two(true, side, `<div class="note">${jump}<p class="sub"><a href="#${nKey(n, si)}">${esc(s.h)}</a></p><h1>${esc(e.h)}</h1><p class="sub">${esc([e.s, e.g].filter(Boolean).join('　'))}</p>${N.html(e.b)}<div class="pn">${s.items[+ei - 1] ? `<a href="#${nKey(n, si, +ei - 1)}">前：${esc(s.items[+ei - 1].h)}</a>` : '<span></span>'}${s.items[+ei + 1] ? `<a href="#${nKey(n, si, +ei + 1)}">次：${esc(s.items[+ei + 1].h)}</a>` : ''}</div></div>`);
  const stars = [...new Set(s.items.map((x) => x.k).filter(Boolean))].sort((a, b) => b - a), k = +pref('nstar');
  return two(true, side, `<div class="note">${jump}${st}<h1>${esc(s.h)}</h1>${N.html(s.b)}
  ${s.items.length > 8 ? `<div class="nbar"><input id="nq" type="search" value="${esc(pref('nq') || '')}" placeholder="この中で探す" aria-label="この中で探す" autocomplete="off">${stars.length > 1 ? `<select id="nstar" aria-label="評価で絞る"><option value="">評価 全部</option>${stars.map((x) => `<option value="${x}"${x === k ? ' selected' : ''}>${'★'.repeat(x)}（${s.items.filter((y) => y.k === x).length}）</option>`).join('')}</select>` : ''}</div>` : ''}
  ${s.items.length ? `<div id="nlist" data-n="${n.id}" data-i="${si}">${nList(n, si)}</div>` : ''}
  <details style="margin-top:44px"><summary>資料を足す、消す</summary>${put}<h2>入っている資料</h2>${l.map((x) => `<div class="row" style="margin-top:10px"><span>${esc(x.n)}　<span class="sub">${date(x.at)}　${len(x.text)}字</span></span><button data-act="delnote" data-id="${x.id}">消す</button></div>`).join('')}</details></div>`);
};
const own = () => S.all('o-');
V.terms = (id) => {
  const t = T[id] || TERMS[0], i = TERMS.indexOf(t), s = st(t.id), o = own();
  const side = CATS.map(([c, n]) => `<h3 id="cat-${c}">${n}</h3>${TERMS.filter((x) => x.c === c).map((x) => `<a href="#t-${x.id}"${x === t ? ' aria-current="true"' : ''}>${esc(x.n)}<span>${mark(x.id)}</span></a>`).join('')}`).join('')
    + (o.length ? `<h3>自分の項目</h3>${o.map((x) => `<a href="#my">${esc(x.n)}</a>`).join('')}` : '');
  const ex = S.all('e-').filter((x) => x.term === t.id), dr = S.all('d-').filter((x) => x.term === t.id);
  const used = AUTHORS.filter((a) => a.t.includes(t.id));
  return two(!!id, side, `<a class="back" href="#c-${t.c}">一覧へ戻る</a>
  <p class="sub">${CAT[t.c]}</p><h1>${esc(t.n)}</h1><p class="sub">${esc(t.y)}　${esc(t.o)}</p>
  <div class="row" style="margin-top:14px"><button data-act="fav" data-id="${t.id}" aria-pressed="${!!s.fav}">栞</button><button data-act="done" data-id="${t.id}" aria-pressed="${!!s.done}">習得した</button></div>
  <p class="lead">${esc(t.d)}</p><h2>効かせ方</h2><p>${esc(t.e)}</p>
  ${t.q.length ? `<h2>原文で見る</h2>${t.q.map(quote).join('')}` : ''}
  <h2>失敗の形</h2><p>${esc(t.x)}</p><h2>読む作品</h2><p>${esc(t.w)}</p>
  ${used.length ? `<h2>この技法を使う作家</h2><div class="tags">${used.map((a) => `<a href="#a-${a.id}">${esc(a.n)}</a>`).join('')}</div>` : ''}
  <h2>つながる技法</h2>${termLinks(t.r)}${refs('t-' + t.id, '小説 ' + t.n)}
  <div class="task"><h2>課題</h2><p>${esc(t.p)}</p>${editor(t.id)}</div>
  ${dr.length ? `<h2>この課題で書いたもの</h2>${dr.map(drillItem).join('')}` : ''}
  <h2>自分のメモ</h2><textarea id="note" data-note="${t.id}" rows="3" aria-label="自分のメモ" placeholder="自作のどこで使うか、読んで気づいたこと">${esc(s.note)}</textarea><p class="sub">入力をやめると保存する。</p>
  <h2>見つけた用例</h2>${ex.map((x) => `<div class="item"><p>${esc(x.text)}</p><div class="row"><span class="sub">${esc(x.src)}</span><button data-act="del" data-id="${x.id}">消す</button></div></div>`).join('')}
  <details><summary>用例を足す</summary><form data-form="ex" data-id="${t.id}"><textarea id="ex-text" rows="3" required aria-label="用例の本文" placeholder="本文"></textarea><input id="ex-src" style="margin-block:10px" aria-label="出典" placeholder="著者『作品』、頁"><button class="main">用例を保存</button></form></details>
  ${pn(TERMS, i, 't')}`);
};
const editor = (id) => { const d = pref('draft-' + id); return `<textarea id="drill" data-draft="${id}" rows="9" aria-label="課題の本文" placeholder="ここに書く">${esc(d)}</textarea><div class="row"><button class="main" data-act="savedrill" data-id="${id}">帳面に保存</button><span class="sub"><span id="count">${len(d)}</span>字</span></div>`; };
const drillItem = (x) => `<div class="item"><p>${esc(x.text)}</p><div class="row"><span class="sub">${date(x.at)}　${len(x.text)}字　<a href="#t-${x.term}">${esc(T[x.term]?.n)}</a></span><button data-act="tomeasure" data-id="${x.id}">計測する</button><button data-act="del" data-id="${x.id}">消す</button></div></div>`;

V.authors = (id) => {
  const a = AU[id] || AUTHORS[0], i = AUTHORS.indexOf(a), m = METRICS[a.id];
  const qs = TERMS.flatMap((t) => t.q.filter((q) => SOURCES[q[0]][1].replace(/・|\s/g, '') === a.n.replace(/・|\s/g, '') || enName[a.id] === SOURCES[q[0]][1]).map((q) => [t, q])).slice(0, 4);
  return two(!!id, REGIONS.map((g) => `<h3>${g}</h3>${AUTHORS.filter((x) => x.g === g).map((x) => `<a href="#a-${x.id}"${x === a ? ' aria-current="true"' : ''}>${esc(x.n)}<span>${METRICS[x.id] ? '計測あり' : ''}</span></a>`).join('')}`).join(''),
  `<a class="back" href="#authors">一覧へ戻る</a><p class="sub">${a.g}　${esc(a.y)}</p><h1>${esc(a.n)}</h1><p class="lead">${esc(a.s)}</p><h2>物語の組み方</h2><p>${esc(DETAIL[a.id][0])}</p><h2>人物と主題</h2><p>${esc(DETAIL[a.id][1])}</p><h2>盗む点</h2><p>${esc(a.l)}</p><h2>真似して失敗する所</h2><p>${esc(DETAIL[a.id][2])}</p><div class="task"><h2>文体の稽古</h2><p>${esc(DETAIL[a.id][3])}</p></div><h2>読む順</h2><p>${esc(a.w)}</p><h2>主な技法</h2>${termLinks(a.t)}
  ${m ? `<h2>文体の数字</h2><p class="sub">${m.w.map((x) => `『${esc(x)}』`).join('')}の青空文庫本文${Math.round(m.chars / 1000)}千字から算出。${a.g === '日本' ? '' : '翻訳の日本語を測ったもので、原語の文体ではない。'}</p>${LABELS.map(([k, n, u, f, d]) => `<div class="m"><b>${n}</b><i style="width:${Math.min(100, m[k] / MAX[k] * 100)}%"></i><span>${(m[k] * f).toFixed(d)}${u}</span></div>`).join('')}<p style="margin-top:14px"><a href="#measure" data-act="cmp" data-id="${a.id}">自分の文章と比べる</a></p>` : ''}
  ${qs.length ? `<h2>原文で見る</h2>${qs.map(([t, q]) => quote(q) + `<p class="sub"><a href="#t-${t.id}">${esc(t.n)}</a></p>`).join('')}` : ''}${((l) => l.length ? `<h2>資料室の評</h2>${l.map(([n, i, j]) => nItem(n, i, j)).join('')}` : '')(noteHits(a))}${refs('a-' + a.id, a.n.replace(/・/g, ' ') + ' 研究')}${pn(AUTHORS, i, 'a')}`);
};
const enName = { austen: 'Jane Austen', dickens: 'Charles Dickens', melville: 'Herman Melville', joyce: 'James Joyce', flaubert: 'Gustave Flaubert', cervantes: 'Miguel de Cervantes' };
const MAX = Object.fromEntries(LABELS.map(([k]) => [k, Math.max(...Object.entries(METRICS).filter(([a]) => !(a === 'ichiyo' && (k === 'avg' || k === 'comma'))).map(([, m]) => m[k])) * 1.05]));
for (const m of Object.values(METRICS)) for (const [k] of LABELS) m[k] = +m[k];

V.eras = () => `<div class="wrap" style="padding-block:28px 60px"><h1>文学の流れ</h1><p class="sub" style="margin-top:8px">それぞれの時代が、小説の技術に何を残したか。年代は目安。</p>${ERAS.map((e) => `<div class="era" id="era-${e.id}"><div><b>${esc(e.t)}</b><p class="sub">${esc(e.g)}</p></div><div><h2>${esc(e.n)}</h2><p>${esc(e.d)}残したものは、${esc(e.k)}</p><p class="sub">${esc(e.w)}</p>${termLinks(e.r)}</div></div>`).join('')}</div>`;

V.fix = (id) => {
  const f = F[id] || FIXES[0], i = FIXES.indexOf(f);
  return two(!!id, fixSide(f), `<a class="back" href="#fix">一覧へ戻る</a><h1>${esc(f.n)}</h1><h2>原因の見立て</h2><p>${esc(f.c)}</p><div class="task"><h2>最初にやること</h2><p>${esc(f.a)}</p></div>
  ${f.s ? `<h2>直す手順</h2>${steps(f.s)}` : ''}${f.ba ? `<h2>直す前と後</h2><div class="ba"><div><b>前</b><p>${esc(f.ba[0])}</p></div><div><b>後</b><p>${esc(f.ba[1])}</p></div></div><p class="sub">作例はこの辞典のために書いたもの。</p>` : ''}${f.k ? `<h2>直ったと判断する基準</h2><p>${esc(f.k)}</p>` : ''}
  ${f.b ? `<h2>教科書</h2><p><a href="#b-${f.b}">${esc(B[f.b].n)}</a></p>` : ''}<h2>効く技法</h2>${f.t.map((t) => `<div class="item"><h3><a href="#t-${t}">${esc(T[t].n)}</a></h3><p>${esc(T[t].d)}</p></div>`).join('')}${noteFor(f.b)}${f.id === 'prize' ? prizeLink() : ''}${refs('f-' + f.id)}${pn(FIXES, i, 'f')}`);
};
const fixSide = (cur) => (weak().length ? `<h3>自作の弱点</h3>${weak().map((x) => `<a href="#p-${x.id.slice(2)}"${x.id === cur?.id ? ' aria-current="true"' : ''}>${esc(x.n)}<span>${x.done ? '済' : esc(x.work)}</span></a>`).join('')}` : '')
  + `<h3>症状</h3>${FIXES.map((x) => `<a href="#f-${x.id}"${x === cur ? ' aria-current="true"' : ''}>${esc(x.n)}</a>`).join('')}`;
V.weak = (id) => {
  const x = weak().find((y) => y.id === 'p-' + id); if (!x) return V.fix('');
  return two(true, fixSide(x), `<a class="back" href="#fix">一覧へ戻る</a><p class="sub">自作の弱点　${esc(x.work)}</p><h1>${esc(x.n)}</h1><h2>指摘</h2><p>${esc(x.c)}</p><div class="task"><h2>最初にやること</h2><p>${esc(x.a)}</p></div>
  <h2>直す手順</h2>${steps(x.s || [])}${x.v ? `<h2>講評への疑い</h2><p>${esc(x.v)}</p>` : ''}${F[x.f] ? `<h2>一般の対策</h2><p><a href="#f-${x.f}">${esc(F[x.f].n)}</a></p>` : ''}
  <div class="row" style="margin-top:24px"><button data-act="weak" data-id="${x.id}" aria-pressed="${!!x.done}">直した</button><button data-act="del" data-id="${x.id}">消す</button></div>`);
};

let result = null;
V.measure = () => {
  const c = METRICS[pref('cmp')] ? pref('cmp') : 'kafka', k = LABELS.some((l) => l[0] === pref('rank')) ? pref('rank') : 'avg';
  return `<div class="wrap" style="padding-block:28px 60px"><h1>文体を計測する</h1><p class="sub" style="margin-top:8px">文章は外に送らず、この端末の中で数える。500字以上で安定する。</p>
  <textarea id="mtext" rows="10" style="margin-top:14px" aria-label="計測する文章" placeholder="原稿を貼る">${esc(pref('mtext'))}</textarea>
  <div class="row" style="margin-top:12px"><button class="main" data-act="measure">計測する</button><label class="row"><span>比べる作家</span><select id="cmp" style="width:auto">${AUTHORS.filter((a) => METRICS[a.id]).map((a) => `<option value="${a.id}"${a.id === c ? ' selected' : ''}>${esc(a.n)}</option>`).join('')}</select></label></div>
  <label style="display:block;margin-top:12px"><span class="sub">照合する語（人名・呼称など。読点か空白で区切る）</span><input id="words" value="${esc(pref('words'))}"></label>
  <div id="res">${result ? resultHtml(c) : ''}</div>
  <h2 style="margin-top:44px">作家を並べる</h2><label class="row" style="margin-block:10px"><span>項目</span><select id="rank" style="width:auto">${LABELS.map((l) => `<option value="${l[0]}"${l[0] === k ? ' selected' : ''}>${l[1]}</option>`).join('')}</select></label>
  ${rank(k)}<p class="sub" style="margin-top:14px">海外作家は翻訳の日本語を測った値。直喩は「ように」「まるで」などの語形を数えるだけなので、比喩でない「ように」も含む。棒の比較には使えるが、比喩密度そのものではない。</p></div>`;
};
const rank = (k) => {
  const [, , u, f, d] = LABELS.find((l) => l[0] === k), rows = Object.entries(METRICS).map(([a, m]) => [AU[a].n, m[k], 0]); if (result) rows.push(['自分の文章', result.m[k], 1]);
  const top = Math.max(MAX[k], result?.m[k] || 0);
  return rows.sort((a, b) => b[1] - a[1]).map(([n, v, me]) => `<div class="rank${me ? ' me' : ''}"><b style="font-weight:${me ? 700 : 400}">${esc(n.split('・').pop())}</b><i style="width:${Math.min(100, v / top * 100)}%"></i><span>${(v * f).toFixed(d)}${u}</span></div>`).join('');
};
const cut = (s) => esc(s.length > 90 ? s.slice(0, 60) + '……' + s.slice(-20) : s);
function resultHtml(c) {
  const { m, p } = result, o = METRICS[c];
  return `<div class="pair" style="margin-top:30px"><div><h2>数字</h2><p class="sub">上が自分（${m.chars}字、${m.count}文）、下が${esc(AU[c].n)}</p>${LABELS.map(([k, n, u, f, d]) => { const x = Math.max(m[k], o[k]) || 1; return `<div class="m"><b>${n}</b><i style="width:${m[k] / x * 100}%"></i><span>${(m[k] * f).toFixed(d)}${u}</span><i class="o" style="width:${o[k] / x * 100}%"></i><span>${(o[k] * f).toFixed(d)}${u}</span></div>`; }).join('')}</div>
  <div><h2>見直す場所</h2><h3 style="margin-top:12px">同じ文末が4回以上続く所　${p.runs.length}か所</h3>${p.runs.slice(0, 5).map(([e, s]) => `<div class="item"><span class="warn">「${e}」が${s.length}回</span><p>${cut(s[0])}</p></div>`).join('')}
  <h3 style="margin-top:22px">80字以上の文　${p.long.length}文</h3>${p.long.slice(0, 5).map((s) => `<div class="item"><span class="warn">${s.length}字</span><p>${cut(s)}</p></div>`).join('')}
  <h3 style="margin-top:22px">直喩の形がある文　${p.sim.length}文</h3>${p.sim.slice(0, 12).map((s) => `<div class="item"><p>${cut(s)}</p></div>`).join('')}<p style="margin-top:14px"><a href="#f-flat">単調さを直す</a>　<a href="#f-metaphor">比喩を減らす</a></p></div></div>
  <h2 style="margin-top:44px">仕上げ点検</h2><p class="sub">機械で拾える形だけを示す。同音異義や意味の誤りは拾えない。</p>${proof(result.t, pref('words').split(/[、,\s　]+/)).map((x) => `<details class="pf"><summary>${esc(x.n)}${/回$/.test(x.n) ? '' : `　${x.list.length}件`}</summary><p class="sub">${esc(x.why)}　<a href="#f-${x.link}">直し方</a></p>${x.list.slice(0, 30).map((y) => `<div class="item"><p>${cut(y)}</p></div>`).join('')}</details>`).join('') || '<p>拾える形はなかった。</p>'}`;
}

let timer = { left: 900, id: 0 };
const mmss = () => `${Math.floor(timer.left / 60)}:${String(timer.left % 60).padStart(2, '0')}`;
V.drill = () => {
  let t = T[pref('drill')]; if (!t) { t = pick(); }
  const c = pref('dcat'), log = S.all('d-');
  return `<div class="wrap" style="padding-block:28px 60px"><h1>練習</h1><div class="row" style="margin-top:14px"><label class="row"><span>出題範囲</span><select id="dcat" style="width:auto"><option value="">全部</option><option value="new"${c === 'new' ? ' selected' : ''}>未習得だけ</option><option value="fav"${c === 'fav' ? ' selected' : ''}>栞だけ</option>${CATS.map(([k, n]) => `<option value="${k}"${c === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label><button data-act="next">別の課題</button></div>
  <div class="task" style="margin-top:20px"><h2><a href="#t-${t.id}">${esc(t.n)}</a></h2><p>${esc(t.d)}</p><p class="lead">${esc(t.p)}</p><div class="row" style="margin-top:12px"><span id="timer">${mmss()}</span><button data-act="timer">${timer.id ? '止める' : '15分を計る'}</button></div>${editor(t.id)}</div>
  <h2 style="margin-top:36px">書いた記録　${log.length}本、${log.reduce((a, x) => a + len(x.text), 0)}字</h2>${log.length ? log.slice(0, 20).map(drillItem).join('') : '<p class="sub">保存すると、ここに日付つきで並ぶ。</p>'}</div>`;
};
function pick() {
  const c = pref('dcat'), cur = pref('drill'); let l = TERMS.filter((t) => c === 'new' ? !st(t.id).done : c === 'fav' ? st(t.id).fav : c ? t.c === c : true);
  if (!l.length) { toast('その範囲に項目がないので、全部から出した'); l = TERMS; }
  if (l.length > 1) l = l.filter((t) => t.id !== cur);
  const t = l[Math.floor(Math.random() * l.length)]; pref('drill', t.id); return t;
}

const weakForm = () => `<details><summary>自作の弱点を足す</summary><p class="sub">講評で指摘された点を、逆引きの先頭に並べる。</p><form data-form="weak"><input id="wk-n" required aria-label="弱点" placeholder="弱点を一言で"><input id="wk-w" style="margin-block:10px" aria-label="作品名" placeholder="作品名"><textarea id="wk-c" rows="3" required aria-label="指摘" placeholder="指摘された内容"></textarea><textarea id="wk-a" rows="2" style="margin-block:10px" aria-label="最初にやること" placeholder="最初にやること"></textarea><button class="main">弱点を保存</button></form></details>`;
V.my = () => {
  const o = own(), notes = TERMS.filter((t) => st(t.id).note), d = S.all('d-'), e = S.all('e-');
  return `<div class="wrap" style="padding-block:28px 60px"><h1>帳面</h1><p class="sub" id="status" style="margin-top:8px">${esc(S.status)}</p><div class="pair" style="margin-top:20px"><div>
  <h2>自分の項目</h2><p class="sub">辞典にない技法や、自分で名付けた手口を足す。検索にも出る。</p>${o.map((x) => `<div class="item"><h3>${esc(x.n)}</h3><p>${esc(x.d)}</p><div class="row"><button data-act="del" data-id="${x.id}">消す</button></div></div>`).join('')}
  <form data-form="own" style="margin-top:14px"><input id="own-n" required aria-label="項目名" placeholder="項目名"><textarea id="own-d" rows="4" style="margin-block:10px" required aria-label="説明" placeholder="何をする技法か。どの作品で見たか。どう使うか"></textarea><button class="main">項目を保存</button></form>
  ${weakForm()}<h2 style="margin-top:36px">メモのある技法</h2>${notes.length ? notes.map((t) => `<div class="item"><h3><a href="#t-${t.id}">${esc(t.n)}</a></h3><p>${esc(st(t.id).note)}</p></div>`).join('') : '<p class="sub">技法の頁にメモを書くと、ここに集まる。</p>'}</div><div>
  <h2>見つけた用例　${e.length}件</h2>${e.map((x) => `<div class="item"><p>${esc(x.text)}</p><p class="sub">${esc(x.src)}　<a href="#t-${x.term}">${esc(T[x.term]?.n)}</a></p></div>`).join('')}
  <h2 style="margin-top:36px">課題で書いたもの　${d.length}本</h2>${d.map(drillItem).join('')}
  <h2 style="margin-top:36px">控え</h2><p class="sub">書いたものを全部まとめて文字で写す。貼り戻すと復元できる。</p><div class="row" style="margin-top:10px"><button data-act="dump">控えを写す</button></div><details><summary>控えから戻す</summary><textarea id="loadtext" rows="4" aria-label="控えの文字"></textarea><button data-act="load" style="margin-top:10px">戻す</button></details></div></div></div>`;
};
V.search = (_, q) => {
  const w = fold(q.trim()).split(/[\s　]+/), hit = (...s) => { const x = fold(s.join(' ')); return w.every((k) => x.includes(k)); };
  const order = (l) => l.sort((a, b) => hit(b.n, b.y, b.o) - hit(a.n, a.y, a.o));
  const t = order(TERMS.filter((x) => hit(x.n, x.y, x.o, x.d, x.e, x.w, st(x.id).note || '', x.q.map((k) => k[1] + SOURCES[k[0]].slice(0, 2)).join(' ')))), a = order(AUTHORS.filter((x) => hit(x.n, x.g, x.s, x.l, x.w, ...DETAIL[x.id]))), f = FIXES.filter((x) => hit(x.n, x.c, x.a, ...(x.s || []))), b = BOOK.filter((x) => hit(x.n, x.d, ...x.s.flat())), pl = [...PLOTS, ...WORKS].filter((x) => hit(x.n, x.a || '', x.d, x.w || '', ...x.b.flat())), cl = CLASSICS.filter((x) => hit(x.h, x.q, x.k, x.u, MANUALS[x.b].a, MANUALS[x.b].t)), rf = REFS.filter((x) => hit(x.t, x.a, x.k || '')), bk = BOOKS.filter((x) => hit(x.t, x.a)), nt = nAll((x) => w.every((k) => x.f.includes(k))).sort((x, y) => hit(y[3].h) - hit(x[3].h)), ns = N.list().flatMap((n) => n.secs.map((s, i) => [n, i, s]).filter(([, , s]) => w.every((k) => (fold(s.h) + s.f).includes(k)))), pz = PRIZES.filter((x) => hit(x.n, x.by, x.judge, ...x.rule.flat(), ...x.past.map((y) => y[3]), ...x.say.map((y) => y[0] + y[1]), ...x.think)), wk = weak().filter((x) => hit(x.n, x.c, x.a, x.work)), e = ERAS.filter((x) => hit(x.n, x.d, x.k, x.w)), o = own().filter((x) => hit(x.n, x.d));
  const sec = (n, l, p, d) => l.length ? `<h2 style="margin-top:30px">${n}　${l.length}</h2>${l.slice(0, 40).map((x) => `<div class="item"><h3><a href="#${p(x)}">${esc(x.n)}</a></h3><p>${esc(d(x))}</p></div>`).join('')}` : '';
  const body = sec('自作の弱点', wk, (x) => 'p-' + x.id.slice(2), (x) => x.c) + sec('困りごと', f, (x) => 'f-' + x.id, (x) => x.c) + sec('新人賞', pz, (x) => 'g-' + x.id, (x) => `${x.min}〜${x.max}枚　${x.no}　${due(x)}`) + sec('教科書', b, (x) => 'b-' + x.id, (x) => x.d) + sec('技法', t, (x) => 't-' + x.id, (x) => x.d) + sec('プロット', pl, (x) => 's-' + x.id, (x) => x.d) + sec('作家', a, (x) => 'a-' + x.id, (x) => x.s) + sec('流れ', e, (x) => 'eras', (x) => x.d) + sec('自分の項目', o, () => 'my', (x) => x.d) + (cl.length ? `<h2 style="margin-top:30px">先人の小説作法　${cl.length}</h2>${cl.slice(0, 40).map(classicItem).join('')}` : '') + (rf.length ? `<h2 style="margin-top:30px">研究文献　${rf.length}</h2>${rf.slice(0, 40).map(refItem).join('')}` : '') + (bk.length ? `<h2 style="margin-top:30px">国立国会図書館にある本　${bk.length}</h2>${bk.slice(0, 40).map(bookItem).join('')}` : '') + (nt.length + ns.length ? `<h2 style="margin-top:30px">資料室　${nt.length + ns.length}</h2>${ns.map(([n, i, s]) => `<div class="item"><h3><a href="#${nKey(n, i)}">${esc(s.h)}</a></h3></div>`).join('')}${nt.slice(0, 60).map(([n, i, j]) => nItem(n, i, j)).join('')}${nt.length > 60 ? '<p class="sub">60件まで出した。言葉を足すと絞れる。</p>' : ''}` : '');
  return `<div class="wrap" style="padding-block:28px 60px"><h1>「${esc(q)}」</h1>${body || '<p style="margin-top:16px">見つからない。別の言い方か、作家名で探す。</p>'}${ndlLink(q)}</div>`;
};

/* ---------- 移動 ---------- */
const PRE = { t: 'terms', a: 'authors', f: 'fix', c: 'terms', b: 'book', s: 'plots', p: 'weak', n: 'notes', g: 'prize' };
let query = '', stale = false;
function render(keepScroll) {
  const key = /^#key=([\w-]+)$/.exec(location.hash); if (key) { history.replaceState(null, '', '#notes'); openShelf(key[1]); }
  const h = decodeURIComponent(location.hash.slice(1)) || 'home', m = /^([tafcbspng])-(.+)$/.exec(h);
  const view = query ? 'search' : m ? PRE[m[1]] : V[h] && h !== 'search' && h !== 'weak' ? h : 'home', id = m && m[1] !== 'c' ? m[2] : '';
  const side = keepScroll ? main.querySelector('.side')?.scrollTop : 0;
  main.innerHTML = V[view](id, query); stale = false;
  $('nav').innerHTML = NAV.map(([k, n]) => `<a href="#${k}"${k === (view === 'weak' ? 'fix' : view === 'entry' ? 'prize' : view) ? ' aria-current="page"' : ''}>${n}</a>`).join('');
  { const v = $('nav'), c = v.querySelector('[aria-current]'); if (c) v.scrollLeft = c.offsetLeft - v.offsetLeft - 80; }
  document.title = '小説技法辞典';
  if (keepScroll) { const s = main.querySelector('.side'); if (s) s.scrollTop = side; return; }
  scrollTo(0, 0);
  const cur = main.querySelector('.side [aria-current]'), box = main.querySelector('.side');
  if (m?.[1] === 'c') { const e = $('#cat-' + m[2]); if (e) { if (box.scrollHeight > box.clientHeight + 4) box.scrollTop = e.offsetTop - box.offsetTop; else scrollTo(0, e.getBoundingClientRect().top + scrollY - 116); } }
  else if (cur && box.scrollHeight > box.clientHeight) box.scrollTop = cur.offsetTop - box.offsetTop - 120;
}
const openShelf = async (k) => { await N.ready; toast(await N.unlock(k) ? '資料室に入れた' : '開けなかった'); };
main.addEventListener('toggle', (e) => { const d = e.target, k = d.dataset?.nk; if (!k) return; if (!d.open) { nOpen.delete(k); return; } nOpen.add(k); const [id, i, j] = k.slice(2).split('-'), n = N.list().find((x) => x.id === id), b = d.lastElementChild; if (n && !b.innerHTML) b.innerHTML = nBody(n, i, j); }, true);
addEventListener('hashchange', () => { nOpen.clear(); pref('nq', ''); pref('nmore', ''); saveNote(); query = ''; $('#q').value = ''; render(); });
$('#searchform').addEventListener('submit', (e) => { e.preventDefault(); $('#q').blur(); });
let qT; $('#q').addEventListener('input', (e) => { clearTimeout(qT); qT = setTimeout(() => { query = e.target.value.trim(); render(); }, 160); });
main.addEventListener('click', (e) => { const a = e.target.closest('a[href^="#"]'); if (a && query && a.getAttribute('href') === location.hash) { query = ''; $('#q').value = ''; render(); } });
$('header').addEventListener('click', (e) => { const a = e.target.closest('a'); if (a && query && a.getAttribute('href') === location.hash) { query = ''; $('#q').value = ''; render(); } });

/* ---------- 操作 ---------- */
let noteT, noteP = null;
function saveNote() { clearTimeout(noteT); if (!noteP) return; const [id, v] = noteP; noteP = null; S.put('t-' + id, { ...st(id), note: v, at: Date.now() }); }
main.addEventListener('input', (e) => {
  const x = e.target;
  if (x.dataset.note) { noteP = [x.dataset.note, x.value]; clearTimeout(noteT); noteT = setTimeout(saveNote, 800); }
  if (x.id === 'nq') { pref('nq', x.value); pref('nmore', ''); const b = $('#nlist'); b.innerHTML = nList(N.list().find((n) => n.id === b.dataset.n), +b.dataset.i); }
  if (x.dataset.draft) { pref('draft-' + x.dataset.draft, x.value); $('#count').textContent = len(x.value); }
  if (x.id === 'mtext' || x.id === 'words') pref(x.id, x.value);
});
addEventListener('pagehide', saveNote);
main.addEventListener('change', (e) => { const x = e.target; if (x.id === 'nsec') { x.blur(); location.hash = '#' + x.value; return; } if (['cmp', 'rank', 'dcat', 'nstar'].includes(x.id)) { pref(x.id, x.value); if (x.id === 'dcat') pick(); render(true); } });
main.addEventListener('focusout', () => setTimeout(() => { if (stale && !typing()) { saveNote(); render(true); } }, 200));
main.addEventListener('submit', (e) => {
  e.preventDefault(); const f = e.target;
  if (f.dataset.form === 'ndl') { open(ndl($('#ndl-q').value.trim()), '_blank', 'noopener'); return; }
  if (f.dataset.form === 'shelf') { openShelf($('#shelf-key').value.trim().replace(/^.*#key=/, '')); return; }
  if (f.dataset.form === 'note') { const l = [...$('#note-file').files]; toast('取り込んでいる'); (async () => { let ok = 0, tmp = 0; for (const x of l) try { if (await N.add(x)) ok++; else tmp++; } catch (e) { toast(`${x.name} を取り込めない`); render(true); return; } toast(tmp ? '読めるが、この端末に保存できなかった' : `${ok}件を取り込んだ`); render(true); })(); return; }
  if (f.dataset.form === 'ex') { const text = $('#ex-text').value.trim(); if (!text) return; saveNote(); S.put(S.newId('e'), { term: f.dataset.id, text, src: $('#ex-src').value.trim() }); toast('用例を保存した'); }
  if (f.dataset.form === 'entry') { const n = $('#en-n').value.trim(), len = Math.round(+$('#en-len').value); if (!n || !(len > 0)) return; S.put(S.all('r-').find((x) => x.n === n)?.id || S.newId('r'), { n, len, pub: $('#en-pub').value, sent: $('#en-sent').value }); toast('判定した'); render(); return; }
  if (f.dataset.form === 'aiuse') { const tool = $('#ai-tool').value.trim(), ask = $('#ai-ask').value.trim(); if (!tool || !ask) return; pref('aitool', tool); const day = $('#ai-day').value; S.put(S.newId('u'), { day, tool, ask, step: $('#ai-step').value, in: !!$('#ai-in').value, work: $('#ai-work')?.value || '' }); toast('記録した'); }
  if (f.dataset.form === 'own') { const n = $('#own-n').value.trim(), d = $('#own-d').value.trim(); if (!n || !d) return; S.put(S.newId('o'), { n, d }); toast('項目を保存した'); }
  if (f.dataset.form === 'weak') { const n = $('#wk-n').value.trim(), c = $('#wk-c').value.trim(); if (!n || !c) return; S.put(S.newId('p'), { n, c, a: $('#wk-a').value.trim(), work: $('#wk-w').value.trim(), s: [] }); toast('逆引きに足した'); }
  render(true);
});
let undo;
const ACT = {
  fav: (id) => S.put('t-' + id, { ...st(id), fav: !st(id).fav, at: Date.now() }),
  done: (id) => S.put('t-' + id, { ...st(id), done: !st(id).done, at: Date.now() }),
  chap: (id) => S.put('b-' + id, { done: !chap(id).done, at: Date.now() }),
  weak: (id) => S.put(id, { ...S.get(id), done: !S.get(id).done, at: Date.now() }),
  savedrill: (id) => { const text = $('#drill').value.trim(); if (!text) { toast('本文が空'); return false; } S.put(S.newId('d'), { term: id, text }); pref('draft-' + id, ''); toast('帳面に保存した'); },
  del: (id, b) => { if (undo !== id) { undo = id; b.textContent = 'もう一度押すと消える'; setTimeout(() => { if (undo === id) { undo = ''; if (b.isConnected) b.textContent = '消す'; } }, 3000); return false; } undo = ''; S.del(id); toast('消した'); },
  tomeasure: (id) => { const t = S.get(id).text; pref('mtext', t); result = { m: measure(t), p: points(t), t }; if (!result.m) result = null; location.hash = '#measure'; return false; },
  measure: () => { const t = $('#mtext').value; pref('mtext', t); const m = measure(t); if (!m || !m.count) { toast('文章を貼ってから押す'); return false; } result = { m, p: points(t), t }; },
  cmp: (id) => { pref('cmp', id); return false; },
  next: () => { pick(); },
  timer: (_, b) => {
    if (timer.id) { clearInterval(timer.id); timer.id = 0; } else {
      if (timer.left <= 0) timer.left = 900; const end = Date.now() + timer.left * 1000;
      timer.id = setInterval(() => { timer.left = Math.max(0, Math.round((end - Date.now()) / 1000)); const e = $('#timer'); if (e) e.textContent = mmss(); if (!timer.left) { clearInterval(timer.id); timer.id = 0; toast('15分たった'); const x = main.querySelector('[data-act=timer]'); if (x) x.textContent = '15分を計る'; } }, 500);
    }
    b.textContent = timer.id ? '止める' : '続きを計る'; return false;
  },
  nmore: () => { pref('nmore', (+pref('nmore') || 60) + 120); },
  delnote: async (id, b) => { if (undo !== id) return ACT.del(id, b); undo = ''; try { await N.remove(id); toast('消した'); } catch { toast('消せなかった。通信を確かめる'); return false; } },
  aicopy: async (id) => { try { await navigator.clipboard.writeText(aiText(useOf(S.all('u-'), { id }))); toast('下書きを写した'); } catch { toast('写せなかった。文を選んで写す'); } return false; },
  dump: async () => { try { await navigator.clipboard.writeText(S.dump()); toast('控えを写した'); } catch { toast('写せなかった。ブラウザの許可を確かめる'); } return false; },
  load: () => { try { toast(S.load($('#loadtext').value) + '件を戻した'); } catch { toast('控えとして読めない'); return false; } },
};
main.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (!b) return; saveNote(); Promise.resolve(ACT[b.dataset.act](b.dataset.id, b)).then((r) => { if (r !== false) render(true); }); });

const typing = () => /^(TEXTAREA|INPUT|SELECT)$/.test(document.activeElement?.tagName) && main.contains(document.activeElement);
render();
S.start((why) => { if (why === 'status') { const s = $('#status'); if (s) s.textContent = S.status; return; } if (typing() || noteP) stale = true; else render(true); });
N.start(() => { if (typing() || noteP) stale = true; else render(true); });
if (!globalThis.claude && window.top === window && 'serviceWorker' in navigator && isSecureContext) {
  const had = navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => toast(had ? '新しい版を入れた。開き直すと切り替わる' : '通信なしで使えるようになった'));
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
