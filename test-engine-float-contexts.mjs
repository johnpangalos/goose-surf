import { compareLayout } from './tools/compare-layout.mjs';

// The three floats leave room on alternating sides. A block can fit
// next to each float individually and still fail to fit across two.
const build = (height, style) => `<!doctype html><style>
  body { margin:0; width:400px }
  div { float:right; background:blue; width:200px; height:100px }
  div:nth-child(2) { float:left; width:250px }
  div:nth-child(3) { width:300px }
  section { display:flow-root; line-height:20px; ${style} }
  span { display:inline-block; vertical-align:top; width:200px; height:20px; background:orange }
  aside { height:${height-20}px }
</style><div></div><div></div><div></div><section><span></span><aside></aside></section>`;
const contained = 'width:fit-content;contain:inline-size';
const cases = [
  ['short contained block',build(20,contained)],
  ['contained block touching the next float',build(100,contained)],
  ['contained block crossing two floats',build(170,contained)],
  ['short fixed width',build(20,'width:100px')],
  ['fixed width fits beside last float',build(170,'width:100px')],
  ['fixed width clears all floats',build(170,'width:101px')]
];
await compareLayout(cases,{width:410,height:490},
  `[...document.querySelectorAll('div,section,span,aside')].map(e=>{
    const r=e.getBoundingClientRect();return [r.x,r.y,r.width,r.height];
  })`);
console.log('Offline float placement: '+cases.length+' fixtures match Chromium for geometry and all viewport RGB pixels');
