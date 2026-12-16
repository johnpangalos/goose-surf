// Print the pinned CSS Page named-page, selector, cascade and size reftests.
// Compare page rasters within each browser, never across different font renderers.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { verifySuiteManifest } from './manifest.mjs';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
const checkout = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
if (process.env.VERIFY_MANIFEST) verifySuiteManifest('wpt', {
  checkout, upstream: resolve(process.env.KITESURF_SRC ?? '/tmp/ks-upstream/repo'), strict: true,
});
const root = join(checkout, 'css/css-page');
const cases = (await readdir(root)).filter(name =>
  /^(?:page-name|page-size|layers|pseudo-first|page-left-right|page-rule-specificity)-.*-print\.html$/.test(name)).sort();
if (cases.length !== 80) throw Error('Expected 80 CSS Page references');
// The pinned WPT runner uses 5 by 3 inches and half-inch margins.
// Keep an independent run with Playwright's default Letter setup.
const paper = process.argv.includes('--letter') ? {} : {
  width:'5in', height:'3in', margin:{top:'0.5in',right:'0.5in',bottom:'0.5in',left:'0.5in'},
};
const out = await mkdtemp('out/page-rules-');
console.log('PDFs, 96 dpi rasters and results in', out);

async function check(browser, engine) {
  const cache = new Map(), results = {};
  async function print(file) {
    if (cache.has(file)) return cache.get(file);
    const page = await browser.newPage();
    const prefix = join(out, engine + '-' + file.replace(/\.html$/, ''));
    try {
      await page.setContent(await readFile(join(root, file), 'utf8'));
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await page.pdf({ ...paper, path: prefix + '.pdf', preferCSSPageSize: true, printBackground: true });
    } finally { await page.close(); }
    execFileSync('pdftoppm', ['-r', '96', prefix + '.pdf', prefix]);
    const pages = (await readdir(out)).map(f => join(out,f))
      .filter(f => f.startsWith(prefix + '-') && /^\d+\.ppm$/.test(f.slice(prefix.length + 1)))
      .sort((a,b) => a.localeCompare(b,'en',{numeric:true}));
    if (!pages.length) throw Error('Empty print for ' + file);
    const hashes = await Promise.all(pages.map(async f =>
      createHash('sha256').update(await readFile(f)).digest('hex')));
    cache.set(file, hashes);
    return hashes;
  }
  try {
    for (const file of cases) {
      const html = await readFile(join(root,file),'utf8');
      const refs = [...html.matchAll(/<link rel="match" href="([^"]+)"/g)];
      if (refs.length !== 1) throw Error('Check reference for ' + file);
      const ref = refs[0][1];
      const test = await print(file), expected = await print(ref);
      const selected = html.match(/name="reftest-pages" content="(\d+)"/);
      if (!selected && /name="reftest-pages"/.test(html)) throw Error('Unsupported range in ' + file);
      const actual = selected ? [test[Number(selected[1]) - 1]] : test;
      const match = actual.length === expected.length && actual.every((h,i) => h === expected[i]);
      results[file] = {ref, test, expected, page:selected ? Number(selected[1]) : null, match};
      if (!match) console.log(engine, file, test.length + '/' + expected.length);
    }
    await writeFile(join(out,engine+'.json'),JSON.stringify(results,null,2)+'\n');
    const exact = Object.values(results).filter(r => r.match).length;
    console.log(engine, exact + '/' + cases.length, 'exact');
    if (engine === 'goose' && exact !== cases.length) process.exitCode = 1;
  } finally { await browser.close(); }
}
const host = spawn(process.env.KS_HOST || 'out/ks-serve', ['--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
try {
  const lines = createInterface({ input: host.stdout });
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  if (!endpoint) throw Error('No browser endpoint from host');
  await check(await chromium.connectOverCDP(endpoint), 'goose');
} finally { host.kill(); }
if (process.env.CHROMIUM) await check(await chromium.launch({ executablePath: process.env.CHROMIUM }), 'chromium');
