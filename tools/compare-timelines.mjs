// Diagnostic for trusted, self-contained scroll animation fixtures. Compare
// layout before playheads and style so a wrong scroll extent is visible
// even when both browsers paint the same solid color.
import { readFile } from 'node:fs/promises';
import { isDeepStrictEqual } from 'node:util';
import { capturePairs, pixelDiff } from './compare-layout.mjs';

const viewport = {width:400,height:400};
const files = process.argv.slice(4);
if (!files.length) throw Error('Usage: node tools/compare-timelines.mjs PLAYWRIGHT_CORE CHROMIUM fixture.html ...');
const cases = [];
for (const file of files) cases.push([file, await readFile(file, 'utf8')]);

async function sample() {
  const box = document.querySelector('#scroller');
  if (!box) throw Error('Add id="scroller" to the scroll container');
  // Do not wait on Animation.ready. Inactive timelines can stay pending.
  const next = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  const name = el => el && (el.id || el.localName);
  const number = time => time == null ? null : String(time);
  const rows = [];
  for (const distance of [0,50,100000,-50,-100000,0]) {
    box.scrollTo({left:distance,top:distance,behavior:'instant'});
    await next();
    const animations = document.getAnimations().map(anim => {
      const timeline = anim.timeline, effect = anim.effect;
      const target = effect.target, pseudo = effect.pseudoElement;
      const css = getComputedStyle(target, pseudo);
      return {
        target:name(target), pseudo, source:name(timeline?.source) ?? null,
        subject:name(timeline?.subject) ?? null, axis:timeline?.axis ?? null,
        start:number(timeline?.startOffset), end:number(timeline?.endOffset),
        timeline:number(timeline?.currentTime), current:number(anim.currentTime),
        progress:effect.getComputedTiming().progress, pending:anim.pending,
        width:css.width, height:css.height, translate:css.translate, opacity:css.opacity,
        background:css.backgroundColor,
      };
    });
    rows.push({distance, client:[box.clientWidth,box.clientHeight],
      extent:[box.scrollWidth,box.scrollHeight], scroll:[box.scrollLeft,box.scrollTop], animations});
  }
  return rows;
}

function firstDifference(a,b,path = '') {
  if (isDeepStrictEqual(a,b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a),...Object.keys(b)])) {
      const diff = firstDifference(a[key], b[key], path ? path + '.' + key : key);
      if (diff) return diff;
    }
  }
  return {path,goose:a,chromium:b};
}

for await (const {label,got,want,actual,expected} of capturePairs(cases, viewport, sample, undefined, {wptClient:true})) {
  const first = firstDifference(got,want);
  const pixelsAtRest = pixelDiff(actual,expected,viewport.width);
  console.log(JSON.stringify({label,first,pixelsAtRest,goose:got,chromium:want}));
  if (first || pixelsAtRest.differentPixels) process.exitCode = 1;
}
