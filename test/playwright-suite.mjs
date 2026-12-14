// Runs Playwright's own page tests against the engine and compares the result
// with what upstream Kitesurf records for itself.
//   node test/playwright-suite.mjs [--list] [spec or id substring...]
// PLAYWRIGHT_SRC is a built Playwright checkout with upstream Kitesurf's patch
// applied; KITESURF_SRC an upstream Kitesurf checkout (for its expectations).
// Set KS_HOST to a native host executable to test a packaged browser.
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const playwright = process.env.PLAYWRIGHT_SRC ?? join(homedir(), '.cache/kitesurf-pw/src');
const upstream = process.env.KITESURF_SRC ?? '/tmp/ks-upstream/repo';
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const specs = json(join(upstream, 'tests/pw-tests.json')).map(e => (typeof e === 'string' ? { file: e } : e));
const expectations = json(join(upstream, 'tests/pw-expectations.json'));
const words = process.argv.slice(2).filter(a => !a.startsWith('--'));
const flags = process.argv.slice(2).filter(a => a.startsWith('--'));

const native = process.env.KS_HOST;
const args = native ? [] : [fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url))];
const host = spawn(native || process.execPath, [...args, '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
const lines = createInterface({ input: host.stdout });
const endpoint = await Promise.race([
  once(lines, 'line').then(([line]) => /ws:\S+/.exec(line)?.[0]),
  once(host, 'exit').then(() => null),
]);
lines.close();
if (!endpoint) {
  host.kill();
  throw new Error('Browser exited or returned no CDP endpoint at startup');
}
const out = mkdtempSync(join(tmpdir(), 'ks-pw-'));
const report = join(out, 'report.json');
const files = specs.filter(s => !words.length || words.some(w => s.file.includes(w) || w.startsWith(s.file))).map(s => s.file);
const titles = words.filter(w => w.includes('::')).map(w => w.split('::')[1].replaceAll(' › ', ' '));
const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Screenshots are compared with Chromium's own, and never saved as the truth.
const config = join(out, 'config.ts');
writeFileSync(config, `import base from ${JSON.stringify(join(playwright, 'tests/kitesurf/playwright.config.ts'))};
export default { ...base, snapshotPathTemplate: '{testDir}/{testFilePath}-snapshots/{arg}-chromium{ext}', updateSnapshots: 'none' };
`);
const run = spawn(process.execPath, [
  join(playwright, 'packages/playwright/cli.js'), 'test', '--config=' + config,
  '--workers=' + (process.env.WORKERS ?? 10), '--timeout=' + (process.env.TIMEOUT ?? 10000),
  ...(titles.length ? ['--grep', titles.map(escape).join('|')] : []), ...files.map(f => '/' + escape(f) + '$'),
], { cwd: out, stdio: ['ignore', flags.includes('--verbose') ? 'inherit' : 'ignore', 'inherit'], env: { ...process.env, PWPAGE_IMPL: 'kitesurf', KITESURF_WS: endpoint, PWTEST_JSON_OUTPUT: report, CI: '' } });
await new Promise(f => run.once('exit', f));
host.kill();

const results = {};
const walk = (suite, path) => {
  for (const s of suite.suites ?? []) walk(s, s.title ? [...path, s.title] : path);
  for (const s of suite.specs ?? []) for (const t of s.tests ?? []) {
    const last = t.results?.at(-1);
    const only = specs.find(x => x.file === s.file)?.only;
    if (only && !only.includes(s.title)) continue;
    results[`${s.file}::${[...path, s.title].join(' › ')}`] = { status: last?.status ?? 'skipped', error: last?.error?.message?.replace(/\x1b\[[\d;]*m/g, '') ?? '', ms: last?.duration };
  }
};
for (const s of json(report).suites ?? []) walk(s, []);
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
console.log(`${both + missing.length} tests pass upstream: ${both} pass here too, ${missing.length} do not. ${extra} more pass only here; ${neither} fail in both; ${skipped} skipped.`);
process.exit(missing.length ? 1 : 0);
