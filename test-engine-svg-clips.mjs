import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Compare the same 150px square in three kinds of 100px SVG viewports.
// The samples at 103px distinguish the clip margin from visible overflow.
const cases = [];
for (const kind of ['outer', 'nested', 'foreignObject']) {
  for (const x of ['visible', 'clip']) {
    for (const y of ['visible', 'clip']) {
      for (const margin of [0, 5]) {
        const style = `overflow-x:${x};overflow-y:${y};overflow-clip-margin:${margin}px`;
        const tag = kind === 'foreignObject' ? 'foreignObject' : 'svg';
        const square = kind === 'foreignObject'
          ? '<div style="background:green;width:150px;height:150px"></div>'
          : '<rect width="150" height="150" fill="green"></rect>';
        const image = `<${tag} width="100" height="100" style="${style}">${square}</${tag}>`;
        const content = kind === 'outer' ? image : `<svg width="180" height="180">${image}</svg>`;
        cases.push([caseName(kind, x, y, margin), '<!doctype html><style>body{margin:0}</style>' + content]);
      }
    }
  }
}

function caseName(kind, x, y, margin) {
  return `${kind} overflow ${x} ${y}, ${margin}px clip margin`;
}
const view = { width: 200, height: 200 };
const expression = `[[50,50],[120,50],[50,120],[120,120],[103,50],[50,103],[160,50]]
  .map(([x,y]) => document.elementFromPoint(x,y).localName)`;
let checked = 0;
for await (const { label, got, want, actual, expected } of
    capturePairs(cases, view, expression, process.env.RUNTIME, { wptClient: true })) {
  assert.deepEqual(got, want, label);
  const diff = pixelDiff(actual, expected, view.width);
  assert.equal(diff.differentPixels, 0, label + ' ' + JSON.stringify(diff));
  checked++;
}
assert.equal(checked, cases.length);
console.log(`${checked}/${cases.length} SVG clip layouts match Chromium, including ${checked * 7} hit tests`);
