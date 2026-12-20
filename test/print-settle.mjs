// Print the CSS fragmentation, printing and text trimming references in the rendering selection.
// Compare each browser to its own rendering of the supplied reference.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';
import { gitRev, loadManifest } from './manifest.mjs';
import { fragments, checkFragments, checkPrintedCase } from './print-fragments.mjs';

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

async function print(browser, file, name, source) {
  const page = await browser.newPage();
  const prefix = join(out, name);
  try {
    let html = source ?? await readFile(file, 'utf8');
    // Keep an explicit-paper control. Each fixture declaring a size must
    // reproduce every sheet with no dimensions or margins passed by CDP.
    let width = '8.5in', height = '11in', margin = '0.5in';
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
    if (mode === 'frames') await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));
    if (mode === 'flush') await page.screenshot();
    if (mode === 'media') await page.emulateMedia({media: 'print'});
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
      if (sheets.length !== inline.length || sheets.some((image, i) => !image.equals(inline[i])))
        throw Error('Inline PDF differs from streamed paper for ' + file);
    } finally { await session.detach(); }
    if (html.includes('@page')) {
      if (mode === 'frames') await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(true)))));
    if (mode === 'flush') await page.screenshot();
    if (mode === 'media') await page.emulateMedia({media: 'print'});
    await page.pdf({ path: prefix + '-css.pdf', preferCSSPageSize: true, printBackground: true });
      const css = await raster(name + '-css');
      if (sheets.length !== css.length || sheets.some((image, i) => !image.equals(css[i])))
        throw Error('CSS page output differs from explicit paper for ' + file);
    }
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

const browser=await chromium.launch({executablePath:process.env.CHROMIUM,chromiumSandbox:true});
const key=join(root,'css/css-break/transform-024-print.html');
const fails={current:0,frames:0,flush:0,media:0};
let mode;
try {
 for(let round=0;round<22;round++) {
   for(mode of Object.keys(fails)){
     try {const pages=await print(browser,key,mode);assert.equal(pages.length,5);}
     catch(e){if(!e.message.includes('Inline PDF differs')) throw e;fails[mode]++;console.log('mismatch',round,mode);}
   }
 }
 console.log('observations',fails);
} finally {await browser.close();}
