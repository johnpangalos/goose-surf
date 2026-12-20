// #48. Keep the sign observable until the *outermost* calculation.
// 1 / sign(-0) is -infinity, giving 32px. Positive zero gives 48px.
import assert from 'node:assert/strict';
import { isDeepStrictEqual as equal } from 'node:util';
const signed = expr => `calc(40px + 8px * clamp(-1, 1 / sign(${expr}), 1))`;
const checks = [
  ['inch','1in',96,96],
  ['centimetres','2.54cm',96,96],
  ['ratio','calc((1in / 24px) * 1em)',48,80],
  ['relative','calc(25% + 2em + 1rem)',80,136],
  ['deferred','max(1em, calc(50% - 45px))',35,115],
  ['line height','calc(1lh + 1rlh)',42,54],
  ['logarithm','calc(log(32, 2) * 1em)',60,100],
  ['progress','calc(progress(2em, 0px, 80px) * 100px)',30,50],
  ['progress percentage','calc(progress(50%, 0%, 100%) * 1em)',6,10],
  ['progress zero basis','calc(progress(50%, 0%, 100%) * 1em)',6,10,'width','empty'],
  ['progress mixed','calc(progress(50%, 0px, 200px) * 100px)',40,80],
  ['infinity','min(72px, infinity * 1em)',72,72],
  ['negative infinity','max(8px, -infinity * 1em)',8,8],
  ['NaN','calc(NaN * 1px)',0,0],
  ['log domain','calc(12px + log(-1) * 1em)',0,0],
  ['zero','calc(sign(0px) * 1px)',0,0],
  ['direct negative',signed('-0em'),32,32],
  ['direct positive',signed('0em'),48,48],
  ['minimum',signed('min(-0em, 0px)'),32,32],
  ['maximum',signed('max(0em, -0px)'),48,48],
  ['abs',signed('abs(-0em)'),48,48],
  ['remainder',signed('rem(-2em, 4px)'),32,32],
  ['remainder positive',signed('rem(2em, -4px)'),48,48],
  ['modulo',signed('mod(2em, -4px)'),32,32],
  ['modulo positive',signed('mod(-2em, 4px)'),48,48],
  ['round',signed('round(-1em, 40px)'),32,32],
  ['round up',signed('round(up, -1em, 40px)'),32,32],
  ['round toward zero',signed('round(to-zero, -1em, 40px)'),32,32],
  ['negative ratio',signed('(-0em / 1px)'),32,32],
  ['rem infinity','rem(1em, infinity * 1px)',12,20],
  ['mod infinity','mod(1em, infinity * 1px)',12,20],
  ['mod opposite','mod(-1em, infinity * 1px)',0,0],
  ['rem invalid','calc(12px + rem(1em, NaN * 1px))',0,0],
  ['mod invalid','calc(12px + mod(1em, NaN * 1px))',0,0],
  ['rem fractional','calc(20px + rem(-1em, 7px))',15,14],
  ['mod fractional','calc(20px + mod(-1em, 7px))',22,21],
  ['round infinity','min(72px, round(infinity * 1px, 1em))',72,72],
  ['round NaN','calc(12px + round(NaN * 1px, 1em))',0,0],
  ['zero with infinite divisor','calc(12px + mod(-0em, infinity * 1px))',0,0],
  ['basis change','calc(40px + 8px * sign(25% - 3em - 8px))',32,48],
  ['calc-size','calc-size(max-content, size / 2)',60,90,'max-width'],
  ['interpolation','10%',72,136,'width','animate'],
];

// These serializations are shared. Both signs of zero print identically
// even though the result of dividing by the original value differs.
const printedZero = 'calc(40px + (8px * clamp(-1, 1 / sign(0em), 1)))';
const specified = {
  'direct negative':printedZero,
  'direct positive':printedZero,
  relative:'calc(25% + 2em + 1rem)',
  logarithm:'calc(5em)',
  'progress percentage':'calc(0.5em)',
  'progress zero basis':'calc(0.5em)',
  'round infinity':'min(72px, round(infinity * 1px, 1em))',
  interpolation:'10%',
};

// Percentages and intrinsic sizes still need layout at the computed stage.
// CSSOM returns their used width separately through getComputedStyle().
const pending = {
  'relative':['calc(25% + 40px)','calc(25% + 56px)'],
  'deferred':['max(12px, 50% - 45px)','max(20px, 50% - 45px)'],
  'progress mixed':Array(2).fill('calc(100px * progress(50%, 0px, 200px))'),
  'basis change':['calc(40px + (8px * sign(25% - 44px)))','calc(40px + (8px * sign(25% - 68px)))'],
  'calc-size':['calc-size(max-content, 0.5 * size)','calc-size(max-content, 0.5 * size)'],
  'interpolation':['calc(30% + 24px)','calc(30% + 40px)'],
};
const item = ([,value,,,prop='width',cls='']) => {
  const child = prop === 'max-width' ? '<i></i>' : '';
  const box = `<div class="${cls}" style="${prop}:${value}" data-property="${prop}">${child}</div>`;
  return cls === 'empty' ? `<section>${box}</section>` : box;
};

export async function numericStages({page,reference}) {
  const markup = wide => `<!doctype html><style>
    html {font-size:16px; line-height:24px}
    body {margin:0}
    main {width:160px; font:12px/1.5 sans-serif}
    main.wide {width:320px; font-size:20px}
    div {height:2px; background:green}
    i {display:block; width:120px; height:1px}
    main.wide i {width:180px}
    section {width:0}
    @keyframes resize {from {width:calc(10% + 1em)} to {width:calc(50% + 3em)}}
    .animate {animation:resize 1s linear -.5s both paused}
  </style><main class="${wide?'wide':''}">${checks.map(item).join('')}</main>`;
  const read = wide => page.evaluate(wide => {
    if (wide) document.querySelector('main').className = 'wide';
    return Array.from(document.querySelectorAll('div'),el=>{
      const prop=el.getAttribute('data-property');
      return [el.style.getPropertyValue(prop),el.computedStyleMap().get(prop)?.toString(),
        getComputedStyle(el).width,el.getBoundingClientRect().width];
    });
  },wide);
  await page.setContent(markup(false));
  const before=await read(false);
  const live=await read(true);
  await page.setContent(markup(true));
  const fresh=await read(false);
  const failures = [];
  for (const [i,[label,expr,a,b]] of checks.entries()) {
    // Chromium 159 rejects the same mixed type as progress-computed.html.
    // Check its auto fallback separately. Goose must resolve both widths.
    if (reference && label === 'progress mixed' && !before[i][0]) {
      assert.deepEqual(before[i],['','auto','160px',160]);
      assert.deepEqual(live[i],['','auto','320px',320]);
      assert.deepEqual(live[i],fresh[i]);
      console.log(label,'unsupported by the reference shell');
      continue;
    }
    const computed = pending[label] ?? [a+'px',b+'px'];
    const expected = [[computed[0],a+'px',a],[computed[1],b+'px',b]];
    const actual = [before[i].slice(1),live[i].slice(1)];
    const ok = !!before[i][0] && before[i][0] === live[i][0] &&
      (!(label in specified) || before[i][0] === specified[label]) &&
      equal(actual,expected) && equal(live[i],fresh[i]);
    console.log(label,JSON.stringify({ok,before:before[i],live:live[i],fresh:fresh[i]}));
    if (!ok) failures.push({label,expr,expected,actual,specified:specified[label],serialized:before[i][0]});
  }
  assert.deepEqual(failures,[]);
}
