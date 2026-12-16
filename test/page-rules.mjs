// Print the pinned CSS Page named-page, selector, cascade and size reftests.
// --all adds the other top-level *-print.html fixtures, including mismatch
// references, external resources and cross-origin frames.
// Compare page rasters within each browser, never across different font renderers.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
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
const all = process.argv.includes('--all');
const cases = (await readdir(root)).filter(name =>
  all ? name.endsWith('-print.html') : /^(?:page-name|page-size|layers|pseudo-first|page-left-right|page-rule-specificity)-.*-print\.html$/.test(name)).sort();
if (cases.length !== (all ? 180 : 80)) throw Error('Unexpected number of CSS Page references');
// The pinned WPT runner uses 5 by 3 inches and half-inch margins.
// Keep an independent run with Playwright's default Letter setup.
const paper = process.argv.includes('--letter') ? {} : {
  width:'5in', height:'3in', margin:{top:'0.5in',right:'0.5in',bottom:'0.5in',left:'0.5in'},
};
const out = await mkdtemp('out/page-rules-');
console.log('PDFs, 96 dpi rasters and results in', out);

// The wider set needs relative URLs, Ahem, preload events and an iframe
// on a second origin. Serve the pinned fixtures at localhost and 127.0.0.1.
const server = createServer(async (req, res) => {
  const path = req.url.split('?', 1)[0];
  const type = {html:'text/html', js:'text/javascript', css:'text/css', ttf:'font/ttf', png:'image/png'}[path.split('.').pop()];
  if (!type || path.includes('..') || !/^\/(css\/css-page|fonts|common|images)\//.test(path)) {
    res.writeHead(404).end();
    return;
  }
  try {
    let bytes = await readFile(join(checkout, path));
    if (path === '/common/get-host-info.sub.js') {
      bytes = bytes.toString().replaceAll('{{host}}','localhost')
        .replaceAll('{{ports[http][0]}}',String(server.address().port));
    }
    res.writeHead(200, {'Content-Type':type}).end(bytes);
  } catch { res.writeHead(404).end(); }
});

async function check(browser, engine) {
  const cache = new Map(), results = {};
  async function print(file) {
    if (cache.has(file)) return cache.get(file);
    const page = await browser.newPage();
    const prefix = join(out, engine + '-' + file.replaceAll('/', '_').replace(/\.html$/, ''));
    try {
      if (all) {
        const response = await page.goto('http://localhost:' + server.address().port + '/css/css-page/' + file);
        if (!response.ok()) throw Error('Failed to load ' + file);
        await page.waitForFunction(() => !document.documentElement.classList.contains('reftest-wait'), null, {timeout:5000});
      } else await page.setContent(await readFile(join(root, file), 'utf8'));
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
      const refs = [...html.matchAll(/<link rel="(match|mismatch)" href="([^"]+)"/g)];
      if (refs.length !== 1) throw Error('Check reference for ' + file);
      const [,relation,ref] = refs[0];
      const test = await print(file), expected = await print(ref);
      const selected = html.match(/name="?reftest-pages"? content="(\d+)"/);
      if (!selected && /name="?reftest-pages"?/.test(html)) throw Error('Unsupported range in ' + file);
      const actual = selected ? [test[Number(selected[1]) - 1]] : test;
      const equal = actual.length === expected.length && actual.every((h,i) => h === expected[i]);
      const match = (!selected || actual[0] !== undefined) && (relation === 'match' ? equal : !equal);
      results[file] = {ref, relation, test, expected, page:selected ? Number(selected[1]) : null, match};
      if (!match) console.log(engine, file, test.length + '/' + expected.length);
    }
    await writeFile(join(out,engine+'.json'),JSON.stringify(results,null,2)+'\n');
    const passed = Object.values(results).filter(r => r.match).length;
    console.log(engine, passed + '/' + cases.length, all ? 'passed' : 'exact');
    if (engine === 'goose' && passed !== cases.length) process.exitCode = 1;
  } finally { await browser.close(); }
}
const host = spawn(process.env.KS_HOST || 'out/ks-serve', ['--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
try {
  if (all) await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const lines = createInterface({ input: host.stdout });
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  if (!endpoint) throw Error('No browser endpoint from host');
  await check(await chromium.connectOverCDP(endpoint), 'goose');
  if (process.env.CHROMIUM) await check(await chromium.launch({ executablePath: process.env.CHROMIUM }), 'chromium');
} finally { host.kill(); server.close(); }
