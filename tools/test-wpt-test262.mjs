// Synthetic records only. No checkout, browser or JavaScript test execution required.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reconcile } from './wpt-test262.mjs';

const url = '/synthetic.test262.strict.html';
const parse = { phase: 'parse', type: 'SyntaxError' };
const build = { hostMode: 'node', gitCommit: 'a'.repeat(40), ksEngineSha256: 'b'.repeat(64),
  hostSha256: 'c'.repeat(64), ksEngineLibrarySha256: 'd'.repeat(64) };
const map = { manifestCheck: { ok: true }, rows: [{ url, negative: parse }] };
const read = data => reconcile(map, 'node', build, data);

function record(actual = 'PASS', subtests = [{ name: 'Test', status: 'PASS' }], harness = { status: 'OK' }) {
  const unexpected = actual !== 'PASS';
  const failed = subtests.filter(s => s.status !== 'PASS').map(s => [s.name, s.status, s.message ?? null]);
  const result = { actual, theirs: 'UNLISTED', reason: null, pass: subtests.length - failed.length, failed };
  return {
    tests: [url], results: { [url]: result }, exitCode: actual === 'PASS' ? '0' : '1',
    raw: { requested: 1, truncated: false, summary: { total: 1, byOutcome: { [actual]: 1 },
      expected: Number(!unexpected), unexpectedFail: Number(unexpected), unexpectedPass: 0 },
      results: [{ test: url, expected: 'PASS', actual, unexpected, harness, subtests }] },
    summary: { build: { ...build }, manifest: { ok: true }, suite: 'wpt', freshContext: true,
      once: true, workers: 1, timeoutMs: 31000, retries: 0, wptHost: 'web-platform.test',
      coverage: { ok: true, missing: [], duplicates: [], unexpected: [] },
      total: 1, unlisted: 1, unlistedPass: Number(actual === 'PASS'), actual: { [actual]: 1 } },
  };
}

test('outer status and error text cannot prove parse or runtime exceptions', () => {
  const failure = record('FAIL', [{ name: 'Test', status: 'FAIL', message: 'Expected SyntaxError' }]);
  for (const negative of [parse, { phase: 'runtime', type: 'Test262Error' }, null]) {
    for (const data of [record(), failure]) {
      const { rows: [row] } = reconcile({ ...map, rows: [{ url, negative }] }, 'node', build, data);
      assert.equal(row.outerEvidence, 'wrapper-subtest');
      assert.equal(row.result.actual, data.results[url].actual);
      assert.deepEqual(row.negative, negative);
      assert.equal(row.observedPhase, negative ? 'unknown' : null);
      assert.equal(row.observedType, null);
      assert.equal(row.innerReporter, 'unobserved');
    }
  }
});

test('missing harness, timeout and empty or unfamiliar subtests remain distinguishable', () => {
  assert.deepEqual(read(record('ERROR', [], null)).evidenceCounts, { 'no-harness-result': 1 });
  assert.deepEqual(read(record('TIMEOUT', [], { status: 'TIMEOUT' })).counts, { TIMEOUT: 1 });
  assert.equal(read(record('TIMEOUT', [], { status: 'TIMEOUT' })).rows[0].outerEvidence, 'harness-incomplete');
  for (const tests of [[], [{ name: 'Other', status: 'PASS' }]]) {
    const result = read(record('PASS', tests));
    assert.equal(result.counts.PASS, 1);
    assert.deepEqual(result.evidenceCounts, { 'unexpected-subtests': 1 });
  }
});

test('require the requested host, source commit, engine, library and host hashes', () => {
  for (const field of Object.keys(build)) {
    const data = record();
    data.summary.build[field] = 'different';
    assert.throws(() => read(data), assert.AssertionError, field);
  }
  assert.throws(() => reconcile(map, 'native', build, record()), assert.AssertionError);
  const native = { ...build, hostMode: 'native' };
  const data = record();
  Object.assign(data.summary, { build: native, wptHost: 'localhost', alternateHost: '127.0.0.1',
    nativeLimitations: { skippedHttpsCount: 0, loadingPolicyPreserved: true } });
  reconcile(map, 'native', native, data);
  data.summary.nativeLimitations.loadingPolicyPreserved = false;
  assert.throws(() => reconcile(map, 'native', native, data), assert.AssertionError);
});

test('reject incomplete, duplicate, retried or inconsistent evidence', () => {
  for (const change of [
    d => d.tests.push(url), d => d.raw.results.push(d.raw.results[0]), d => delete d.results[url],
    d => d.raw.truncated = true, d => d.raw.results[0].attempts = 2, d => d.summary.retries++,
    d => d.raw.results[0].rerun = true, d => d.raw.results[0].originalActual = 'TIMEOUT',
    d => d.summary.once = false, d => d.summary.freshContext = false, d => d.summary.workers++,
    d => d.summary.timeoutMs++, d => d.summary.manifest.ok = false, d => d.summary.actual.PASS++,
    d => d.raw.summary.byOutcome.PASS++, d => d.results[url].pass--, d => d.exitCode = '1',
    d => d.raw.results[0].test += '?variant', d => d.raw.results[0].actual = 'FAIL',
  ]) {
    const data = record();
    change(data);
    assert.throws(() => read(data), assert.AssertionError, String(change));
  }
});
