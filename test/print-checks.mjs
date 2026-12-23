// Print the CSS fragmentation, printing and text trimming references in the rendering selection.
// Compare each browser to its own rendering of the supplied reference.
import { createHash } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { gitRev, loadManifest } from './manifest.mjs';
import { fragments, checkFragments, checkPrintedCase, assertSamePages, bands } from './print-fragments.mjs';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
const root = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
assert.equal(gitRev(root), loadManifest().revisions.wpt, 'Use the pinned WPT checkout');
const cases = (await readFile(new URL('../docs/rendering-checks.tsv', import.meta.url), 'utf8'))
  .split('\n').map(line => line.split('\t')[0])
  .filter(path => /^\/css\/(css-break|css-inline|printing)\/.*-print\.html$/.test(path));
if (cases.length !== 16) throw Error('Check the print selection, expected 16 fixtures');
const inventory = (await readFile(new URL('../docs/issue-wpt-6b154a0.tsv', import.meta.url), 'utf8'))
  .split('\n').filter(row => row.startsWith('#44\t')).map(row => row.split('\t')[1]);
const paper = inventory.filter(path => path.endsWith('-print.html'));
assert.equal(paper.length,15);
assert.deepEqual(cases.filter(path => paper.includes(path)).sort(),paper.sort());
// Use the recorded count for each positive pair, independently of
// agreement between an implementation and its own reference.
const [header, ...history] = (await readFile(new URL('../docs/fragmentation-print.tsv', import.meta.url), 'utf8'))
  .trim().split('\n').map(row => row.split('\t'));
const pageColumn = header.indexOf('d42676a pages');
assert(pageColumn >= 0);
const expectedPages = new Map(history.map(row => [row[0], Number(row[pageColumn].split('/')[0])]));
// The CSS Inline tests are outside the CSS Break report. Each has two
// fragments that meet at a single page boundary.
for (const path of paper) if (path.includes('/text-box-trim/')) expectedPages.set(path, 2);
for (const path of paper) assert(expectedPages.get(path) > 0, path);
const out = await mkdtemp('out/print-checks-');
console.log('PDFs and 96 dpi page images in', out);

async function print(browser, engine, file, name, source, paper) {
  const page = await browser.newPage();
  const prefix = join(out, name);
  try {
    let html = source ?? await readFile(file, 'utf8');
    // Keep an explicit-paper control. Each fixture declaring a size must
    // reproduce every sheet with no dimensions or margins passed by CDP.
    let [width,height] = paper ?? ['8.5in','11in'];
    let margin = '0.5in';
    if (/@page\s*\{\s*size:\s*5in 3in;\s*margin:\s*0\.5in;\s*\}/.test(html)) {
      width = '5in';
      height = '3in';
    } else if (/@page\s*\{\s*size:\s*400px;\s*margin:\s*0;\s*\}/.test(html)) {
      width = height = '400px';
      margin = '0';
    } else if (html.includes('@page')) throw Error('Check page size and margins in ' + file);
    if (html.includes('/fonts/ahem.css')) {
      const font = await readFile(join(root, 'fonts/Ahem.ttf'), 'base64');
      html = html.replace(/<link [^>]*href="\/fonts\/ahem.css"[^>]*>/,
        '<style>@font-face{font-family:Ahem;src:url(data:font/ttf;base64,' + font + ')}</style>');
    }
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    // Font readiness can precede Chromium's first paint. Let the initial
    // frame finish so both transfers see the same transformed layers.
    if (engine === 'chromium') {
      await page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))));
    }
    const screen = paper && await page.screenshot();
    await page.pdf({ path: prefix + '.pdf', width, height, printBackground: true,
      margin: { left: margin, right: margin, top: margin, bottom: margin } });
    const sheets = await raster(name);
    // Playwright uses ReturnAsStream. Print the same fixture through
    // the inline CDP reply and compare every raster, ignoring metadata.
    const session = await page.context().newCDPSession(page);
    try {
      const inches = size => parseFloat(size) / (size.endsWith('px') ? 96 : 1);
      const edge = inches(margin);
      const reply = await session.send('Page.printToPDF', {
        transferMode: 'ReturnAsBase64', printBackground: true,
        paperWidth: inches(width), paperHeight: inches(height),
        marginTop: edge, marginBottom: edge, marginLeft: edge, marginRight: edge,
      });
      if (!reply.data || reply.stream) throw Error('Expected inline PDF data for ' + file);
      await writeFile(prefix + '-inline.pdf', Buffer.from(reply.data, 'base64'));
      const inline = await raster(name + '-inline');
      assertSamePages(sheets, inline, name + ' inline vs streamed');
    } finally { await session.detach(); }
    if (html.includes('@page')) {
      await page.pdf({ path: prefix + '-css.pdf', preferCSSPageSize: true, printBackground: true });
      const css = await raster(name + '-css');
      assertSamePages(sheets, css, name + ' CSS vs explicit paper');
    }
    if (screen) assert(screen.equals(await page.screenshot()), name+' changed screen pixels after printing');
    return sheets;
  } finally { await page.close(); }
}

async function raster(name) {
  const prefix = join(out, name);
  if (process.argv.includes('--check-pdf')) execFileSync('qpdf',['--check', prefix+'.pdf']);
  execFileSync('pdftoppm', ['-r', '96', prefix + '.pdf', prefix]);
  const images = (await readdir(out)).filter(f => f.startsWith(name + '-') && /^\d+\.ppm$/.test(f.slice(name.length + 1)))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!images.length) throw Error('No pages rendered for ' + name);
  return Promise.all(images.map(f => readFile(join(out, f))));
}

// A matched pair of blank pages cannot tell us whether artwork survived.
// Print twice, checking foreground alpha, a print-only URL across a tile
// boundary, selectable text and restoration of the screen presentation.
async function artwork(browser, engine) {
  const page = await browser.newPage();
  try {
    const url = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 4;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = 'rgba(255,0,0,0.5)';
      ctx.fillRect(0,0,4,4);
      return canvas.toDataURL();
    });
    await page.setContent(`<style>
      @page {size: 640px 160px; margin: 0}
      body {margin:0}
      img {display:block; width:32px; height:32px}
      section {position:absolute; left:64px; top:0; display:inline-flex; writing-mode:vertical-rl}
      section span {content:url("${url}"); width:32px; height:32px}
      div {height:48px}
      @media print {div {background-image:url("${url}")}}
    </style><img src="${url}"><div></div>Printed text<section><span></span></section>`);
    for (const printBackground of [true,false]) {
      const name = engine + '-art-' + printBackground;
      const file = join(out,name + '.pdf');
      await page.pdf({path:file, preferCSSPageSize:true, printBackground});
      const images = await raster(name);
      if (images.length !== 1) throw Error('Unexpected page count in ' + name);
      const [ppm] = images;
      const header = /^P6\s+640\s+160\s+255\s/.exec(ppm.toString('ascii',0,64));
      if (!header) throw Error('Unexpected artwork size in ' + name);
      function pixel(x,y,pink) {
        const at = header[0].length + 3 * (640*y + x);
        const [r,g,b] = ppm.subarray(at,at+3);
        if (r < 250 || [g,b].some(c => Math.abs(c - (pink ? 127 : 255)) > 3))
          throw Error(`${name} at ${x},${y} has RGB ${r},${g},${b}`);
      }
      pixel(16,16,true);
      pixel(80,16,true); // CSS replacement images are foreground artwork too.
      for (const x of [0,511,512,639]) pixel(x,50,printBackground);
      const text = execFileSync('pdftotext',[file,'-'],{encoding:'utf8'});
      if (!text.includes('Printed text')) throw Error('Lost text in ' + name);
      if (await page.evaluate(() => getComputedStyle(document.querySelector('div')).backgroundImage !== 'none'))
        throw Error('Print styles leaked to screen in ' + name);
    }
    // Media queries use the requested printable area, even when @page
    // picks a different sheet. CSS viewport units follow the CSS sheet.
    await page.setContent(`<!doctype html><style>
      @page {size:10in; margin:2in}
      @media print and (orientation:landscape) and (width:4in) and (height:2in) {
        p::before {content:"normal"}
      }
      @media print and (aspect-ratio:2/1) and (width:2in) and (height:1in) {
        p::before {content:"scaled"}
      }
    </style><p></p>`);
    const margin = {left:'0.5in', right:'0.5in', top:'0.5in', bottom:'0.5in'};
    for (const [scale,expected] of [[1,'normal'],[2,'scaled']]) {
      const input = await page.pdf({preferCSSPageSize:true, width:'5in', height:'3in', margin, scale});
      const text = execFileSync('pdftotext',['-','-'],{input,encoding:'utf8'}).trim();
      if (text !== expected) throw Error(`${engine} at scale ${scale} expected ${expected}, got ${text}`);
    }
    // Print after a screen capture to catch reuse of screen-sized snapshots.
    // The nested document has its own image, soft mask and media query.
    const inner = `<!doctype html><style>
      body {margin:0} img {display:block;width:32px;height:32px}
      @media print and (width:96px) and (height:64px) {
        body {background:blue}
        body::after {content:"Nested"}
      }
    </style><img src="${url}">`;
    const outer = `<!doctype html><style>
      body {margin:0} iframe {display:block;border:0;width:100%;height:64px}
    </style><iframe src="data:text/html,${encodeURIComponent(inner)}"></iframe>Outer<img style="float:right;opacity:0.5" width="24" height="24" src="${url}">`;
    await page.setContent(`<!doctype html><style>
      @page {size:240px 160px;margin:0}
      body {margin:0} iframe {display:block;border:4px solid green;width:160px;height:96px}
      @media print {iframe {width:96px}}
    </style><iframe srcdoc="${outer.replaceAll('&','&amp;').replaceAll('"','&quot;')}"></iframe>
    <img width="32" height="32" src="${url}">`);
    await page.screenshot();
    const name = engine + '-frames';
    const file = join(out,name + '.pdf');
    await page.pdf({path:file, preferCSSPageSize:true, printBackground:true});
    const text = execFileSync('pdftotext',[file,'-'],{encoding:'utf8'});
    if (!text.includes('Nested') || !text.includes('Outer')) throw Error(name + ' lost frame text ' + text);
    const [ppm] = await raster(name);
    const header = /^P6\s+240\s+160\s+255\s/.exec(ppm.toString('ascii',0,64));
    if (!header) throw Error('Unexpected page size in ' + name);
    for (const [x,y,rgb] of [[16,16,[128,0,127]], [80,16,[0,0,255]], [110,16,[255,255,255]],
                              [88,80,[255,191,191]], [16,116,[255,127,127]]]) {
      const at = header[0].length + 3 * (240*y + x);
      const actual = ppm.subarray(at,at+3);
      if (actual.some((v,i) => Math.abs(v - rgb[i]) > 3)) throw Error(`${name} at ${x},${y} has RGB ${actual.join(',')}`);
    }
    if (await page.locator('iframe').evaluate(el => el.clientWidth) !== 160) throw Error(name + ' lost screen viewport');
    console.log(engine,'print artwork, text, media queries and nested frames passed');
  } finally { await page.close(); }
}

async function fixedMargins(browser, engine) {
  // Standard WPT print geometry with no change to the source documents.
  const paper = ['5in','3in'];
  const file = join(root,'css/css-position/position-fixed-overflow-print');
  const test = await print(browser,engine,file+'.html',engine+'-fixed',undefined,paper);
  const ref = await print(browser,engine,file+'-ref.html',engine+'-fixed-ref',undefined,paper);
  assert.equal(test.length,1);
  assertSamePages(ref,test,engine+' fixed overflow');
  const white = [[0,'ffffff']];
  for (const x of [47,48,239,240,431,432]) {
    const ink = x < 240 ? '800080' : '0000ff';
    const rows = x < 48 || x >= 432 ? white : [...white,[48,ink],[240,'ffffff']];
    assert.deepEqual(bands(test[0],x),[480,288,rows]);
  }
  // The left edge clips the first box. The second stays wholly inside.
  for (const mode of ['horizontal-tb','vertical-lr','vertical-rl']) {
    const source = `<!doctype html><style>
      :root {writing-mode:${mode}; print-color-adjust:exact}
      body {margin:0}
      div {position:fixed; top:32px; left:-16px; width:48px; height:64px; background:blue}
      div + div {left:128px; width:64px; background:green}
    </style><div></div><div></div>`;
    const [sheet,...rest] = await print(browser,engine,mode,engine+'-fixed-'+mode,source,paper);
    assert(sheet && !rest.length,mode+' sheet count');
    // Report the full margin separately. The Chromium PDF clip can
    // leave a one-column antialias fringe under Poppler at 96 dpi.
    const outside = [];
    for (let x=0;x<48;x++) {
      const rows = bands(sheet,x)[2];
      if (rows.some(([,rgb])=>rgb!=='ffffff')) outside.push([x,rows]);
    }
    console.log(engine,mode,'fixed ink in left margin',JSON.stringify(outside));
    if (engine==='goose') assert.deepEqual(outside,[],mode+' left margin');
    for (const x of [48,79,80,175,176,239,240]) {
      const ink = x>=48 && x<80 ? '0000ff' : x>=176 && x<240 ? '008000' : null;
      assert.deepEqual(bands(sheet,x),[480,288,ink ? [...white,[80,ink],[144,'ffffff']] : white],mode+' x='+x);
    }
  }
  console.log(engine,'fixed overflow WPT and in-bounds fills passed');
}

// Margin boxes live on the sheet, outside the document's page-area clip.
// A missing box must differ from a generated box with an empty string.
async function generatedMargins(browser, engine) {
  const page = await browser.newPage();
  const file = join(root,'css/css-page/margin-boxes/content-001-print');
  const options = {width:'5in', height:'3in', printBackground:true, preferCSSPageSize:true,
    margin:{left:'0.5in',right:'0.5in',top:'0.5in',bottom:'0.5in'}};
  async function capture(name, html, repeat=false) {
    const key = engine+'-margin-'+name;
    await page.setContent(html);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    if (engine === 'chromium')
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));
    const screen = await page.screenshot();
    await page.pdf({...options, path:join(out,key+'.pdf')});
    assert(screen.equals(await page.screenshot()), key+' changed screen pixels after printing');
    const sheets = await raster(key);
    if (repeat) {
      await page.pdf({...options, path:join(out,key+'-again.pdf')});
      assert(screen.equals(await page.screenshot()), key+' changed screen pixels after reprinting');
      assertSamePages(sheets,await raster(key+'-again'),key+' repeat print');
    }
    return {screen, sheets};
  }
  try {
    // Distinct in-flow page markers test order and detect accidental
    // reservation of extra space by otherwise ungenerated boxes.
    const markers = rules => `<!doctype html><style>
      @page {size:400px; margin:100px; ${rules}}
      body {margin:0; print-color-adjust:exact}
      div {height:40px; background:blue}
      div+div {break-before:page; background:green}
    </style><div></div><div></div>`;
    const plain = await capture('plain',markers(''));
    const off = await capture('off',markers(`
      @top-left {background:red}
      @top-right {content:none; background:red}
      @bottom-left {content:normal; background:red}`));
    assert(plain.screen.equals(off.screen),engine+' margin rules affected screen');
    assertSamePages(plain.sheets,off.sheets,engine+' non-generating margin rules');
    assert.equal(off.sheets.length,2);
    for (const [i,color] of ['0000ff','008000'].entries())
      assert.deepEqual(bands(off.sheets[i],150),[400,400,[[0,'ffffff'],[100,color],[140,'ffffff']]]);

    // Compare both prints of the same document with independent literal labels.
    const card = css => '<!doctype html><style>body{margin:0;print-color-adjust:exact}'+
      'div{height:40px;background:blue}div+div{break-before:page;background:green}'+css+'</style><div></div><div></div>';
    const top = label => `@top-center {text-align:left;vertical-align:top;content:${label}}`;
    const count = top('"Page " counter(page) " / " counter(pages)');
    async function numbers(name, css, first, second) {
      const literal = n => top(`"Page ${n} / 2"`);
      const result = await capture(name,card(css),true);
      const ref = await capture(name+'-ref',card(`@page{${literal(first)}} @page:left{${literal(second)}}`));
      assert.equal(result.sheets.length,2,name);
      assertSamePages(ref.sheets,result.sheets,engine+' '+name);
      for (const sheet of result.sheets) {
        assert.deepEqual(bands(sheet,0).slice(0,2),[480,288],name);
        const rgb = sheet.subarray(-480*288*3);
        assert(rgb.subarray(0,48*480*3).some(c=>c!==255),name+' missing label');
      }
    }
    await numbers('defaultNumbers',`@page{${count}}`,1,2);
    // Surf retains the previous value on overflow, like its element counters.
    // Chromium 159.0.8154.6 printed 1 and -1 on sheet two in run 50927650087.
    if (engine === 'goose') {
      await numbers('high',`@page{counter-increment:page 1;${count}} @page:first{counter-reset:page 2147483646}`,
        2147483647,2147483647);
      await numbers('low',`@page{counter-increment:page -1;${count}} @page:first{counter-reset:page -2147483647}`,
        -2147483648,-2147483648);

      // A margin set wins over its own reset and increment. Reading the same
      // name twice and then in another margin must not mutate the sheet.
      const labels = (a,b,c) => `@top-left{width:50%;content:${a}}
        @top-right{width:50%;content:${b}} @bottom-center{content:${c}}`;
      const isolated = await capture('scopes',card(`html{counter-reset:folio 10}
        @page{counter-increment:folio;
          @top-left{counter-reset:folio 2;counter-increment:folio;counter-set:folio 7}
          @top-right{counter-increment:folio folio}
          ${labels('counter(folio)','counter(folio) "/" counters(folio,".",decimal)','counter(folio)')}}`),true);
      const literal = await capture('scopes-ref',card(`@page{${labels('"7"','"13/13"','"11"')}}
        @page:left{${labels('"7"','"14/14"','"12"')}}`));
      assert.equal(isolated.sheets.length,2);
      assertSamePages(literal.sheets,isolated.sheets,'isolated margin counters');

      // An out-of-range increment is ignored before applying the next step.
      // Repeat the job to detect accidental retention of its root seed.
      await numbers('namedHigh',`html{counter-reset:folio 2147483647}
        @page{counter-increment:folio 1 folio -1;
          ${top('"Page " counter(folio) " / " counters(pages,".")')}}`,2147483646,2147483646);
    }

    // A static Grid reference places real text in the same 4em bands
    // without using generated content. 006 and 007 reuse 005's reference.
    for (const id of ['004','005','006','007','008','009','010','011','012','013']) {
      const key = 'content-'+id+'-print';
      const html = await readFile(join(dirname(file),key+'.html'),'utf8');
      const refId = id==='006' || id==='007' ? '005' : id;
      const href = 'content-'+refId+'-print-ref.html';
      assert(html.includes('<link rel="match" href="'+href+'">'));
      const scoped = Number(id)>=10;
      const result = await capture(key,html,scoped);
      const reference = await capture(key+'-ref',await readFile(join(dirname(file),href),'utf8'));
      const four = Number(id)>=8;
      assert.equal(result.sheets.length,four ? 4 : 3,key);
      assertSamePages(reference.sheets,result.sheets,engine+' '+key);
      // Guard against shared blank labels, including :first suppression.
      for (const [i,sheet] of result.sheets.entries()) {
        assert.deepEqual(bands(sheet,0).slice(0,2),[480,288],key);
        const rgb = sheet.subarray(-480*288*3);
        const hasInk = y => rgb.subarray(y*480*3,(y+64)*480*3).some(c=>c!==255);
        const numbered = id==='004' || i>0;
        assert.equal(hasInk(0),scoped ? id!=='010' : four ? i===0 : numbered,key+' header '+(i+1));
        assert.equal(hasInk(224),four || numbered,key+' footer '+(i+1));
      }
    }

    await page.setContent('<!doctype html>');
    const blank = await page.screenshot();
    const test = await capture('content',await readFile(file+'.html','utf8'));
    const ref = await capture('reference',await readFile(file+'-ref.html','utf8'));
    assert(blank.equals(test.screen),engine+' generated margin content on screen');
    assert.equal(ref.sheets.length,1);
    assertSamePages(ref.sheets,test.sheets,engine+' generated margin content');
    for (const [left,color] of [[100,'ff69b4'],[200,'ffff00']]) {
      assert.deepEqual(bands(test.sheets[0],left+80),[400,400,[[0,color],[100,'ffffff'],[300,'ffff00']]]);
      // Detect missing glyphs even if the reference also loses generated text.
      const rgb = test.sheets[0].subarray(-400*400*3);
      let ink = false;
      for (let y=0; y<100 && !ink; y++) for (let x=left; x<left+100; x++)
        if (rgb.readUIntBE(3*(400*y+x),3) === 0) ink = true;
      assert(ink,engine+' missing text at '+left);
    }
  } finally { await page.close(); }
}

// Contracts 157633783369: this Chromium PDF/reference pair differs in one
// scanline under our 96 dpi Poppler harness. This is a pinned observation,
// not an expected CSS result. Require it exactly, including the white source.
function chromiumColumnPages(version, ref, test) {
  assert.equal(version,'159.0.8154.6');
  assert.equal(ref.length,3);
  for (const image of [...ref,...test])
    assert.deepEqual(bands(image,0).slice(0,2),[480,288],'paged column dimensions');
  const second = Buffer.from(ref[1]);
  const start = second.length - 480*288*3 + (47*480+56)*3;
  const end = start + (424-56)*3;
  assert(second.subarray(start,end).every(byte=>byte===255),'expected white reference row');
  second.fill(Buffer.from('90ee90','hex'),start,end);
  const compare = pages => assertSamePages([ref[0],second,ref[2]],pages,'Chromium paged columns');
  compare(test);

  // Same count with the wrong colour or position must fail, as must a
  // missing row or a single extra pixel just beyond its right edge.
  for (const change of [
    image => { image[start+3] ^= 1; },
    image => image.copyWithin(start+3,start,end).fill(255,start,start+3),
    image => image.fill(255,start,end),
    image => { image[end] ^= 1; },
  ]) {
    const wrong = Buffer.from(test[1]);
    change(wrong);
    assert.throws(()=>compare([test[0],wrong,test[2]]),/sheet 2 has \d+ differing/);
  }
  console.log('Chromium print interop diagnostic',version,'sheet 2 [56,424) y=47 90ee90 vs ffffff');
}

// After the spanner, the pink column pair crosses a sheet boundary.
// Its gutter must survive both fragments, as in the independent blocks.
async function pagedColumns(browser, engine) {
  const dir = join(root,'css/css-multicol');
  const name = 'column-balancing-paged-001-print';
  const source = await readFile(join(dir,name+'.html'),'utf8');
  assert(source.includes('<link rel="match" href="'+name+'-ref.html">'));
  const paper = ['5in','3in'];
  const test = await print(browser,engine,join(dir,name+'.html'),engine+'-columns',source,paper);
  const ref = await print(browser,engine,join(dir,name+'-ref.html'),engine+'-columns-ref',undefined,paper);
  // Report the complete pair before the first strict failure. Keep all bytes local.
  const digest = bytes => createHash('sha256').update(bytes).digest('hex');
  const pdfHash = async suffix => digest(await readFile(join(out,engine+'-columns'+suffix+'.pdf')));
  console.log(engine,name,'test/ref PDF SHA256',await pdfHash(''),await pdfHash('-ref'));
  for (let i=0;i<Math.max(test.length,ref.length);i++) {
    const a = test[i], b = ref[i];
    const describe = img => img && [...bands(img,0).slice(0,2),digest(img)];
    const row = {sheet:i+1,test:describe(a),ref:describe(b)};
    if (a && b && row.test[0]===row.ref[0] && row.test[1]===row.ref[1]) {
      const [w,h] = row.test;
      const rgb = a.subarray(-w*h*3), want = b.subarray(-w*h*3);
      const sample = p => [p%w,Math.floor(p/w),rgb.toString('hex',p*3,p*3+3),want.toString('hex',p*3,p*3+3)];
      let left=w,top=h,right=0,bottom=0,last;
      row.pixels = 0;
      for (let p=0;p<w*h;p++) {
        if (rgb.readUIntBE(p*3,3)===want.readUIntBE(p*3,3)) continue;
        const x=p%w, y=Math.floor(p/w);
        row.first ??= sample(p);
        last=p;
        left=Math.min(left,x); top=Math.min(top,y);
        right=Math.max(right,x+1); bottom=Math.max(bottom,y+1);
        row.pixels++;
      }
      if (row.pixels) row.boundsExclusive=[left,top,right,bottom];
      if (row.pixels>1) row.last=sample(last);
    }
    console.log(engine,name,JSON.stringify(row));
  }
  assert.equal(test.length,3);
  if (engine==='chromium') {
    chromiumColumnPages(browser.version(),ref,test);
    // The extra green row must not stand in for a real gutter.
    assert(bands(ref[1],235)[2].some(([,color])=>color==='90ee90'),'missing reference gutter');
  } else assertSamePages(ref,test,engine+' '+name);
  for (const sheet of test.slice(1)) {
    // Sample inside the gap, clear of the central column rule.
    assert(bands(sheet,235)[2].some(([,color])=>color==='90ee90'),engine+' missing column gutter');
  }
}

// CSS2 pagination. The references use forced breaks instead of avoidance.
async function nestedKeeps(browser, engine) {
  const dir = join(root,'css/CSS2/pagination');
  const paper = ['5in','3in'];
  const refs = new Map();
  const render = (file,html) => print(browser,engine,join(dir,file),engine+'-'+basename(file,'.html'),html,paper);
  for (const id of ['block-6','block-10','block-11','block-12','block-13','float-2','float-3','float-4']) {
    const [kind,n] = id.split('-');
    const file = kind+'-page-break-inside-avoid-'+n+'-print.html';
    const ref = id==='float-2' ? 'float-page-break-inside-avoid-2-print-ref.html'
      : 'block-page-break-inside-avoid-'+(id==='block-13'?'8-':'')+'print-ref.html';
    const html = await readFile(join(dir,file),'utf8');
    assert(html.includes('<link rel="match" href="'+ref+'">'),file);
    if (!refs.has(ref)) refs.set(ref,await render(ref));
    const sheets = await render(file,html);
    assert.equal(sheets.length,id==='block-13'?3:2,file);
    assertSamePages(refs.get(ref),sheets,engine+' '+file);
  }

  // Both floats continue onto sheet two. The earlier one ends there,
  // so only sheet three loses its inset. Keep padding and margin intact.
  const continued = `<!doctype html><style>
    @page {size:5in 3in; margin:0.5in;}
    body {margin:0; padding-left:16px; print-color-adjust:exact}
    div {float:left; background:green; width:48px; height:240px}
    div+div {width:64px; height:432px; margin-left:8px; background:blue}
  </style><div></div><div></div>`;
  const pages = await render('continued-floats.html',continued);
  const stripe = (color,end) => [[0,'ffffff'],[48,color],[end,'ffffff']];
  const green = stripe('008000',240), blue = stripe('0000ff',240);
  const tail = stripe('0000ff',96), blank = [[0,'ffffff']];
  assert.deepEqual(pages.map(page=>[71,72,135,136,150].map(x=>bands(page,x)[2])),[
    [green,green,blue,blue,blue],
    [stripe('008000',96),stripe('008000',96),blue,blue,blue],
    [blank,tail,tail,blank,blank],
  ],engine+' continued floats');

  // Both sections exceed a fresh sheet. The inner one must split too,
  // keeping the smaller pair intact and pushing the trailing marker forward.
  const progress = `<!doctype html><style>
    @page {size:5in 3in; margin:0.5in;}
    body {margin:0; print-color-adjust:exact}
    section {break-inside:avoid}
    header {height:64px; background:blue}
    div {height:96px; background:green}
    div+div {background:purple}
    footer {height:48px; background:yellow}
  </style><section><section><header></header><section><div></div><div></div></section></section></section><footer></footer>`;
  const sheets = await render('oversized-inner.html',progress);
  assert.deepEqual(sheets.map(sheet=>bands(sheet,100)),[
    [480,288,[[0,'ffffff'],[48,'0000ff'],[112,'ffffff']]],
    [480,288,[[0,'ffffff'],[48,'008000'],[144,'800080'],[240,'ffffff']]],
    [480,288,[[0,'ffffff'],[48,'ffff00'],[96,'ffffff']]],
  ],engine+' oversized inner group');
}

async function check(browser, engine) {
  let counts = 0, exact = 0, positives = 0, different = 0;
  try {
    if (engine === 'chromium') assert.equal(browser.version(), '159.0.8154.6');
    await fixedMargins(browser,engine);
    await generatedMargins(browser,engine);
    await nestedKeeps(browser,engine);
    await pagedColumns(browser,engine);
    for (const [key,source] of Object.entries(fragments)) {
      const sheets = await print(browser, engine, key, engine+'-'+key, source);
      checkFragments(engine, key, sheets);
    }
    await artwork(browser, engine);
    for (const path of cases) {
      const file = join(root, path);
      const html = await readFile(file, 'utf8');
      const links = [...html.matchAll(/<link rel="(match|mismatch)" href="([^"]+)"/g)];
      if (links.length !== 1) throw Error('Expected one reference for ' + file);
      const name = engine + '-' + basename(file, '.html');
      const test = await print(browser, engine, file, name + '-test');
      const [, relation, href] = links[0];
      const reference = join(href.startsWith('/') ? root : dirname(file), href);
      const ref = await print(browser, engine, reference, name + '-ref');
      const changes = [];
      for (let i = 0; i < Math.max(test.length, ref.length); i++)
        if (!test[i] || !ref[i] || !test[i].equals(ref[i])) changes.push(i + 1);
      // A mismatch reference can differ only in page count, as when a
      // frameset overflows onto an otherwise blank second sheet.
      if (relation === 'mismatch') {
        if (changes.length) different++;
        console.log(name, test.length + '/' + ref.length, changes.length ? 'different as expected' : 'unexpected match');
        continue;
      }
      assert(paper.includes(path), 'Unknown print pair '+path);
      const count = expectedPages.get(path);
      assert.equal(test.length,count,name+' fixture page count');
      assert.equal(ref.length,count,name+' reference page count');
      checkPrintedCase(engine, path, test);
      positives++;
      if (test.length === ref.length) counts++;
      if (!changes.length) exact++;
      console.log(name, test.length + '/' + ref.length, changes.length ? 'different pages ' + changes.join(',') : 'exact');
    }
    if (positives !== 15) throw Error('Expected 15 match references and one mismatch');
    if (engine === 'goose' && exact + different !== cases.length) process.exitCode = 1;
    console.log(engine, counts + '/' + positives, 'page counts match,', exact + '/' + positives, 'exact,',
      different + '/' + (cases.length - positives), 'expected differences');
  } finally { await browser.close(); }
}

const command = process.argv.includes('--node') ? [process.execPath, 'host/ks-serve.mjs'] : [process.env.KS_HOST || 'out/ks-serve'];
const host = spawn(command[0], [...command.slice(1),'--port','0'], { stdio: ['ignore', 'pipe', 'inherit'] });
try {
  const lines = createInterface({ input: host.stdout });
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  if (!endpoint) throw Error('No browser endpoint from host');
  await check(await chromium.connectOverCDP(endpoint), 'goose');
} finally { host.kill(); }
if (process.env.CHROMIUM) {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, chromiumSandbox:true });
  await check(browser,'chromium');
}
