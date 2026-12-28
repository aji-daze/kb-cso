// 資料室に同梱する資料を、暗号にして docs/gihou/data/shelf.bin に書く。このリポジトリは公開なので、資料の本文も鍵もそのままでは置かない。
// 使い方: node --experimental-default-type=module tools/gihou/shelf.mjs <鍵のファイル> <資料.md>...   鍵のファイルが無ければ作る。
// 資料を替えたら notes.js の SHELF と sw.js の VERSION を上げる。
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { webcrypto as C } from 'node:crypto';
import { titleOf } from '../../docs/gihou/notes.js';
const [keyFile, ...files] = process.argv.slice(2);
if (!files.length) throw Error('鍵のファイルと資料を指定する');
if (!existsSync(keyFile)) writeFileSync(keyFile, Buffer.from(C.getRandomValues(new Uint8Array(32))).toString('base64url'), { mode: 0o600 });
const raw = Buffer.from(readFileSync(keyFile, 'utf8').trim(), 'base64url'); if (raw.length !== 32) throw Error('鍵の長さが違う');
const at = Date.now(), docs = files.map((f) => { const text = readFileSync(f, 'utf8').replace(/^\uFEFF/, '').trim() + '\n'; return { n: titleOf(text, f.split('/').pop()), at, text }; });
const iv = C.getRandomValues(new Uint8Array(12)), key = await C.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt']);
const body = Buffer.from(await C.subtle.encrypt({ name: 'AES-GCM', iv }, key, gzipSync(JSON.stringify(docs), { level: 9 })));
const out = new URL('../../docs/gihou/data/shelf.bin', import.meta.url); writeFileSync(out, Buffer.concat([iv, body]));
console.log(docs.map((d) => `${d.n} ${d.text.length}字`).join('\n'), '\n', body.length + 12, 'バイト');
