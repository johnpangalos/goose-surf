// Runs Playwright's own page tests against the engine and compares the result
// with what upstream Kitesurf records for itself.
//   node test/playwright-suite.mjs [--list] [--headless-shell] [--chromium] [spec or id substring...]
// PLAYWRIGHT_SRC is a built Playwright checkout with upstream Kitesurf's patch
// applied; KITESURF_SRC an upstream Kitesurf checkout (for its expectations).
// Set KS_HOST to a native host executable to test a packaged browser.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { refusalId } from './frame-refusal.mjs';
import { buildIds, detectCoverage, verifySuiteManifest, writeTsv } from './manifest.mjs';

const playwright = process.env.PLAYWRIGHT_SRC ?? join(homedir(), '.cache/kitesurf-pw/src');
const upstream = process.env.KITESURF_SRC ?? '/tmp/ks-upstream/repo';
const manifestCheck = verifySuiteManifest('playwright', { upstream, checkout: playwright, strict: !!process.env.VERIFY_MANIFEST });
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const specs = json(join(upstream, 'tests/pw-tests.json')).map(e => (typeof e === 'string' ? { file: e } : e));
const expectations = json(join(upstream, 'tests/pw-expectations.json'));
const words = process.argv.slice(2).filter(a => !a.startsWith('--'));
const flags = process.argv.slice(2).filter(a => a.startsWith('--'));

const refusal = flags.includes('--refusal-lifecycle');
if (refusal && (words.length !== 1 || words[0] !== refusalId || !process.env.RESULTS))
  throw new Error('--refusal-lifecycle requires only the pinned refusal case and a RESULTS path');
const native = process.env.KS_HOST;
const reference = flags.includes('--chromium');
if (reference && (native || !process.env.CHROMIUM || !process.env.RESULTS))
  throw new Error('--chromium requires CHROMIUM and a separate RESULTS path, without KS_HOST');
const files = specs.filter(s => !words.length || words.some(w => s.file.includes(w) || w.startsWith(s.file))).map(s => s.file);
if (!files.length) throw new Error('No matching Playwright specs');
// Feed the same pinned CDP adapter a fresh Chromium endpoint. It runs in
// another process, so keep the launching browser alive until the suite exits.
let host, browser, endpoint;
if (reference) {
  const puppeteer = createRequire(join(upstream, 'package.json'))('puppeteer-core');
  browser = await puppeteer.launch({ executablePath: process.env.CHROMIUM, headless: 'shell' });
  endpoint = browser.wsEndpoint();
} else {
  const args = native ? [] : [fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url))];
  host = spawn(native || process.execPath, [...args, '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const lines = createInterface({ input: host.stdout });
  endpoint = await Promise.race([
    once(lines, 'line').then(([line]) => /ws:\S+/.exec(line)?.[0]),
    once(host, 'exit').then(() => null),
  ]);
  lines.close();
  if (!endpoint) {
    host.kill();
    throw new Error('Browser exited or returned no CDP endpoint at startup');
  }
}
const out = mkdtempSync(join(tmpdir(), 'ks-pw-'));
const report = join(out, 'report.json');
const titles = words.filter(w => w.includes('::')).map(w => w.split('::')[1].replaceAll(' › ', ' '));
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Screenshots are compared with Chromium's own, and never saved as the truth.
// The pinned fixture reuses a context and clears local storage after
// each page. Clear service workers at that same boundary, or the next
// test can start already controlled and wait forever for controllerchange.
// Work in a private copy, retaining the pinned specs and assertions.
const tests = join(out, 'tests');
mkdirSync(tests);
for (const name of ['node_modules', 'packages']) symlinkSync(join(playwright, name), join(out, name));
for (const name of readdirSync(join(playwright, 'tests'))) {
  const src = join(playwright, 'tests', name), dest = join(tests, name);
  if (name === 'page' || name === 'kitesurf') cpSync(src, dest, { recursive: true });
  else symlinkSync(src, dest);
}
process.on('exit', () => { host?.kill(); rmSync(out, { recursive: true, force: true }); });
const fixture = join(tests, 'kitesurf', 'kitesurfTest.ts');
const original = readFileSync(fixture, 'utf8');
const isolated = original.replace("storageTypes: 'local_storage'", "storageTypes: 'local_storage,service_workers'");
if (isolated === original) throw new Error('Review storage cleanup in the pinned Kitesurf fixture');
// Some navigation cases set context timeouts as short as 2 ms. A later
// page should start with the same defaults as the first page in the worker.
const createPage = 'const page = await kitesurfContext.newPage();';
const reset = isolated.replace(createPage, `kitesurfContext.setDefaultTimeout(undefined);
    kitesurfContext.setDefaultNavigationTimeout(undefined);
    ${createPage}`);
if (reset === isolated) throw new Error('Review timeout cleanup in the pinned Kitesurf fixture');
// The pinned mixed-content test names a removed font in its fallback
// route. A blocked request never reaches that route. If it does, serve
// the font still shipped by Playwright and let the original test fail
// on the browser outcome instead of a missing file.
let prepared = reset;
if (files.includes('page-network-request.spec.ts') &&
    !existsSync(join(playwright, 'tests/assets/webfont/iconfont2.woff'))) {
  const font = join(playwright, 'tests/assets/webfont/iconfont.woff2');
  if (readFileSync(font).toString('ascii', 0, 4) !== 'wOF2') throw new Error('Invalid Playwright icon font');
  const pageFixture = '  page: async (';
  prepared = reset.replace(pageFixture, `  asset: async ({ asset }, use) => {
    await use(p => asset(p === 'webfont/iconfont2.woff' ? 'webfont/iconfont.woff2' : p));
  },
${pageFixture}`);
  if (prepared === reset) throw new Error('Review the pinned Playwright asset fixture');
}
// The upstream adapter hardcodes a headed focus boundary. Keep the
// default scorecard comparable and opt in to the two shell-only tests.
const shell = flags.includes('--headless-shell');
if (shell) {
  const marker = "isHeadlessShell: [false, { scope: 'worker' }]";
  if (!prepared.includes(marker)) throw new Error('Review headless shell detection in the pinned Kitesurf fixture');
  prepared = prepared.replace(marker, marker.replace('false', 'true'));
}
const lifecycle = join(out, 'refusal.json');
if (refusal) {
  const marker = 'await use(page);';
  if (prepared.split(marker).length !== 2) throw new Error('Review the pinned page fixture lifecycle');
  const observer = fileURLToPath(new URL('./frame-refusal.mjs', import.meta.url));
  prepared = `import { observeRefusal } from ${JSON.stringify(observer)};\n` +
    prepared.replace(marker, `await observeRefusal(page, server, use, ${JSON.stringify(lifecycle)});`);
}
writeFileSync(fixture, prepared);
const config = join(out, 'config.ts');
writeFileSync(config, `import base from ${JSON.stringify(join(tests, 'kitesurf/playwright.config.ts'))};
export default { ...base, snapshotPathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}-chromium{ext}', updateSnapshots: 'none' };
`);
const run = spawn(process.execPath, [
  join(playwright, 'packages/playwright/cli.js'), 'test', '--config=' + config,
  '--workers=' + (process.env.WORKERS ?? 10), '--timeout=' + (process.env.TIMEOUT ?? 10000),
  ...(titles.length ? ['--grep', titles.map(escape).join('|')] : []), ...files.map(f => '/' + escape(f) + '$'),
], { cwd: out, stdio: ['ignore', flags.includes('--verbose') ? 'inherit' : 'ignore', 'inherit'], env: { ...process.env, PWPAGE_IMPL: 'kitesurf', KITESURF_WS: endpoint, PWTEST_JSON_OUTPUT: report, CI: '' } });
await new Promise(f => run.once('exit', f));
const build = reference ? { hostMode:'chromium', chromium:await browser.version() } : buildIds({ hostPath: native || null });
if (reference) await browser.close();
else host.kill();

const results = {};
const seenIds = [];
const actualCounts = {};
let firstAttemptPass = 0, retryPass = 0, lostContext = 0;
const walk = (suite, path) => {
  for (const s of suite.suites ?? []) walk(s, s.title ? [...path, s.title] : path);
  for (const s of suite.specs ?? []) for (const t of s.tests ?? []) {
    const last = t.results?.at(-1);
    const only = specs.find(x => x.file === s.file)?.only;
    if (only && !only.includes(s.title)) continue;
    const id = `${s.file}::${[...path, s.title].join(' › ')}`;
    seenIds.push(id);
    const status = last?.status ?? 'skipped';
    const error = last?.error?.message?.replace(/\x1b\[[\d;]*m/g, '') ?? '';
    const retries = Math.max(0, (t.results?.length ?? 1) - 1);
    actualCounts[status] = (actualCounts[status] ?? 0) + 1;
    if (status === 'passed') { if (retries > 0) retryPass++; else firstAttemptPass++; }
    if (error && /context was destroyed|target closed|browser has been closed/i.test(error)) lostContext++;
    results[id] = { status, error, ms: last?.duration, retries, theirs: expectations[id]?.expected ?? 'PASS' };
    if (refusal && id === refusalId && existsSync(lifecycle)) results[id].lifecycle = json(lifecycle);
  }
};
for (const s of json(report).suites ?? []) walk(s, []);
if (!seenIds.length) throw new Error('Playwright did not report any selected tests');
const coverage = detectCoverage([], seenIds);
let both = 0, missing = [], extra = 0, neither = 0, skipped = 0;
for (const [id, r] of Object.entries(results)) {
  const theirs = expectations[id]?.expected ?? 'PASS';
  const ours = r.status === 'passed' ? 'PASS' : r.status === 'skipped' ? 'SKIP' : 'FAIL';
  if (ours === 'SKIP') skipped++;
  else if (theirs === 'PASS') ours === 'PASS' ? both++ : missing.push(id);
  else ours === 'PASS' ? extra++ : neither++;
}
missing.sort();
if (flags.includes('--list') || words.length) for (const id of missing) console.log(`MISSING ${id}\n        ${results[id].error.split('\n').slice(0, words.length ? 30 : 3).join('\n        ')}`);
writeFileSync(process.env.RESULTS ?? '/tmp/ks-pw-results.json', JSON.stringify(results, null, 1));
if (process.env.TSV) {
  const tsvRows = Object.entries(results).filter(([, r]) => r.status !== 'passed').sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, r]) => [id, r.status, r.theirs]);
  writeTsv(process.env.TSV, ['test', 'status', 'kitesurfExpected'], tsvRows);
}
if (process.env.SUMMARY) {
  writeFileSync(process.env.SUMMARY, JSON.stringify({
    suite: 'playwright',
    headlessShell: shell,
    build,
    manifest: manifestCheck,
    workers: Number(process.env.WORKERS ?? 10),
    timeoutMs: Number(process.env.TIMEOUT ?? 10000),
    total: Object.keys(results).length,
    actual: actualCounts,
    firstAttemptPass,
    retryPass,
    lostContext,
    upstreamPass: both + missing.length,
    bothPass: both,
    remainingUpstreamPasses: missing.length,
    additionalPasses: extra,
    neither,
    skipped,
    coverage,
  }, null, 2) + '\n');
}
console.log(`${both + missing.length} tests pass upstream: ${both} pass here too, ${missing.length} do not. ${extra} more pass only here; ${neither} fail in both; ${skipped} skipped.`);
process.exit(missing.length || coverage.duplicates.length ? 1 : 0);
