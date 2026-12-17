import { compareLayout } from './tools/compare-layout.mjs';

// The colored options expose the caption's effect on both row positions
// and painting. Keep the rounded outer border in listbox-comparison.mjs.
const cases = [];
for (const font of [12, 13.3333, 14, 16, 19, 24]) {
  const styles = ['', 'line-height:32px', 'line-height:8px', 'padding:5px',
    'border:1px solid', 'display:contents', 'height:60px', 'font-size:20px', 'font-size:10px'];
  for (const style of font === 16 ? styles : ['']) {
    for (const label of [' label="Group"', ' label=""', '']) {
      cases.push([font + 'px ' + style + label, `<!doctype html>
        <style>
          body { margin:0 }
          select { width:120px; border-radius:0; color:transparent; font:${font}px/1 Arial }
          optgroup { ${style} }
          option { background:#12639a }
          select > option { background:#cf7210 }
        </style>
        <select multiple>
          <optgroup${label}><option>A</option></optgroup>
          <option>B</option>
        </select>`]);
    }
  }
}
await compareLayout(cases, {width:140, height:160}, `Array.from(
  document.querySelectorAll('select,optgroup,option'), el => {
    const r = el.getBoundingClientRect();
    return [r.x, r.y, r.width, r.height, el.clientWidth, el.clientHeight];
  })`);
console.log(cases.length + ' option group comparisons matched Chromium geometry and RGB pixels');
