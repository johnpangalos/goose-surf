// #50. Compare a flushed edit with separately parsed markup. A sampled
// sibling property ensures that the animation controls really did run.
import assert from 'node:assert/strict';
import { colors } from '../tools/reference-png.mjs';

const size = 160;
const motion = `
  @keyframes move {
    from { margin-left:40px; padding-top:10px; border-left-width:12px }
    to   { margin-left:80px; padding-top:30px; border-left-width:24px }
  }
  div { animation:move 1s linear -.5s paused both; border:2px solid green }`;
const border = '--one:5px solid black; --two:3px dotted red; --width:1px; border-style:dashed;';
const widths = 'border-top-width border-right-width border-bottom-width border-left-width border-left-style';
const inner = style => `<div style="${style}"></div>`;
const edge = value => `<main style="--edge:${value}"><div></div></main>`;
const attr = value => `<div data-edge="${value}"></div>`;
const cases = [
  ['border order','',inner(border+'border-left:var(--one); border-width:var(--width)'),
    () => document.querySelector('div').style.borderLeft='var(--two)',
    inner(border+'border-width:var(--width);border-left:var(--two)'),widths],
  ['width order','',inner(border+'border-width:var(--width); border-left:var(--two)'),
    () => document.querySelector('div').style.borderWidth='var(--onepx,2px)',
    inner(border+'border-left:var(--two);border-width:var(--onepx,2px)'),widths],
  ['invalid after substitution','div{margin:77px} main>div{margin:var(--edge,21px)}',
    edge('3px 4px'),() => document.querySelector('main').style.setProperty('--edge','red'),
    edge('red'),'margin-top margin-left'],
  ['missing fallback','main>div{margin:var(--edge,21px)}',
    edge('3px 4px'),() => document.querySelector('main').style.removeProperty('--edge'),
    '<main><div></div></main>','margin-top margin-left'],
  ['layer fallback','@layer a,b; @layer a{div{margin:17px}} @layer b{div{margin:var(--edge,revert-layer)}}',
    edge('3px 4px'),() => document.querySelector('main').style.removeProperty('--edge'),
    '<main><div></div></main>','margin-top margin-left'],
  ['inherit fallback','main{margin:9px 11px}div{margin:var(--edge,inherit)}',
    edge('3px 4px'),() => document.querySelector('main').style.removeProperty('--edge'),
    '<main><div></div></main>','margin-top margin-left'],
  ['color fallback','main{color:red}div{color:var(--edge,green); background:currentColor}',
    edge('blue'),() => document.querySelector('main').style.removeProperty('--edge'),
    '<main><div></div></main>','color'],
  ['important shorthand',motion+'div{margin:var(--edge)!important}',
    edge('3px 4px'),() => document.querySelector('main').style.setProperty('--edge','7px 8px'),
    edge('7px 8px'),'margin-top margin-left padding-top'],
  ['important typed attribute',motion+'div{border-left-width:attr(data-edge px)!important}',
    attr('3'),() => document.querySelector('div').setAttribute('data-edge','7'),
    attr('7'),'border-left-width padding-top'],
  ['important plain',motion,inner('margin:3px 4px!important'),
    () => document.querySelector('div').style.setProperty('margin','7px 8px','important'),
    inner('margin:7px 8px!important'),'margin-top margin-left padding-top'],
  ['remove important',motion,inner('--edge:3px 4px;margin:var(--edge)!important'),
    () => document.querySelector('div').style.removeProperty('margin'),
    inner('--edge:3px 4px'),'margin-top margin-left padding-top'],
  ['invalid important',motion+'div{margin:var(--edge)!important}',
    edge('3px 4px'),() => document.querySelector('main').style.setProperty('--edge','red'),
    edge('red'),'margin-top margin-left padding-top'],
  ['indirect attr','main{--edge:attr(data-edge px,3px)}div{margin:var(--edge)}',
    '<main data-edge="21"><div></div></main>',
    () => document.querySelector('main').removeAttribute('data-edge'),
    '<main><div></div></main>','margin-top margin-left'],
  ['generated attr','div::before{content:attr(data-edge); padding-left:attr(data-edge px,2px)}',
    attr('3'),() => document.querySelector('div').setAttribute('data-edge','18'),
    attr('18'),'content padding-left','::before'],
  ['transition',`@property --step { syntax:"<length>"; inherits:false; initial-value:0px }
    div{--step:attr(data-edge px); margin:var(--step); transition:--step 1000s linear}`,
    attr('6'),() => {
      const el = document.querySelector('div');
      el.setAttribute('data-edge','42');
      const animation = el.getAnimations().find(a => a.transitionProperty === '--step');
      if (!animation) return [];
      animation.pause();
      const style = getComputedStyle(el);
      const samples = [];
      for (const time of [250000,500000,750000]) {
        animation.currentTime = time;
        samples.push([style.getPropertyValue('--step'),style.marginLeft]);
      }
      animation.finish();
      return samples;
    },
    attr('42'),'--step margin-left'],
  ['svg stroke','',
    '<svg style="--edge:7px"><rect width="30" height="30" stroke="green" stroke-width="var(--edge,2px)"/></svg>',
    () => document.querySelector('svg').style.removeProperty('--edge'),
    '<svg><rect width="30" height="30" stroke="green" stroke-width="var(--edge,2px)"/></svg>',
    'stroke-width'],
];

// Initial and final computed longhands. Match both states independently
// so a fresh page with the same incorrect cascade cannot hide an error.
const expected = {
  'border order': [['1px','1px','1px','1px','solid'],['1px','1px','1px','3px','dotted']],
  'width order': [['1px','1px','1px','3px','dotted'],['2px','2px','2px','2px','dotted']],
  'invalid after substitution': [['3px','4px'],['0px','0px']],
  'missing fallback': [['3px','4px'],['21px','21px']],
  'layer fallback': [['3px','4px'],['17px','17px']],
  'inherit fallback': [['3px','4px'],['9px','11px']],
  'color fallback': [['rgb(0, 0, 255)'],['rgb(0, 128, 0)']],
  'important shorthand': [['3px','4px','20px'],['7px','8px','20px']],
  'important typed attribute': [['3px','20px'],['7px','20px']],
  'important plain': [['3px','4px','20px'],['7px','8px','20px']],
  'remove important': [['3px','4px','20px'],['0px','60px','20px']],
  'invalid important': [['3px','4px','20px'],['0px','0px','20px']],
  'indirect attr': [['21px','21px'],['3px','3px']],
  'generated attr': [['"3"','3px'],['"18"','18px']],
  'transition': [['6px','6px'],['42px','42px']],
  'svg stroke': [['7px'],['2px']],
};

export async function variableRestyles({page}) {
  await page.setViewportSize({width:size,height:size});
  const failures = [];
  for (const [label,css,initial,edit,final,properties,pseudo] of cases) {
    const markup = body => `<!doctype html><style>
      body { margin:8px } div { width:48px; height:32px; background:orange }
      ${css}</style>${body}`;
    const read = () => page.evaluate(([properties,pseudo]) => {
      const el = document.querySelector('div,rect');
      const style = getComputedStyle(el,pseudo);
      return properties.split(' ').map(p => style.getPropertyValue(p));
    },[properties,pseudo]);
    const image = async () => colors(await page.screenshot(),size,size);
    await page.setContent(markup(initial));
    const before = await read();
    const start = await image();
    const result = await page.evaluate(edit);
    const after = await read();
    const changed = await image();
    await page.setContent(markup(final));
    const fresh = await read();
    const target = await image();
    const samples = label === 'transition' ? result : undefined;
    console.log(label, JSON.stringify({before,after,fresh,samples,changed:!start.equals(changed),match:target.equals(changed)}));
    try {
      if (label === 'transition') {
        assert.deepEqual(samples,[['15px','15px'],['24px','24px'],['33px','33px']]);
      }
      assert.deepEqual([before,after],expected[label]);
      assert.deepEqual(after,fresh);
      assert(!start.equals(changed));
      assert(target.equals(changed));
    } catch (error) {
      failures.push({label, message:error.message});
    }
  }
  assert.deepEqual(failures,[]);
}
