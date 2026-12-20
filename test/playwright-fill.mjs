// Run the original seven #22 failures and adjacent clipboard-independent
// controls. Kitesurf marks five of the seven SKIP, so the generic scorecard's
// successful exit alone does not establish that the cases actually ran.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { readTsv } from './manifest.mjs';

const cases = readTsv('docs/releases/v0.1.0-alpha.1/playwright-remaining.tsv').rows
  .filter(row => /^page-(fill|keyboard)\.spec\.ts::/.test(row.test) && row['linux-x64'] !== 'skipped')
  .map(row => row.test);
assert.equal(cases.length, 7);
const controls = [
  'page-fill.spec.ts::should fill contenteditable with focus handler that collapses selection',
  'page-fill.spec.ts::should fill input',
  'page-fill.spec.ts::should fill textarea @smoke',
  'page-keyboard.spec.ts::should type into a textarea @smoke',
  'page-keyboard.spec.ts::should send a character with insertText',
  'page-keyboard.spec.ts::should not type canceled events',
];
const tests = [...cases, ...controls];
mkdirSync('out/pr-wpt', { recursive: true });
const read = path => JSON.parse(readFileSync(path, 'utf8'));
for (const host of ['node', 'native']) {
  const RESULTS = 'out/pr-wpt/fill-' + host + '.json', SUMMARY = 'out/pr-wpt/fill-' + host + '-summary.json';
  const run = spawnSync(process.execPath, ['test/playwright-suite.mjs', '--list', ...tests], {
    stdio: 'inherit',
    env: { ...process.env, KS_HOST: host === 'node' ? '' : 'out/ks-serve',
      WORKERS: '4', TIMEOUT: '30000', VERIFY_MANIFEST: '1', RESULTS, SUMMARY },
  });
  if (run.error) throw run.error;
  const summary = read(SUMMARY), rows = read(RESULTS);
  console.log(host, summary.actual);
  for (const [id, row] of Object.entries(rows))
    console.log(host, row.status, id, row.retries, row.error.slice(0, 400));
  assert.ok(summary.manifest.ok && summary.coverage.ok);
  assert.equal(summary.build.hostMode, host);
  assert.deepEqual(Object.keys(rows).sort(), tests.slice().sort());
  if (run.status !== 0 || summary.firstAttemptPass !== tests.length || summary.lostContext)
    process.exitCode = 1;
}
