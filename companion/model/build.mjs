import { build } from 'esbuild';
import { writeFileSync, readFileSync } from 'fs';
import { deflateSync } from 'zlib';
// .bin geometry packs are deflated into the page and inflated at load (fflate ships with three)
const packed = { name: 'packed-bin', setup(b) {
  b.onLoad({ filter: /\.bin$/ }, a => ({ loader: 'js', resolveDir: process.cwd(), contents: `import { unzlibSync } from 'three/examples/jsm/libs/fflate.module.js';
    export default unzlibSync(Uint8Array.from(atob('${deflateSync(readFileSync(a.path), { level: 9 }).toString('base64')}'), c => c.charCodeAt(0)));` })); } };
const r = await build({ entryPoints: ['src/grau.js'], bundle: true, minify: true, format: 'iife', write: false, plugins: [packed] });
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
writeFileSync('grau3d.html', `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><title>Grau 3D</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#1c2230;touch-action:none}</style></head><body><script>${js}</script></body></html>`);
console.log('ok', (js.length/1024|0)+'KB');
