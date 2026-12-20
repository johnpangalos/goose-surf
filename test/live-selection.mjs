import assert from 'node:assert/strict';
import { colors } from '../tools/reference-png.mjs';

// Keep the two upstream reftests untouched. Give their line starts an
// independent ink probe so that two missing carets cannot compare equal.
export async function caretLines({page}) {
  const width = 180, height = 110;
  await page.setViewportSize({width,height});
  const results = [];
  for (const content of ['ABC\n<br>', 'ABC\n\n', 'ABC<br><br>', 'ABC\nD']) {
    await page.setContent('<!doctype html><style>pre{margin:0;font:15px/18px monospace;outline:none;caret-animation:manual;caret-color:red}</style>' +
      '<pre contenteditable>'+content+'</pre>');
    const row = await page.evaluate(() => {
      const pre = document.querySelector('pre'), text = pre.firstChild, selection = getSelection();
      const element = text.length === 3, node = element ? pre : text, offset = element ? 3 : 4;
      pre.focus();
      selection.collapse(node,offset);
      const range = selection.getRangeAt(0), first = document.createRange();
      first.setStart(text,0);
      first.setEnd(text,3);
      const box = r => [r.left,r.top,r.width,r.height];
      return {active:pre===document.activeElement, scale:devicePixelRatio, anchor:selection.anchorNode === node, focus:selection.focusNode === node,
        offset:selection.anchorOffset, collapsed:range.collapsed, exact:range.startContainer === node && range.startOffset === offset,
        pre:box(pre.getBoundingClientRect()), first:box(first.getBoundingClientRect()), range:[...range.getClientRects()].map(box)};
    });
    const rgb = colors(await page.screenshot({caret:'initial'}),width,height);
    const ink = [];
    for (let i=0; i<width*height; i++) if (rgb.readUIntBE(i*3,3) === 0xff0000) ink.push(i);
    console.log('caret lines', JSON.stringify({content,...row,ink:[ink[0]%width,Math.floor(ink[0]/width),ink.length]}));
    results.push({row,ink});
  }
  // Compare discrete pixels without a tolerance. The fourth sample has
  // actual text on the second line so it also has a measurable text rect.
  for (const [i,{row,ink}] of results.entries()) {
    assert.deepEqual([row.scale,row.active,row.anchor,row.focus,row.collapsed,row.exact,row.offset],
      [1,true,true,true,true,true,i===2 ? 3 : 4]);
    assert.deepEqual(row.pre,[8,8,164,36]);
    assert.deepEqual([row.first[0],row.first[1],row.first[3]],[8,8,18]);
    if (i===3) assert.deepEqual(row.range,[[8,26,0,18]]);
    assert.deepEqual(ink,Array.from({length:18},(_,j)=>(26+j)*width+8));
  }
}
