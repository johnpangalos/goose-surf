import assert from 'node:assert/strict';
import { capturePairs } from './tools/compare-layout.mjs';

// Values that an animation adds to the one below it: the property, its own
// value, the two keyframes, how far between them, and how they add up.
const sums = [
  ['object-position', 'top 20% left 40%', 'left 60% top 80%', 'right 80% bottom 40%', .25, 'add'],
  ['object-position', '40% 20%', '60% 80%', '20% 60%', .25, 'add'],
  ['backdrop-filter', 'grayscale(.25)', 'grayscale(.5)', 'grayscale(1.5)', -.5, 'accumulate'],
  ['filter', 'grayscale(.25)', 'grayscale(.5)', 'grayscale(1.5)', -.5, 'accumulate'],
  ['padding-left', '10%', '100px', '20%', -.3, 'add'],
  ['width', '10%', '100px', '20%', -.3, 'add'],
  ['max-height', '10%', '100px', '20%', -.3, 'add'],
  ['margin-left', '10%', '100px', '20%', .5, 'add'],
  ['color', 'rgb(50,50,50)', 'rgb(200,200,200)', 'rgb(220,10,10)', .5, 'add'],
  ['color', 'rgba(50,50,50,.7)', 'rgba(200,200,200,.7)', 'rgba(20,10,10,.7)', .75, 'add'],
  ['color', 'rgba(50,50,50,.5)', 'rgba(200,200,200,.4)', 'rgba(220,10,10,.3)', .5, 'add'],
  ['font-weight', '200', '600', '500', -.3, 'add'],
  ['font-stretch', '60%', '100%', '150%', .5, 'add'],
  ['background-position', '20% 40%', '60% 80%, 10px 20px', '10% 40px', .3, 'add'],
  ['background-position', '20% 40%, 5px 6px', '60% 80%', '10% 40px', .3, 'add'],
  ['object-position', '20% 40%', '60% 80%', '10% 40px', .3, 'add'],
  ['background-size', '20% 40%', '60% 80%', '10% 40px', .3, 'add'],
  ['background-size', 'auto', '60% 80%', '10% 40px', .3, 'add'],
  ['border-top-left-radius', '10% 40px', '60px 20px', '10% 5px', .3, 'add'],
  ['border-top-left-radius', '40px 40px', '60px 60px', '160px 160px', -.25, 'add'],
  ['text-indent', '20px', '5px hanging', '9px hanging', .5, 'add'],
  ['text-indent', '20px hanging', '5px hanging', '9px hanging', .5, 'add'],
  ['grid-template-columns', '1fr 10px', '2fr 20px', '2fr minmax(10px,1fr)', .5, 'add'],
  ['font-size-adjust', '0.5', '1', '2', .5, 'add'],
  ['font-size-adjust', '0.5', 'ex-height 1', 'cap-height 2', .2, 'add'],
  ['font-variation-settings', "'abcd' 5", "'abcd' 6", "'abcd' 9", .5, 'add'],
  ['backdrop-filter', 'brightness(.25)', 'brightness(.5)', 'brightness(1.5)', .25, 'accumulate'],
  ['filter', 'drop-shadow(10px 5px 0 red)', 'drop-shadow(0 10px 10px lime)', 'drop-shadow(50px 30px 10px blue)', -.5, 'accumulate'],
  ['filter', 'drop-shadow(10px 5px 0 rgba(255,0,0,.3)) blur(2px)', 'drop-shadow(0 10px 10px rgba(0,255,0,.4))', 'drop-shadow(50px 30px 10px blue) blur(3px)', .5, 'accumulate'],
  ['border-spacing', '2px 3px', '4px 5px', '10px 12px', .5, 'add'],
  ['height', 'auto', '50px', '70px', .5, 'add'],
  ['opacity', '.4', '.5', '.9', .5, 'add'],
  ['line-height', '1', '2', '3', .5, 'add'],
  ['line-height', '10px', '2', '30px', .5, 'add'],
  ['mask-position', '20% 10px', '5px 5px', '10% 10%', .5, 'add'],
  ['caret-color', 'auto', 'red', 'blue', .5, 'add'],
  ['border-left-color', 'rgb(200,0,0)', 'rgb(100,0,0)', 'rgb(200,255,0)', .5, 'accumulate'],
  ['margin-left', 'auto', '50px', '70px', .5, 'add'],
  ['z-index', '3', '4', '9', .5, 'add'],
  ['flex-basis', '50px', '100px', '20%', .4, 'add'],
  ['top', '10%', '5px', '7px', .5, 'add'],
  ['letter-spacing', '2px', '3px', '9px', .5, 'add'],
  ['transform-origin', '10% 10px', '5px 6px', '20% 20%', .5, 'add'],
  ['gap', '10%', '5px', '10px', .5, 'add'],
  ['shape-margin', '5px', '6px', '9px', .5, 'add'],
  ['font-size', '20px', '5px', '10px', .5, 'add'],
  ['tab-size', '4', '3', '8', .5, 'add'],
  ['outline-offset', '4px', '3px', '8px', .5, 'add'],
  ['fill', 'rgb(200,0,0)', 'rgb(100,0,0)', 'rgb(200,255,0)', .5, 'accumulate'],
  ['text-decoration-color', 'rgb(200,0,0)', 'rgb(100,0,0)', 'rgb(200,255,0)', .5, 'accumulate'],
  ['scale', '2', '3', '4', .5, 'accumulate'],
  ['border-image-slice', '10%', '5%', '20%', .5, 'add'],
  ['vertical-align', '3px', '4px', '6px', .5, 'add'],
  ['color', 'rgba(50,50,50,.7)', 'rgba(200,200,200,.8)', 'rgba(20,10,10,.8)', .75, 'add'],
  ['color', 'rgba(50,50,50,.8)', 'rgba(200,200,200,1)', 'rgba(20,10,10,1)', .75, 'add'],
  ['color', 'rgba(50,50,50,.7)', 'rgba(200,200,200,.6)', 'rgba(20,10,10,.8)', .75, 'add'],
];
const page = '<!doctype html><style>body{margin:0;font:0/0 a}#in{position:relative;width:784px;height:300px}</style><div id=in></div>';
const sample = `${JSON.stringify(sums)}.map(([name, own, from, to, at, composite]) => {
  const box = document.getElementById('in').appendChild(document.createElement('div'));
  const key = name.replace(/-(.)/g, (_, letter) => letter.toUpperCase());
  box.style.fontSize = '16px';
  box.style[key] = own;
  // Beyond either end, an easing that overshoots.
  const bend = at < 0 ? -1 : 2;
  const animation = box.animate([{[key]:from, composite}, {[key]:to, composite}],
    {duration:1000, fill:'both', easing:at < 0 || at > 1 ? \`cubic-bezier(0, \${bend}, 1, \${bend})\` : 'linear'});
  animation.pause();
  const values = [at < 0 ? 200 : at > 1 ? 800 : at * 1000, 0, 1000].map(time => {
    animation.currentTime = time;
    return getComputedStyle(box)[key];
  });
  box.remove();
  return values;
})`;
for await (const {got, want} of capturePairs([['sums', page]], {width:800, height:300}, sample)) {
  sums.forEach((sum, i) => assert.deepEqual(got[i], want[i], `${sum.join(' | ')}: Goose ${got[i].join(', ')}, Chromium ${want[i].join(', ')}`));
}
console.log(`${sums.length} animated sums match Chromium`);
