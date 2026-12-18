import assert from 'node:assert/strict';
import { capturePairs } from '../tools/compare-layout.mjs';

// A mismatch reference checks only that changing writing mode changes
// the image. Compare the size and painted end of each track directly.
const modes = ['horizontal-tb', 'vertical-rl', 'vertical-lr', 'sideways-rl', 'sideways-lr'];
const controls = [
  '<input type=range value=20>', '<progress value=20 max=100></progress>',
  '<meter value=20 max=100></meter>', '<input>', '<input type=color>',
  '<input type=file>', '<select><option>Option</option></select>'
];
const cases = [];
for (const mode of modes) for (const dir of ['ltr','rtl']) {
  for (const inherited of [false,true]) {
    const target = inherited ? 'main' : 'main > *';
    const label = [mode,dir,inherited ? 'parent' : 'control'].join('/');
    cases.push([label,`<!doctype html><style>
      html,body { margin:0 }
      main { position:absolute; width:540px; height:270px; left:0; top:0 }
      ${target} { writing-mode:${mode}; direction:${dir} }
      main > * { position:absolute; top:0; margin:0 }
      ${controls.map((_,i) => 'main > :nth-child('+(i+1)+') { left:'+(i*180)+'px }').join('')}
    </style><main>${controls.join('')}</main>`]);
  }
}
const viewport = {width:540,height:270};
const expression = 'Array.from(document.querySelectorAll("main > *"), n => [n.offsetWidth,n.offsetHeight])';
function bounds(image, slot) {
  const box = [Infinity,Infinity,-1,-1];
  for (let y=0; y<viewport.height; y++) for (let x=slot*180; x<(slot+1)*180; x++) {
    const index = 3*(y*viewport.width+x);
    // Keep saturated blue or green even at antialiased edges.
    if (Math.max(image[index+1],image[index+2])-image[index] <= 80) continue;
    box[0] = Math.min(box[0],x);
    box[1] = Math.min(box[1],y);
    box[2] = Math.max(box[2],x);
    box[3] = Math.max(box[3],y);
  }
  assert(box[2]>=0, 'missing colored fill');
  return box;
}
let sizes=0, tracks=0, exact=0;
for await (const {label,got,want,actual,expected} of capturePairs(cases,viewport,expression,process.env.RUNTIME)) {
  assert.deepEqual(got,want,label);
  sizes += want.length;
  for (let slot=0; slot<3; slot++) {
    assert.deepEqual(bounds(actual,slot),bounds(expected,slot),label+' '+controls[slot]);
    tracks++;
  }
  if (Buffer.compare(actual,expected)===0) exact++;
}
console.log(`${sizes} sizes and ${tracks} colored bounds match Chromium. ${exact}/${cases.length} exact screenshots.`);
