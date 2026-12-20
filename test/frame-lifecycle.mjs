import assert from 'node:assert/strict';

// DOM order can diverge from browsing context creation order. Join the
// latter to the frame tree using the actual DOM owner of each CDP id.
async function snapshot(page, session, dom, order) {
  const actual = await page.evaluate(() => {
    const owners = [...document.querySelectorAll('iframe')];
    return {
      dom: owners.map(f => f.name),
      windows: Array.from({length:window.length}, (_,i) => {
        const win = window[i], frame = win.frameElement;
        return [frame.name, owners.indexOf(frame), frame.contentWindow === win,
          frame.contentDocument === win.document, win.document.body.ownerDocument === win.document];
      }),
    };
  });
  assert.deepEqual(actual,{dom,windows:order.map(n => [n,dom.indexOf(n),true,true,true])});
  const {frameTree} = await session.send('Page.getFrameTree');
  const children = (frameTree.childFrames || []).map(x => x.frame);
  assert.deepEqual(children.map(f => f.name),order);
  assert.equal(new Set(children.map(f => f.id)).size,order.length);
  const records = {};
  for (const frame of children) {
    assert.equal(frame.parentId,frameTree.frame.id);
    const {backendNodeId} = await session.send('DOM.getFrameOwner',{frameId:frame.id});
    const {node} = await session.send('DOM.describeNode',{backendNodeId});
    assert.equal(node.nodeName,'IFRAME');
    assert.equal(node.attributes[node.attributes.indexOf('name')+1],frame.name);
    records[frame.name] = [frame.id,frame.loaderId,backendNodeId];
  }
  return records;
}

export async function frameMoves({page,context},base) {
  await page.goto(base+'/');
  const c = await context.newCDPSession(page);
  try {
    await page.evaluate(() => {
      for (const name of ['a','b']) {
        const f = document.createElement('iframe');
        f.name = name;
        document.body.prepend(f);
        f.contentDocument.body.textContent = name;
      }
    });
    const first = page.frame({name:'a'}), second = page.frame({name:'b'});
    await second.goto(base+'/two?committed');
    const start = await snapshot(page,c,['b','a'],['a','b']);
    const a = await first.$('body'), b = await second.$('body');
    const live = async () => {
      assert.equal(await page.evaluate(n => n === window[0].document.body,a),true);
      assert.equal(await second.evaluate(n => n === parent[0].document.body,a),true);
      assert.equal(await page.evaluate(n => n === window[1].document.body,b),true);
    };
    await live();
    await page.evaluate(() => document.body.moveBefore(window[0].frameElement,window[1].frameElement));
    assert.deepEqual(await snapshot(page,c,['a','b'],['a','b']),start);
    await live();
    // A committed frame in a moved subtree must also keep its document.
    await page.evaluate(() => {
      const wrap = document.createElement('div');
      document.body.append(wrap);
      wrap.moveBefore(window[1].frameElement,null);
      document.body.moveBefore(wrap,window[0].frameElement);
    });
    assert.deepEqual(await snapshot(page,c,['b','a'],['a','b']),start);
    assert.equal(await second.evaluate(() => location.search),'?committed');
    await live();
    await page.evaluate(() => { window.removed = window[0].frameElement; removed.remove(); });
    const removed = await snapshot(page,c,['b'],['b']);
    assert.deepEqual(removed.b,start.b);
    assert.equal(first.isDetached(),true);
    await assert.rejects(first.evaluate(() => document.title),/frame.evaluate: Frame was detached/);
    assert.equal(await page.evaluate(n => n === window[0].document.body,b),true);
    // A real removal followed by reinsertion creates a fresh context
    // even though the host element is the same DOM node.
    await page.evaluate(() => document.body.prepend(removed));
    const again = await snapshot(page,c,['a','b'],['b','a']);
    assert.deepEqual(again.b,start.b);
    assert.notEqual(again.a[0],start.a[0]);
    assert.equal(again.a[2],start.a[2]);
    assert.equal(await page.evaluate(() => removed.contentDocument.body.textContent),'');
    await page.evaluate(() => { for (const f of document.querySelectorAll('iframe')) f.remove(); });
    await snapshot(page,c,[],[]);
  } finally { await c.detach(); }
}

export async function frameReplacement({page,context},base) {
  await page.goto(base+'/');
  const c = await context.newCDPSession(page);
  try {
    await page.evaluate(() => {
      const steady = document.createElement('iframe'), lazy = document.createElement('iframe');
      steady.name = 'steady';
      document.body.append(steady);
      lazy.name = 'lazy';
      lazy.hidden = true;
      lazy.loading = 'lazy';
      lazy.src = '/two?initial';
      document.body.prepend(lazy);
    });
    const state = () => snapshot(page,c,['lazy','steady'],['steady','lazy']);
    const pending = await state();
    const lazy = await (await page.$('iframe[name=lazy]')).contentFrame();
    const steady = page.frame({name:'steady'});
    const other = await steady.$('body');
    assert.equal(await lazy.evaluate(() => location.href),'about:blank');
    await Promise.all([lazy.waitForURL(base+'/two?initial'),
      page.evaluate(() => { window[1].frameElement.hidden = false; })]);
    const loaded = await state();
    assert.deepEqual(loaded.steady,pending.steady);
    assert.equal(loaded.lazy[0],pending.lazy[0]);
    assert.equal(loaded.lazy[2],pending.lazy[2]);
    const body = await lazy.$('body');
    const valid = async () => {
      assert.equal(await page.evaluate(n => n === window[1].document.body,body),true);
      assert.equal(await steady.evaluate(n => n === parent[1].document.body,body),true);
    };
    await valid();
    await Promise.all([page.waitForRequest(base+'/slow?ms=1200&pending'),
      page.evaluate(() => { window[1].frameElement.src = '/slow?ms=1200&pending'; })]);
    assert.deepEqual(await state(),loaded);
    await valid();
    await lazy.goto(base+'/two?replacement');
    const replaced = await state();
    assert.deepEqual(replaced.steady,loaded.steady);
    assert.equal(replaced.lazy[0],loaded.lazy[0]);
    assert.notEqual(replaced.lazy[1],loaded.lazy[1]);
    assert.equal(replaced.lazy[2],loaded.lazy[2]);
    await assert.rejects(page.evaluate(n => n.textContent,body),/Protocol error \(DOM.describeNode\): Cannot find context with specified id/);
    await assert.rejects(body.evaluate(n => n.textContent),/Execution context was destroyed, most likely because of a navigation/);
    assert.equal(await page.evaluate(n => n === window[0].document.body,other),true);
    const fresh = await lazy.$('body');
    assert.equal(await steady.evaluate(n => n === parent[1].document.body,fresh),true);
    assert.equal(await lazy.evaluate(() => location.search),'?replacement');
  } finally { await c.detach(); }
}
