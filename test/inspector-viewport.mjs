import assert from 'node:assert/strict';
import {colors} from '../tools/reference-png.mjs';

export async function inspectorViewport({page, context, reference}) {
  await page.setViewportSize({width:320, height:240});
  await page.setContent(`<!doctype html><style>
    body { margin:0; height:900px; background:white }
    #box { position:absolute; left:56px; top:92px; width:48px; height:24px;
      background:#124680; transform:rotate(90deg) }
    #box.wide { width:64px }
    </style><div id="box"></div>`);
  const c = await context.newCDPSession(page);
  const rgb = data => colors(Buffer.from(data,'base64'),320,240);
  const capture = async (options = {}) => rgb((await c.send('Page.captureScreenshot',{format:'png', ...options})).data);
  try {
    for (const domain of ['DOM','CSS','Overlay']) await c.send(domain + '.enable');
    const {root} = await c.send('DOM.getDocument',{depth:-1});
    const {nodeId} = await c.send('DOM.querySelector',{nodeId:root.nodeId, selector:'#box'});
    const changes = [];
    c.on('CSS.computedStyleUpdated', e => changes.push(e.nodeId));
    await c.send('CSS.trackComputedStyleUpdatesForNode',{nodeId});
    await c.send('Overlay.highlightNode',{nodeId, highlightConfig:{contentColor:{r:255,g:0,b:0,a:1}}});
    // A 90-degree rotation about the center produces exact integer corners.
    const initial = [92,80,92,128,68,128,68,80];
    const scrolled = [92,32,92,80,68,80,68,32];
    const wide = [100,24,100,88,76,88,76,24];
    const log = [];
    for (const [stage, width, box, zoom] of [
      ['initial','48px',initial,1], ['scroll','48px',scrolled,1],
      ['layout','64px',wide,1], ['zoom','64px',wide,2],
    ]) {
      if (stage === 'scroll') await page.evaluate(() => scrollTo(0,48));
      if (stage === 'layout') await page.evaluate(() => document.querySelector('#box').classList.add('wide'));
      if (stage === 'zoom') await c.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});
      const {model} = await c.send('DOM.getBoxModel',{nodeId});
      const {quads} = await c.send('DOM.getContentQuads',{nodeId});
      const {highlight} = await c.send('Overlay.getHighlightObjectForTest',{nodeId});
      const {computedStyle} = await c.send('CSS.getComputedStyleForNode',{nodeId});
      assert.equal(computedStyle.find(p => p.name === 'width').value, width);
      const path = highlight.paths.find(p => p.name === 'content').path.filter(x => typeof x === 'number');
      const rounded = path.map(Math.round);
      assert.deepEqual(model.content.map(Math.round), box);
      assert.deepEqual(quads[0].map(Math.round), box);
      assert.deepEqual(rounded, box.map(v => v * zoom));
      log.push([stage, width, rounded]);
    }
    console.log('Inspector viewport', JSON.stringify(log));
    for (let i = 0; i < 60 && !changes.includes(nodeId); i++) await new Promise(r => setTimeout(r, 15));
    assert.ok(changes.includes(nodeId));
    // (88,56) in the scrolled layout is (176,112) at 2x page scale.
    const clean = await capture();
    const pixel = image => image.readUIntBE(3 * (112*320 + 176), 3);
    const marked = reference ? null : pixel(await capture({includeOverlay:true}));
    const ordinary = await capture();
    const first = new Promise(resolve => c.once('Page.screencastFrame', resolve));
    await c.send('Page.startScreencast',{format:'png', maxWidth:320, maxHeight:240});
    const frame = await first;
    await c.send('Page.screencastFrameAck',{sessionId:frame.sessionId});
    await c.send('Page.stopScreencast');
    const cast = rgb(frame.data);
    await c.send('Overlay.hideHighlight');
    const hidden = await capture();
    console.log('Inspector captures', JSON.stringify({marked, normal:pixel(ordinary), cast:pixel(cast)}));
    if (!reference) assert.equal(marked, 0xff0000);
    assert.equal(pixel(hidden), 0x124680);
    assert.ok(clean.equals(hidden));
    assert.ok(ordinary.equals(hidden));
    assert.ok(cast.equals(hidden));
  } finally { await c.detach(); }
}
