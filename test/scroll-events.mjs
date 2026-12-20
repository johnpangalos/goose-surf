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
    for (const offset of [120, 240, 120]) {
      if (offset === 240) await page.evaluate(() => chosen.before(document.createElement('div')));
      await frames(page, 6);
      const trace = await page.evaluate(() => window.trace.splice(0));
      console.log('#42 re-snap', horizontal ? 'x' : 'y', offset, JSON.stringify(trace));
      assert.deepEqual(trace, [['scroll', true, offset], ['scrollend', true, offset]]);
      if (offset === 240) await page.evaluate(() => chosen.previousElementSibling.remove());
    }
  }
}
