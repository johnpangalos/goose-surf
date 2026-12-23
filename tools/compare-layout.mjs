import assert from 'node:assert/strict';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { colors } from './reference-png.mjs';

// Compare offline page geometry and every RGB pixel against the pinned shell.
const root = fileURLToPath(new URL('../', import.meta.url));

// Some machines ask for hinted glyphs, whose bounds are other than ours.
const unhinted = {...process.env, FONTCONFIG_FILE: join(root, 'tools/unhinted-fonts.conf')};

// setContent replaces the markup but keeps global lexical bindings.
// Navigate after a scripted fixture so later scripts can redeclare names.
const scripted = html => /<script\b|\son[a-z]+\s*=/i.test(html);

export async function* capturePairs(cases, viewport, expression, runtime = join(root,'out'), {experimental = false, wptClient = false, fixed} = {}) {
  const [packageDir, chromePath] = process.argv.slice(2);
  assert(packageDir && chromePath, 'Pass pinned Playwright and Chrome paths');
  const pkg=resolve(packageDir), shell=resolve(chromePath);
  assert.equal(JSON.parse(await readFile(join(pkg,'package.json'),'utf8')).version,'1.65.1');
  assert.match(execFileSync(shell,['--version'],{encoding:'utf8'}),/159\.0\.8154\.6/);
  const args=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND',
    ...(experimental ? ['--enable-experimental-web-platform-features'] : [])];
  if (wptClient) {
    yield* hostedPairs(cases, viewport, expression, runtime, shell, args, fixed);
    return;
  }
  const { chromium } = await import(pathToFileURL(join(pkg,'index.mjs')));
  const browser = await chromium.launch({executablePath:shell,
    chromiumSandbox:process.env.KITESURF_REFERENCE_NO_SANDBOX!=='1',args,env:unhinted});
  try {
    const page=await browser.newPage({viewport});
    await page.route('**/*',r=>r.abort());
    let reset=false;
    for (const [label,html] of cases) {
      const input=[{t:'commit',url:'https://fixture.invalid/',html,metrics:{...viewport,deviceScaleFactor:1}},
        {t:'cdp',id:1,method:'Runtime.evaluate',params:{returnByValue:true,awaitPromise:true,expression}},
        {t:'cdp',id:2,method:'Page.captureScreenshot',params:{format:'png'}}];
      // Each fixture still starts in a fresh engine. Read its reply
      // while Chromium renders the same document.
      const run=new Promise((resolve,reject)=>{
        const child=execFile(join(runtime,'ks-engine'),[join(runtime,'assets')],
          {cwd:root,env:{},timeout:15000,maxBuffer:2_000_000,encoding:'utf8'},
          (error,stdout)=>error ? reject(error) : resolve(stdout));
        child.stdin.on('error',reject);
        child.stdin.end(input.map(x=>JSON.stringify(x)).join('\n')+'\n');
      });
      const reference=async () => {
        if (reset) await page.goto('about:blank');
        reset=scripted(html);
        await page.setContent(html);
        return [await page.evaluate(expression),await page.screenshot()];
      };
      const [stdout,[want,screenshot]]=await Promise.all([run,reference()]);
      const output=stdout.trim().split('\n').map(l=>JSON.parse(l));
      const reply=output.find(x=>x.id===1);
      assert(reply?.result&&!reply.result.exceptionDetails,JSON.stringify(output));
      const got=reply.result.result.value;
      const capture=output.find(x=>x.id===2);
      assert(capture?.result?.data,JSON.stringify(capture));
      const pixels=png=>colors(png,viewport.width,viewport.height);
      const actual=pixels(Buffer.from(capture.result.data,'base64'));
      const expected=pixels(screenshot);
      yield {label, got, want, actual, expected};
    }
  } finally { await browser.close(); }
}

// Playwright sets Page.setFontFamilies on Linux. Use the WPT client
// on both sides to isolate browser defaults. The live Goose host can
// also resolve system fonts that the standalone engine cannot load.
async function* hostedPairs(cases, viewport, expression, runtime, shell, args, fixed) {
  const upstream=resolve(process.env.KITESURF_SRC ?? '/tmp/ks-upstream/repo');
  const puppeteer=createRequire(join(upstream,'package.json'))('puppeteer-core');
  const host=spawn(join(runtime,'ks-serve'),['--port','0','--engine',resolve(runtime,'ks-engine'),'--assets',resolve(runtime,'assets')],{stdio:['ignore','pipe','inherit']});
  let goose, chrome;
  try {
    const lines=createInterface({input:host.stdout});
    const first=await lines[Symbol.asyncIterator]().next();
    const browserWSEndpoint=first.value?.match(/ws:\/\/\S+/)?.[0];
    assert(browserWSEndpoint,'No Goose browser endpoint');
    goose=await puppeteer.connect({browserWSEndpoint});
    chrome=await puppeteer.launch({executablePath:shell,headless:'shell',args,env:unhinted});
    const open=async browser=>{
      const page=await browser.newPage();
      await page.setViewport(viewport);
      await page.setRequestInterception(true);
      page.on('request',r=>r.abort());
      if (fixed !== undefined) {
        const session=await page.createCDPSession();
        await session.send('Page.setFontFamilies',{fontFamilies:{fixed}});
      }
      return page;
    };
    const pages=await Promise.all([open(goose),open(chrome)]);
    let reset=false;
    for (const [label,html,xml=false] of cases) {
      // setContent writes to the current document. XHTML needs a real
      // XML document for CDATA, and HTML needs a fresh document after it.
      const url=xml ? 'data:application/xhtml+xml;charset=utf-8;base64,'+Buffer.from(html).toString('base64') : null;
      const [[got,actual],[want,expected]]=await Promise.all(pages.map(async page=>{
        if (xml) {
          await page.goto(url);
          const valid=await page.evaluate(()=>document.contentType==='application/xhtml+xml' &&
            document.documentElement.localName==='html' && !document.querySelector('parsererror'));
          assert(valid,`Invalid XHTML document for ${label}`);
        } else {
          if (reset) await page.goto('about:blank');
          await page.setContent(html);
        }
        if (html.includes('data:font/ttf;base64,')) {
          const failed=await page.evaluate(async () => {
            await document.fonts.ready;
            return Array.from(document.fonts).filter(face=>face.status==='error').map(face=>face.family);
          });
          assert.deepEqual(failed,[],`Font load failed on ${label}: ${failed.join(', ')}`);
        }
        const boxes=await page.evaluate(expression);
        const pixels=colors(Buffer.from(await page.screenshot()),viewport.width,viewport.height);
        return [boxes,pixels];
      }));
      reset=xml || scripted(html);
      yield {label,got,want,actual,expected};
    }
  } finally {
    await Promise.allSettled([chrome?.close(),goose?.close()]);
    host.kill();
  }
}

export function pixelDiff(actual, expected, width, actualName='goose', expectedName='chromium') {
  assert.equal(actual.length, expected.length);
  // Keep the strict mismatch count. Also measure how far the colors
  // moved when e.g. a missing glyph acquires antialiased edges.
  let differentPixels=0, maxDelta=0, absoluteRgbDelta=0, first=null;
  // Inclusive bounds distinguish differences in the instructions above
  // a WPT fixture from changes to the layout below. Count both.
  let left=width, right=-1, bottom=-1;
  for (let i=0; i<actual.length; i+=3) {
    if (actual.readUIntBE(i,3) === expected.readUIntBE(i,3)) continue;
    differentPixels++;
    const x=i/3 % width;
    left=Math.min(left,x);
    right=Math.max(right,x);
    bottom=Math.floor(i/3 / width);
    first ??= {x, y:bottom,
      [actualName]:actual.toString('hex',i,i+3), [expectedName]:expected.toString('hex',i,i+3)};
    for (let c=i; c<i+3; c++) {
      const delta=Math.abs(actual[c]-expected[c]);
      maxDelta=Math.max(maxDelta,delta);
      absoluteRgbDelta+=delta;
    }
  }
  const bounds=first ? {left,top:first.y,right,bottom} : null;
  return {differentPixels,maxDelta,absoluteRgbDelta,first,bounds};
}

export async function compareLayout(cases, viewport, expression, runtime, {workers=1}={}) {
  assert(Number.isInteger(workers) && workers > 0);
  // Give each worker a separate Chromium instance. Join contiguous
  // slices in input order so the diagnostics stay reproducible.
  async function compareSlice(slice) {
    const failures=[];
    let seen=0;
    for await (const {label,got,want,actual,expected} of capturePairs(slice,viewport,expression,runtime)) {
      assert.equal(label,slice[seen++][0]);
      if (JSON.stringify(got)!==JSON.stringify(want)) failures.push({label,got,want});
      if (!actual.equals(expected)) failures.push({label,...pixelDiff(actual,expected,viewport.width)});
    }
    assert.equal(seen,slice.length);
    return failures;
  }
  const parts=await Promise.all(Array.from({length:workers},(_,i)=>
    compareSlice(cases.slice(Math.floor(i*cases.length/workers),Math.floor((i+1)*cases.length/workers)))));
  const failures=parts.flat();
  assert.equal(failures.length,0,JSON.stringify(failures,null,2));
}
