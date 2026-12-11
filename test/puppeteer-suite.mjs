// Runs Puppeteer's own tests against the engine and compares the result with
// what upstream Kitesurf records for itself.
//   node test/puppeteer-suite.mjs [--list] [spec or title words...]
// PUPPETEER_SRC is a built Puppeteer checkout with upstream Kitesurf's patches
// applied; KITESURF_SRC an upstream Kitesurf checkout (for its expectations).
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const puppeteer = process.env.PUPPETEER_SRC ?? join(homedir(), '.cache/kitesurf-pptr/src');
const upstream = process.env.KITESURF_SRC ?? '/tmp/ks-upstream/repo';
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const expectations = json(join(upstream, 'tests/pptr-expectations.json'));
const all = json(join(upstream, 'tests/pptr-tests.json')).map(e => (typeof e === 'string' ? { file: e } : e));
const words = process.argv.slice(2).filter(a => !a.startsWith('--'));
const list = process.argv.includes('--list') || words.length > 0;
const named = all.filter(s => words.some(w => s.file.startsWith(w)));
const specs = named.length ? named : all;
const titles = words.filter(w => !all.some(s => s.file.startsWith(w)));
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const host = spawn(process.execPath, [fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url)), '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
const endpoint = /ws:\S+/.exec(await new Promise(f => host.stdout.once('data', d => f(String(d)))))[0];
const out = mkdtempSync(join(tmpdir(), 'ks-pptr-'));

// Anything upstream skips hangs or needs a browser feature it has not got.
const skip = Object.entries(expectations).filter(([, v]) => v.expected === 'SKIP').map(([id]) => ({ testIdPattern: id, skip: true }));
const env = { ...process.env, KITESURF_WS: endpoint, PUPPETEER_BROWSER: 'chrome', HEADLESS: 'true', PUPPETEER_PROTOCOL: 'cdp', PUPPETEER_SKIP_DOWNLOAD: '1', PUPPETEER_SKIPPED_TEST_CONFIG: JSON.stringify(skip) };
delete env.CI;
const results = {};
for (const { file, only } of specs) {
  const report = join(out, file + '.json');
  const grep = only ? '^(?:' + only.map(escape).join('|') + ')$' : titles.map(escape).join('|');
  const run = spawn(process.execPath, [
    join(puppeteer, 'node_modules/mocha/bin/mocha.js'), '-u', join(puppeteer, 'tools/mocha-runner/bin/interface.js'),
    '-R', join(upstream, 'scripts/pptr-reporter.mjs'), '-O', 'output=' + report, '--retries', '0', '--exit',
    ...(process.env.TIMEOUT ? ['--timeout', process.env.TIMEOUT] : []), ...(grep ? ['--grep', grep] : []), `test/build/${file}.js`,
  ], { cwd: puppeteer, env, stdio: ['ignore', process.argv.includes('--verbose') ? 'inherit' : 'ignore', 'inherit'] });
  await new Promise(f => run.once('exit', f));
  let data;
  try { data = json(report); } catch { console.log(`CRASHED ${file}`); continue; }
  const put = (t, status) => { results[`[${file}] ${t.fullTitle}`] = { status, error: t.err?.message ?? '' }; };
  for (const t of data.passes) put(t, 'PASS');
  for (const t of data.pending) put(t, 'SKIP');
  for (const t of data.failures) put(t, 'FAIL');
}
host.kill();

let both = 0, missing = [], extra = 0, neither = 0, skipped = 0;
for (const [id, r] of Object.entries(results)) {
  const theirs = expectations[id]?.expected ?? 'PASS';
  if (r.status === 'SKIP') skipped++;
  else if (theirs === 'PASS') r.status === 'PASS' ? both++ : missing.push(id);
  else r.status === 'PASS' ? extra++ : neither++;
}
missing.sort();
if (list) for (const id of missing) console.log(`MISSING ${id}\n        ${results[id].error.split('\n').slice(0, words.length ? 30 : 3).join('\n        ')}`);
writeFileSync(process.env.RESULTS ?? '/tmp/ks-pptr-results.json', JSON.stringify(results, null, 1));
console.log(`${both + missing.length} tests pass upstream: ${both} pass here too, ${missing.length} do not. ${extra} more pass only here; ${neither} fail in both; ${skipped} skipped.`);
process.exit(missing.length ? 1 : 0);
