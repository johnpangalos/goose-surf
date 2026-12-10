import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

// Chrome reference only: fixed synthetic markup, disposable profile, no sites.
const [packageDir, chromePath] = process.argv.slice(2);
assert(packageDir && chromePath,
  'usage: node tools/reference-block-dimensions.mjs PLAYWRIGHT_CORE_DIR CHROME_HEADLESS_SHELL');
const pkg = resolve(packageDir);
const shell = resolve(chromePath);
assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}), /159\.0\.8154\.6/);
const {chromium} = await import(pathToFileURL(join(pkg,'index.mjs')));
const browser = await chromium.launch({
  executablePath:shell, chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX !== '1',
  args:['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'],
});
try {
  const page = await browser.newPage();
  await page.route('**/*', route => route.abort());
  await page.setContent(await readFile(new URL('../fixtures/block-dimensions.html',import.meta.url),'utf8'));

  const result = await page.evaluate(() => {
    const rects = ['outer','first','second','next','zero','wrap'].map(id => {
      const {x,y,width,height} = document.getElementById(id).getBoundingClientRect();
      return [x,y,width,height];
    });
    function wordTops(id, words) {
      const text = document.getElementById(id).firstChild;
      return words.map(word => {
        const start = text.data.indexOf(word);
        const range = document.createRange();
        range.setStart(text,start);
        range.setEnd(text,start+word.length);
        return range.getBoundingClientRect().top;
      });
    }
    return {rects, narrow:wordTops('wrap',['alpha','beta','gamma']),
      full:wordTops('after',['delta','epsilon','zeta'])};
  });
  assert.deepEqual(result.rects, [
    [0,0,120,56], [0,0,80,24], [0,24,120,32], [0,56,44,16],
    [0,72,0,0], [0,72,100,48],
  ]);
  assert.equal(result.narrow[0],result.narrow[1]);
  assert.equal(result.narrow[2]-result.narrow[1],24);
  assert(result.full.every(y=>y===result.full[0]));
  await page.setContent(await readFile(new URL('../fixtures/block-padding.html',import.meta.url),'utf8'));
  const padding = await page.evaluate(() => {
    const ids = ['pad-outer','pad-first','pad-wrap','pad-next'];
    return ids.map(id => {
      const node = document.getElementById(id);
      const {x,y,width,height} = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      return [[x,y,width,height], [style.paddingTop,style.paddingRight,
        style.paddingBottom,style.paddingLeft]];
    });
  });
  assert.deepEqual(padding, [
    [[0,0,130,75],['5px','8px','5px','12px']],
    [[12,5,110,13],['1px','4px','2px','4px']],
    [[12,18,110,52],['2px','6px','2px','2px']],
    [[0,75,48,16],['4px','4px','4px','4px']],
  ]);
  const cdp = await page.context().newCDPSession(page);
  const {root} = await cdp.send('DOM.getDocument',{depth:0});
  const quad = (x,y,w,h) => [x,y,x+w,y,x+w,y+h,x,y+h];
  for (const [selector,outer,inner] of [
    ['#pad-outer',[0,0,130,75],[12,5,110,65]],
    ['#pad-first',[12,5,110,13],[16,6,102,10]],
    ['#pad-wrap',[12,18,110,52],[14,20,102,48]],
    ['#pad-next',[0,75,48,16],[4,79,40,8]],
  ]) {
    const {nodeId} = await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector});
    const {model} = await cdp.send('DOM.getBoxModel',{nodeId});
    assert.deepEqual(model,{content:quad(...inner),padding:quad(...outer),border:quad(...outer),
      margin:quad(...outer),width:outer[2],height:outer[3]});
    const {result:object} = await cdp.send('Runtime.evaluate',{expression:'document.querySelector(' + JSON.stringify(selector) + ')'});
    assert.equal(object.type,'object');
    assert.equal(object.subtype,'node');
    assert.deepEqual(await cdp.send('DOM.requestNode',{objectId:object.objectId}),{nodeId});
    assert.deepEqual(await cdp.send('DOM.getBoxModel',{objectId:object.objectId}),{model});
    await cdp.send('Runtime.releaseObject',{objectId:object.objectId});
    await assert.rejects(cdp.send('DOM.getBoxModel',{objectId:object.objectId}));
  }
  const {result:missing} = await cdp.send('Runtime.evaluate',{expression:"document.querySelector('#absent')"});
  assert.deepEqual(missing,{type:'object',subtype:'null',value:null});
  await cdp.detach();
  await page.setContent(await readFile(new URL('../fixtures/block-margins.html',import.meta.url),'utf8'));
  const margins = await page.context().newCDPSession(page);
  const {root:marginRoot} = await margins.send('DOM.getDocument',{depth:0});
  for (const [selector,border,inner,outside] of [
    ['#margin-center',[24,0,72,16],[28,2,64,12],[0,0,120,16]],
    ['#margin-fluid',[12,16,100,10],[12,16,100,10],[0,16,120,10]],
    ['#margin-right',[70,26,40,8],[70,26,40,8],[0,26,120,8]],
    ['#margin-overflow',[0,34,124,6],[0,34,124,6],[0,34,120,6]],
  ]) {
    const {nodeId} = await margins.send('DOM.querySelector',{nodeId:marginRoot.nodeId,selector});
    const {model} = await margins.send('DOM.getBoxModel',{nodeId});
    assert.deepEqual(model,{content:quad(...inner),padding:quad(...border),border:quad(...border),
      margin:quad(...outside),width:border[2],height:border[3]},selector);
  }
  await margins.detach();
  await page.setContent(await readFile(new URL('../fixtures/block-borders.html',import.meta.url),'utf8'));
  const borders = await page.context().newCDPSession(page);
  const {root:borderRoot} = await borders.send('DOM.getDocument',{depth:0});
  for (const [selector,border,padding,inner,outside] of [
    ['#border-parent',[0,0,134,48],[3,3,128,42],[7,7,120,34],[0,0,134,48]],
    ['#border-fluid',[7,7,120,16],[9,9,116,12],[11,11,112,8],[7,7,120,16]],
    ['#border-center',[43,23,48,14],[47,27,40,6],[47,27,40,6],[7,23,120,14]],
    ['#border-zero',[7,37,4,4],[9,39,0,0],[9,39,0,0],[7,37,4,4]],
    ['#border-next',[0,48,20,7],[0,48,20,7],[0,48,20,7],[0,48,20,7]],
  ]) {
    const {nodeId} = await borders.send('DOM.querySelector',{nodeId:borderRoot.nodeId,selector});
    const {model} = await borders.send('DOM.getBoxModel',{nodeId});
    assert.deepEqual(model,{content:quad(...inner),padding:quad(...padding),border:quad(...border),
      margin:quad(...outside),width:border[2],height:border[3]},selector);
  }
  await borders.detach();
  await page.setContent(await readFile(new URL('../fixtures/block-box-sizing.html',import.meta.url),'utf8'));
  const sizing = await page.context().newCDPSession(page);
  const {root:sizingRoot} = await sizing.send('DOM.getDocument',{depth:0});
  for (const [selector,border,padding,inner,outside] of [
    ['#sizing-parent',[0,0,120,67],[0,0,120,67],[0,0,120,67],[0,0,120,67]],
    ['#sizing-card',[30,0,60,24],[32,2,56,20],[35,6,50,12],[0,0,120,24]],
    ['#sizing-child',[35,6,50,5],[35,6,50,5],[35,6,50,5],[35,6,50,5]],
    ['#sizing-small',[52,24,16,16],[55,27,10,10],[60,32,0,0],[0,24,120,16]],
    ['#sizing-content',[0,40,50,17],[2,42,46,13],[5,45,40,7],[0,40,50,17]],
    ['#sizing-auto',[7,57,106,10],[9,59,102,6],[12,62,96,0],[0,57,120,10]],
  ]) {
    const {nodeId} = await sizing.send('DOM.querySelector',{nodeId:sizingRoot.nodeId,selector});
    const {model} = await sizing.send('DOM.getBoxModel',{nodeId});
    assert.deepEqual(model,{content:quad(...inner),padding:quad(...padding),border:quad(...border),
      margin:quad(...outside),width:border[2],height:border[3]},selector);
  }
  await sizing.detach();
  await page.setContent(await readFile(new URL('../fixtures/block-size-limits.html',import.meta.url),'utf8'));
  const limits = await page.context().newCDPSession(page);
  const {root:limitsRoot} = await limits.send('DOM.getDocument',{depth:0});
  for (const [selector,border,padding,inner,outside] of [
    ['#size-parent',[0,0,120,59],[0,0,120,59],[0,0,120,59],[0,0,120,59]],
    ['#size-max',[25,0,70,20],[27,2,66,16],[30,5,60,10],[0,0,120,20]],
    ['#size-conflict',[74,20,46,16],[74,20,46,16],[76,22,42,12],[0,20,120,16]],
    ['#size-capped',[0,36,120,17],[0,36,120,17],[2,38,116,13],[0,36,120,17]],
    ['#size-child',[2,38,35,18],[2,38,35,18],[2,38,35,18],[2,38,35,18]],
    ['#size-reset',[0,53,120,6],[0,53,120,6],[0,53,120,6],[0,53,120,6]],
  ]) {
    const {nodeId} = await limits.send('DOM.querySelector',{nodeId:limitsRoot.nodeId,selector});
    const {model} = await limits.send('DOM.getBoxModel',{nodeId});
    assert.deepEqual(model,{content:quad(...inner),padding:quad(...padding),border:quad(...border),
      margin:quad(...outside),width:border[2],height:border[3]},selector);
  }
  await limits.detach();
  // The reference uses an inline, locally specified PNG with the PPM fixture's
  // intrinsic dimensions. No image request or data URL is enabled in Kitesurf.
  const tileSrc='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFElEQVR4nGP4z8DAAMIM/xm5/gMAGwoECNv1EsEAAAAASUVORK5CYII=';
  await page.setContent('<style>body{margin:0}img{display:block}</style>'
    + '<img id="w" style="width:4px" src="'+tileSrc+'">'
    + '<img id="h" style="height:3px" src="'+tileSrc+'">'
    + '<div style="width:24px"><img id="boxed" style="width:10px;height:8px;'
    + 'box-sizing:border-box;padding:1px;border:2px solid red;margin:auto" src="'+tileSrc+'"></div>'
    + '<img id="capped" style="width:8px;max-width:6px" src="'+tileSrc+'">');
  await page.evaluate(() => Promise.all(Array.from(document.images, image => image.decode())));
  const imageRects = await page.locator('img').evaluateAll(nodes => nodes.map(node => {
    const {x,y,width,height}=node.getBoundingClientRect();
    return [x,y,width,height];
  }));
  assert.deepEqual(imageRects, [[0,0,4,4],[0,4,3,3],[7,7,10,8],[0,15,6,6]]);
  // Compare horizontal wrapping and baseline relationships independently of
  // font ascent, which the fixed-pixel native renderer approximates.
  await page.setContent('<style>body{margin:0;font:0/0 monospace}'
    + 'img{display:inline}#wrap-raster{width:7px}</style>'
    + '<div><img id="short" style="width:10px;height:4px" src="'+tileSrc+'">'
    + '<img id="tall" style="width:4px;height:24px" src="'+tileSrc+'"></div>'
    + '<div id="wrap-raster"><img style="width:4px;height:4px" src="'+tileSrc+'">'
    + '<img style="width:4px;height:4px" src="'+tileSrc+'"></div>');
  await page.evaluate(() => Promise.all(Array.from(document.images,image=>image.decode())));
  const inlineRects = await page.locator('img').evaluateAll(nodes => nodes.map(node => {
    const {x,y,width,height,bottom}=node.getBoundingClientRect();
    return {x,y,width,height,bottom};
  }));
  assert.deepEqual(inlineRects.slice(0,2).map(r=>[r.x,r.width,r.height,r.bottom]),[[0,10,4,24],[10,4,24,24]]);
  assert.equal(inlineRects[2].x,0);
  assert.equal(inlineRects[3].x,0);
  assert(inlineRects[3].y>inlineRects[2].y);
  console.log('Chrome matched ten block rectangles, two wrap cases, four CDP node-handle round trips, four horizontal-margin models, five bordered models, six box-sizing models, six size-limit models, four replaced-image rectangles, and inline raster baseline and wrap relationships.');
  await page.setContent(await readFile(new URL('../fixtures/text-alignment.html',import.meta.url),'utf8'));
  const alignment = await page.evaluate(() => {
    const groups = [
      ['start','Start','left'], ['center','Center','center'], ['right','Right','right'],
      ['lines','FirstSecond','right'], ['lines','ThirdWord','right'], ['lines','Fourth','right'],
      ['inherited','Inherited','center'], ['override','Override','left'],
    ];
    return groups.map(([id,word,edge]) => {
      const box = document.getElementById(id);
      const text = [...box.childNodes].find(n => n.nodeType===3 && n.data.includes(word));
      const from = text.data.indexOf(word);
      const range = document.createRange();
      range.setStart(text,from);range.setEnd(text,from+word.length);
      const r=range.getBoundingClientRect(), b=box.getBoundingClientRect(), css=getComputedStyle(box);
      const left=b.left+parseFloat(css.borderLeftWidth)+parseFloat(css.paddingLeft);
      const right=b.right-parseFloat(css.borderRightWidth)-parseFloat(css.paddingRight);
      const gap=edge==='left'?r.left-left:edge==='right'?right-r.right:((right+left)-(r.right+r.left))/2;
      return [word,gap,r.top];
    });
  });
  assert(alignment.every(([,gap])=>Math.abs(gap)<1), JSON.stringify(alignment));
  assert.equal(alignment[4][2]-alignment[3][2],24);
  assert.equal(alignment[5][2]-alignment[4][2],24);
  console.log('Chrome reference matched 8 line alignment relationships, including wrap, explicit breaks and inheritance.');
  await page.setContent(await readFile(new URL('../fixtures/white-space.html',import.meta.url),'utf8'));
  const whiteSpace = await page.evaluate(() => Array.from(
    document.querySelectorAll('.case'), box => {
      const positions=[];
      const walker=document.createTreeWalker(box,NodeFilter.SHOW_TEXT);
      while(walker.nextNode()) {
        const node=walker.currentNode;
        for(const word of node.data.matchAll(/\S+/g)) {
          const range=document.createRange();
          range.setStart(node,word.index);range.setEnd(node,word.index+word[0].length);
          const rect=range.getBoundingClientRect();
          positions.push([rect.x,rect.y]);
        }
      }
      return [box.id,positions.map(([x,y])=>[x>positions[0][0],Math.round(y-positions[0][1])])];
    }));
  assert.deepEqual(Object.fromEntries(whiteSpace),{
    normal:[[false,0],[false,24]], nowrap:[[false,0],[true,0],[false,24]],
    inherited:[[false,0],[true,0]], reset:[[false,0],[false,24]],
    unset:[[false,0],[true,0]], forced:[[false,0],[true,0]],
  });
  console.log('Chrome matched six white-space cases, including no-wrap inheritance and explicit breaks.');

  await page.setViewportSize({width:800,height:600});
  await page.setContent('<style>body{margin:0;scroll-behavior:auto}</style>'
    + '<div style="height:760px"></div><input id="below"><div style="height:720px"></div>');
  const scrollCDP=await page.context().newCDPSession(page);
  const {root:scrollRoot}=await scrollCDP.send('DOM.getDocument',{depth:0});
  const {nodeId:below}=await scrollCDP.send('DOM.querySelector',{nodeId:scrollRoot.nodeId,selector:'#below'});
  const beforeScroll=(await scrollCDP.send('DOM.getBoxModel',{nodeId:below})).model.border;
  assert(beforeScroll[1]>=600);
  await page.mouse.move(100,84);
  await page.mouse.wheel(0,640);
  await page.waitForFunction(()=>window.scrollY===640,{},{timeout:2000});
  const metrics=await scrollCDP.send('Page.getLayoutMetrics');
  const afterScroll=(await scrollCDP.send('DOM.getBoxModel',{nodeId:below})).model.border;
  assert.equal(metrics.cssLayoutViewport.pageY,640);
  for(let i=0;i<8;i++) assert.equal(beforeScroll[i]-afterScroll[i],i%2===1?640:0);
  await page.mouse.click(afterScroll[0]+4,afterScroll[1]+6);
  assert(await page.evaluate(()=>document.activeElement.id==='below'));
  await scrollCDP.detach();
  console.log('Chrome confirmed document-space root offset, viewport-relative box quads, and post-scroll input clicks.');

} finally {
  await browser.close();
}
