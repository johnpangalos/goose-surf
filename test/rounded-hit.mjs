import assert from 'node:assert/strict';
import { capturePairs } from '../tools/compare-layout.mjs';

// Collect the coordinates outside the rounded shape, so that two curves
// with equal area but different edge pixels still fail the comparison.
const cases = ['50%', '140px', '20px', '2px', '5px'].map(radius => [radius,
  `<!doctype html><style>
     body { margin:0 }
     div { width:160px; height:120px; border-radius:${radius}; background:green }
   </style><div></div>`]);
const outside = `(() => {
  const box = document.querySelector('div');
  const points = [];
  for (let y = 0; y < 120; y++) {
    for (let x = 0; x < 160; x++) {
      if (document.elementFromPoint(x,y) !== box) points.push(y * 160 + x);
    }
  }
  return points;
})()`;
let differences = 0;
for await (const {label,got,want} of capturePairs(cases,{width:200,height:150},outside,process.env.RUNTIME,{wptClient:true})) {
  const actual = new Set(got), expected = new Set(want);
  const mismatch = [...actual].filter(p => !expected.has(p)).length +
                   [...expected].filter(p => !actual.has(p)).length;
  differences += mismatch;
  console.log(`Radius ${label} differed at ${mismatch} of 19,200 points`);
}
assert.equal(differences,0);
