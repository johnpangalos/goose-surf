// Runs Puppeteer's own tests against the engine and compares the result with
// what upstream Kitesurf records for itself.
//   node test/puppeteer-suite.mjs [--list] [--verbose] [spec or title words...]
// PUPPETEER_SRC is a built Puppeteer checkout with upstream Kitesurf's patches
// applied; KITESURF_SRC an upstream Kitesurf checkout (for its expectations).
// Set KS_HOST to a native host executable to test a packaged browser.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIds, verifySuiteManifest } from './manifest.mjs';

const puppeteer = process.env.PUPPETEER_SRC ?? join(homedir(), '.cache/kitesurf-pptr/src');
const upstream = process.env.KITESURF_SRC ?? '/tmp/ks-upstream/repo';
const manifestCheck = verifySuiteManifest('puppeteer', { upstream, checkout: puppeteer, strict: !!process.env.VERIFY_MANIFEST });
const json = path => JSON.parse(readFileSync(path, 'utf8'));
for (const req of [
  join(puppeteer, 'node_modules/mocha/bin/mocha.js'),
  join(upstream, 'tests/pptr-expectations.json'),
  join(upstream, 'tests/pptr-tests.json'),
  join(upstream, 'scripts/pptr-reporter.mjs'),
]) {
  if (!existsSync(req)) throw new Error(`Missing Puppeteer test prerequisite: ${req}`);
}
const expectations = json(join(upstream, 'tests/pptr-expectations.json'));
const all = json(join(upstream, 'tests/pptr-tests.json')).map(e => (typeof e === 'string' ? { file: e } : e));
const words = process.argv.slice(2).filter(a => !a.startsWith('--'));
const list = process.argv.includes('--list') || words.length > 0;
const named = all.filter(s => words.some(w => s.file.startsWith(w)));
const specs = named.length ? named : all;
const titles = words.filter(w => !all.some(s => s.file.startsWith(w)));
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
for (const { file } of specs) {
  const built = join(puppeteer, `test/build/${file}.js`);
  if (!existsSync(built)) throw new Error(`Missing built Puppeteer spec: ${built}`);
}

const native = process.env.KS_HOST;
const hostCmd = native || process.execPath;
const hostScript = fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url));
const hostArgs = native ? ['--port', '0'] : [hostScript, '--port', '0'];
const hostLabel = native || `${process.execPath} ${hostScript}`;
const host = spawn(hostCmd, hostArgs, { stdio: ['ignore', 'pipe', 'inherit'] });
const lines = createInterface({ input: host.stdout });
const endpoint = await Promise.race([
  once(lines, 'line').then(([line]) => /ws:\S+/.exec(line)?.[0]),
  once(host, 'exit').then(() => null),
]);
lines.close();
if (!endpoint) {
  host.kill();
  throw new Error(`Browser exited or returned no CDP endpoint at startup (${hostLabel})`);
}
const out = mkdtempSync(join(tmpdir(), 'ks-pptr-'));

// Anything upstream skips hangs or needs a browser feature it has not got.
const skip = Object.entries(expectations).filter(([, v]) => v.expected === 'SKIP').map(([id]) => ({ testIdPattern: id, skip: true }));
const env = { ...process.env, KITESURF_WS: endpoint, PUPPETEER_BROWSER: 'chrome', HEADLESS: 'true', PUPPETEER_PROTOCOL: 'cdp', PUPPETEER_SKIP_DOWNLOAD: '1', PUPPETEER_SKIPPED_TEST_CONFIG: JSON.stringify(skip) };
delete env.CI;
const retries = Number(process.env.RETRIES ?? 0);
const results = {};
const aborted = [];
let firstAttemptPass = 0, retryPass = 0;
try {
  for (const { file, only } of specs) {
    const report = join(out, file + '.json');
    const grep = only ? '^(?:' + only.map(escape).join('|') + ')$' : titles.map(escape).join('|');
    const run = spawn(process.execPath, [
      join(puppeteer, 'node_modules/mocha/bin/mocha.js'), '-u', join(puppeteer, 'tools/mocha-runner/bin/interface.js'),
      '-R', join(upstream, 'scripts/pptr-reporter.mjs'), '-O', 'output=' + report, '--retries', String(retries), '--exit',
      ...(process.env.TIMEOUT ? ['--timeout', process.env.TIMEOUT] : []), ...(grep ? ['--grep', grep] : []), `test/build/${file}.js`,
    ], { cwd: puppeteer, env, stdio: ['ignore', process.argv.includes('--verbose') ? 'inherit' : 'ignore', 'inherit'] });
    const [code, signal] = await once(run, 'exit');
    let data;
    try { data = json(report); } catch {
      aborted.push({ file, reason: `no report (exit=${code ?? signal})` });
      console.log(`CRASHED ${file} (exit=${code ?? signal})`);
      continue;
    }
    const count = (data.passes?.length ?? 0) + (data.pending?.length ?? 0) + (data.failures?.length ?? 0);
    if (count === 0 && !grep) {
      aborted.push({ file, reason: `0 tests reported (exit=${code ?? signal})` });
      console.log(`EMPTY ${file} (exit=${code ?? signal})`);
      continue;
    }
    const put = (t, status) => {
      const r = t.currentRetry ?? 0;
      if (status === 'PASS') { if (r > 0) retryPass++; else firstAttemptPass++; }
      results[`[${file}] ${t.fullTitle}`] = { status, error: t.err?.message ?? '', retries: r };
    };
    for (const t of data.passes) put(t, 'PASS');
    for (const t of data.pending) put(t, 'SKIP');
    for (const t of data.failures) put(t, 'FAIL');
  }
} finally {
  host.kill();
  rmSync(out, { recursive: true, force: true });
}

const unreported = !words.length ? Object.keys(expectations).filter(id => !(id in results)).sort() : [];
let both = 0, missing = [], extra = 0, neither = 0, skipped = 0;
for (const [id, r] of Object.entries(results)) {
  const theirs = expectations[id]?.expected ?? 'PASS';
  if (r.status === 'SKIP') skipped++;
  else if (theirs === 'PASS') r.status === 'PASS' ? both++ : missing.push(id);
  else r.status === 'PASS' ? extra++ : neither++;
}
missing.sort();
if (list) {
  for (const id of missing) console.log(`MISSING ${id}\n        ${results[id].error.split('\n').slice(0, words.length ? 30 : 3).join('\n        ')}`);
  for (const id of unreported) console.log(`UNREPORTED ${id}`);
}
const resultsPath = process.env.RESULTS ?? '/tmp/ks-pptr-results.json';
writeFileSync(resultsPath, JSON.stringify(results, null, 1));
if (process.env.SUMMARY) {
  writeFileSync(process.env.SUMMARY, JSON.stringify({
    suite: 'puppeteer',
    build: buildIds({ hostPath: native || null }),
    manifest: manifestCheck,
    native: Boolean(native), retries,
    total: Object.keys(results).length, firstAttemptPass, retryPass,
    both, missing: missing.length, extra, neither, skipped,
    aborted, unreported,
  }, null, 2));
}
console.log(`Host: ${hostLabel}`);
console.log(`${both + missing.length} tests pass upstream: ${both} pass here too, ${missing.length} do not. ${extra} more pass only here; ${neither} fail in both; ${skipped} skipped. (first-attempt pass: ${firstAttemptPass}, retry pass: ${retryPass}, aborted specs: ${aborted.length}, unreported: ${unreported.length})`);
process.exit(missing.length || aborted.length || unreported.length ? 1 : 0);
