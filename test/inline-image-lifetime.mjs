import assert from 'node:assert/strict';
import { colors } from '../tools/reference-png.mjs';

// Keep an attached and a detached image alive while replacing a third.
// A fragment changes the cache key without changing PNG bytes.
export async function inlineImageLifetime({page, context, reference}) {
  await page.setViewportSize({width:96,height:32});
  await page.setContent('<!doctype html><style>body{margin:0}img{float:left;width:32px;height:32px}</style><body></body>');
  const cached = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 320; canvas.height = 200;
    const ctx = canvas.getContext('2d');
    const png = color => {
      ctx.fillStyle = color;
      ctx.fillRect(0,0,320,200);
      return canvas.toDataURL();
    };
    window.blue = png('#13579b') + '#kept';
    window.green = png('#28ac51');
    window.loads = 0;
    window.load = async (img, url) => {
      const ready = new Promise((resolve,reject) => {
        img.onload = () => { loads++; resolve(); };
        img.onerror = () => reject(new Error('inline image failed'));
      });
      img.src = url;
      const immediate = img.complete;
      await Promise.all([img.decode(),ready]);
      if (!img.complete || img.naturalWidth!==320 || img.naturalHeight!==200 || img.currentSrc!==url)
        throw new Error('wrong decoded image or URL');
      return immediate;
    };
    window.first = document.body.appendChild(new Image());
    window.saved = new Image();
    window.tile = document.body.appendChild(new Image());
    window.copy = document.body.appendChild(new Image());
    await load(first,blue);
    return load(saved,blue);
  });
  // Six images exceed the inline byte budget well before the entry limit.
  await page.evaluate(async () => {
    for (let i=0; i<6; i++) await load(tile,green+'#'+i);
  });
  const reloaded = await page.evaluate(() => load(copy,blue));
  for (let b=1; b<16; b++) {
    await page.evaluate(async b => {
      for (let i=0; i<6; i++) await load(tile,green+'#'+(6*b+i));
    },b);
  }
  const check = async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const ctx = document.createElement('canvas').getContext('2d');
      await saved.decode();
      ctx.drawImage(saved,0,0);
      return [first.currentSrc===blue, copy.currentSrc===blue, tile.currentSrc===green+'#95',
        loads, ...ctx.getImageData(2,2,1,1).data];
    }), [true,true,true,99,19,87,155,255]);
    const rgb = colors(await page.screenshot(),96,32);
    for (let i=0; i<96*32; i++)
      assert.equal(rgb.readUIntBE(3*i,3), i%96>=32 && i%96<64 ? 0x28ac51 : 0x13579b);
  };
  await check();
  if (reference) return;
  const client = await context.newCDPSession(page);
  try {
    const {targetInfo:{targetId}} = await client.send('Target.getTargetInfo');
    const stats = await client.send('Kitesurf.getMemoryStats',{targetId});
    await client.send('Network.clearBrowserCache');
    await check();
    assert.equal(cached,true,'same URL should be an immediate hit');
    assert.equal(reloaded,false,'the first inline bitmap should have been evicted');
    // Allow ordinary collection lag without retaining the entire series.
    assert.ok(stats.imageBytes < 48*320*200*4, 'retained image bytes '+stats.imageBytes);
  } finally { await client.detach(); }
}
