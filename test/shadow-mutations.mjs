import assert from 'node:assert/strict';

// Read after the mutation observer checkpoint so signal counts and the
// flattened tree refer to the same change, including while disconnected.
export async function slotLifecycle({page}) {
  await page.setContent('<!doctype html><div><span slot="a">one</span></div>');
  const rows = await page.evaluate(async () => {
    const host = document.querySelector('div'), item = host.firstChild;
    const root = host.attachShadow({mode:'open'});
    const changes = [], rows = [];
    root.addEventListener('slotchange',e => changes.push(e.target.name));
    root.innerHTML = '<slot name="a">left</slot><slot name="b">right</slot>';
    const [a,b] = root.children;
    const read = async () => {
      await new Promise(queueMicrotask);
      const flat = s => s.assignedNodes({flatten:true}).map(n => n.textContent).join('');
      rows.push([host.isConnected, item.assignedSlot?.name, flat(a), flat(b), changes.splice(0).sort()]);
    };
    await read();
    host.remove();
    item.slot = 'b';
    item.slot = 'b';
    await read();
    a.textContent = 'empty';
    b.textContent = 'unused';
    await read();
    document.body.append(host);
    await read();
    item.slot = 'a';
    await read();
    return rows;
  });
  console.log('slot lifecycle',JSON.stringify(rows));
  assert.deepEqual(rows,[
    [true,'a','one','right',['a']], [false,'b','left','one',['a','b']],
    [false,'b','empty','one',['a']], [true,'b','empty','one',[]],
    [true,'a','one','unused',['a','b']],
  ]);
}

export async function manualSlotTransfer({page}) {
  await page.setContent('<!doctype html><section><b>A</b>B</section>');
  const result = await page.evaluate(async () => {
    const host = document.querySelector('section'), [a,b] = host.childNodes;
    const root = host.attachShadow({mode:'open',slotAssignment:'manual'});
    root.innerHTML = '<slot id="first">1</slot><slot id="next">2</slot>';
    const [first,next] = root.children, changes = [], rows = [];
    root.addEventListener('slotchange',e => changes.push(e.target.id));
    const read = async () => {
      await new Promise(queueMicrotask);
      const flat = s => s.assignedNodes({flatten:true}).map(n => n.textContent).join('');
      rows.push([a.assignedSlot?.id,b.assignedSlot?.id,flat(first),flat(next),changes.splice(0).sort()]);
    };
    first.assign(a,b,a);
    await read();
    let error;
    try { next.assign(a,document.createComment('invalid slot argument')); } catch (e) { error = e.name; }
    await read();
    host.remove();
    next.assign(a);
    next.assign(a);
    await read();
    document.body.append(host);
    await read();
    first.assign(b,a);
    await read();
    return [error,rows];
  });
  console.log('manual slot transfer',JSON.stringify(result));
  assert.deepEqual(result,['TypeError',[
    ['first','first','AB','2',['first']], ['first','first','AB','2',[]],
    ['next','first','B','A',['first','next']], ['next','first','B','A',[]],
    ['first','first','BA','2',['first','next']],
  ]]);
}

export async function shadowGeometry({page}) {
  await page.setContent('<!doctype html><section></section><section><i></i></section>');
  const result = await page.evaluate(() => {
    const [left,right] = document.querySelectorAll('section');
    left.style.cssText = 'position:absolute;left:20px;top:20px';
    right.style.cssText = 'position:absolute;left:320px;top:90px';
    const host = left.appendChild(document.createElement('div'));
    host.style.position = 'relative';
    const root = host.attachShadow({mode:'open'});
    root.innerHTML = '<div style="position:relative"><span style="font:24px monospace">abcd</span></div>';
    const box = root.firstChild, word = box.firstChild;
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('div {padding-left:10px}');
    root.adoptedStyleSheets = [sheet];
    const read = () => {
      const r = word.getBoundingClientRect(), x = r.left+1, y = r.top+r.height/2;
      const outer = document.caretPositionFromPoint(x,y);
      const inner = document.caretPositionFromPoint(x,y,{shadowRoots:[root]});
      return [r.left,document.elementFromPoint(x,y) === host,root.elementFromPoint(x,y) === word,
              outer.offsetNode === host.parentNode,outer.offset,inner.offsetNode === word.firstChild,inner.offset,
              word.offsetParent === box ? 'box' : word.offsetParent === host ? 'host' : 'other'];
    };
    const before = read();
    right.append(host);
    const moved = read();
    box.style.position = 'static';
    sheet.replaceSync('div {padding-left:30px}');
    return [before,moved,read()];
  });
  console.log('shadow geometry',JSON.stringify(result));
  assert.deepEqual(result,[[30,true,true,true,0,true,0,'box'],[330,true,true,true,1,true,0,'box'],
                           [350,true,true,true,1,true,0,'host']]);
}

export async function shadowRelatedTargets({page}) {
  await page.setContent('<!doctype html><div id="a"></div><div id="b"></div>');
  const result = await page.evaluate(() => {
    const [a,b] = Array.from(document.querySelectorAll('div'),h => h.attachShadow({mode:'open'}));
    a.innerHTML = '<span id="from"></span><span id="to"></span>';
    const from = a.firstChild, to = a.lastChild, log = [];
    for (const [root,scope] of [[a,'inside'],[document,'outside']]) {
      root.addEventListener('mouseout',e => log.push([scope,e.target.id,e.relatedTarget.id]));
    }
    const send = () => from.dispatchEvent(new MouseEvent('mouseout',{bubbles:true,composed:true,relatedTarget:to}));
    send();
    b.append(to);
    send();
    a.append(to);
    send();
    return log;
  });
  assert.deepEqual(result,[['inside','from','to'],['inside','from','b'],['outside','a','b'],['inside','from','to']]);
}

export async function shadowRoundTrip({page}) {
  await page.setContent('<!doctype html><label for="book">Title</label><main></main>');
  const result = await page.evaluate(() => {
    const container = document.querySelector('main'), label = document.querySelector('label');
    const opts = {serializableShadowRoots:true};
    container.setHTMLUnsafe('<div id="book"><template shadowrootmode="open" shadowrootserializable shadowrootslotassignment="manual" shadowrootreferencetarget="entry"><input id="entry"><slot></slot></template></div>');
    const markup = container.getHTML(opts);
    container.setHTMLUnsafe(markup);
    const host = container.firstChild, root = host.shadowRoot;
    const before = [root.slotAssignment,root.referenceTarget,label.control === host];
    root.referenceTarget = 'other';
    const missing = label.control === null;
    root.firstChild.id = 'other';
    return [markup,before,missing,label.control === host,container.getHTML(opts)];
  });
  console.log('shadow round trip',JSON.stringify(result));
  const expected = '<div id="book"><template shadowrootmode="open" shadowrootserializable="" shadowrootslotassignment="manual" shadowrootreferencetarget="entry"><input id="entry"><slot></slot></template></div>';
  assert.deepEqual(result,[expected,['manual','entry',true],true,true,expected.replaceAll('entry','other')]);
}

export async function shadowScrollRestore({page}) {
  await page.setContent('<!doctype html><main style="display:inline-block"><div></div><div></div></main>');
  const rows = await page.evaluate(async () => {
    const main = document.querySelector('main');
    const boxes = Array.from(main.children,host => {
      const root = host.attachShadow({mode:'open'});
      root.innerHTML = '<div style="overflow:auto;width:80px;height:60px"><slot></slot></div>';
      host.innerHTML = '<div style="height:480px"></div>';
      return root.firstChild;
    });
    const read = () => boxes.map(box => box.scrollTop);
    boxes[0].scrollTop = 47;
    boxes[1].scrollTop = 139;
    const before = read();
    main.style.cssText = 'display:block;position:absolute;left:120px';
    const rebuilt = read();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return [before,rebuilt,read()];
  });
  assert.deepEqual(rows,[[47,139],[47,139],[47,139]]);
}

export async function shadowKeys({page,reference}) {
  await page.setContent('<!doctype html><button>Before</button><div></div>');
  await page.evaluate(() => {
    const host = document.querySelector('div'), root = host.attachShadow({mode:'open'});
    root.innerHTML = '<button accesskey="g">Run</button><input value="abc">';
    host.clicks = 0;
    root.firstChild.onclick = () => host.clicks++;
    document.querySelector('button').focus();
  });
  const read = () => page.evaluate(() => {
    const host = document.querySelector('div'), root = host.shadowRoot;
    return [document.activeElement === host,root.activeElement?.localName,host.clicks,root.lastChild.value];
  });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Enter');
  const rows = [await read()];
  await page.keyboard.press('Tab');
  await page.keyboard.press('End');
  await page.keyboard.press('Backspace');
  rows.push(await read());
  await page.keyboard.press('Alt+Shift+g');
  rows.push(await read());
  console.log('shadow keys',JSON.stringify(rows));
  // Pinned headless Chromium leaves focus in the field on Alt+Shift+G.
  // Goose activates the access key, as required by the WPT fixture.
  const last = reference ? [true,'input',1,'ab'] : [true,'button',2,'ab'];
  assert.deepEqual(rows,[[true,'button',1,'abc'],[true,'input',1,'ab'],last]);
}
