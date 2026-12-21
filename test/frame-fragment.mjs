// Run with node test/playwright-features.mjs frameFragment.
// HTML #scroll-to-the-fragment-identifier calls ancestor revealing before
// scrolling. See WPT the-details-element/auto-expand-details-element-fragment.html.
import assert from 'node:assert/strict';
import { colors } from '../tools/reference-png.mjs';

const shell = '<!doctype html><style>body{margin:8px}iframe{display:block;border:0}</style>';
const leaf = '<!doctype html><style>body{margin:0;background:white}summary{display:block;height:16px;background:red}' +
  '#target{height:32px;background:#064;color:white;font:16px/32px sans-serif}</style>';
const target = '<div id="target">Ready</div>';
const disclosure = '<details><summary id="section"><span id="caption">Section</span></summary><section>' +
  '<div style="height:128px"></div>' + target + '<div style="height:96px"></div></section></details>';
export const fragmentPages = {
  '/frame-root': shell + '<iframe width="176" height="96" src="/frame-middle"></iframe>',
  '/frame-middle': shell + '<iframe width="144" height="64" src="/frame-leaf"></iframe>',
  '/frame-static': leaf + target,
  '/frame-leaf': leaf + disclosure,
  '/frame-nested': leaf + '<details><summary>Outer</summary>' + disclosure +
    '<div style="height:96px"></div></details>',
};

export async function frameFragment({page},base) {
  await page.setViewportSize({width:200,height:120});
  let reference;
  const results = [];
  // Each starts with a loaded, closed disclosure. Targeting the inner
  // summary reveals the outer disclosure only. Reaching the body opens both.
  const cases = [
    {mode:'static',src:'/frame-static',hash:'',open:[],scroll:0},
    {mode:'summary',hash:'#caption',open:[false],scroll:0,summary:true},
    {mode:'hash',hash:'#target',open:[true],scroll:144},
    {mode:'load',src:'/frame-leaf?next',hash:'#target',open:[true],scroll:144},
    {mode:'nested summary',src:'/frame-nested',hash:'#section',open:[true,false],scroll:16,summary:true},
    {mode:'nested body',src:'/frame-nested',hash:'#target',open:[true,true],scroll:160},
  ];
  for (const test of cases) {
    const response = await page.goto(base+'/frame-root');
    assert.equal(response.status(),200);
    const state = await page.evaluate(async ({src,hash,summary}) => {
      const frame = frames[0].document.querySelector('iframe');
      const before = frame.contentDocument;
      const initial = [before.readyState,before.querySelector('details').open];
      if (src) {
        await new Promise(resolve => {
          frame.onload = resolve;
          frame.src = src + hash;
        });
      } else {
        await new Promise(resolve => {
          frame.contentWindow.addEventListener('hashchange',resolve,{once:true});
          frame.contentWindow.location.hash = hash;
        });
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
      const doc = frame.contentDocument, win = frame.contentWindow;
      // Measure the visible box. A closed disclosure may skip descendant layout.
      const node = doc.getElementById(summary ? 'section' : 'target');
      const {x,y,width,height} = node.getBoundingClientRect();
      return [initial,doc.readyState,doc !== before,win.location.hash,
        Array.from(doc.querySelectorAll('details'), d => d.open),node.textContent,
        [x,y,width,height],[scrollY,frames[0].scrollY,win.scrollY]];
    },test);
    const rgb = colors(await page.screenshot(),200,120);
    if (test.mode === 'static') reference = rgb;
    results.push([test.mode,state,rgb.equals(reference),rgb.readUIntBE((20*200+145)*3,3)]);
  }
  console.log('local frame fragment',JSON.stringify(results));
  for (const [i,[mode,state,match,pixel]] of results.entries()) {
    const {src,hash,open,scroll,summary} = cases[i];
    assert.deepEqual(state,[['complete',false],'complete',!!src,hash,open,summary?'Section':'Ready',
      [0,0,144,summary?16:32],[0,0,scroll]],mode);
    assert.equal(match,!summary,mode);
    assert.equal(pixel,summary?0xff0000:0x006644,mode);
  }
}
