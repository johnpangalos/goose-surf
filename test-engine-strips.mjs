import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { colors } from './tools/reference-png.mjs';

// A screenshot is painted in strips where nothing of it is kept for the next
// one. One without a background is painted as a whole frame. Both have to show
// the same page, whatever crosses the strips.
const root = fileURLToPath(new URL('.', import.meta.url));
const viewport = { width: 1280, height: 800 };
const lines = (n, style) => Array.from({ length: n }, (_, i) => `<p style="${style}">Agjpqy ${i} \u00c5\u00c9(|)</p>`).join('');
const cases = {
  text: `<style>p{margin:0;font:15.3px/17.7px serif}</style><div style="columns:4">${lines(170, '')}</div>`,
  'large text': `<style>p{margin:0;line-height:.6}</style>${lines(9, 'font-size:151px')}`,
  decorations: lines(20, 'margin:0;font-size:24px;line-height:38px;text-decoration:underline wavy red;text-underline-offset:30px'),
  'vertical text': `<div style="writing-mode:vertical-rl;height:700px;font-size:30px;text-decoration:underline overline">${lines(20, '')}</div>`,
  'sideways text': `<div style="writing-mode:sideways-lr;height:700px;font-size:30px;text-decoration:underline">${lines(20, '')}</div>`,
  'text shadows': lines(16, 'margin:0;font-size:30px;line-height:48px;text-shadow:9px 60px 7px blue'),
  'table rows': `<style>tr{background:red}td{background:green;padding:9px 40px}</style><table>${'<tr><td>A<td>B</tr><tr><td>C</tr>'.repeat(9)}</table>`,
  'gap rules': '<div style="display:grid;gap:10px;width:50px;height:50px;grid-template:repeat(6,50px)/repeat(3,50px);row-rule:200px solid red;column-rule:10px solid blue"></div>',
  'border shapes': `<style>div{float:left;width:90px;height:90px;margin:50px;border:9px solid teal;border-shape:circle(100px at 50px 50px) circle(40px at 50px 50px)}</style>${'<div></div>'.repeat(20)}`,
  'filter in a drawing': '<svg style="position:absolute;top:150px;left:90px;overflow:visible" width=100 height=100><filter id=b x=-1 y=-1 width=3 height=3><feGaussianBlur stdDeviation=30 /></filter><rect width=100 height=100 fill=blue filter=url(#b) /></svg>',
  shadows: `<style>div{float:left;width:150px;height:120px;margin:35px;border-radius:30px;box-shadow:0 90px 40px 9px #0088,inset 0 0 30px red}</style>${'<div></div>'.repeat(18)}`,
  effects: `<style>div{float:left;width:150px;height:120px;margin:30px;background:linear-gradient(red,blue)}</style>${['opacity:.4', 'filter:blur(20px)', 'transform:rotate(30deg)', 'outline:20px dotted green', 'mix-blend-mode:multiply', 'clip-path:circle()', 'backdrop-filter:invert(1)', 'mask:linear-gradient(#000,#0000)'].map(s => `<div style="${s}">gjpq</div>`.repeat(3)).join('')}`,
};
const run = html => new Promise((resolve, reject) => {
  const shot = (id, more) => ({ t: 'cdp', id, method: 'Page.captureScreenshot', params: { format: 'png', ...more } });
  const input = [{ t: 'commit', url: 'https://fixture.invalid/', html, metrics: { ...viewport, deviceScaleFactor: 1 } }, shot(1), shot(2), shot(3, { omitBackground: true })];
  const child = execFile(join(root, 'out/ks-engine'), [join(root, 'out/assets')],
    { cwd: root, env: {}, timeout: 15000, maxBuffer: 30_000_000, encoding: 'utf8' },
    (error, stdout) => error ? reject(error) : resolve(stdout.trim().split('\n').map(l => JSON.parse(l)).filter(m => m.id).map(m => m.result.data)));
  child.stdin.on('error', reject);
  child.stdin.end(input.map(x => JSON.stringify(x)).join('\n') + '\n');
});
const different = [];
for (const [name, body] of Object.entries(cases)) {
  const shots = await run(`<!doctype html><style>html{background:white}body{margin:0}</style>${body}`);
  assert.equal(shots.length, 3, name);
  assert.equal(shots[0], shots[1], `${name}: an unchanged page gives the same file`);
  const [strips, whole] = [shots[0], shots[2]].map(data => colors(Buffer.from(data, 'base64'), viewport.width, viewport.height));
  // Curves are sampled from where the strip starts, which can round otherwise.
  const rows = new Set();
  for (let i = 0; i < strips.length; i++) if (Math.abs(strips[i] - whole[i]) > 2) rows.add(i / 3 / viewport.width | 0);
  if (rows.size) different.push({ name, rows: rows.size, from: Math.min(...rows), to: Math.max(...rows) });
}
console.log(`${Object.keys(cases).length - different.length}/${Object.keys(cases).length} pages painted in strips match whole frames`);
assert.deepEqual(different, []);
