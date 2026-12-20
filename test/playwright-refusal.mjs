// The pinned suite lists this case as SKIP for Kitesurf. Require one real
// first-attempt pass and verify the recorded teardown before the next load.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { refusalId } from './frame-refusal.mjs';

mkdirSync('out/pr-wpt', { recursive: true });
const read = file => JSON.parse(readFileSync(file, 'utf8'));
for (const host of ['node', 'native', 'chromium']) {
  const RESULTS = 'out/pr-wpt/refusal-' + host + '.json';
  const SUMMARY = 'out/pr-wpt/refusal-' + host + '-summary.json';
  const args = host === 'chromium' ? ['--chromium', '--headless-shell'] : [];
  const run = spawnSync(process.execPath, [
    'test/playwright-suite.mjs', '--refusal-lifecycle', ...args, refusalId,
  ], {
    stdio: 'inherit',
    env: { ...process.env, KS_HOST: host === 'native' ? 'out/ks-serve' : '',
      WORKERS: '1', TIMEOUT: '30000', VERIFY_MANIFEST: '1', RESULTS, SUMMARY },
  });
  if (run.error) throw run.error;
  try {
    const rows = read(RESULTS), summary = read(SUMMARY);
    const row = rows[refusalId];
    console.log('Refused frame', host, summary.actual, row?.lifecycle);
    assert.equal(run.status, 0);
    assert.ok(summary.manifest.ok && summary.coverage.ok);
    assert.equal(summary.build.hostMode, host);
    assert.deepEqual(Object.keys(rows), [refusalId]);
    assert.equal(summary.firstAttemptPass, 1);
    assert.equal(summary.lostContext, 0);
    assert.deepEqual(row.lifecycle, {
      stage: 'complete', nodeRemoved: true, frameRemoved: true,
      status: 200, destinationLoaded: true,
      counts: { refusals: 1, errorDiagnostics: 1, children: 1, detached: 1, navigations: 1 },
    });
  } catch (error) {
    console.error(host, error);
    process.exitCode = 1;
  }
}
