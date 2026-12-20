// Replay the exact strings and canvas measurements in docs/canvas-directions.tsv.
// Use the WPT client to get the same system font configuration in both browsers.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {capturePairs} from './compare-layout.mjs';

const ledger = new URL('../docs/canvas-directions.tsv', import.meta.url);
const [, ...lines] = (await readFile(ledger, 'utf8')).trimEnd().split('\n');
const samples = lines.map(line => line.split('\t').slice(0, 2));
assert.equal(samples.length, 24);
const html = '<!doctype html><body style="margin:0"><span style="font:32px Arial;white-space:pre"></span><canvas width="420" height="60"></canvas>';
const cases = samples.map(([dir, text], i) => [i, html.replace('<span ', '<span dir="'+dir+'" data-sample="'+i+'" ')]);
const measure = `(() => {
  const span = document.querySelector('span');
  const canvas = document.querySelector('canvas');
  const text = ${JSON.stringify(samples.map(([,text]) => text))}[span.getAttribute('data-sample')];
  span.textContent = text;
  const ctx = canvas.getContext('2d');
  ctx.direction = span.dir;
  ctx.font = '32px Arial';
  ctx.textAlign = 'left';
  ctx.fillText(text, 2, 40);
  const pixels = ctx.getImageData(0, 0, 420, 60).data;
  const alpha = [];
  for (let i = 3; i < pixels.length; i += 4) alpha.push(pixels[i]);
  return {dom:span.getBoundingClientRect().width, width:ctx.measureText(text).width, alpha};
})() `;
const viewport = {width: 420, height: 120};
let n = 0, widths = 0, dom = 0;
console.log('direction\tstring\tChromium\tGoose canvas\tGoose DOM\tabsolute alpha error');
for await (const {label, got, want} of capturePairs(cases, viewport, measure, process.env.RUNTIME, {wptClient:true})) {
  assert.equal(label, n++);
  for (const run of [got, want]) {
    assert.equal(run.alpha.length, 420 * 60);
    assert.ok(run.alpha.some(a => a > 0));
  }
  const error = got.alpha.reduce((sum, a, i) => sum + Math.abs(a - want.alpha[i]), 0);
  widths += got.width === want.width;
  dom += got.width === got.dom;
  console.log([...samples[label],want.width,got.width,got.dom,error].join('\t'));
}
assert.equal(n, samples.length);
console.error(`${widths}/${n} advances match Chromium, ${dom}/${n} match Goose DOM`);
assert.equal(dom, n);
assert.equal(widths, n);
