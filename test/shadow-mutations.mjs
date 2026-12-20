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

// The dispatch target stays latched to the beginning of a wheel gesture.
// The current hit can change after the box scrolls underneath the pointer.
export async function shadowWheelHits({page,reference}) {
  await page.setContent('<!doctype html><body style="margin:0"><div id="box" style="width:200px;height:100px;padding-top:40px;overflow:auto"><div id="host"></div></div>');
  await page.evaluate(() => {
    const box = document.querySelector('#box'), host = box.firstChild;
    const root = host.attachShadow({mode:'open'});
    root.innerHTML = '<div id="item" style="height:300px"></div>';
    window.events = [];
    for (const [where,scope] of [[root,'root'],[box,'box']]) {
      where.addEventListener('wheel',e => {
        const hit = where === root ? root : document;
        events.push([scope,e.target.id,e.relatedTarget?.id ?? null,hit.elementFromPoint(e.clientX,e.clientY).id]);
      });
    }
  });
  await page.mouse.move(20,20);
  await page.mouse.wheel(0,36);
  await page.waitForFunction(() => document.querySelector('#box').scrollTop >= 36);
  await page.mouse.wheel(0,10);
  await page.waitForFunction(() => document.querySelector('#box').scrollTop >= 46);
  await page.mouse.move(70,70);
  await page.mouse.wheel(0,10);
  await page.waitForFunction(() => document.querySelector('#box').scrollTop >= 56);
  const rows = await page.evaluate(() => events);
  console.log('wheel hit and transaction',JSON.stringify(rows));
  // The pinned shell starts a fresh transaction per CDP call and
  // supplies null. Goose keeps the original target at fixed coordinates.
  const related = id => reference ? null : id;
  const inside = [['root','item',related('item'),'item'],['box','host',related('host'),'host']];
  const second = reference ? inside : [['box','box','host','host']];
  assert.deepEqual(rows,[['box','box',related('box'),'box'],...second,...inside]);
}

export async function shadowTabOrder({page}) {
  await page.setContent('<!doctype html><button id="before">before</button><div id="host"><button id="light" slot="s">light</button><button id="unused">unused</button></div><button id="after">after</button>');
  await page.evaluate(() => {
    const root = document.querySelector('#host').attachShadow({mode:'open'});
    root.innerHTML = '<slot name="s"><button id="fallback">fallback</button></slot><button id="inner" tabindex="1">inner</button>';
    document.querySelector('#before').focus();
  });
  const rows = [];
  const step = async key => {
    await page.keyboard.press(key);
    rows.push(await page.evaluate(() => {
      const focused = document.activeElement;
      return (focused.shadowRoot?.activeElement || focused).id;
    }));
  };
  for (let i = 0; i < 3; i++) await step('Tab');
  await page.evaluate(() => document.querySelector('#light').remove());
  for (let i = 0; i < 3; i++) await step('Shift+Tab');
  console.log('shadow tab order',JSON.stringify(rows));
  assert.deepEqual(rows,['inner','light','after','fallback','inner','before']);
}

// The pinned testdriver takes the in-view center plus (10, 10). In
// wheel-event-related-target.html the empty spacer has an id, no style.
// Record the actual hit at each of the three scroll positions.
export async function shadowWheelOrigin({page}) {
  await page.setContent(`<!doctype html><div style="height:100px;overflow:scroll">Scrolling container
    <div id="height: 20px; background: blue;"></div>
    <div id="host"><template shadowrootmode="open"><div id="item" style="height:200px"></div></template></div>
  </div>`);
  const rows = await page.evaluate(() => {
    const host = document.getElementById('host'), box = host.parentElement;
    const rect = box.getBoundingClientRect();
    const x = Math.floor((rect.left+rect.right)/2)+10, y = Math.floor((rect.top+rect.bottom)/2)+10;
    return [0,5,15].map(scroll => {
      box.scrollTop = scroll;
      return [box.firstElementChild.offsetHeight,box.scrollTop,document.elementFromPoint(x,y).id,
        host.shadowRoot.elementFromPoint(x,y).id];
    });
  });
  console.log('wheel fixture origin',JSON.stringify(rows));
  assert.deepEqual(rows,[0,5,15].map(scroll => [0,scroll,'host','item']));
}

// All source/target pairs from the two property-reflection files. Group
// getters by element pair so the control measures reflection independently
// of the upstream harness and the cost of rebuilding a root per property.
export async function shadowReflection({page,reference}) {
  for (const declarative of [false,true]) {
    await page.setContent('<!doctype html><section></section>');
    const result = await page.evaluate(declarative => {
      const labelable = ['button','input','meter','output','progress','select','textarea'];
      const tags = [...labelable,'div','object','label','fieldset','legend','option','datalist','form'];
      const box = document.querySelector('section');
      const counts = {}, failures = [];
      for (const from of tags) for (const to of tags) {
        const source = document.body.appendChild(document.createElement(from));
        const content = '<'+to+' id="target">'+(to === 'input' ? '' : '</'+to+'>');
        if (declarative) {
          box.setHTMLUnsafe('<div id="host"><template shadowrootmode="open" shadowrootreferencetarget="target">'+content+'</template></div>');
        } else {
          box.innerHTML = '<div id="host"></div>';
          box.firstChild.attachShadow({mode:'open',referenceTarget:'target'}).innerHTML = content;
        }
        const host = box.firstChild;
        const check = (attr, key, expected, array = false) => {
          if (!(key in source)) return;
          source.setAttribute(attr,'host');
          const value = source[key];
          if (array ? value?.length !== 1 || value[0] !== expected : value !== expected)
            failures.push([from,to,key]);
          counts[key] = (counts[key] || 0) + 1;
          source.removeAttribute(attr);
        };
        check('aria-activedescendant','ariaActiveDescendantElement',host);
        for (const [attr,key] of [['controls','Controls'],['describedby','DescribedBy'],['details','Details'],
          ['errormessage','ErrorMessage'],['flowto','FlowTo'],['labelledby','LabelledBy'],['owns','Owns']])
          check('aria-'+attr,'aria'+key+'Elements',host,true);
        for (const [attr,key] of [['anchor','anchor'],['commandfor','commandFor'],['popovertarget','popoverTarget'],['interestfor','interestFor']])
          check(attr,key+'Element',host);
        check('for','htmlFor','host',from === 'output');
        check('form','form',to === 'form' && !['label','legend','option'].includes(from) ? host : null);
        check('list','list',to === 'datalist' ? host : null);
        check('for','control',labelable.includes(to) ? host : null);
        source.remove();
        box.replaceChildren();
      }
      if (declarative) {
        const label = document.body.appendChild(document.createElement('label'));
        label.htmlFor = 'host';
        box.setHTMLUnsafe('<div id="host"><template shadowrootmode="open" shadowrootreferencetarget="target"><input id="target"></template></div>');
        const labels = box.firstChild.shadowRoot.firstChild.labels;
        if (labels.length !== 1 || labels[0] !== label) failures.push(['label','input','labels']);
        counts.labels = 1;
      }
      return {counts,failures:failures.slice(0,5)};
    },declarative);
    console.log('shadow reflection',declarative,JSON.stringify(result));
    assert.deepEqual(result.failures,[]);
    assert.deepEqual(result.counts,{
      ariaActiveDescendantElement:225,ariaControlsElements:225,ariaDescribedByElements:225,
      ariaDetailsElements:225,ariaErrorMessageElements:225,ariaFlowToElements:225,ariaLabelledByElements:225,
      ...(!reference && {ariaOwnsElements:225}),commandForElement:15,popoverTargetElement:30,
      interestForElement:15,form:150,list:15,htmlFor:30,control:15,...(declarative && {labels:1}),
    });
  }
}

// Run both pinned pages through the same loopback server as fontLoadingIdl.
// This keeps a complete testharness result separate from the WPT driver.
export async function shadowReflectionPages({page,reference},base) {
  assert(process.env.WPT_SRC, 'Set WPT_SRC to the manifest checkout');
  await page.addInitScript(() => {
    window.reflectionReport = new Promise(resolve => {
      document.addEventListener('load',e => {
        if (!e.target.src?.endsWith('/resources/testharness.js')) return;
        // Suppress only the results table, like the pinned WPT runner.
        setup({output:false});
        add_completion_callback((tests,status) => resolve({
          status:status.status, count:tests.length, failures:tests.filter(t=>t.status).map(t=>t.name),
        }));
      },true);
    });
  });
  for (const imperative of [true,false]) {
    const name = imperative ? 'property-reflection-imperative-setup.html' : 'property-reflection.html';
    await page.goto(base+'/shadow-dom/reference-target/tentative/'+name);
    const result = await page.evaluate(() => window.reflectionReport);
    console.log('shadow page',name,JSON.stringify(result));
    assert.deepEqual(result,{status:0,count:(reference ? 1845 : 2070) + Number(!imperative),failures:[]});
  }
}
