import assert from 'node:assert/strict';
import { colors } from '../tools/reference-png.mjs';

const width = 320, height = 112;
const sheet = `<!doctype html><style>
  @font-face {font-family:Ahem;src:url(/fonts/Ahem.ttf)}
  body {margin:8px 20px;background:white;color:transparent;font:20px/60px Ahem}
  #ink {text-decoration:underline blue 4px;text-decoration-skip-ink:none;text-underline-offset:8px}
</style>`;

// Compare every pixel, including the gaps. A solid line at the wrong
// height or a blank pair of otherwise identical pages must fail.
function stripe(rgb, y, h, ...intervals) {
  const expected = Buffer.alloc(width * height * 3, 255);
  for (let row = y; row < y+h; row++) {
    for (const [left,right] of intervals)
      for (let x = left; x < right; x++) expected.writeUIntBE(255, (row*width+x)*3, 3);
  }
  if (!expected.equals(rgb)) {
    const at = Math.floor(expected.findIndex((v,i) => v !== rgb[i]) / 3);
    assert.fail(`Stripe at y=${y}, height=${h} differs at (${at%width},${Math.floor(at/width)})`);
  }
}

export async function decorationLines({page, reference}, base) {
  await page.setViewportSize({width,height});
  await page.goto(base + '/two');
  const capture = async () => {
    const box = await page.evaluate(async () => {
      const faces = await document.fonts.load('20px Ahem', 'X');
      if (faces.length !== 1 || faces[0].status !== 'loaded') throw Error('Ahem unavailable');
      await document.fonts.ready;
      const r = document.querySelector('#ink').getBoundingClientRect();
      return [r.x,r.y,r.width,r.height];
    });
    return {box, rgb:colors(await page.screenshot(),width,height)};
  };
  const show = async (style='', text='XXXXXX') => {
    await page.setContent(sheet + `<span id="ink" style="${style}">${text}</span>`);
    return capture();
  };
  const start = await show();
  assert.deepEqual(start.box,[20,28,120,20]);
  stripe(start.rgb,52,4,[20,140]);
  for (const [rule,y] of [['text-underline-position:under',57],
      ['text-underline-position:under;text-underline-offset:0px',49],['',52]]) {
    await page.evaluate(css => { document.querySelector('#ink').style.cssText = css; },rule);
    const live = await capture();
    const fresh = await show(rule);
    assert.deepEqual(live.box,start.box);
    assert.deepEqual(fresh.box,start.box);
    assert(live.rgb.equals(fresh.rgb), 'live and fresh ' + rule);
    stripe(fresh.rgb,y,4,[20,140]);
  }

  // Inline descendants keep the decorating font. A block re-establishes
  // the decoration using its local size, including percentage offsets.
  const relative = 'text-decoration-thickness:20%;text-underline-offset:40%';
  const large = await show(relative,'X<span style="font-size:40px">XX</span>X');
  stripe(large.rgb,58,4,[20,140]);
  await page.setContent(sheet + `<div id="ink" style="${relative}"><div style="font-size:40px">XX</div></div>`);
  stripe((await capture()).rgb,66,8,[20,100]);
  const raised = await show(relative,'X<span style="vertical-align:8px">XX</span>X');
  stripe(raised.rgb,60,4,[20,100]);
  const lowered = await show(relative,'X<span style="vertical-align:-8px">XX</span>X');
  stripe(lowered.rgb,52,4,[20,100]);
  const atomic = await show(relative,'XX<span style="display:inline-block">XX</span>XX');
  stripe(atomic.rgb,52,4,[20,60],[100,140]);

  // Both renderers round the pin's 2.7px to the nearest CSS pixel.
  stripe((await show('text-decoration-thickness:2.7px')).rgb,52,3,[20,140]);
  const split = 'XX<span>XX</span>XX';
  stripe((await show('text-decoration-inset:10px 20px',split)).rgb,52,4,[30,120]);
  stripe((await show('text-decoration-inset:-9px -12px',split)).rgb,52,4,[11,152]);
  for (const offset of [3,4,5]) {
    const ink = await show('text-decoration-skip-ink:auto;text-underline-offset:'+offset+'px','X X X');
    if (offset === 3) stripe(ink.rgb,47,4,[44,56],[84,96]);
    else stripe(ink.rgb,44+offset,4,[20,120]);
  }

  // Transparent tspan glyphs expose just the decorating text's paint.
  // A split and its reference could both pass by ignoring the insets.
  for (const [rule,h,left,right] of [
    ['',4,40,120], ['text-decoration-thickness:8px',8,40,120],
    ['text-decoration-inset:12px 20px',4,52,100], ['text-decoration-inset:-10px',4,30,130],
    ['text-decoration-inset:10%',4,48,112],
  ]) {
    for (const text of ['<tspan>XXXX</tspan>','<tspan>XX</tspan><tspan>XX</tspan>']) {
      await page.setContent(sheet + `<style>tspan{fill:transparent}</style>
        <svg width="280" height="100"><text x="20" y="50" id="ink" fill="blue"
          style="text-decoration-line:overline;${rule}">${text}</text></svg>`);
      const svg = await capture();
      assert.deepEqual(svg.box,[40,42,80,20]);
      stripe(svg.rgb,42-h,h,[left,right]);
    }
  }

  for (const style of ['wavy','dotted']) {
    const css = 'text-decoration-style:'+style+';text-decoration-thickness:7px';
    const flat = await show(css), nested = await show(css,split);
    assert.deepEqual(nested.box,flat.box);
    assert(flat.rgb.some(v => v < 128) && nested.rgb.some(v => v < 128));
    // Clip through a pattern, including part of a seven-pixel dot.
    await page.setContent(sheet + `<div style="width:60px;height:90px;white-space:nowrap"><span
      id="ink" style="${css}">XXXXXX</span></div>`);
    const visible = await capture();
    await page.evaluate(() => { document.querySelector('div').style.overflow = 'hidden'; });
    const clipped = await capture();
    const crop = Buffer.from(visible.rgb);
    for (let y = 0; y < height; y++) crop.fill(255,(y*width+80)*3,(y+1)*width*3);
    assert.deepEqual(clipped.box,visible.box);
    assert(clipped.rgb.some(v => v < 128),style+' disappeared when clipped');
    for (let y = 0; y < height; y++) {
      assert(clipped.rgb.subarray((y*width+80)*3,(y+1)*width*3).every(v => v === 255),
        style+' drew past the clip');
    }
    const cropped = clipped.rgb.equals(crop);
    const equal = nested.rgb.equals(flat.rgb);
    console.log(style,'continuous across the span',equal,'unchanged under clipping',cropped);
    // Chromium also fails the pinned dotted-continuity reference.
    if (!reference || style === 'wavy') {
      assert(equal,style+' restarts at an inline boundary');
      assert(cropped,style+' changed phase when clipped');
    }
  }
}
