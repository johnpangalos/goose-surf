import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from '../tools/compare-layout.mjs';

const cases = [];
const green = 'data:image/svg+xml,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="green"/></svg>');
for (const src of ['data:image/png;base64,YnJva2Vu', 'https://fixture.invalid/missing.png']) {
  for (const alt of ['Preview', 'Preview unavailable']) {
    for (const display of ['inline', 'block']) {
      const label = [src.split(':')[0], alt, display].join(' ');
      const html = `<!doctype html><style>body{margin:0;font:16px Arial}</style>
        <img alt="${alt}" src="${src}" style="display:${display};width:100px;aspect-ratio:1/5;background:yellow"
             onerror="this.dataset.failed = 'yes'">`;
      cases.push([label, html]);
    }
  }
}
const viewport = {width:240, height:150};
let different = 0;
for (const recover of [false, true]) {
  const measure = `(async () => {
    const img = document.images[0];
    const rect = () => [img.offsetLeft, img.offsetTop, img.offsetWidth, img.offsetHeight, img.naturalWidth];
    const before = rect();
    if (${recover}) {
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('replacement failed'));
        img.src = '${green}';
      });
    }
    return [img.dataset.failed, before, rect()];
  })()`;
  for await (const {label, got, want, actual, expected} of
      capturePairs(cases, viewport, measure, process.env.RUNTIME, {wptClient:true})) {
    assert.equal(got[0], 'yes', label);
    assert.equal(got[1][4], 0, label);
    assert.deepEqual(got, want, label);
    const diff = pixelDiff(actual, expected, viewport.width);
    if (recover) {
      assert.equal(got[2][4], 40, label);
      assert.equal(diff.differentPixels, 0, label);
    } else {
      different += diff.differentPixels;
      // The leading marker is separate from the text. Check that the
      // image background has actually been painted over in this area.
      for (const pixels of [actual, expected]) {
        let painted = 0;
        for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
          const color = pixels.readUIntBE(3 * (y * viewport.width + x), 3);
          if (color !== 0xffff00 && color !== 0xffffff) painted++;
        }
        assert.ok(painted > 80, label + ' missing marker');
      }
    }
  }
}
console.log(`Matched ${2 * cases.length} image layouts including decoded replacements. ${different} fallback pixels differ.`);

// An image can have the correct dimensions and still push text beside it
// down. The bottom of a small empty inline block marks the line baseline.
const baselines = [];
for (const font of [12, 16, 24]) {
  for (const height of ['normal', '12px', '32px']) {
    baselines.push([font + '/' + height, `<!doctype html>
      <style>body { margin:0; font:${font}px/${height} Arial }</style>
      <img alt="Preview" src="data:image/png;base64,YnJva2Vu"
        style="width:100px;aspect-ratio:1/5"><b style="display:inline-block;width:2px;height:2px"></b>`]);
  }
}
const positions = '[document.body, document.images[0], document.querySelector("b")].map(e => [e.offsetTop, e.offsetHeight, e.offsetWidth])';
for await (const {label, got, want} of
    capturePairs(baselines, viewport, positions, process.env.RUNTIME, {wptClient:true})) {
  assert.deepEqual(got, want, label);
}
console.log(`${baselines.length} fallback line metrics match Chromium`);
