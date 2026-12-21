// Offline pilot for six official WPT wrappers. No test source is evaluated here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildIds, detectCoverage, loadManifest, ROOT, verifySuiteManifest } from '../test/manifest.mjs';

const vendor = '2e58f87d8350ad51224617a041c6e041d52f8444';
const root = 'third_party/test262/';
const pilot = [
  'intl402/NumberFormat/prototype/format/default-value.js',
  'intl402/NumberFormat/constructor-options-numberingSystem-invalid.js',
  'language/statements/with/strict-script.js',
  'language/module-code/export-default-generator-declaration-binding.js',
  'language/line-terminators/comment-single-lf.js',
  'language/expressions/this/S11.1.1_A3.1.js',
];
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (cwd, ...args) => execFileSync('git', ['--no-replace-objects', ...args], { cwd, encoding: 'utf8' }).trim();

function countVariants(node) {
  return Array.isArray(node) ? node.length - 1 : Object.values(node).reduce((n, child) => n + countVariants(child), 0);
}

function selection(file) {
  const { WPT_SRC: checkout, KITESURF_SRC: upstream } = process.env;
  assert.ok(checkout && upstream, 'Set WPT_SRC and KITESURF_SRC to pinned checkouts');
  const { wpt, manifestSha256 } = JSON.parse(readFileSync(join(ROOT, 'tools/wpt-shards-baseline.json')));
  const { revisions } = loadManifest();
  assert.equal(revisions.wpt, wpt);
  const manifestCheck = verifySuiteManifest('wpt', { checkout, upstream, strict: true });
  const bytes = readFileSync(file);
  assert.equal(digest(bytes), manifestSha256, 'Full WPT manifest digest mismatch');
  const manifest = JSON.parse(bytes);
  assert.equal(manifest.version, 9);
  assert.equal(manifest.url_base, '/');

  // Match the committed blobs to the files read by the official runner.
  for (const dir of [checkout, upstream]) git(dir, 'diff', '--quiet', 'HEAD', '--');
  const blob = path => git(checkout, 'rev-parse', wpt + ':' + path);
  const source = path => git(checkout, 'cat-file', 'blob', blob(path));
  assert.equal(source(root + 'vendored.toml').match(/^rev = "([a-f0-9]+)"$/m)?.[1], vendor);
  const defaultIncludes = ['assert.js', 'sta.js'].map(name => {
    const path = root + 'harness/' + name;
    return { path, blob: blob(path) };
  });
  const paths = pilot.map(name => root + 'test/' + name);
  const headers = paths.map(path => source(path).match(/\/\*---([\s\S]*?)---\*\//)[1]);
  const parse = 'import json,sys,yaml; json.dump([yaml.safe_load(s) for s in json.load(sys.stdin)],sys.stdout)';
  const metadata = JSON.parse(execFileSync('python3', ['-I', '-c', parse], { input: JSON.stringify(headers) }));
  const rows = paths.map((path, i) => {
    const entry = path.split('/').reduce((node, key) => node[key], manifest.items.test262);
    assert.equal(entry.length, 2);
    assert.equal(entry[0], blob(path));
    const [url, extras] = entry[1];
    const { flags = [], features = [], includes = [], negative = null } = metadata[i];
    assert.deepEqual(includes, []);
    assert.ok(flags.length <= 1 && flags.every(f => ['module', 'onlyStrict', 'noStrict'].includes(f)));
    const mode = flags.includes('module') ? 'module' : flags.includes('onlyStrict') ? 'strict-script' :
      flags.includes('noStrict') ? 'non-strict-script' : 'script';
    const suffix = mode === 'module' ? '-module' : mode === 'strict-script' ? '.strict' : '';
    assert.equal(url, path.slice(0, -3) + '.test262' + suffix + '.html');
    return { type: 'test262', url: '/' + url, extras, path, blob: entry[0], flags, features, includes, mode, negative };
  });
  assert.equal(new Set(rows.map(r => r.url)).size, 6);
  const cohort = countVariants(manifest.items.test262);
  return { wpt, manifestSha256, vendor, upstream: revisions.upstream, manifestCheck, defaultIncludes,
    cohort, selected: rows.length, rows };
}

function outerEvidence({ harness, subtests }) {
  if (!harness) return 'no-harness-result';
  if (harness.status !== 'OK') return 'harness-incomplete';
  if (subtests?.length !== 1 || subtests[0].name !== 'Test') return 'unexpected-subtests';
  return 'wrapper-subtest';
}

// Pure reconciliation for offline checks. The CLI binds build to the current checkout.
export function reconcile(map, host, build, { tests, results, summary, raw, exitCode }) {
  assert.ok(['node', 'native'].includes(host));
  assert.equal(build.hostMode, host);
  assert.match(build.gitCommit, /^[a-f0-9]{40}$/);
  assert.equal(summary.build.gitCommit, build.gitCommit, 'Result belongs to another Surf commit');
  for (const sha of [build.ksEngineSha256, build.hostSha256]) assert.match(sha, /^[a-f0-9]{64}$/);
  assert.deepEqual(summary.build, build);
  assert.deepEqual(summary.manifest, map.manifestCheck);
  assert.equal(summary.suite, 'wpt');
  assert.equal(summary.once, true);
  assert.equal(summary.freshContext, true);
  assert.equal(summary.timeoutMs, 31000);
  assert.equal(summary.workers, 1);
  assert.equal(summary.retries, 0);
  assert.equal(summary.wptHost, host === 'native' ? 'localhost' : 'web-platform.test');
  if (host === 'native') {
    assert.equal(summary.alternateHost, '127.0.0.1');
    assert.equal(summary.nativeLimitations.loadingPolicyPreserved, true);
    assert.equal(summary.nativeLimitations.skippedHttpsCount, 0);
  }

  const urls = map.rows.map(r => r.url);
  assert.deepEqual(tests, urls);
  assert.equal(summary.total, urls.length);
  assert.equal(summary.unlisted, urls.length);
  assert.equal(raw.truncated, false);
  assert.equal(raw.requested, urls.length);
  const coverage = detectCoverage(urls, raw.results.map(r => r.test));
  assert.ok(coverage.ok && detectCoverage(urls, Object.keys(results)).ok);
  assert.deepEqual(summary.coverage, coverage);
  const counts = {}, evidenceCounts = {};
  const rows = map.rows.map(row => {
    const report = raw.results.find(r => r.test === row.url);
    const { actual, harness, subtests = [] } = report;
    assert.ok(!report.rerun && !report.originalActual && !report.retried && (report.attempts ?? 1) === 1);
    assert.equal(report.expected, 'PASS');
    assert.equal(report.unexpected, actual !== 'PASS');
    const failed = subtests.filter(s => s.status !== 'PASS').map(s => [s.name, s.status, s.message ?? null]);
    const result = results[row.url];
    assert.deepEqual(result, { actual, theirs: 'UNLISTED', reason: report.reason ?? harness?.message ?? null,
      pass: subtests.length - failed.length, failed });
    const evidence = outerEvidence(report);
    if (evidence === 'wrapper-subtest') assert.equal(actual, failed.length ? 'FAIL' : 'PASS');
    counts[actual] = (counts[actual] ?? 0) + 1;
    evidenceCounts[evidence] = (evidenceCounts[evidence] ?? 0) + 1;
    // The outer reporter cannot prove the phase or type of an inner throw.
    return { ...row, result, outerEvidence: evidence, harness, subtests,
      innerReporter: 'unobserved', observedPhase: row.negative ? 'unknown' : null, observedType: null };
  });
  assert.deepEqual(counts, summary.actual);
  assert.deepEqual(counts, raw.summary.byOutcome);
  assert.equal(raw.summary.total, urls.length);
  assert.equal(raw.summary.expected, counts.PASS ?? 0);
  assert.equal(raw.summary.unexpectedFail, urls.length - raw.summary.expected);
  assert.equal(raw.summary.unexpectedPass, 0);
  assert.equal(summary.unlistedPass, raw.summary.expected);
  assert.equal(exitCode, counts.PASS === urls.length ? '0' : '1');
  return { counts, evidenceCounts, rows };
}

function receipt(map, host, dir) {
  assert.ok(['node', 'native'].includes(host));
  assert.equal(git(ROOT, 'status', '--porcelain', '--untracked-files=normal'), '', 'Use a clean Surf checkout');
  const build = buildIds({ hostPath: host === 'native' ? join(ROOT, 'out/ks-serve') : null });
  const tree = git(ROOT, 'rev-parse', 'HEAD^{tree}');
  const sha256 = {};
  function read(key) {
    const bytes = readFileSync(key === 'tests' ? join(dir, 'tests.json') :
      join(dir, host, key === 'exitCode' ? 'exit-code' : key + '.json'));
    sha256[key] = digest(bytes);
    return key === 'exitCode' ? bytes.toString().trim() : JSON.parse(bytes);
  }
  const data = { tests: read('tests'), results: read('results'), summary: read('summary'),
    raw: read('raw'), exitCode: read('exitCode') };
  return { ...map, host, build, tree, attempt: 1, sha256, exitCode: data.exitCode, ...reconcile(map, host, build, data) };
}

if (import.meta.main) {
  const [action, manifest, host, dir] = process.argv.slice(2);
  const valid = action === '--receipt' ? dir && process.argv.length === 6 :
    ['--map', '--tests'].includes(action) && process.argv.length === 4;
  if (!valid) {
    throw new Error('Expected (--map | --tests) MANIFEST.json or --receipt MANIFEST.json HOST DIRECTORY');
  }
  const map = selection(manifest);
  const output = action === '--map' ? map : action === '--tests' ? map.rows.map(r => r.url) : receipt(map, host, dir);
  console.log(JSON.stringify(output, null, 2));
}
