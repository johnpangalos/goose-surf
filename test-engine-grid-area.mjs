import { capturePairs, compareLayout, pixelDiff } from './tools/compare-layout.mjs';

const cases = [];
for (const mode of ['horizontal-tb', 'vertical-lr', 'vertical-rl']) {
  for (const dir of ['ltr', 'rtl']) {
    const grid = `<!doctype html><style>
      body {margin:0}
      main {
        display:grid; position:relative; writing-mode:${mode}; direction:${dir};
        grid-template:40px 20px/80px 40px; width:160px; height:160px;
        padding:4px; gap:8px; background:#ddd
      }
      i {display:block; background:#057}
    </style>`;
    for (const line of ['1/1','2/2','1/auto','2/auto','1/2','3/3','-2/-2']) {
      cases.push([['absolute',mode,dir,line].join(' '), grid + `<main><aside>
        <i style="position:absolute;grid-column:${line};grid-row:1/1;top:0;left:0;padding:25%"></i>
      </aside></main>`]);
    }
    for (const child of ['horizontal-tb','vertical-lr','vertical-rl']) {
      for (const inset of ['left:25%;top:50%', 'right:25%;bottom:50%']) {
        for (const padding of ['10%','0 10% 0 0']) {
          cases.push([['relative',mode,dir,child,inset,padding].join(' '), grid + `<main>
            <i style="grid-area:1/1;position:relative;${inset};writing-mode:${child};
              padding:${padding};width:8px;height:8px"></i>
          </main>`]);
        }
      }
    }
  }
}

const geometry = `Array.from(document.querySelectorAll('i'), el => {
  const r = el.getBoundingClientRect(), c = getComputedStyle(el);
  return [r.x, r.y, r.width, r.height, c.paddingTop, c.paddingRight, c.left, c.top, c.right, c.bottom];
})`;
let count = 0, pixels = 0;
for await (const {label, got, want, actual, expected} of
    capturePairs(cases, {width:180, height:180}, geometry, process.env.RUNTIME)) {
  const diff = pixelDiff(actual, expected, 180);
  pixels += diff.differentPixels;
  if (JSON.stringify(got) !== JSON.stringify(want) || diff.differentPixels) {
    console.log(label, JSON.stringify(got[0]), JSON.stringify(want[0]),diff.differentPixels);
    count++;
  }
}
console.log(`${cases.length - count}/${cases.length} Grid item layouts match Chromium, ${pixels} pixels differ`);
if (count) throw new Error(count + " Grid item layouts differ from Chromium");

// Compare the row itself, its children and an absolute sibling aligned
// to the following grid line. A break inside the row can move that
// line. Moving the entire row to the next column leaves the line alone.
const fragmented = [];
for (const flow of ['block', 'inline']) for (const dir of ['ltr', 'rtl']) for (const lead of [0, 30, 50]) {
  for (const [a, b] of [[20,20], [40,40], [70,70], [80,90], [90,80]]) {
    const size = n => `<div style="height:${n}px"></div>`;
    fragmented.push([[flow, dir, lead, a, b].join(' '), `<!doctype html><style>
      main {direction:${dir};columns:4;column-gap:4px;width:212px;height:100px;column-fill:auto;background:yellow}
      section {position:relative;display:grid;grid-template-rows:${lead}px auto 20px;background:orange}
      article {grid-row:2;line-height:0;background:pink}
      article div {width:100%;display:${flow === 'block' ? 'block' : 'inline-block'};break-inside:avoid;background:green}
      aside {grid-row-start:3;position:absolute;inset:0;background:blue}
      </style><main><section><article>${size(a)}${size(b)}</article><aside></aside></section></main>`]);
  }
}

const fragments = `Array.from(document.querySelectorAll('body *'), e =>
  Array.from(e.getClientRects(), r => [r.x, r.y, r.width, r.height]))`;
await compareLayout(fragmented, {width:256, height:196}, fragments, process.env.RUNTIME);
console.log(`${fragmented.length} fragmented grid layouts match Chromium in fragments and pixels`);
