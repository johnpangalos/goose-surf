import assert from 'node:assert/strict';
import { colors } from '../tools/reference-png.mjs';

// Keep the two upstream reftests untouched. Give their line starts an
// independent ink probe so that two missing carets cannot compare equal.
export async function caretLines({page,reference}) {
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
    // Chromium omits empty-line text boxes. Goose exposes a zero-width
    // text rect there. The painted position is checked on both paths.
    const textRect = i===3 || (!reference && i<2);
    assert.deepEqual(row.range,textRect ? [[8,26,0,18]] : []);
    assert.deepEqual(ink,Array.from({length:18},(_,j)=>(26+j)*width+8));
  }
}

// Start with a settled selection, so that a pending focus or collapse event
// can't stand in for a notification from a text mutation.
export async function liveTextSelection({page}) {
  await page.setContent('<!doctype html><div>abcd</div>');
  const rows = await page.evaluate(async () => {
    const host = document.querySelector('div'), text = host.firstChild, sel = getSelection();
    const rows = [], events = [];
    const point = n => n === text ? 'first' : n === text.nextSibling ? 'next' : 'other';
    const record = e => events.push([e.target === document,sel.anchorOffset,sel.focusOffset]);
    document.addEventListener('selectionchange', record);
    const step = async (op,edit) => {
      edit();
      const range = sel.getRangeAt(0), [composed] = sel.getComposedRanges();
      const boundaries = r => [point(r.startContainer),r.startOffset,point(r.endContainer),r.endOffset];
      const state = [op,sel.direction,point(sel.anchorNode),sel.anchorOffset,point(sel.focusNode),sel.focusOffset,
        String(sel),boundaries(range),boundaries(composed)];
      await new Promise(resolve => setTimeout(resolve,40));
      rows.push([...state,events.splice(0)]);
    };
    await step('select', () => sel.setBaseAndExtent(text,3,text,1));
    const [snapshot] = sel.getComposedRanges();
    await step('insert', () => { text.insertData(0,'x'); text.insertData(0,'y'); });
    await step('append', () => text.appendData('z'));
    await step('delete', () => text.deleteData(0,2));
    await step('split', () => text.splitText(2));
    await step('join', () => host.normalize());
    document.removeEventListener('selectionchange',record);
    return [rows,snapshot.startContainer === text,snapshot.startOffset,snapshot.endContainer === text,snapshot.endOffset];
  });
  console.log('live mutation',JSON.stringify(rows));
  const state = (op,start,end,last='first',events=[[true,end,start]]) => {
    const ordered = ['first',start,last,end];
    return [op,'backward',last,end,'first',start,'bc',ordered,ordered,events];
  };
  assert.deepEqual(rows,[[
    state('select',1,3),state('insert',3,5),state('append',3,5,'first',[]),
    state('delete',1,3),state('split',1,1,'next'),state('join',1,3),
  ],true,1,true,3]);
}

export async function composedRemoval({page}) {
  await page.setContent('<!doctype html><main>left</main>');
  const rows = await page.evaluate(() => {
    const sel = getSelection(), parent = document.querySelector('main'), rows = [];
    for (const mode of ['open','closed']) {
      const host = parent.appendChild(document.createElement('div'));
      const root = host.attachShadow({mode});
      root.innerHTML = '<b>abcd</b><i>efgh</i>';
      const left = root.firstChild.firstChild, right = root.lastChild.firstChild;
      const point = n => n===parent ? 'parent' : n===left ? 'left' : n===right ? 'right' : n===root ? 'root' : 'other';
      const read = r => [point(r.startContainer),r.startOffset,point(r.endContainer),r.endOffset];
      const get = () => sel.getComposedRanges({shadowRoots:[root]})[0];
      sel.setBaseAndExtent(right,3,left,1);
      const saved = get();
      const sample = () => [sel.direction,String(sel),read(saved),read(get()),read(sel.getComposedRanges()[0])];
      const a = sample();
      root.firstChild.remove();
      const b = sample();
      host.remove();
      rows.push([a,b,sample()]);
      sel.removeAllRanges();
    }
    return rows;
  });
  console.log('composed removal',JSON.stringify(rows));
  const before = ['left',1,'right',3], host = ['parent',1,'parent',2], after = ['parent',1,'parent',1];
  const expected = [['backward','bcdefg',before,before,host],
    ['backward','efg',before,['root',0,'right',3],host],['none','',before,after,after]];
  assert.deepEqual(rows,[expected,expected]);
}

export async function selectionVisibility({page}) {
  await page.setContent(`<!doctype html><style>
    p::selection {color:currentColor;background-color:currentColor}
    p {color:red} b {color:blue}
  </style><p>a<b>b</b><span hidden>x</span><span style="user-select:none">y</span>c</p><div></div>`);
  const rows = await page.evaluate(() => {
    const p = document.querySelector('p'), b = p.firstElementChild, s = getSelection();
    const read = () => {
      const style = getComputedStyle(b,'::selection');
      return [String(s),String(s.getRangeAt(0)),style.color,style.backgroundColor];
    };
    s.selectAllChildren(p);
    const rows = [read()];
    document.querySelector('div').attachShadow({mode:'open'}).innerHTML = 'elsewhere';
    rows.push(read());
    const detached = document.implementation.createHTMLDocument('');
    const hidden = document.createElement('iframe');
    hidden.hidden = true;
    document.body.appendChild(hidden);
    const child = hidden.contentDocument;
    rows.push([child.getSelection() === hidden.contentWindow.getSelection(),child.getSelection() !== s,
      detached.defaultView === null,detached.getSelection() === null]);
    hidden.remove();
    rows.push([child.getSelection() === null, String(s)]);
    return rows;
  });
  console.log('selection visibility',JSON.stringify(rows));
  const color = value => ['abc','abxyc',value,value];
  const blue = color('rgb(0, 0, 255)');
  assert.deepEqual(rows,[blue,blue,[true,true,true,true],[true,'abc']]);
}

export async function inlineMovement({page,reference}) {
  await page.setContent('<!doctype html><div contenteditable>ab<i>cd</i><span contenteditable="false">ef</span>gh</div>outside');
  const rows = await page.evaluate(() => {
    const host = document.querySelector('div'), sel = getSelection(), rows = [];
    const first = host.firstChild, middle = host.children[0].firstChild, last = host.lastChild;
    const point = node => node === host ? 'host' : node === first ? 'first' : node === middle ? 'middle' : node === last ? 'last' : 'outside';
    const move = (action, direction) => {
      sel.modify(action,direction,'character');
      rows.push([sel.direction,point(sel.anchorNode),sel.anchorOffset,point(sel.focusNode),sel.focusOffset,String(sel)]);
    };
    host.focus();
    sel.collapse(first,2);
    move('extend','forward');
    sel.collapse(middle,2);
    move('move','forward');
    move('move','forward');
    sel.collapse(last,2);
    move('move','forward');
    return rows;
  });
  console.log('inline movement',JSON.stringify(rows));
  // The two DOM points at a shared inline edge represent the same
  // visible anchor. Both must extend into the italic text by one letter.
  const anchor = reference ? ['middle',0] : ['first',2];
  assert.deepEqual(rows,[['forward',...anchor,'middle',1,'c'],
    ['none','last',0,'last',0,''],['none','last',1,'last',1,''],['none','last',2,'last',2,'']]);
}

// Independent pointer control for the initial reverse drag. The upstream
// dir-manual.html still requires a human to click through the full sequence.
export async function backwardDrag({page}) {
  await page.setContent('<!doctype html><p style="font:32px monospace">abcd</p>');
  const [start,end,y] = await page.evaluate(() => {
    const text = document.querySelector('p').firstChild, r = document.createRange();
    r.setStart(text,1);
    r.setEnd(text,3);
    const box = r.getBoundingClientRect();
    return [box.right-1,box.left+1,box.top+box.height/2];
  });
  await page.mouse.move(start,y);
  await page.mouse.down();
  await page.mouse.move(end,y,{steps:3});
  await page.mouse.up();
  const result = await page.evaluate(() => {
    const sel = getSelection(), text = document.querySelector('p').firstChild;
    const r = sel.getRangeAt(0);
    return [sel.direction,sel.anchorNode === text,sel.anchorOffset,sel.focusNode === text,
      sel.focusOffset,r.startOffset,r.endOffset,String(sel)];
  });
  console.log('backward drag',JSON.stringify(result));
  assert.deepEqual(result,['backward',true,3,true,1,1,3,'bc']);
}

// Measure foreground ink before querying the pseudo style. Computing the
// style can itself populate a cached highlight for the child.
export async function selectionColors({page}) {
  const width = 210, height = 80;
  await page.setViewportSize({width,height});
  for (const value of ['currentColor','red']) {
    await page.setContent(`<!doctype html><style>
      p {margin:0;color:red;font:42px monospace} span {color:blue}
      p::selection {color:${value};background-color:lime}
    </style><p><span>MMMM</span></p>`);
    await page.evaluate(() => {
      getSelection().selectAllChildren(document.querySelector('span'));
      return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))));
    });
    const rgb = colors(await page.screenshot(),width,height);
    let blue = 0, red = 0, lime = 0;
    for (let i=0; i<rgb.length; i+=3) {
      const color = rgb.readUIntBE(i,3);
      if (color===0xff) blue++;
      if (color===0xff0000) red++;
      if (color===0xff00) lime++;
    }
    const css = await page.evaluate(() => getComputedStyle(document.querySelector('span'),'::selection').color);
    console.log('selection colors',JSON.stringify({value,css,blue,red,lime}));
    const current = value === 'currentColor';
    assert.deepEqual([css,blue>0,red>0,lime>0],[current?'rgb(0, 0, 255)':'rgb(255, 0, 0)',current,!current,true]);
  }
}
