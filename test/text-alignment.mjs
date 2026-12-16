// Compare live changes in line geometry, painted cells and caret offsets.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { gitRev, loadManifest } from './manifest.mjs';
import { colors } from '../tools/reference-png.mjs';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
assert(process.env.CHROMIUM, 'Set CHROMIUM to the pinned headless shell');
const { chromium } = createRequire(deps + '/package.json')('playwright-core');
const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
assert.equal(gitRev(root), loadManifest().revisions.wpt);
const font = (await readFile(join(root, 'fonts/Ahem.ttf'))).toString('base64');

async function measure(browser, reference) {
  const page = await browser.newPage();
  try {
    await page.setContent(`<!doctype html><style>
      @font-face { font-family: Ahem; src: url(data:font/ttf;base64,${font}) }
      body { margin: 0 }
      div { font: 20px/1 Ahem; width: 200px; }
    </style><main><div>XX XX XX XX XX XX</div></main>`);
    return await page.evaluate(async reference => {
      const box = document.querySelector('div');
      await document.fonts.ready;
      const out = {};
      function record(key) {
        const s = getComputedStyle(box), range = document.createRange(), positions = [];
        for (const n of box.childNodes) if (n.nodeType === 3) {
          for (let i = 0; i < n.length; i++) if (n.data[i] !== ' ') {
            range.setStart(n, i);
            range.setEnd(n, i+1);
            const r = range.getBoundingClientRect();
            positions.push([r.x,r.y,r.width]);
          }
        }
        out[key] = [s.textAlign,s.textAlignLast,positions];
      }
      for (const dir of ['ltr','rtl']) {
        box.dir = dir;
        for (const br of [false,true]) {
          box.innerHTML = br ? 'XX XX<br>XX XX' : 'XX XX XX XX XX';
          for (const align of ['start','center','justify']) {
            box.style.textAlign = align;
            for (const last of ['auto','start','end','left','right','center','justify']) {
              box.style.textAlignLast = last;
              record([dir,br,align,last].join('/'));
            }
          }
        }
      }
      box.dir = 'ltr';
      box.innerHTML = '東京<br>京城';
      box.style.cssText = 'font: 20px/1 monospace; text-align-last:justify';
      record('ja');
      box.textContent = 'XX XX XX XX XX';
      // Chromium lacks the shorthand value and text-align-all. Use
      // equivalent declarations in that browser to check both lines.
      box.style.cssText = reference ? 'text-align:justify;text-align-last:justify' : 'text-align:justify-all';
      record('all');
      box.style.cssText = reference ? 'text-align:center;text-align-last:right' : 'text-align-last:right;text-align-all:center';
      record('all-center');
      box.parentElement.style.cssText = 'direction:rtl;text-align-last:end';
      // The end of an RTL parent is physically on the left. Compare
      // against that edge even when the child is explicitly LTR.
      box.style.cssText = reference ? 'text-align-last:left' : 'text-align-last:match-parent';
      record('parent');
      box.parentElement.style.direction = 'ltr';
      if (reference) box.style.textAlignLast = 'right';
      record('parent-flipped');
      return out;
    },reference);
  } finally { await page.close(); }
}

async function controls(browser) {
  const page = await browser.newPage({viewport:{width:240,height:160}});
  try {
    await page.setContent(`<!doctype html><style>
      @font-face { font-family: Ahem; src: url(data:font/ttf;base64,${font}) }
      body {margin:0}
      textarea {display:block; font:20px/1 Ahem; border:0; margin:0; padding:0;
        width:80px;height:40px;resize:none;overflow:hidden;text-align:justify}
    </style><textarea>X X X</textarea>
    <textarea style="text-align-last:justify">X X</textarea>
    <textarea style="text-align-last:end">X X</textarea>
    <textarea dir=rtl style="text-align-last:start">XX</textarea>`);
    const hits = await page.evaluate(async () => {
      await document.fonts.load('20px Ahem');
      await document.fonts.ready;
      return [...document.querySelectorAll('textarea')].map((el,i) => {
        const offsets = [5,15,25,35,45,55,65,75].map(x => {
          const p = document.caretPositionFromPoint(x, 40*i+10);
          return [p?.offsetNode === el, p?.offset];
        });
        return [el.scrollWidth, el.scrollHeight, offsets];
      });
    });
    const rgb = colors(await page.screenshot(),240,160);
    const grid = [];
    for (let y=10; y<160; y+=20) {
      let row = '';
      for (let x=10; x<80; x+=20) row += rgb[3*(y*240+x)] < 128 ? 'X' : '.';
      grid.push(row);
    }
    return {hits,grid};
  } finally {await page.close();}
}

// Report the pinned reftest separately. Do not treat either browser's
// fallback for an unexpandable line as the reference for the other.
async function inspectFallback(browser, name) {
  const page = await browser.newPage({viewport:{width:800,height:600}});
  const file = 'text-align-last-justify-block-in-inline';
  const base = join(root, 'css/css-text/text-align');
  try {
    let first;
    for (const path of [file+'.html', 'reference/'+file+'-ref.html']) {
      const source = await readFile(join(base,path),'utf8');
      const css = `@font-face{font-family:Ahem;src:url(data:font/ttf;base64,${font})}`;
      await page.setContent(source.replace('/fonts/ahem.css','data:text/css,'+encodeURIComponent(css)));
      const origin = await page.evaluate(async () => {
        await document.fonts.load('20px Ahem');
        await document.fonts.ready;
        const r = document.querySelector('.container').getBoundingClientRect();
        return [r.left,r.top];
      });
      const pixels = colors(await page.screenshot(),800,600);
      const lines = [10,30,50].map(y => {
        let row = '';
        for (let x=10; x<200; x+=20) {
          const index = 3*((origin[1]+y)*800 + origin[0]+x);
          row += pixels[index] < 128 ? 'X' : '.';
        }
        return row;
      });
      console.log(name,path,lines.join(' '));
      if (first) {
        let diff = 0;
        for (let i=0; i<pixels.length; i+=3) {
          if (pixels[i] !== first[i] || pixels[i+1] !== first[i+1] || pixels[i+2] !== first[i+2]) diff++;
        }
        console.log(name,diff,'different pixels');
      }
      first = pixels;
    }
  } finally { await page.close(); }
}

const host = spawn(process.env.KS_HOST || 'out/ks-serve', ['--port','0'], {stdio:['ignore','pipe','inherit']});
let goose, chrome;
try {
  const lines = createInterface({input:host.stdout});
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  assert(endpoint, 'No browser endpoint from host');
  goose = await chromium.connectOverCDP(endpoint);
  chrome = await chromium.launch({executablePath:process.env.CHROMIUM});
  assert.equal(chrome.version(),'159.0.8154.6');
  const expected = await measure(chrome,true);
  const actual = await measure(goose,false);
  assert.equal(Object.keys(expected).length,89);
  for (const [key,value] of Object.entries(expected)) assert.deepEqual(actual[key],value,key);
  console.log('85 alignment states match Chromium directly and 4 match explicit references');
  const controlsExpected = await controls(chrome);
  assert.deepEqual(controlsExpected.grid, ['X..X','X...','X..X','....','.X.X','....','..XX','....']);
  assert.deepEqual(await controls(goose),controlsExpected);
  console.log('4 textareas match Chromium in visible cells, scroll dimensions and 32 caret hits');
  if (process.argv.includes('--fixtures')) {
    await inspectFallback(goose,'Goose');
    await inspectFallback(chrome,'Chromium');
  }
} finally {
  await Promise.allSettled([chrome?.close(),goose?.close()]);
  host.kill();
}
