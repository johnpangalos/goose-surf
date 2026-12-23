import assert from 'node:assert/strict';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// The places and sizes of what MathML formulas hold.
const cases = [];
const math = (name, body, attributes = '', style = '') => cases.push([name, `<!doctype html><style>
  body { margin: 20px }
  math { font: 40px serif }
  mspace { background: green }
  ${style}</style><p>x <math ${attributes}>${body}</math> y</p>`]);
const box = (width, height = 0, depth = 0) => `<mspace width="${width}px" height="${height}px" depth="${depth}px"/>`;
const a = box(50, 30, 10), b = box(30, 12, 18), c = box(20, 25, 5);

for (const display of ['', 'display="block"']) {
  for (const dir of ['ltr', 'rtl']) {
    const say = (name, body) => math(`${name} ${display} ${dir}`, body, `${display} dir="${dir}"`);
    say('row', `${a}<mn>12</mn>${b}`);
    say('fraction', `<mfrac>${a}${b}</mfrac>`);
    say('fraction of numbers', '<mfrac><mn>1</mn><mn>234</mn></mfrac>');
    say('fraction without a bar', `<mfrac linethickness="0">${b}${a}</mfrac>`);
    say('root', `<msqrt>${a}${b}</msqrt>`);
    say('root with an index', `<mroot>${a}${box(20, 5)}</mroot>`);
    say('scripts', `<msub>${a}${b}</msub><msup>${b}${c}</msup><msubsup>${a}${b}${c}</msubsup>`);
    say('scripts of numbers', '<msubsup><mn>1</mn><mn>2</mn><mn>3</mn></msubsup>');
    say('scripts on both sides', `<mmultiscripts>${a}${b}${c}<mprescripts/>${c}${b}</mmultiscripts>`);
    say('limits', `<munder>${a}${b}</munder><mover>${b}${a}</mover><munderover>${c}${a}${b}</munderover>`);
    say('padded', `<mpadded width="90px" height="50px" depth="20px" lspace="10px" voffset="5px">${a}</mpadded>`);
    say('table', `<mtable><mtr><mtd>${a}</mtd><mtd>${b}</mtd></mtr><mtr><mtd columnspan="2">${c}</mtd></mtr></mtable>`);
  }
}
for (const thickness of ['1px', '10px', '300%', 'thick', '-3px']) math(`bar ${thickness}`, `<mfrac linethickness="${thickness}">${a}${b}</mfrac>`);
for (const level of ['0', '1', '+1', '-1']) math(`script level ${level}`, `<msup><mn>1</mn><mstyle scriptlevel="${level}"><mn>2</mn></mstyle></msup>`);
math('nested scripts', '<msup><mn>1</mn><msup><mn>2</mn><msup><mn>3</mn><mn>4</mn></msup></msup></msup>');
math('nested fractions', '<mfrac><mn>1</mn><mfrac><mn>2</mn><mn>3</mn></mfrac></mfrac>', 'display="block"');
math('operator spacing', '<mn>1</mn><mo>+</mo><mn>2</mn><mo>=</mo><mo>-</mo><mn>3</mn><mo lspace="1em" rspace="0">,</mo><mn>4</mn>');
math('fences', `<mo>(</mo>${a}<mo>)</mo>`);
math('lone operator', '<mo>(</mo>');
math('box properties', `<mrow class="b">${a}</mrow><mfrac class="b">${b}${c}</mfrac><mn class="b">1</mn>`, '',
  '.b { padding: 3px 5px 7px 9px; border: 2px solid blue; margin: 4px 6px }');
math('sized', `<mrow style="width: 120px; height: 60px">${a}</mrow><mfrac style="width: 100px">${b}${c}</mfrac>`);
math('deep nesting', `${'<mrow>'.repeat(400)}<mo>(</mo>${'</mrow>'.repeat(400)}${'<munder>'.repeat(80)}<mo>→</mo>${`${a}</munder>`.repeat(80)}`);
math('hidden and out of flow', `<mfrac><mn style="display: none">9</mn>${a}<mn style="position: absolute">8</mn>${b}</mfrac>`);
math('invalid markup', `<mfrac>${a}</mfrac><msup>${a}${b}${c}</msup><unknown>${a}${b}</unknown>`);
math('ignored properties', `<mrow style="float: right; writing-mode: vertical-rl">${a}${b}</mrow>`);
math('attributes', `<mtext mathsize="60px" mathcolor="red" mathbackground="yellow">12</mtext><mtext mathsize="big">3</mtext>`);
math('semantics', `<semantics>${a}<annotation>text</annotation></semantics>`);

const boxes = `[...document.querySelectorAll('math, math *')].map(e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return [r.x, r.y, r.width, r.height, s.display, s.fontSize]; })`;
const close = (x, y) => Array.isArray(y) ? x.length === y.length && y.every((v, i) => close(x[i], v)) : typeof y === 'number' ? Math.abs(x - y) <= 1 / 4 : x === y;
const different = [];
let count = 0;
for await (const { label, got, want, actual, expected } of
  capturePairs(cases, { width: 800, height: 400 }, boxes, process.env.RUNTIME, { experimental: true })) {
  count++;
  if (!close(got, want)) different.push({ label, got: got.join('\n'), want: want.join('\n') });
  else if (!actual.equals(expected)) {
    // Edges that end between two pixels blend their colours differently.
    const pixels = pixelDiff(actual, expected, 800);
    if (pixels.diff > 60 && pixels.maxDelta > 100) different.push({ label, ...pixels });
  }
}
console.log(`${count - different.length}/${cases.length} formulas match Chromium`);
assert.equal(count, cases.length);
assert.deepEqual(different, []);
