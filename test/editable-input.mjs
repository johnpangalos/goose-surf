import assert from 'node:assert/strict';

// A new IME update replaces the complete provisional string, independent
// of the selected subrange inside it.
export async function richComposition({page,context}) {
  await page.setContent('<div contenteditable><b>abcd</b></div>');
  const session = await context.newCDPSession(page);
  await page.evaluate(() => {
    const host = document.querySelector('div'), text = host.firstChild.firstChild;
    host.focus();
    getSelection().setBaseAndExtent(text,1,text,3);
    window.events = [];
    for (const name of ['compositionstart','compositionupdate','beforeinput','input','compositionend'])
      host.addEventListener(name, e => events.push([e.type, e.data, e.inputType, e.isComposing, e.cancelable,
        e.getTargetRanges?.().map(r => [r.startOffset,r.endOffset])]));
  });
  const rows = [];
  for (const text of ['xy','z','文']) {
    if (text === '文') await session.send('Input.insertText',{text});
    else await session.send('Input.imeSetComposition',{text,selectionStart:0,selectionEnd:1});
    rows.push(await page.evaluate(() => {
      const host = document.querySelector('div'), sel = getSelection();
      return [host.innerHTML,sel.anchorOffset,sel.focusOffset,events.splice(0)];
    }));
  }
  await session.detach();
  console.log('rich composition',JSON.stringify(rows));
  assert.deepEqual(rows.map(row=>row.slice(0,3)),[['<b>axyd</b>',1,2],['<b>azd</b>',1,2],['<b>a文d</b>',2,2]]);
}
