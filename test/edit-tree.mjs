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

export async function editingListJoin({page,reference}) {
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

  // The two formatted inline breaks in insert-list-items-in-table-cell
  // have a different result in Chromium 159. It duplicates "d" in the
  // first item. Keep the WPT tree and the original text on Goose.
  const lines = await page.evaluate(() => {
    const host = document.getElementById('editor'), sel = getSelection(), rows = [];
    for (const cmd of ['insertOrderedList','insertUnorderedList']) {
      for (const firstOnly of [false,true]) {
        host.innerHTML = '<table><tbody><tr><td>f<b>s<br>d</b>f</td><td>b</td></tr></tbody></table>';
        host.focus();
        const cell = host.querySelector('td');
        sel.setBaseAndExtent(cell.firstChild,0,firstOnly ? cell.querySelector('b').firstChild : cell.lastChild,1);
        rows.push([document.execCommand(cmd),...snapshot()]);
      }
    }
    return rows;
  });
  console.log('edit cell lines',JSON.stringify(lines));
  const table = html => '<table><tbody><tr><td>'+html+'</td><td>b</td></tr></tbody></table>';
  assert.deepEqual(lines,['ol','ul'].flatMap(tag => {
    const list = '<'+tag+'><li>f<b>s'+(reference ? '<br>d' : '')+'</b></li>';
    const end = '</'+tag+'>';
    return [
      [true,table(list+'<li><b>d</b>f</li>'+end),'0.0.0.0.0.0.0:0',reference ? '0.0.0.0.0.1:0' : '0.0.0.0.0.1.1:1'],
      [true,table(list+end+'<b>d</b>f'),'0.0.0.0.0.0.0:0','0.0.0.0.0.0.1.0:1'],
    ];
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
  for (const [key,type,offset,html,point,cancel=false] of [
    ['X','insertText',2,'baXr','0:3'],
    ['X','insertText',2,'bar','0:2',true],
    ['Backspace','deleteContentBackward',2,'br','0:1'],
    ['Enter','insertParagraph',0,'<div><br></div>bar','1:0'],
    ['Enter','insertParagraph',2,'ba<div>r</div>','1.0:0'],
    ['Enter','insertParagraph',3,'bar<div><br></div>','1:0'],
  ]) {
    await editor(page);
    await page.evaluate(({offset,cancel}) => {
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
        getSelection().collapse(to.firstChild,offset);
        if (cancel) e.preventDefault();
      };
      document.oninput = e => changes.push([e.type,e.target.id,e.inputType]);
    },{offset,cancel});
    await page.keyboard.press(key);
    const observed = await page.evaluate(() => [changes,document.getElementById('source').innerHTML,...snapshot()]);
    console.log('edit target',key,JSON.stringify(observed));
    const events = [['beforeinput','source',type,true,1]];
    if (!cancel) events.push(['input','editor',type]);
    assert.deepEqual(observed,[events,'foo',html,point,point]);
  }
}

// Joining blocks that treat white space differently keeps each line's own
// style, and deleting a whole line leaves a nested block after it alone.
export async function editingBlockJoins({page}) {
  await editor(page);
  const rows = await page.evaluate(() => {
    const host = document.getElementById('editor'), sel = getSelection(), rows = [];
    const text = (root,data) => {
      const walk = document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
      while (walk.nextNode()) if (walk.currentNode.data.includes(data)) return walk.currentNode;
    };
    const run = (html,from,to,op,value) => {
      host.innerHTML = html;
      host.focus();
      const a = text(host,from), b = text(host,to);
      if (from === to) sel.collapse(a,op === 'delete' ? 0 : a.length);
      else sel.setBaseAndExtent(a,0,b,0);
      rows.push([document.execCommand(op,false,value),host.innerHTML]);
    };
    run('<div>abc</div><pre>def\nghi</pre>','abc','abc','forwardDelete');
    run('<pre>abc\ndef</pre><div>ghi</div>','ghi','ghi','delete');
    run('abc<br>def<br><div>ghi<br>jkl</div>','def','ghi','delete');
    run('<div>abc</div>','abc','abc','insertHTML','<b style="color: red;">x</b>');
    return rows;
  });
  console.log('edit block joins',JSON.stringify(rows));
  assert.deepEqual(rows,[
    '<div>abcdef</div><pre>ghi</pre>',
    '<pre>abc\ndefghi</pre>',
    'abc<br><div>ghi<br>jkl</div>',
    '<div>abc<b style="color: red;">x</b></div>',
  ].map(html => [true,html]));
}
