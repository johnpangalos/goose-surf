import assert from 'node:assert/strict';

// A path lists childNodes indices from the host, including text nodes. Two
// identical strings in different list items must have different endpoints.
async function editor(page) {
  await page.setContent('<!doctype html><div id="editor" contenteditable></div>');
  await page.evaluate(() => {
    const host = document.getElementById('editor'), sel = getSelection();
    const endpoint = (node,offset) => {
      const path = [];
      while (node !== host) {
        path.unshift(Array.from(node.parentNode.childNodes).indexOf(node));
        node = node.parentNode;
      }
      return path.join('.') + ':' + offset;
    };
    window.snapshot = () => [host.innerHTML,endpoint(sel.anchorNode,sel.anchorOffset),
      endpoint(sel.focusNode,sel.focusOffset)];
  });
}

export async function editingTreeSteps({page}) {
  await editor(page);
  const rows = await page.evaluate(() => {
    const host = document.getElementById('editor'), sel = getSelection();
    const rows = [];
    const start = (html,selector,offset) => {
      host.innerHTML = html;
      host.focus();
      sel.collapse(selector ? host.querySelector(selector).firstChild : host,offset);
    };
    const edit = (op,value='') => rows.push([op,document.execCommand(op,false,value),...snapshot()]);
    start('','',0);
    edit('insertText','abc'); edit('insertLineBreak'); edit('insertText','xyz'); edit('delete');
    start('<p>ab</p>','p',1);
    edit('insertParagraph'); edit('delete'); edit('insertText','X');
    start('<p data-k="a">ab</p><p data-k="b">cd</p>','p',2);
    edit('forwardDelete'); edit('insertText','X');
    start('<table><tbody><tr><td><ul><li>ab</li></ul></td></tr></tbody></table>','li',1);
    edit('insertParagraph'); edit('delete');
    for (const previous of ['','<li>a</li>']) {
      start('<table><tbody><tr><td><ol>'+previous+'<li></li></ol></td><td>b</td></tr></tbody></table>','',0);
      sel.collapse(host.querySelector('ol').lastChild,0);
      edit('delete'); edit('insertText','X');
    }
    start('<p>x</p>','p',1);
    edit('delete'); edit('insertText','Y');
    host.contentEditable = 'plaintext-only';
    host.style.whiteSpace = 'pre-wrap';
    start('ab','',0);
    sel.collapse(host.firstChild,1);
    edit('insertLineBreak'); edit('insertText','X');
    return rows;
  });
  console.log('edit tree steps',JSON.stringify(rows));
  const cell = html => '<table><tbody><tr><td><ul>'+html+'</ul></td></tr></tbody></table>';
  const pair = html => '<table><tbody><tr><td>'+html+'</td><td>b</td></tr></tbody></table>';
  assert.deepEqual(rows,[
    ['insertText','abc','0:3'],
    ['insertLineBreak','abc<br><br>',':2'],
    ['insertText','abc<br>xyz','2:3'],
    ['delete','abc<br>xy','2:2'],
    ['insertParagraph','<p>a</p><p>b</p>','1.0:0'],
    ['delete','<p>ab</p>','0.0:1'],
    ['insertText','<p>aXb</p>','0.0:2'],
    ['forwardDelete','<p data-k="a">abcd</p>','0.0:2'],
    ['insertText','<p data-k="a">abXcd</p>','0.0:3'],
    ['insertParagraph',cell('<li>a</li><li>b</li>'),'0.0.0.0.0.1.0:0'],
    ['delete',cell('<li>ab</li>'),'0.0.0.0.0.0.0:1'],
    ['delete',pair('<div><br></div>'),'0.0.0.0.0:0'],
    ['insertText',pair('<div>X</div>'),'0.0.0.0.0.0:1'],
    ['delete',pair('<ol><li>a</li></ol>'),'0.0.0.0.0.0.0:1'],
    ['insertText',pair('<ol><li>aX</li></ol>'),'0.0.0.0.0.0.0:2'],
    ['delete','<p><br></p>','0:0'],
    ['insertText','<p>Y</p>','0.0:1'],
    ['insertLineBreak','a\nb','2:0'],
    ['insertText','a\nXb','2:1'],
  ].map(([op,html,point]) => [op,true,html,point,point]));
}

export async function editingListJoin({page}) {
  await editor(page);
  const rows = await page.evaluate(() => {
    const host = document.getElementById('editor'), sel = getSelection(), rows = [];
    for (const [tag,cmd] of [['ol','insertOrderedList'],['ul','insertUnorderedList']]) {
      const list = '<'+tag+' style="color:blue"><li>bar</li></'+tag+'>';
      const span = '<span style="color:green">baz</span>';
      for (const content of [list+span,span+list]) {
        for (const attr of ['', ' data-keep="1"']) {
          host.innerHTML = '<div'+attr+'>'+content+'</div>';
          host.focus();
          const text = host.querySelector('span').firstChild;
          sel.setBaseAndExtent(text,0,text,3);
          rows.push([document.execCommand(cmd),...snapshot(),sel.anchorNode === host.querySelector('span').firstChild]);
        }
      }
    }
    return rows;
  });
  console.log('edit list joins',JSON.stringify(rows));
  assert.deepEqual(rows,['ol','ul'].flatMap(tag => {
    const bar = '<li>bar</li>', baz = '<li><span style="color:green">baz</span></li>';
    return [bar+baz,baz+bar].flatMap((items,i) => {
      const list = '<'+tag+' style="color:blue">'+items+'</'+tag+'>';
      const text = '0.'+(1-i)+'.0.0';
      return [[true,list,text+':0',text+':3',true],
        [true,'<div data-keep="1">'+list+'</div>','0.'+text+':0','0.'+text+':3',true]];
    });
  }));
}

export async function editingSelectionChange({page}) {
  await editor(page);
  await page.evaluate(() => {
    const host = document.getElementById('editor');
    host.innerHTML = '<p>ab</p><p>cd</p>';
    host.focus();
    getSelection().collapse(host.firstChild.firstChild,1);
    window.changes = [];
    host.onbeforeinput = e => {
      const [range] = e.getTargetRanges();
      changes.push([e.type,e.target === host,e.inputType,range.startContainer === host.firstChild.firstChild,
        range.startOffset,range.endOffset]);
      getSelection().collapse(host.lastChild.firstChild,1);
    };
    host.oninput = e => changes.push([e.type,e.target === host,e.inputType]);
  });
  await page.keyboard.press('X');
  const rows = await page.evaluate(() => {
    const host = document.getElementById('editor');
    host.onbeforeinput = host.oninput = null;
    const rows = [changes,snapshot()];
    const first = host.firstChild;
    first.title = 'later';
    rows.push(snapshot());
    for (const action of ['undo','redo']) rows.push([document.execCommand(action),first === host.firstChild,...snapshot()]);
    return rows;
  });
  console.log('edit event history',JSON.stringify(rows));
  const changed = '<p title="later">ab</p><p>cXd</p>';
  assert.deepEqual(rows,[
    [['beforeinput',true,'insertText',true,1,1],['input',true,'insertText']],
    ['<p>ab</p><p>cXd</p>','1.0:2','1.0:2'],
    [changed,'1.0:2','1.0:2'],
    [true,true,'<p title="later">ab</p><p>cd</p>','1.0:1','1.0:1'],
    [true,true,changed,'1.0:2','1.0:2'],
  ]);

  // event.html expects a different final target but installs no handler
  // that changes the selection. Actually move it during a keyboard edit.
  for (const [key,type,html,point] of [
    ['X','insertText','baXr','0:3'],
    ['Backspace','deleteContentBackward','br','0:1'],
    ['Enter','insertParagraph','ba<div>r</div>','1.0:0'],
  ]) {
    await editor(page);
    await page.evaluate(() => {
      const from = document.createElement('div'), to = document.getElementById('editor');
      from.id = 'source';
      from.contentEditable = 'true';
      from.textContent = 'foo';
      to.textContent = 'bar';
      document.body.appendChild(from);
      from.focus();
      getSelection().collapse(from.firstChild,1);
      window.changes = [];
      document.onbeforeinput = e => {
        const [range] = e.getTargetRanges();
        changes.push([e.type,e.target.id,e.inputType,range.startContainer === from.firstChild,range.endOffset]);
        to.focus();
        getSelection().collapse(to.firstChild,2);
      };
      document.oninput = e => changes.push([e.type,e.target.id,e.inputType]);
    });
    await page.keyboard.press(key);
    const observed = await page.evaluate(() => [changes,document.getElementById('source').innerHTML,...snapshot()]);
    console.log('edit target',key,JSON.stringify(observed));
    assert.deepEqual(observed,[[['beforeinput','source',type,true,1],['input','editor',type]],
      'foo',html,point,point]);
  }
}
