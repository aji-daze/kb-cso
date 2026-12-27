// 文体計測。端末の中だけで動く。同じ関数で作家の値（data/metrics.json）も作っている。
// 直喩は語の形で数えるだけなので、「〜のように」が比喩かどうかまでは区別しない。
const SIMILE = /まるで|あたかも|さながら|みたい(?:に|な|だ|で)|(?:よう|やう|様)(?:に|な)|(?:の|が)(?:ごと|如)[くき]/g;
export function sentences(text) {
  // 会話の中の文も1文と数える。句点の無い段落は、改行までを1文とする。
  return (text.match(/[^。！？\n]*[。！？]+[」』）]*|[^。！？\n]+/g) || []).map((x) => x.replace(/[\s　]/g, '')).filter((x) => /[ぁ-んァ-ヶ一-龠a-zA-Z]/.test(x));
}
export function measure(text) {
  const t = text.replace(/\r/g, ''), body = t.replace(/[\s　]/g, ''), n = body.length;
  if (!n) return null;
  const s = sentences(t), len = s.map((x) => x.length), avg = len.reduce((a, b) => a + b, 0) / s.length;
  const sd = Math.sqrt(len.reduce((a, b) => a + (b - avg) ** 2, 0) / s.length);
  const count = (re) => (body.match(re) || []).length;
  const talk = (t.match(/「[^」]*」/g) || []).join('').replace(/[\s　]/g, '').length;
  let run = 1, maxRun = 1, prev = '';
  const tail = s.map((x) => { const y = x.replace(/[。！？」』…―]+$/, ''); return /[」』]$/.test(x) ? '会話' : /(ました|でした|です|ます|である|た|だ|る|い)$/.exec(y)?.[1] || 'ほか'; });
  for (const e of tail) { if (e === prev && e !== '会話' && e !== 'ほか') maxRun = Math.max(maxRun, ++run); else run = 1; prev = e; }
  return { chars: n, count: s.length, avg, cv: avg ? sd / avg : 0, short: len.filter((x) => x <= 15).length / s.length, long: len.filter((x) => x >= 80).length / s.length,
    kanji: count(/[一-龠々]/g) / n, talk: talk / n, comma: count(/、/g) / s.length, simile: count(SIMILE) / n * 1e4, run: maxRun };
}
export const LABELS = [
  ['avg', '一文の長さ', '字', 1, 1], ['cv', '長さのばらつき', '', 1, 2], ['short', '15字以下の文', '%', 100, 0], ['long', '80字以上の文', '%', 100, 0],
  ['comma', '一文の読点', '個', 1, 1], ['kanji', '漢字の割合', '%', 100, 0], ['talk', '会話の割合', '%', 100, 0], ['simile', '直喩の形（1万字あたり）', '個', 1, 0],
];
// 直す場所を示す: 同じ文末の連続、長い文、直喩の形
export function points(text) {
  const s = sentences(text), runs = []; let cur = [], prev = '';
  const end = (x) => /[」』]$/.test(x) ? '' : /(ました|でした|です|ます|である|た|だ|る)$/.exec(x.replace(/[。！？…―]+$/, ''))?.[1] || '';
  for (const x of [...s, '']) { const e = end(x); if (e && e === prev) cur.push(x); else { if (cur.length >= 4) runs.push([prev, cur]); cur = [x]; } prev = e; }
  return { runs, long: s.filter((x) => x.length >= 80), sim: s.filter((x) => { SIMILE.lastIndex = 0; return SIMILE.test(x); }) };
}
// 仕上げ点検。機械で拾えるものだけを数える。誤りかどうかは書いた人が決める。
const SHIFT = ['突如', '突然', '不意に', '思わず', 'ふと', '気づけば', '気がつけば', 'いきなり', '次の瞬間', 'その瞬間', 'ついに', 'なぜか'];
const PAIRS = [['出来る', 'できる'], ['出来な', 'できな'], ['子供', '子ども'], ['分から', 'わから'], ['下さい', 'ください'], ['〜の様に', 'のように'], ['一人', 'ひとり'], ['二人', 'ふたり'], ['気付', '気づ'], ['取り敢えず', 'とりあえず'], ['何処', 'どこ'], ['此処', 'ここ'], ['貴方', 'あなた'], ['俺', 'オレ'], ['大人し', 'おとなし'], ['煙草', 'タバコ'], ['沢山', 'たくさん'], ['既に', 'すでに'], ['全て', 'すべて'], ['殆ど', 'ほとんど']].map((p) => p.map((x) => x.replace('〜', '')));
export function proof(text, words = []) {
  const t = text.replace(/\r/g, ''), s = sentences(t), count = (w) => t.split(w).length - 1;
  const near = (re) => [...t.matchAll(re)].map((m) => t.slice(Math.max(0, m.index - 14), m.index + m[0].length + 14).replace(/\n/g, ' ').trim());
  const rows = [];
  const add = (n, why, list, link) => { if (list.length) rows.push({ n, why, list, link }); };
  const adv = SHIFT.map((w) => [w, count(w)]).filter((x) => x[1]).sort((a, b) => b[1] - a[1]);
  add(`転換の副詞　${adv.reduce((a, x) => a + x[1], 0)}回`, adv.map(([w, n]) => `${w}${n}`).join('、'), s.filter((x) => SHIFT.some((w) => x.includes(w))), 'suddenly');
  add('読点で刻んだ文', '読点が3個以上あり、間が平均8字未満。列挙なら問題ない。', s.filter((x) => { const c = x.split('、').length; return c >= 4 && x.length / c < 8; }), 'commas');
  add('主題を言い切っていそうな文', '「とは」「つまり」「結局」などの形。消しても伝わるか試す。', s.filter((x) => /^(?:つまり|結局|要するに|所詮)|(?:と|って)は、.*(?:こと|もの|の)(?:だ|である|なのだ|なんだ)。|というものは/.test(x) && !/^「/.test(x)), 'stated');
  add('長い台詞', '3文以上、または100字以上。演説になっていないか。', (t.match(/「[^」]+」/g) || []).filter((x) => x.length >= 100 || (x.match(/[。！？]/g) || []).length >= 3), 'speech');
  add('同じ助詞か語の重なり', '打ち間違いの可能性。', near(/[をがにへ]{2}|のの|でで|ですです|ますます(?=。)|したした|(?:という){2}|(?:こと){2}|。。|、、|、。|。、/g), 'typos');
  add('三点リーダーとダッシュ', '「……」「――」と偶数で使うのが通例。', near(/(?<!…)…(?:……)*(?!…)|(?<![―—])[―—](?:[―—]{2})*(?![―—])|・・・|\.\.\./g), 'typos');
  add('閉じ括弧の前の句点', '「。」」は出版の慣例では省くことが多い。', near(/。[」』]/g), 'typos');
  add('感嘆符・疑問符の後', '文が続くときは全角を1字空けるのが通例。', near(/[！？!?](?=[^！？!?」』）\s　…―\n])/g), 'typos');
  add('括弧の対応', '開きと閉じの数が合わない。', [['「', '」'], ['『', '』'], ['（', '）']].filter(([a, b]) => count(a) !== count(b)).map(([a, b]) => `${a} ${count(a)}個、${b} ${count(b)}個`), 'typos');
  add('表記の揺れ', '両方が使われている。意図がなければそろえる。', PAIRS.filter(([a, b]) => count(a) && count(b)).map(([a, b]) => `${a} ${count(a)}回、${b} ${count(b)}回`), 'typos');
  add('照合した語', '人名・呼称・方言の出る回数。0回か、想定と違う数を疑う。', words.filter(Boolean).map((w) => `${w}　${count(w)}回`), 'versions');
  return rows;
}
