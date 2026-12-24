// PDF。pdf.js（Mozilla、vendor/pdfjs に同梱）で、ページをそのまま描く／文字を取り出す。
// pdf.js は大きい（約 1.8MB）ので、PDF を初めて開いたときに読み込む（以後はオフラインでも開ける）。
// 日本語の PDF は文字の対応表（cmaps）が要るので、同じく同梱のものを使う。
let lib = null;
const base = (p) => new URL('../vendor/pdfjs/' + p, import.meta.url).href;

async function load() {
  if (lib) return lib;
  lib = await import('../vendor/pdfjs/pdf.min.mjs');
  lib.GlobalWorkerOptions.workerSrc = base('pdf.worker.min.mjs');
  return lib;
}

export async function open(blob) {
  const L = await load();
  const data = new Uint8Array(await blob.arrayBuffer());
  return L.getDocument({
    data, cMapUrl: base('cmaps/'), cMapPacked: true, standardFontDataUrl: base('standard_fonts/'),
    isEvalSupported: false,
  }).promise;
}

const esc = (s) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const JA = /[\u3040-\u30ff\u3400-\u9fff]/;

// 文字を取り出して、段落の HTML にする。行の終わりが句点で、行が短ければ段落の終わりとみなす
// （PDF には段落の情報が無いので、見た目からの推測）。画像だけの PDF なら '' を返す。
export async function toHTML(doc, onStep) {
  let html = '', found = 0;
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const tc = await page.getTextContent();
    const lines = [];
    let cur = '';
    for (const it of tc.items) {
      if (!('str' in it)) continue;
      cur += it.str;
      if (it.hasEOL) { lines.push(cur); cur = ''; }
    }
    if (cur) lines.push(cur);
    const maxLen = Math.max(1, ...lines.map((l) => [...l.trim()].length));
    const paras = [];
    let para = '';
    for (const raw of lines) {
      const t = raw.replace(/\s+/g, ' ').trim();
      if (!t) { if (para) paras.push(para); para = ''; continue; }
      para += (para && !(JA.test(para.slice(-1)) && JA.test(t[0])) ? ' ' : '') + t;
      // 句点で終わる短めの行、または他よりずっと短い行（見出しなど）で段落を切る
      const len = [...t].length;
      if ((/[。．.!?！？」』）)]$/.test(t) && len < maxLen * 0.9) || len < maxLen * 0.6) { paras.push(para); para = ''; }
    }
    if (para) paras.push(para);
    if (paras.length) found++;
    html += '<div class="pdfpg" aria-hidden="true">' + i + '</div>' + paras.map((p) => '<p>' + esc(p) + '</p>').join('');
    page.cleanup();
    if (onStep) onStep(i, doc.numPages);
  }
  return found ? html : '';
}
