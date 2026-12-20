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
    const log = [];
    for (const stage of ['initial','scroll','layout','zoom']) {
      if (stage === 'scroll') await page.evaluate(() => scrollTo(0,48));
      if (stage === 'layout') await page.evaluate(() => document.querySelector('#box').classList.add('wide'));
      if (stage === 'zoom') await c.send('Emulation.setPageScaleFactor',{pageScaleFactor:2});
      const {model} = await c.send('DOM.getBoxModel',{nodeId});
      const {quads} = await c.send('DOM.getContentQuads',{nodeId});
      const {highlight} = await c.send('Overlay.getHighlightObjectForTest',{nodeId});
      const {computedStyle} = await c.send('CSS.getComputedStyleForNode',{nodeId});
      const width = computedStyle.find(p => p.name === 'width').value;
      const path = highlight.paths.find(p => p.name === 'content').path.filter(x => typeof x === 'number');
      const round = a => a.map(Math.round);
      log.push([stage, width, round(model.content), round(quads[0]), round(path)]);
    }
    console.log('Inspector viewport', JSON.stringify(log));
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
    console.log('Inspector captures', JSON.stringify({marked, normal:pixel(ordinary), cast:pixel(cast),
      clean:clean.equals(hidden), ordinary:ordinary.equals(hidden), updated:changes.includes(nodeId)}));
  } finally { await c.detach(); }
}
