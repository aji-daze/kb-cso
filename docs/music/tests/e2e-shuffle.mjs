// シャッフル再生を画面から使うテスト。
// 使い方: node docs/music/tests/e2e-shuffle.mjs
import { chromium } from '/opt/node22/lib/node_modules/playwright/index.mjs';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import { makeMp3 } from './mkmp3.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 8908;
const BASE = `http://localhost:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log('PASS - ' + name);
  } catch (e) {
    results.push({ name, ok: false, detail: e.message });
    console.log('FAIL - ' + name + '  (' + e.message + ')');
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m || 'assertion failed');
};
const waitServer = (url) =>
  new Promise((res, rej) => {
    const t0 = Date.now();
    const go = () =>
      http.get(url, (r) => (r.resume(), res())).on('error', () => (Date.now() - t0 > 8000 ? rej(new Error('server')) : setTimeout(go, 150)));
    go();
  });

const server = spawn(process.execPath, [path.join(__dirname, 'serve.cjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
await waitServer(`${BASE}/index.html`);
const browser = await chromium.launch({
  
  args: ['--autoplay-policy=no-user-gesture-required', '--no-sandbox'],
});
const errors = [];

try {
  const page = await (await browser.newContext({ viewport: { width: 412, height: 892 }, locale: 'ja-JP' })).newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('ERR_TUNNEL_CONNECTION_FAILED') && errors.push(m.text()));
  await page.goto(`${BASE}/index.html`);
  // 曲名順だと A が4曲続いたあとに B が4曲続く
  const SONGS = ['A1', 'A2', 'A3', 'A4', 'B1', 'B2', 'B3', 'B4'];
  await page.locator('#filePick').setInputFiles(SONGS.map((t, i) => ({ name: `s${i}.mp3`, mimeType: 'audio/mpeg', buffer: makeMp3({ title: t, artist: 'Artist ' + t[0], album: 'LP ' + t[0], trackNo: i + 1, seconds: 20 + i }) })));
  await page.waitForFunction(() => document.querySelectorAll('#view .row[data-act="play"]').length >= 8, null, { timeout: 20000 });

  // 保存される再生状態から、実際のキューを曲名で読む
  const queue = async () => {
    await sleep(900);
    return page.evaluate(() => new Promise((r) => {
      const q = indexedDB.open('kbmusic');
      q.onsuccess = () => {
        const tx = q.result.transaction(['settings', 'tracks']);
        const a = tx.objectStore('settings').get('lastPlayback'), b = tx.objectStore('tracks').getAll();
        tx.oncomplete = () => { const m = new Map(b.result.map((t) => [t.id, t.title])); r({ q: a.result.ids.map((i) => m.get(i)), i: a.result.i }); };
      };
    }));
  };
  const adj = (q) => q.filter((t, i) => i && t[0] === q[i - 1][0]).length;

  await step('「シャッフル再生」を何度押しても、同じアーティストが続かず全曲入る', async () => {
    const seen = new Set();
    for (let k = 0; k < 6; k++) {
      await page.click('#view [data-act="shuffleall"]');
      const { q } = await queue();
      assert(q.slice().sort().join() === SONGS.join(), `曲がそろっていない: ${q}`);
      assert(adj(q) === 0, `続いている: ${q}`);
      assert((await page.textContent('#miniTitle')) === q[0], '1曲目と表示が違う');
      seen.add(q.join());
    }
    assert(seen.size > 1, '毎回同じ並びになっている');
  });

  await step('シャッフルを切ると、一覧の元の並びに戻り、鳴っている曲はそのまま', async () => {
    const now = await page.textContent('#miniTitle');
    await page.click('#miniTitle');
    await page.waitForSelector('#sheetNow.open');
    await page.click('#btnShuffle');
    await page.click('#btnNext');
    const { q, i } = await queue();
    assert(q.join() === SONGS.join(), `元の並びに戻っていない: ${q}`);
    const want = SONGS[Math.min(SONGS.indexOf(now) + 1, 7)];
    assert(now === 'B4' || q[i] === want, `次の曲=${q[i]} 期待=${want}`);
  });

  await step('ページ内エラーが出ていない', async () => {
    assert(errors.length === 0, errors.join(' / ').slice(0, 400));
  });
} finally {
  await browser.close();
  server.kill();
}
const passed = results.filter((r) => r.ok).length;
console.log(`\n${passed} passed, ${results.length - passed} failed`);
process.exit(passed === results.length ? 0 : 1);
