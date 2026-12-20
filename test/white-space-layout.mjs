// Compare actual painted cells and range geometry in the two browsers.
// A passing reference test can hide a problem shared by both pages.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { extname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { gitRev, loadManifest } from './manifest.mjs';
import { colors } from '../tools/reference-png.mjs';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/package.json')('playwright-core');
assert(process.env.CHROMIUM, 'Set CHROMIUM to the pinned headless shell');
const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
assert.equal(gitRev(root), loadManifest().revisions.wpt);
const font = (await readFile(join(root, 'fonts/Ahem.ttf'))).toString('base64');
const mono = (await readFile(join(root, 'fonts/hasubi-mono/HasubiMono-Regular.woff2'))).toString('base64');

async function measure(browser) {
  const width = 720, height = 540;
  const page = await browser.newPage({viewport:{width,height}});
  try {
    await page.setContent(`<!doctype html><style>
      @font-face { font-family: Ahem; src: url(data:font/ttf;base64,${font}) }
      @font-face { font-family: Hasubi; src: url(data:font/woff2;base64,${mono}) }
      body { margin: 0 }
      div, textarea { font: 20px/1 Ahem; border: 0; padding: 0; margin: 0; display: block }
      .grid { width: 3ch; height: 60px; overflow: auto; position: absolute;
              resize: none; overflow-wrap: normal; direction: rtl; white-space: break-spaces }
    </style>`);
    const geometry = await page.evaluate(async () => {
      const box = document.body.appendChild(document.createElement('div'));
      box.textContent = 'X';
      await document.fonts.ready;
      const range = document.createRange();
      const position = (node, i) => {
        range.setStart(node,i);
        range.setEnd(node,i+1);
        const r = range.getBoundingClientRect();
        return [r.x, r.y, r.width];
      };
      box.style.cssText = 'white-space:pre-wrap;width:5ch;overflow:auto';
      box.innerHTML = '<span style="background:orange">12345 678</span>';
      const text = box.firstChild.firstChild;
      const trailing = [box.scrollWidth,position(text,5),position(text,6)];
      box.innerHTML = '123<span style="background:orange">        </span>678';
      const run = [box.scrollWidth,position(box.lastChild,0)];
      box.style.cssText = 'white-space:pre-wrap;text-align:justify;width:4ch';
      box.textContent = 'X X X';
      const justify = [box.scrollWidth,position(box.firstChild,2),position(box.firstChild,4)];
      const tabs = [];
      box.style.cssText = 'white-space:pre;tab-size:4;width:20ch';
      box.innerHTML = '<span style="float:inline-start;height:1em"></span>a\tb';
      for (const dir of ['ltr','rtl']) {
        box.dir = dir;
        for (const size of [0,2,4,0]) {
          box.firstChild.style.width = size + 'ch';
          tabs.push(position(box.lastChild,2));
        }
      }
      // Hasubi covers the original Arabic letters, but lacks their
      // isolated presentation forms. Each letter must keep its cell.
      box.dir = 'ltr';
      box.style.cssText = 'font:24px/30px Hasubi;width:7ch';
      box.textContent = 'A B ا ب';
      await document.fonts.ready;
      const mixed = [box.offsetWidth,box.offsetHeight];
      for (let i=0; i<box.textContent.length; ++i) {
        const [x,,advance] = position(box.firstChild,i);
        mixed.push([x,advance]);
      }
      box.remove();
      return {trailing,run,justify,tabs,mixed};
    });
    const grid = await page.evaluate(async () => {
      const rows = [];
      // A soft wrap after a space and a space at paragraph end
      // resolve differently in a right-to-left paragraph.
      for (const [j,line] of ['XXX X','XXX  X','XX X','XXXX','XXX ','XX  X','XX  ','X X X'].entries()) {
        for (const [i,tag] of ['div','textarea'].entries()) {
          for (const [k,align] of ['left','right','center'].entries()) {
            const x = (i*3+k)*120, y = j*60;
            const el = document.createElement(tag);
            el.className = 'grid';
            el.style.cssText = 'left:'+x+'px;top:'+y+'px;text-align:'+align;
            el.textContent = line;
            document.body.append(el);
            rows.push({el,x,y,line,tag,align});
          }
        }
      }
      await document.fonts.ready;
      return rows.map(({el,...rest}) => ({...rest,scrollWidth:el.scrollWidth,scrollHeight:el.scrollHeight}));
    });
    const pixels = colors(await page.screenshot(),width,height);
    for (const row of grid) {
      row.ink = '';
      for (const y of [10,30,50]) for (const x of [10,30,50]) {
        row.ink += pixels[3*((row.y+y)*width+row.x+x)] < 128 ? 'X' : '.';
      }
    }
    return {geometry,grid};
  } finally { await page.close(); }
}

// Chromium 159 lacks white-space-trim. For the geometry reference,
// remove the spaces explicitly and measure the same surviving letter.
async function trimLayout(browser, reference) {
  const page = await browser.newPage();
  try {
    await page.setContent(`<!doctype html><style>
      @font-face { font-family: Ahem; src: url(data:font/ttf;base64,${font}) }
      body { margin: 0; font: 20px/1 Ahem }
      div { width: max-content }
      .winner { white-space-trim: discard-before !important }
      .both { white-space-trim: var(--edges) }
      .outer { white-space-trim: discard-after }
      .use { white-space-trim: inherit }
      .inner { white-space: preserve discard-inner }
    </style><div>A <span>B</span> C</div>`);
    return await page.evaluate(async reference => {
      await document.fonts.ready;
      const row = document.querySelector('div');
      const el = row.querySelector('span');
      const result = [];
      const range = document.createRange();
      function check(trim, before, after) {
        if (reference) {
          row.firstChild.data = before;
          row.lastChild.data = after;
          el.textContent = 'B';
        } else {
          const value = getComputedStyle(el).whiteSpaceTrim;
          if (value !== trim) throw Error('Expected ' + trim + ', got ' + value);
          if (row.firstChild.data !== 'A ' || row.lastChild.data !== ' C') throw Error('Changed outer text');
        }
        const start = el.firstChild.data.indexOf('B');
        range.setStart(el.firstChild,start);
        range.setEnd(el.firstChild,start+1);
        const r = range.getBoundingClientRect();
        result.push([row.offsetWidth,row.offsetHeight,r.left,r.top,r.width,range.toString()]);
      }
      check('none','A ',' C');
      el.className = 'winner';
      el.style.whiteSpaceTrim = 'discard-after';
      check('discard-before','A',' C');
      el.className = '';
      check('discard-after','A ','C');
      el.style.whiteSpace = 'normal';
      check('none','A ',' C');
      el.style.cssText = '';
      row.style.setProperty('--edges','discard-after discard-before');
      el.className = 'both';
      check('discard-before discard-after','A','C');
      row.className = 'outer';
      el.className = 'use';
      check('discard-after','A ','C');
      el.className = '';
      check('none','A ',' C');
      el.className = 'inner';
      el.textContent = '  B\n ';
      check('discard-inner','A ',' C');
      if (!reference && el.textContent !== '  B\n ') throw Error('Changed inner text');
      return result;
    },reference);
  } finally { await page.close(); }
}

function differentPixels(image,reference) {
  const pixels = [];
  for (let i=0; i<image.length; i+=3) {
    if (image[i]!==reference[i] || image[i+1]!==reference[i+1] || image[i+2]!==reference[i+2]) {
      pixels.push(i/3);
    }
  }
  return pixels;
}

// Keep exactly the same text nodes while changing only color and the font.
// The leading range must equal a standalone digit even in proportional
// fallback, where the WPT's (digit + space + digit)/3 need not equal it.
async function checkRangeFont(page,name) {
  await page.setContent(`<!doctype html><style>
    @font-face {font-family:RangeAhem;src:url(data:font/ttf;base64,${font})}
    body {margin:0;font:20px/20px serif}
    .styled>div::first-line {color:red}
    .ready {font-family:RangeAhem,serif}
  </style>
  <div contenteditable>1 <span><div>2</div></span>2</div>
  <div contenteditable>1 <div>2</div>2</div>
  <div contenteditable>1 2</div>
  <div>1</div><div>12</div>`);
  const states = await page.evaluate(async () => {
    const r = document.createRange();
    const read = cls => {
      document.body.className = cls;
      return Array.from(document.querySelectorAll('body>div'), div => {
        r.selectNodeContents(div.firstChild);
        return r.getBoundingClientRect().width;
      });
    };
    const fallback = read('');
    const styled = read('styled');
    if (!(await document.fonts.load('20px RangeAhem')).length) throw Error('RangeAhem missing');
    await document.fonts.ready;
    return {fallback,styled,loaded:read('styled ready'),plain:read('ready'),again:read('')};
  });
  console.log(name, 'font states', JSON.stringify(states));
  const [nested,sibling,midline,digit,pair] = states.fallback;
  assert(digit > 0 && midline > pair && midline < 3*digit);
  assert.equal(nested,digit);
  assert.equal(sibling,digit);
  assert.deepEqual(states.styled,states.fallback);
  assert.deepEqual(states.again,states.fallback);
  assert.deepEqual(states.loaded,[20,20,60,20,40]);
  assert.deepEqual(states.plain,states.loaded);
  console.log(name, 'WPT normalization before / after', nested/(midline/3), states.loaded[0]/(states.loaded[2]/3));
}

// Load the original tests and reference over HTTP. Record direct observations
// separately from the WPT run, which uses a different browser launcher.
async function inspectFixtures(goose,chrome) {
  const dir = '/css/css-text/white-space/';
  const range = dir + 'trailing-space-before-block-in-inline-001.html';
  const page = dir + 'white-space-pre-wrap-trailing-spaces-021.html';
  const ref = dir + 'reference/white-space-pre-wrap-trailing-spaces-021-ref.html';
  const separators = [1,3,4].map(n => dir+'trailing-other-space-separators-00'+n+'.html');
  const green = dir+'reference/trailing-other-space-separators-001-ref.html';
  const files = new Map();
  for (const file of [range,page,ref,green,...separators,'/fonts/ahem.css','/fonts/Ahem.ttf',
    '/resources/testharness.js','/resources/testharnessreport.js']) {
    files.set(file,await readFile(join(root,file)));
  }
  const types = {'.ttf':'font/ttf','.css':'text/css','.js':'text/javascript','.html':'text/html'};
  const server = createServer((req,res) => {
    if (!files.has(req.url)) return res.writeHead(404).end();
    res.setHeader('content-type',types[extname(req.url)]);
    res.end(files.get(req.url));
  });
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const url = 'http://127.0.0.1:'+server.address().port;
  const viewport = {width:800,height:600};
  try {
    const observations = [];
    for (const [name,browser] of [['Goose',goose],['Chromium',chrome]]) {
      const p = await browser.newPage({viewport});
      const visit = async path => {
        const response = await p.goto(url+path);
        assert.equal(response.status(),200,path);
        await p.evaluate(() => document.fonts.ready.then(() => true));
      };
      try {
        await visit(range);
        const info = await p.evaluate(() => {
          const r = document.createRange();
          const widths = ['nested','sibling','midline'].map(id => {
            r.selectNodeContents(document.getElementById(id).firstChild);
            return r.getBoundingClientRect().width;
          });
          // The original script stores this denominator synchronously.
          const denominator = typeof characterWidth === 'number' ? characterWidth : null;
          return {widths,denominator,results:document.querySelector('#log')?.innerText.match(/\d+ (?:pass|fail)\b/gi)};
        });
        console.log(name, 'text ranges after font loading',JSON.stringify(info));
        assert.deepEqual(info.widths,[20,20,60]);
        await checkRangeFont(p,name);
        await visit(page);
        const scroll = await p.evaluate(() => {
          const box = document.getElementById('test');
          return [box.clientWidth,box.scrollWidth];
        });
        const image = colors(await p.screenshot(),800,600);
        await visit(ref);
        const reference = colors(await p.screenshot(),800,600);
        const mismatches = differentPixels(image,reference);
        observations.push({widths:info.widths,scroll,mismatches});
        console.log(name, 'client / scroll width',scroll,'different pixels',mismatches.length,
          'first and last pixel',mismatches[0],mismatches.at(-1));
        // Distinguish red exposed by an oversized line from green ink
        // extending beyond the reference. Both count in the WPT result.
        await visit(green);
        const shape = colors(await p.screenshot(),800,600);
        for (const path of separators) {
          await visit(path);
          const actual = colors(await p.screenshot(),800,600);
          const diff = differentPixels(actual,shape);
          const red = diff.filter(i => actual[3*i]===255 && !actual[3*i+1] && !actual[3*i+2]);
          const rows = new Set(diff.map(i => Math.floor(i/800)));
          console.log(name,path.split('/').pop(),diff.length,'different pixels on',rows.size,rows.size === 1 ? 'row,' : 'rows,',red.length,'red');
          if (browser === goose) assert.equal(red.length,0,path);
        }
      } finally { await p.close(); }
    }
    // Agreement here is independent of whether the reference matched.
    assert.deepEqual(observations[0],observations[1]);
  } finally { server.close(); }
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
  const expected = await measure(chrome);
  const actual = await measure(goose);
  assert.equal(expected.grid.length,48);
  assert.equal(expected.grid[0].ink,'XX.X.....');
  assert.deepEqual(expected.geometry.mixed.slice(0,2),[84,30]);
  for (const [key,value] of Object.entries(expected.geometry)) {
    assert.deepEqual(actual.geometry[key],value,key);
    console.log(key,JSON.stringify(value));
  }
  assert.deepEqual(actual.grid,expected.grid);
  console.log('48/48 RTL blocks and textareas match Chromium in visible cells and scroll dimensions');
  const trimmed = await trimLayout(chrome,true);
  assert.deepEqual(trimmed.map(x => x[0]),[100,80,80,100,60,80,100,100]);
  assert.deepEqual(await trimLayout(goose,false),trimmed);
  console.log('8 trimming states match explicitly spaced Chromium references in width, height and text ranges');
  if (process.argv.includes('--fixtures')) await inspectFixtures(goose,chrome);
} finally {
  await Promise.allSettled([chrome?.close(),goose?.close()]);
  host.kill();
}
