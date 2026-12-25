import { build } from 'esbuild';
import { writeFileSync } from 'fs';
const r = await build({ entryPoints: ['src/grau.js'], bundle: true, minify: true, format: 'iife', write: false, loader: { '.bin': 'binary' } });
const js = r.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
writeFileSync('grau3d.html', `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,user-scalable=no"><title>Grau 3D</title><style>html,body{margin:0;height:100%;overflow:hidden;background:#1c2230;touch-action:none}</style></head><body><script>${js}</script></body></html>`);
console.log('ok', (js.length/1024|0)+'KB');
