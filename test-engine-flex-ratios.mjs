import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

const cases = [];
for (const size of [32, 54, 80]) {
  for (const ratio of ['1/2', '1', '2']) {
    const add = (name, container, item, contents = '') => cases.push([
      [name, size, ratio].join('/'),
      `<!doctype html><style>
        body { margin:0 }
        main { display:flex; background:#ddd; ${container} }
        section { background:green; aspect-ratio:${ratio}; ${item} }
        i { display:block; background:orange }
      </style><main><section>${contents}</section></main>`,
    ]);
    add('automatic minimum', 'width:12px', `height:${size}px;flex-basis:0`,
        '<i style="width:40px;height:8px"></i>');
    add('content basis', '', `height:${size}px;flex-basis:content;min-width:0`);
    add('column growth', `display:inline-flex;flex-flow:column wrap;height:${size}px`,
        'flex:1;min-height:0;height:18px');
    add('column percentage', `flex-direction:column;width:${size}px`, '',
        '<i style="height:50%"></i>');
    add('container minimum', `width:${size}px;aspect-ratio:2`, 'width:100%;height:auto');
    add('button fit', '', 'aspect-ratio:auto',
        `<i style="width:96px;height:${size}px"></i>
         <button style="all:unset;display:block;aspect-ratio:${ratio};height:75%;min-height:24px;background:blue"></button>`);
  }
}
const geometry = `[...document.body.querySelectorAll('*')].map(e => {
  const r = e.getBoundingClientRect();
  return [r.x, r.y, r.width, r.height];
})`;
const errors = [];
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:256, height:192}, geometry, process.env.RUNTIME)) {
  try {
    assert.deepEqual(got, want, label);
    assert.equal(pixelDiff(actual, expected, 256).differentPixels, 0, label);
  } catch (error) { errors.push(error); }
}
console.log(`${cases.length - errors.length}/${cases.length} flex layouts match Chromium`);
if (errors.length) throw new AggregateError(errors, 'Flex layouts differ from Chromium');
