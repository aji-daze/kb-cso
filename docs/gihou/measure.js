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
