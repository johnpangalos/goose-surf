// The scorecard counts expected failures and skips separately. For #11
// require every original test to run and pass on the first attempt.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { readTsv } from './manifest.mjs';

const spec = 'frame-evaluate.spec.ts';
const original = readTsv('docs/releases/v0.1.0-alpha.1/playwright-remaining.tsv').rows
  .filter(row => row.test.startsWith(spec + '::')).map(row => row.test);
assert.equal(original.length,3);
mkdirSync('out/pr-wpt',{recursive:true});
const read = file => JSON.parse(readFileSync(file,'utf8'));
let ids;
for (const host of ['node','native','chromium']) {
  const RESULTS = 'out/pr-wpt/frames-' + host + '.json';
  const SUMMARY = 'out/pr-wpt/frames-' + host + '-summary.json';
  const args = host === 'chromium' ? ['--chromium','--headless-shell'] : [];
  const run = spawnSync(process.execPath,['test/playwright-suite.mjs','--list',...args,spec],{
    stdio:'inherit',
    env:{...process.env,KS_HOST:host === 'native' ? 'out/ks-serve' : '',
      WORKERS:'4',TIMEOUT:'30000',VERIFY_MANIFEST:'1',RESULTS,SUMMARY},
  });
  if (run.error) throw run.error;
  const rows = read(RESULTS), summary = read(SUMMARY);
  console.log(host,summary.build,summary.actual);
  for (const [id,row] of Object.entries(rows))
    console.log(host,row.status,id,row.retries,row.error.slice(0,400));
  assert.ok(summary.manifest.ok && summary.coverage.ok);
  assert.equal(summary.build.hostMode,host);
  ids ??= Object.keys(rows).sort();
  assert.equal(ids.length,13);
  assert.deepEqual(Object.keys(rows).sort(),ids);
  assert.ok(original.every(id => ids.includes(id)));
  if (run.status !== 0 || summary.firstAttemptPass !== ids.length || summary.lostContext)
    process.exitCode = 1;
}
