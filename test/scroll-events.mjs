import assert from 'node:assert/strict';

const frames = (page, count = 4) => page.evaluate(n => new Promise(resolve => {
  const tick = () => --n ? requestAnimationFrame(tick) : resolve();
  requestAnimationFrame(tick);
}), count);

// Keep the old coordinate occupied by another snap area. Nearest-offset
// selection alone would silently switch to that sibling on both axes.
export async function scrollResnap({page}) {
  for (const horizontal of [false, true]) {
    await page.setContent(`<!doctype html><style>
      #box {width:120px;height:120px;overflow:auto;overflow-anchor:none;
            scroll-snap-type:${horizontal ? 'x' : 'y'} mandatory;display:flex;
            flex-direction:${horizontal ? 'row' : 'column'}}
      #box div {flex:none;width:120px;height:120px;scroll-snap-align:start}
    </style><div id="box"><div></div><div id="chosen"></div><div></div><div></div></div>`);
    await frames(page);
    await page.evaluate(horizontal => {
      const box = document.querySelector('#box');
      const key = horizontal ? 'scrollLeft' : 'scrollTop';
      window.trace = [];
      for (const type of ['scroll', 'scrollend']) box.addEventListener(type, e => {
        trace.push([type, e.target === box, box[key]]);
      });
      box[key] = 108;
    }, horizontal);
    const check = async offset => {
      // Reflow must wake its own layout check even on an idle page.
      await page.waitForFunction(() => trace.some(([type]) => type === 'scrollend'), null, {polling:25});
      await frames(page);
      const trace = await page.evaluate(() => window.trace.splice(0));
      console.log('#42 re-snap', horizontal ? 'x' : 'y', offset, JSON.stringify(trace));
      assert.deepEqual(trace, [['scroll', true, offset], ['scrollend', true, offset]]);
    };
    await check(120);
    await page.evaluate(() => chosen.before(document.createElement('div')));
    await check(240);
    await page.evaluate(() => chosen.previousElementSibling.remove());
    await check(120);
    await page.evaluate(horizontal => {
      chosen.previousElementSibling.style[horizontal ? 'width' : 'height'] = '240px';
    }, horizontal);
    await check(240);
    // A different child now occupies the same coordinate. No movement.
    await page.evaluate(() => chosen.remove());
    await frames(page);
    assert.deepEqual(await page.evaluate(() => trace), []);
  }
}

export async function scrollDispatch({page, context}) {
  await page.setContent(`<!doctype html><style>
    body {margin:0} #box {width:200px;height:200px;overflow:auto}
    #content {height:1600px}
  </style><div id="box"><div id="content"></div></div>`);
  await page.evaluate(() => {
    const box = document.querySelector('#box');
    window.trace = [];
    for (const type of ['scroll', 'scrollend', 'wheel', 'touchstart', 'touchend']) {
      document.addEventListener(type, e => trace.push([type, e.target.id, box.scrollTop]), {capture:true, passive:false});
    }
  });
  const session = await context.newCDPSession(page);
  await session.send('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:1});
  try {
    await frames(page);
    for (const mode of ['script', 'wheel', 'smooth', 'touch']) {
      if (mode === 'wheel') {
        await page.mouse.move(80, 90);
        await page.mouse.wheel(0, 80);
      } else if (mode === 'touch') {
        for (const [type,y] of [['touchStart',160], ['touchMove',125], ['touchMove',65], ['touchEnd']]) {
          await session.send('Input.dispatchTouchEvent', {type, touchPoints:y ? [{x:80,y}] : []});
          await page.waitForTimeout(90);
        }
      } else await page.evaluate(mode => document.querySelector('#box').scrollBy({
        top:80, behavior:mode === 'smooth' ? 'smooth' : 'instant'
      }), mode);
      await page.waitForFunction(() => trace.some(([type]) => type === 'scrollend'));
      await frames(page);
      const trace = await page.evaluate(() => window.trace.splice(0));
      console.log('#42 gesture', mode, JSON.stringify(trace));
      if (mode === 'script') {
        assert.deepEqual(trace, [['scroll','box',80], ['scrollend','box',80]]);
      } else if (mode === 'wheel') {
        assert.deepEqual(trace, [['wheel','content',80], ['scroll','box',160], ['scrollend','box',160]]);
      } else if (mode === 'touch') {
        assert.deepEqual(trace, [['touchstart','content',240], ['scroll','box',260],
          ['scroll','box',320], ['touchend','content',320], ['scrollend','box',320]]);
      } else {
        // The number of animation frames depends on the compositor.
        assert.deepEqual(trace.pop(), ['scrollend','box',240]);
        assert.ok(trace.length > 1);
        let last = 160;
        for (const [type,target,y] of trace) {
          assert.deepEqual([type,target], ['scroll','box']);
          assert.ok(y > last && y <= 240);
          last = y;
        }
        assert.equal(last,240);
      }
    }
    await page.evaluate(() => { const box = document.querySelector('#box'); box.scrollTop = box.scrollTop; });
    await frames(page);
    assert.deepEqual(await page.evaluate(() => trace), []);
  } finally {
    await session.send('Emulation.setTouchEmulationEnabled', {enabled:false});
    await session.detach();
  }
}

export async function scrollWheelRetarget({page, reference}) {
  await page.setContent(`<!doctype html><style>body {margin:0} div {height:100px}</style>
    <div id="first">wheel</div><div id="second"></div><div id="third"></div>`);
  await page.evaluate(() => {
    window.trace = [];
    window.addEventListener('wheel', e => {
      e.preventDefault();
      trace.push(e.target.id);
      if (trace.length === 1) first.style.height = '15px';
      if (trace.length === 2) first.style.display = 'none';
      if (trace.length === 3) second.remove();
    }, {passive:false});
  });
  await frames(page);
  await page.mouse.move(30,60);
  for (let i=1; i<=4; i++) {
    await page.mouse.wheel(0,20);
    await page.waitForFunction(n => trace.length === n, i);
  }
  await page.evaluate(() => { first.style.display = 'block'; });
  await page.mouse.move(30,8);
  await page.mouse.wheel(0,20);
  await page.waitForFunction(() => trace.length === 5);
  const targets = await page.evaluate(() => trace);
  console.log('#42 wheel', targets);
  // The shell starts a fresh transaction for independent CDP commands.
  // Goose latches the resized, still-rendered target at the same point.
  assert.deepEqual(targets, ['first', reference ? 'second' : 'first', 'second', 'third', 'first']);
}

export async function scrollViewport({page,context,reference}) {
  await page.setViewportSize({width:640,height:480});
  await page.setContent(`<!doctype html><style>
    body {margin:0;height:200vh} #fixed {position:fixed;left:15px;top:10px}
  </style><div id="fixed">fixed</div>`);
  const session = await context.newCDPSession(page);
  try {
    await session.send('Emulation.setPageScaleFactor', {pageScaleFactor:2});
    await frames(page);
    const metrics = async () => {
      const {cssVisualViewport:v, cssLayoutViewport:l} = await session.send('Page.getLayoutMetrics');
      return [v.scale, v.clientHeight, l.clientHeight, v.pageY, l.pageY];
    };
    assert.deepEqual(await metrics(), [2,240,480,0,0]);
    assert.deepEqual(await page.evaluate(() => {
      window.trace = [];
      for (const [name,target] of [['visual',visualViewport], ['document',document]]) {
        for (const type of ['scroll','scrollend']) target.addEventListener(type, e => {
          trace.push([type,name,e.target === target,visualViewport.offsetTop,scrollY]);
        });
      }
      return [visualViewport.scale, visualViewport.height, innerHeight, fixed.getBoundingClientRect().top];
    }), [2,240,480,10]);
    await session.send('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:1});
    for (const [type,y] of [['touchStart',180], ['touchMove',145], ['touchMove',85], ['touchEnd']]) {
      await session.send('Input.dispatchTouchEvent',{type,touchPoints:y ? [{x:80,y}] : []});
      await page.waitForTimeout(100);
    }
    await frames(page);
    const pan = await page.evaluate(() => window.trace.splice(0));
    const offset = pan.at(-1)?.[3];
    console.log('#42 scaled', JSON.stringify(pan), await metrics());
    assert.ok(offset > 60 && offset < 100);
    assert.deepEqual(pan, [['scroll','visual',true,offset-60,0], ['scroll','visual',true,offset,0],
      ['scrollend','visual',true,offset,0]]);
    assert.deepEqual(await metrics(), [2,240,480,offset,0]);
    await page.mouse.move(80,80);
    await page.mouse.wheel(0,40);
    await page.waitForFunction(() => trace.length >= 2);
    await frames(page);
    const wheel = await page.evaluate(() => trace);
    console.log('#42 scaled wheel', JSON.stringify(wheel));
    const expected = [['scroll','visual',true,offset+40,0], ['scrollend','visual',true,offset+40,0]];
    // The shell's compositor may deliver visual scrollend before scroll.
    if (reference && wheel[0][0] === 'scrollend') expected.reverse();
    assert.deepEqual(wheel, expected);
    assert.deepEqual(await metrics(), [2,240,480,offset+40,0]);
    assert.equal(await page.evaluate(() => fixed.getBoundingClientRect().top),10);
  } finally {
    await session.send('Emulation.setTouchEmulationEnabled', {enabled:false});
    await session.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
    await session.detach();
  }
}

export async function scrollGestures({page, context, reference}) {
  await page.setContent(`<!doctype html><style>
    body {margin:0;height:1800px} #box {width:200px;height:200px;overflow:auto;overscroll-behavior:contain}
    #box div {height:320px}
  </style><div id="box"><div></div></div>`);
  const session = await context.newCDPSession(page);
  try {
    await page.evaluate(() => {
      window.trace = [];
      const box = document.querySelector('#box');
      for (const type of ['scroll', 'scrollend']) box.addEventListener(type, () => trace.push([type, box.scrollTop]));
      box.addEventListener('wheel', e => trace.push(['wheel', e.deltaY]), {passive:false});
    });
    await frames(page);
    for (const speed of [300, 1600]) {
      await session.send('Input.synthesizeScrollGesture', {
        x:80, y:80, yDistance:-60, speed, gestureSourceType:'mouse', preventFling:true
      });
      await frames(page, 10);
      const trace = await page.evaluate(() => window.trace.splice(0));
      const top = speed === 300 ? 60 : 120;
      const wheels = trace.filter(([type]) => type === 'wheel');
      console.log('#42 speed', speed, wheels.length, 'wheels', trace.at(-1));
      assert.deepEqual(trace.filter(([type]) => type === 'scrollend'), [['scrollend',top]]);
      assert.deepEqual(trace.at(-1), ['scrollend',top]);
      assert.equal(wheels.reduce((sum,[,dy]) => sum + dy, 0),60);
      if (!reference) assert.deepEqual(trace, [['wheel',60], ['scroll',top], ['scrollend',top]]);
    }
    await page.mouse.move(80,80);
    await page.mouse.wheel(0,40);
    await frames(page,8);
    assert.deepEqual(await page.evaluate(() => [box.scrollTop,scrollY,trace]), [120,0,[['wheel',40]]]);
  } finally {
    await session.detach();
  }
}

export async function scrollPinch({page, context, reference}) {
  await page.setViewportSize({width:640,height:480});
  await page.setContent('<!doctype html><body style="height:1500px;margin:0">');
  const session = await context.newCDPSession(page);
  try {
    await session.send('Emulation.setTouchEmulationEnabled', {enabled:true, maxTouchPoints:2});
    await frames(page);
    for (const [type,dx] of [['touchStart',40], ['touchMove',80], ['touchMove',110], ['touchEnd']]) {
      const touchPoints = dx ? [-dx,dx].map((offset,id) => ({id, x:200+offset, y:200})) : [];
      await session.send('Input.dispatchTouchEvent', {type,touchPoints});
      await page.waitForTimeout(60);
    }
    await frames(page);
    const {cssVisualViewport:v} = await session.send('Page.getLayoutMetrics');
    const actual = await page.evaluate(() => [visualViewport.scale, visualViewport.offsetLeft, visualViewport.offsetTop]);
    console.log('#42 pinch', actual, [v.scale, v.offsetX, v.offsetY]);
    assert.ok(actual[0] > 1 && actual[1] > 0 && actual[2] > 0);
    assert.deepEqual(actual, [v.scale, v.offsetX, v.offsetY]);
    // Goose subtracts the 30px threshold once. Zooming from 1 to 160/110
    // then 2 at (200,200) adds 63px then 55px on each axis.
    if (!reference) assert.deepEqual(actual, [2,118,118]);
  } finally {
    await session.send('Emulation.setTouchEmulationEnabled', {enabled:false});
    await session.send('Emulation.setPageScaleFactor',{pageScaleFactor:1});
    await session.detach();
  }
}
