// A loaded local child, then a fragment navigation in that same child.
// Compare the finished nested frame to a plainly visible static target.
import assert from 'node:assert/strict';
import { colors } from '../tools/reference-png.mjs';

const shell = '<!doctype html><style>body{margin:8px}iframe{display:block;border:0}</style>';
const leaf = '<!doctype html><style>body{margin:0;background:white}summary{display:block;height:16px;background:red}' +
  '#target{height:32px;background:#064;color:white;font:16px/32px sans-serif}</style>';
const target = '<div id="target">Ready</div>';
export const fragmentPages = {
  '/frame-root': shell + '<iframe width="176" height="96" src="/frame-middle"></iframe>',
  '/frame-middle': shell + '<iframe width="144" height="64" src="/frame-leaf"></iframe>',
  '/frame-static': leaf + target,
  '/frame-leaf': leaf + '<details><summary><span id="caption">Section</span></summary><section>' +
    '<div style="height:128px"></div>' + target + '<div style="height:96px"></div></section></details>',
};

export async function frameFragment({page},base) {
  await page.setViewportSize({width:200,height:120});
  let reference;
  const results = [];
  for (const mode of ['static','summary','hash','load']) {
    const response = await page.goto(base+'/frame-root');
    assert.equal(response.status(),200);
    const state = await page.evaluate(async mode => {
      const frame = frames[0].document.querySelector('iframe');
      const before = frame.contentDocument;
      const initial = [before.readyState,before.querySelector('details').open];
      if (mode === 'static' || mode === 'load') {
        await new Promise(resolve => {
          frame.onload = resolve;
          frame.src = mode === 'static' ? '/frame-static' : '/frame-leaf?next#target';
        });
      } else {
        await new Promise(resolve => {
          frame.contentWindow.addEventListener('hashchange',resolve,{once:true});
          frame.contentWindow.location.hash = mode === 'summary' ? 'caption' : 'target';
        });
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
      const doc = frame.contentDocument, win = frame.contentWindow;
      // Measure the visible box. A closed disclosure may skip descendant layout.
      const node = mode === 'summary' ? doc.querySelector('summary') : doc.getElementById('target');
      const details = doc.querySelector('details');
      const {x,y,width,height} = node.getBoundingClientRect();
      return [initial,doc.readyState,win.location.hash,details && details.open,node.textContent,
        [x,y,width,height],[scrollY,frames[0].scrollY,win.scrollY]];
    },mode);
    const rgb = colors(await page.screenshot(),200,120);
    if (mode === 'static') reference = rgb;
    results.push([mode,state,rgb.equals(reference),rgb.readUIntBE((20*200+145)*3,3)]);
  }
  console.log('local frame fragment',JSON.stringify(results));
  for (const [mode,state,match,pixel] of results) {
    const summary = mode === 'summary', plain = mode === 'static';
    assert.deepEqual(state,[['complete',false],'complete',plain?'':summary?'#caption':'#target',
      plain?null:!summary,summary?'Section':'Ready',summary?[0,0,144,16]:[0,0,144,32],[0,0,plain||summary?0:144]],mode);
    assert.equal(match,!summary,mode);
    assert.equal(pixel,summary?0xff0000:0x006644,mode);
  }
}
