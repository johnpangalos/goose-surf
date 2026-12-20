import assert from 'node:assert/strict';
import { capturePairs, compareLayout, pixelDiff } from '../tools/compare-layout.mjs';

// The markers share the control's line and expose shifts in its baseline.
// Also compare its border, content and option heights before pixel rounding.
const cases = [];
const marker = '<b></b>';
const build = (style, options, size = 4) =>
  marker + '<select multiple size="' + size + '" style="' + style + '">' +
  options + '</select>' + marker;
const fixture = html => `<!doctype html><style>
  body{margin:0;font:16px/1 Arial}
  b{display:inline-block;width:5px;height:4px;background:#1f845a}
  select{width:64px;color:transparent;background:#ebeeff}
</style>${html}`;
const option = '<option>X</option>';
for (const font of ['12px','13.3333px','14px','15px','16px','17px','20px','26px']) {
  for (const style of ['', 'border:2px solid;padding:4px', 'border:0;padding:0',
                       'line-height:32px', 'padding:1px 5px 2px 4px']) {
    const css = 'font:' + font + '/1 Arial;' + style;
    let html = '';
    for (const contain of ['size','none']) {
      for (const n of [0,1,6]) html += build(css + ';contain:' + contain, option.repeat(n));
    }
    cases.push([css,fixture(html)]);
  }
}
const tall = '<option style="height:25px">Y</option>';
cases.push(['default font and unequal option heights',fixture(
  build('',option) + build('font:16px Arial',tall + option,2) +
  build('font:16px Arial',option + tall,3) +
  build('font:16px Arial','<option style="display:none">X</option>') +
  build('font:16px Arial;contain:size',tall,3)
)]);
// Keep default corners in the comparison. The square-corner variant
// isolates text, layout and overflow from edge antialiasing.
const variants = cases.flatMap(([label,html]) => [
  [label + ' (default corners)',html],
  [label + ' (square corners)',html.replace('select{','select{border-radius:0;')]
]);
const viewport = {width:480,height:180};
const expression = `Array.from(document.querySelectorAll('b,select,option'),el=>{
  const r=el.getBoundingClientRect();
  return [r.x,r.y,r.width,r.height,el.clientWidth,el.clientHeight,el.localName];
})`;
if (process.argv.includes('--measure-paint')) {
  // Report rounded-edge differences separately. Geometry and square corners
  // must still match exactly. The default comparison checks every RGB pixel.
  let seen = 0, rounded = 0, differentPixels = 0, absoluteRgbDelta = 0;
  for await (const {label,got,want,actual,expected} of capturePairs(variants,viewport,expression)) {
    assert.equal(label,variants[seen++][0]);
    assert.deepEqual(got,want,label);
    if (actual.equals(expected)) continue;
    const diff = pixelDiff(actual,expected,viewport.width);
    console.log(JSON.stringify({label,...diff}));
    assert(label.endsWith('(default corners)'),label);
    // Only the default 2px corner arcs can differ. Check every pixel,
    // including all straight edges, even when one corner differs.
    const boxes = got.filter(row => row[6] === 'select');
    for (let i=0; i<actual.length; i+=3) {
      if (actual.readUIntBE(i,3) === expected.readUIntBE(i,3)) continue;
      const x=i/3%viewport.width, y=Math.floor(i/3/viewport.width);
      assert(boxes.some(([l,t,w,h]) => {
        const dx=Math.min(x-Math.round(l),Math.round(l+w)-1-x);
        const dy=Math.min(y-Math.round(t),Math.round(t+h)-1-y);
        return dx>=0 && dx<2 && dy>=0 && dy<2;
      }),label+' outside corner at '+x+','+y);
    }
    rounded++;
    differentPixels += diff.differentPixels;
    absoluteRgbDelta += diff.absoluteRgbDelta;
  }
  assert.equal(seen,82);
  console.log(JSON.stringify({geometryMatches:seen,roundedMismatches:rounded,differentPixels,absoluteRgbDelta}));
} else {
  await compareLayout(variants,viewport,expression);
  console.log('Offline list boxes: '+variants.length+' fixtures match Chromium geometry and all viewport RGB pixels');
}
