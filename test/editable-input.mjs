import assert from 'node:assert/strict';

// Exercise the same replacement in controls and in nested text nodes.
// Inspect StaticRanges during dispatch, then compare the live selection
// independently after each keystroke or composition update.
async function prepare(page, kind) {
  await page.setContent('<!doctype html><main></main>');
  await page.evaluate(kind => {
    const rich = kind === 'rich' || kind === 'shadow';
    const root = document.querySelector('main');
    const scope = kind === 'shadow' ? root.attachShadow({mode:'open'}) : root;
    scope.innerHTML = rich ? '<div contenteditable><b>abcd</b></div>'
      : kind === 'input' ? '<input value=abcd>' : '<textarea>abcd</textarea>';
    const host = scope.firstChild;
    host.focus();
    const text = () => host.firstChild.firstChild;
    if (rich) getSelection().setBaseAndExtent(text(),1,text(),3);
    else host.setSelectionRange(1,3);
    const point = r => r.startContainer === text() && r.endContainer === text() ?
      [r.startOffset,r.endOffset] : ['wrong node'];
    const selection = () => rich ?
      point(getSelection().getComposedRanges({shadowRoots:scope===root?[]:[scope]})[0]) :
      [host.selectionStart,host.selectionEnd];
    const events = [];
    window.capture = () => [rich ? host.innerHTML : host.value,selection(),events.splice(0)];
    for (const name of ['compositionstart','compositionupdate','beforeinput','input','compositionend']) {
      host.addEventListener(name, e => {
        events.push([e.target === host && e.type,e.data,selection(),
          ...('inputType' in e ? [e.inputType,e.isComposing,e.cancelable,e.getTargetRanges().map(point)] : [])]);
        // A normal canceled insertion must stop here. Composition edits are
        // noncancelable and remain owned by the IME until commit or abort.
        if (name === 'beforeinput' && (e.data === '!' || e.isComposing)) e.preventDefault();
      });
    }
  },kind);
}

function controls(page,kind) {
  const rich = kind === 'shadow' || kind === 'rich';
  const check = async (text,selection,events) => {
    const row = await page.evaluate(() => capture());
    console.log('edit step',kind,JSON.stringify(row));
    assert.deepEqual(row,[rich ? '<b>'+text+'</b>' : text,selection,events],kind+' '+text);
  };
  const before = (type,data,selection,range=selection) => ['beforeinput',data,selection,type,
    type === 'insertCompositionText',type !== 'insertCompositionText',rich?[range]:[]];
  const input = (type,data,selection) => ['input',data,selection,type,type==='insertCompositionText',false,[]];
  return {rich,check,before,input};
}

export async function editEvents({page}) {
  for (const kind of ['input','textarea','rich','shadow']) {
    await prepare(page,kind);
    const {check,before,input} = controls(page,kind);
    await page.keyboard.press('Backspace');
    await check('ad',[1,1],[before('deleteContentBackward',null,[1,3]),input('deleteContentBackward',null,[1,1])]);
    await page.keyboard.press('Delete');
    await check('a',[1,1],[before('deleteContentForward',null,[1,1],[1,2]),input('deleteContentForward',null,[1,1])]);
    await page.keyboard.insertText('Q');
    await check('aQ',[2,2],[before('insertText','Q',[1,1]),input('insertText','Q',[2,2])]);
    await page.keyboard.insertText('!');
    await check('aQ',[2,2],[before('insertText','!',[2,2])]);
  }
}

// An update replaces the complete provisional text even when the IME
// selected only the first of two characters. One undo restores the
// original selection, including after cancellation with an empty string.
export async function richComposition({page,context,reference}) {
  const session = await context.newCDPSession(page);
  const compose = text => session.send('Input.imeSetComposition',{text,selectionStart:0,selectionEnd:text?1:0});
  for (const kind of ['input','textarea','rich','shadow']) for (const cancel of [false,true]) {
    await prepare(page,kind);
    const {rich,check,before,input} = controls(page,kind);
    const update = (text,from,to) => [['compositionupdate',text,from],
      before('insertCompositionText',text,from),input('insertCompositionText',text || (rich?'xy':null),to)];
    await compose('xy');
    await check('axyd',[1,2],[['compositionstart','bc',[1,3]],...update('xy',[1,3],[1,2])]);
    if (!cancel) {
      await compose('z');
      await check('azd',[1,2],update('z',[1,3],[1,2]));
    }
    const final = cancel ? 'ad' : 'a文d', text = cancel ? '' : '文', to = cancel ? [1,1] : [2,2];
    if (cancel) await compose('');
    else await session.send('Input.insertText',{text});
    await check(final,to,[...update(text,cancel?[1,3]:[1,2],to),['compositionend',text,to]]);
    // Input Events Level 2 §6.1.3 requires empty ranges for both history
    // types. Pinned Chromium reports the old selection for beforeinput
    // in rich editors only. Capture that divergence separately.
    const history = (type,selection) => ['beforeinput',null,selection,type,false,true,
      reference && rich ? [selection] : []];
    await page.keyboard.press('Control+z');
    await check('abcd',[1,3],[history('historyUndo',to),input('historyUndo',null,[1,3])]);
    await page.keyboard.press('Control+Shift+z');
    await check(final,to,[history('historyRedo',[1,3]),input('historyRedo',null,to)]);
  }
  await session.detach();
}

export async function fillFocus({page}) {
  await page.setContent('<!doctype html><iframe srcdoc="<textarea>child</textarea>"></iframe><div contenteditable>old</div><main></main>');
  await page.evaluate(() => {
    const main = document.querySelector('main');
    main.attachShadow({mode:'open'}).innerHTML = '<section contenteditable><p>tail</p></section>';
  });
  const frame = page.frameLocator('iframe').locator('textarea');
  await frame.focus();
  const focused = () => page.evaluate(() => document.activeElement.localName);
  assert.equal(await focused(),'iframe');
  const editor = page.locator('div[contenteditable]');
  await editor.fill('one\ntwo');
  assert.equal(await editor.innerText(),'one\ntwo');
  assert.equal(await focused(),'div');
  assert.equal(await frame.inputValue(),'child');
  await frame.fill('first\nsecond');
  assert.equal(await focused(),'iframe');
  const nested = page.locator('section');
  await nested.pressSequentially('ab');
  await nested.pressSequentially('cd');
  assert.equal(await focused(),'main');
  assert.equal(await frame.inputValue(),'first\nsecond');
  assert.equal(await editor.innerText(),'one\ntwo');
  const snapshot = () => nested.evaluate(host => {
    const root = host.getRootNode();
    const [r] = getSelection().getComposedRanges({shadowRoots:[root]});
    return [root.activeElement===host,host.innerHTML,r.startContainer===host.firstChild.firstChild,
      r.endContainer===host.firstChild.firstChild,r.startOffset,r.endOffset];
  });
  const edited = [true,'<p>abcdtail</p>',true,true,4,4];
  const rows = [await snapshot()];
  await page.keyboard.press('Control+z');
  rows.push(await snapshot());
  await page.keyboard.press('Control+Shift+z');
  rows.push(await snapshot());
  console.log('focus and history',JSON.stringify(rows));
  assert.deepEqual(rows,[edited,[true,'<p>tail</p>',true,true,0,0],edited]);
}

// A page that takes ownership in beforeinput must not receive a second
// insertion or an input notification from the canceled default action.
export async function handledFill({page}) {
  await page.setContent('<input value="old"><div contenteditable>old</div><main></main>');
  await page.evaluate(() => {
    const shadow = document.querySelector('main').attachShadow({mode:'open'});
    shadow.innerHTML = '<section contenteditable>old</section>';
    for (const host of [document.querySelector('input'),document.querySelector('div'),shadow.firstChild]) {
      host.log = [];
      host.onbeforeinput = e => {
        e.preventDefault();
        host.log.push([e.type,e.inputType,e.data,e.defaultPrevented]);
        if ('value' in host) host.value = '['+e.data+']';
        else host.textContent = '['+e.data+']';
      };
      host.oninput = e => host.log.push(e.type);
    }
  });
  for (const selector of ['input','div','section']) {
    const target = page.locator(selector);
    await target.fill('handled');
    const row = await target.evaluate(host => [host.value ?? host.textContent,host.log]);
    console.log('handled',selector,JSON.stringify(row));
    assert.deepEqual(row,['[handled]',[['beforeinput','insertText','handled',true]]]);
  }
}

// A commit with no text delta still changes the redo caret. Exercise
// element boundaries as well as an explicit replacement in existing text.
export async function compositionHistory({page,context,reference}) {
  const session = await context.newCDPSession(page);
  for (const [html,changed,offset,original] of [
    ['','日本',0,['host',0,'host',0]],
    ['<p>word</p>','<p>w日本d</p>',1,['P',1,'P',3]],
    ['<b>ab</b><i>cd</i>','<b>a日本</b><i>d</i>',1,['B',1,'I',1]],
  ]) {
    await page.setContent('<div contenteditable>'+html+'</div>');
    await page.evaluate(() => {
      const host = document.querySelector('div');
      host.focus();
      if (host.children.length === 2)
        getSelection().setBaseAndExtent(host.firstChild.firstChild,1,host.lastChild.firstChild,1);
    });
    const read = () => page.evaluate(() => {
      const sel = getSelection(), host = document.querySelector('div');
      const point = node => node === host ? 'host' : node.parentNode.nodeName;
      return [host.innerHTML,point(sel.anchorNode),sel.anchorOffset,point(sel.focusNode),sel.focusOffset];
    });
    const replace = original[0] === 'P' ? {replacementStart:1,replacementEnd:3} : {};
    await session.send('Input.imeSetComposition',{text:'日本',selectionStart:0,selectionEnd:1,...replace});
    const rows = [await read()];
    await session.send('Input.insertText',{text:'日本'});
    rows.push(await read());
    await page.keyboard.press('Control+z');
    rows.push(await read());
    await page.keyboard.press('Control+Shift+z');
    rows.push(await read());
    console.log('composition history',JSON.stringify(rows));
    const parent = html ? original[0] : 'DIV', end = offset+2, after = [changed,parent,end,parent,end];
    // When the replacement crossed wrappers Chromium collapses to the
    // first text node on undo. Goose preserves the original selected span.
    const undone = reference && parent === 'B' ? ['B',1,'B',1] : original;
    assert.deepEqual(rows,[[changed,parent,offset,parent,offset+1],after,[html,...undone],after]);
  }
  await session.detach();
}
