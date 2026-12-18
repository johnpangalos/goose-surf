import assert from 'node:assert/strict';
import { capturePairs } from '../tools/compare-layout.mjs';

// Compare the same two fieldsets in each layout. A normal legend cuts
// the border, while a floated legend participates in the content layout.
const cases = [];
for (const display of ['block','inline','table','table-row','table-cell','inline-table',
                       'flex','grid','inline-flex','inline-grid']) {
  for (const dir of ['ltr','rtl']) for (const align of ['','left','right','center']) {
    cases.push([[display,dir,align || 'default'].join('/'),`<!doctype html><style>
      body { margin:0 }
      fieldset { display:${display}; direction:${dir}; padding:8px; margin:0; border:4px solid; width:200px }
      legend { padding:0; background:teal; width:30px; height:20px }
      div { background:red; width:20px; height:20px }
    </style>
    <fieldset><legend align="${align}"></legend><div></div></fieldset><fieldset><legend style="float:left"></legend><div></div></fieldset>`]);
  }
}
// A transparent caption exposes an uncut border. Exercise captions
// narrower than, equal to and wider than the block-start border.
for (const mode of ['vertical-lr','vertical-rl','sideways-lr','sideways-rl']) {
  for (const dir of ['ltr','rtl']) for (const align of ['','left','right','center']) {
    cases.push([[mode,dir,align || 'default'].join('/'),`<!doctype html><style>
      body { margin:0 }
      section { writing-mode:${mode}; direction:${dir}; display:inline-block }
      fieldset { margin:0; border:12px solid; padding:4px; height:140px; width:60px }
      legend { padding:0; height:50px }
      div { background:red; width:20px; height:20px }
    </style>
    <section>${[6,12,24].map(w=>`<fieldset><legend align="${align}" style="width:${w}px"></legend><div></div></fieldset>`).join('')}</section>`]);
  }
}
const rects = `Array.from(document.querySelectorAll('fieldset,legend,div'), e => {
  const b = e.getBoundingClientRect();
  return [b.x,b.y,b.width,b.height];
})`;
let geometry = 0, pixels = 0;
const failures = [];
for await (const {label,got,want,actual,expected} of capturePairs(cases,{width:500,height:300},rects,process.env.RUNTIME,{wptClient:true})) {
  if (JSON.stringify(got) === JSON.stringify(want)) geometry++;
  else failures.push({label,got,want});
  if (actual.equals(expected)) pixels++;
  else failures.push({label,pixels:'different'});
}
console.log(`Fieldsets and legends matched Chromium in ${geometry}/${cases.length} layouts and ${pixels}/${cases.length} screenshots`);
assert.equal(failures.length,0,JSON.stringify(failures.slice(0,5)));
