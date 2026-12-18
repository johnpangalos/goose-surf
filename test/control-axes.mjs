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

// Compare both scroll directions, including negative scrollLeft in
// right-to-left block flow. Stringifying loses the sign of a zero.
const lists = modes.map(mode => [mode, `<!doctype html>
  <select multiple size="5" style="writing-mode:${mode}">
    ${Array.from({length:100},(_,i)=>'<option>Option '+(i+1)+'</option>').join('')}
  </select>`]);
const listGeometry = `(() => {
  const box = document.querySelector('select');
  const style = getComputedStyle(box);
  const rect = n => {
    const {x,y,width,height} = n.getBoundingClientRect();
    return [x,y,width,height];
  };
  const result = [rect(box), rect(box.options[0]), rect(box.options[5]),
    style.overflowX, style.overflowY, box.clientWidth, box.clientHeight,
    box.scrollWidth, box.scrollHeight];
  for (const delta of [100,-100]) {
    box.scrollLeft = box.scrollTop = delta;
    result.push(box.scrollLeft, box.scrollTop, Object.is(box.scrollLeft,-0),
      Object.is(box.scrollTop,-0), rect(box.options[0]));
  }
  return result;
})()`;
let matched = 0;
for await (const {label,got,want} of capturePairs(lists,viewport,listGeometry,process.env.RUNTIME)) {
  assert.deepEqual(got,want,label);
  matched++;
}
const attributes = ['', 'multiple', 'size=4', 'size=0', 'size=1', 'size=01', 'size=bad',
  'multiple size=1', 'multiple size=0', 'size=2 style="overflow:visible!important"',
  'multiple style="overflow:visible"', 'style="overflow:visible"'];
const selectors = '<!doctype html>' + attributes.map(a=>`<select ${a}><option>A</option></select>`).join('');
const defaults = 'Array.from(document.querySelectorAll("select"), n => [getComputedStyle(n).overflow,n.offsetHeight])';
for await (const {got,want} of capturePairs([['select defaults',selectors]],viewport,defaults,process.env.RUNTIME)) {
  assert.deepEqual(got,want);
  console.log(`${matched} list box scroll checks and ${want.length} select defaults match Chromium.`);
}

// Resolve the axes after the entire cascade has determined writing-mode.
// Place overflow in a rule and writing-mode in the later inline declaration.
const flows = [];
for (const mode of modes) for (const overflow of [
  'overflow-block:scroll;overflow-inline:hidden',
  'overflow-inline:clip;overflow-block:visible',
  'overflow-inline:scroll;overflow-block:auto',
  'overflow:scroll;overflow-block:hidden',
  'overflow-block:scroll;overflow-x:hidden',
  'overflow-inline:hidden;overflow:auto',
  'overflow-block:var(--overflow);overflow-inline:hidden'
]) {
  flows.push([mode+' '+overflow, `<!doctype html>
    <style>main { --overflow:scroll; ${overflow} }</style>
    <main style="writing-mode:${mode}"></main>`]);
}
const axes = 'Array.from(document.querySelectorAll("main"), n => [getComputedStyle(n).overflowX,getComputedStyle(n).overflowY])';
let aligned = 0;
for await (const {label,got,want} of capturePairs(flows,viewport,axes,process.env.RUNTIME)) {
  assert.deepEqual(got,want,label);
  aligned++;
}
console.log(`${aligned} logical overflow cases match Chromium.`);
