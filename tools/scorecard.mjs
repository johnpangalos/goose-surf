#!/usr/bin/env node
// Reproducible scorecard manifest verifier, Test262 Intl402 selector, and alpha diff generator.
//   node tools/scorecard.mjs --check-manifest [--suite wpt|playwright|puppeteer|intl402|all] [--test262 <dir>]
//   node tools/scorecard.mjs --run-intl --test262 <dir> --out <path> [--host out/ks-serve | --chromium]
//   node tools/scorecard.mjs --list-intl --test262 <dir> [--out <path>]
//   node tools/scorecard.mjs --diff --alpha docs/releases/v0.1.0-alpha.1 [--wpt <json>] [--playwright <json>] [--intl <json>] [--out <dir>] [--host <path>]
//   node tools/scorecard.mjs --self-test
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { buildIds, detectCoverage, loadManifest, readTsv, ROOT, verifySuiteManifest, writeTsv } from '../test/manifest.mjs';

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const opt = (name, fallback = null) => {
  const i = args.indexOf(name);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : fallback;
};

function parseFrontmatter(src) {
  const m = /\/\*---([\s\S]*?)---\*\//.exec(src);
  if (!m) return { flags: [], includes: [], features: [], negative: false };
  const body = m[1];
  const list = key => {
    const inline = new RegExp(`^${key}:\\s*\\[([^\\]]*)\\]`, 'm').exec(body);
    if (inline) return inline[1].split(',').map(s => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
    const block = new RegExp(`^${key}:\\s*\\n((?:\\s+-\\s+.*\\n?)*)`, 'm').exec(body);
    if (block) return block[1].split('\n').map(l => l.replace(/^\s*-\s*/, '').trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
    return [];
  };
  return {
    flags: list('flags'),
    includes: list('includes'),
    features: list('features'),
    negative: /^negative:/m.test(body),
  };
}

export function selectIntl402(test262Dir) {
  const manifest = loadManifest();
  const cfg = manifest.suites.intl402;
  const root = join(test262Dir, cfg.directory);
  if (!existsSync(root)) throw new Error(`Missing Test262 directory: ${root}`);
  const excludeFlags = new Set(cfg.excludeFlags ?? []);
  const excludeRes = (cfg.excludePatterns ?? []).map(p => new RegExp(p));
  const files = [];
  const walk = dir => {
    for (const entry of readdirSync(dir).sort()) {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) walk(full);
      else if (entry.endsWith('.js')) files.push(full);
    }
  };
  walk(root);
  const selected = [];
  for (const full of files) {
    const rel = relative(join(test262Dir, 'test'), full).replaceAll('\\', '/');
    if (excludeRes.some(r => r.test(rel))) continue;
    const fm = parseFrontmatter(readFileSync(full, 'utf8'));
    if (cfg.excludeNegative && fm.negative) continue;
    if (fm.flags.some(f => excludeFlags.has(f))) continue;
    selected.push({
      path: rel,
      includes: [...new Set([...cfg.defaultIncludes, ...fm.includes.map(i => `harness/${i}`)])],
      onlyStrict: fm.flags.includes('onlyStrict'),
      features: fm.features,
    });
  }
  selected.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return selected;
}

export function diffAgainstAlpha({ alphaDir, wptPath, playwrightPath, intlPath, hostPath = null }) {
  const ids = buildIds({ hostPath, enginePath: hostPath ? join(dirname(hostPath), 'ks-engine') : undefined });
  const report = {
    baseline: relative(ROOT, resolve(alphaDir)).replaceAll('\\', '/'),
    generatedAt: new Date().toISOString(),
    build: ids,
    suites: {},
  };

  if (wptPath) {
    const alpha = readTsv(join(alphaDir, 'wpt-remaining.tsv')).rows;
    const alphaMap = new Map(alpha.map(r => [r.path, r]));
    const current = JSON.parse(readFileSync(wptPath, 'utf8'));
    const fixed = [], regressed = [], changed = [], stillRemaining = [];
    const remainingRows = [];
    for (const [id, r] of Object.entries(current).sort(([a], [b]) => (a < b ? -1 : 1))) {
      const prev = alphaMap.get(id);
      const actual = r.actual ?? r.status;
      const expected = r.theirs ?? prev?.kitesurfExpected ?? 'PASS';
      if (actual === 'PASS') {
        if (prev) fixed.push({ path: id, was: prev.first, now: 'PASS', kitesurfExpected: prev.kitesurfExpected });
      } else {
        remainingRows.push([id, actual, expected]);
        if (!prev) regressed.push({ path: id, was: 'PASS', now: actual, kitesurfExpected: expected });
        else if (prev.first !== actual) changed.push({ path: id, was: prev.first, now: actual, kitesurfExpected: expected });
        else stillRemaining.push(id);
      }
    }
    report.suites.wpt = {
      evaluated: Object.keys(current).length,
      passed: Object.values(current).filter(r => (r.actual ?? r.status) === 'PASS').length,
      remaining: remainingRows.length,
      fixedCount: fixed.length,
      regressedCount: regressed.length,
      changedCount: changed.length,
      stillRemainingCount: stillRemaining.length,
      fixed,
      regressed,
      changed,
      remainingRows,
    };
  }

  if (playwrightPath) {
    const alpha = readTsv(join(alphaDir, 'playwright-remaining.tsv')).rows;
    const alphaMap = new Map(alpha.map(r => [r.test, r]));
    const current = JSON.parse(readFileSync(playwrightPath, 'utf8'));
    const fixed = [], regressed = [], changed = [], stillRemaining = [];
    const remainingRows = [];
    for (const [id, r] of Object.entries(current).sort(([a], [b]) => (a < b ? -1 : 1))) {
      const prev = alphaMap.get(id);
      const actual = r.status;
      const expected = r.theirs ?? prev?.kitesurfExpected ?? 'PASS';
      if (actual === 'passed' || actual === 'PASS') {
        if (prev) fixed.push({ test: id, was: prev['linux-x64'], now: 'passed', kitesurfExpected: prev.kitesurfExpected });
      } else {
        remainingRows.push([id, actual, expected]);
        if (!prev) regressed.push({ test: id, was: 'passed', now: actual, kitesurfExpected: expected });
        else if (prev['linux-x64'] !== actual) changed.push({ test: id, was: prev['linux-x64'], now: actual, kitesurfExpected: expected });
        else stillRemaining.push(id);
      }
    }
    report.suites.playwright = {
      evaluated: Object.keys(current).length,
      passed: Object.values(current).filter(r => r.status === 'passed' || r.status === 'PASS').length,
      remaining: remainingRows.length,
      fixedCount: fixed.length,
      regressedCount: regressed.length,
      changedCount: changed.length,
      stillRemainingCount: stillRemaining.length,
      fixed,
      regressed,
      changed,
      remainingRows,
    };
  }

  if (intlPath) {
    const alpha = readTsv(join(alphaDir, 'intl-remaining.tsv')).rows;
    const alphaMap = new Map(alpha.map(r => [r.test262, r]));
    const current = JSON.parse(readFileSync(intlPath, 'utf8'));
    const fixed = [], regressed = [], stillRemaining = [];
    const remainingRows = [];
    for (const [id, r] of Object.entries(current).sort(([a], [b]) => (a < b ? -1 : 1))) {
      const prev = alphaMap.get(id);
      const status = typeof r === 'string' ? r : r.status ?? r.result;
      if (status === 'PASS' || status === 'passed') {
        if (prev) fixed.push({ test262: id, was: prev.result, now: 'PASS' });
      } else {
        remainingRows.push([id, status]);
        if (!prev) regressed.push({ test262: id, was: 'PASS', now: status });
        else stillRemaining.push(id);
      }
    }
    report.suites.intl402 = {
      evaluated: Object.keys(current).length,
      passed: Object.values(current).filter(r => { const s = typeof r === 'string' ? r : r.status ?? r.result; return s === 'PASS' || s === 'passed'; }).length,
      remaining: remainingRows.length,
      fixedCount: fixed.length,
      regressedCount: regressed.length,
      stillRemainingCount: stillRemaining.length,
      fixed,
      regressed,
      remainingRows,
    };
  }

  return report;
}

if (flag('--self-test')) {
  const manifest = loadManifest();
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.suites.wpt.testsCount, 12862);
  assert.equal(manifest.suites.playwright.casesCount, 2460);
  assert.equal(manifest.suites.intl402.expectedCount, 1353);
  const cov = detectCoverage(['a', 'b', 'c'], ['a', 'a', 'd']);
  assert.deepEqual(cov.missing, ['b', 'c']);
  assert.deepEqual(cov.duplicates, ['a']);
  assert.deepEqual(cov.unexpected, ['d']);
  assert.equal(cov.ok, false);
  const tmp = mkdtempSync(join(tmpdir(), 'ks-scorecard-test-'));
  try {
    const sampleWpt = join(tmp, 'wpt.json');
    writeFileSync(sampleWpt, JSON.stringify({
      '/FileAPI/blob/Blob-constructor.any.html': { actual: 'PASS', theirs: 'FAIL' },
      '/WebCryptoAPI/getRandomValues.any.html': { actual: 'FAIL', theirs: 'FAIL' },
      '/dom/nodes/new-regression.html': { actual: 'TIMEOUT', theirs: 'PASS' },
    }));
    const diff = diffAgainstAlpha({ alphaDir: join(ROOT, 'docs/releases/v0.1.0-alpha.1'), wptPath: sampleWpt });
    assert.equal(diff.suites.wpt.fixedCount, 1);
    assert.equal(diff.suites.wpt.regressedCount, 1);
    assert.equal(diff.suites.wpt.stillRemainingCount, 1);
    assert.ok(diff.build.gitCommit);
    const tsvPath = join(tmp, 'out.tsv');
    writeTsv(tsvPath, ['path', 'first', 'kitesurfExpected'], diff.suites.wpt.remainingRows);
    const reread = readTsv(tsvPath);
    assert.equal(reread.rows.length, 2);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  console.log('scorecard self-test passed');
  process.exit(0);
}

if (flag('--check-manifest')) {
  const suite = opt('--suite', 'all');
  const upstream = process.env.KITESURF_SRC ?? '/tmp/ks-upstream/repo';
  const checkouts = {
    intl402: opt('--test262') || process.env.TEST262_SRC,
    wpt: process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src'),
    playwright: process.env.PLAYWRIGHT_SRC ?? join(homedir(), '.cache/kitesurf-pw/src'),
    puppeteer: process.env.PUPPETEER_SRC ?? join(homedir(), '.cache/kitesurf-pptr/src'),
  };
  const list = suite === 'all' ? Object.keys(checkouts).filter(name => checkouts[name]) : [suite];
  let failed = false;
  for (const name of list) {
    if (name === 'intl402' && !checkouts[name]) throw new Error('Provide --test262 <dir> or TEST262_SRC');
    const r = verifySuiteManifest(name, { upstream: name === 'intl402' ? undefined : upstream, checkout: checkouts[name] });
    console.log(`${r.ok ? 'OK  ' : 'FAIL'} ${name}${r.issues.length ? ': ' + r.issues.join('; ') : ''}`);
    if (!r.ok) failed = true;
  }
  process.exit(failed ? 1 : 0);
}

if (flag('--run-intl')) {
  const dir = opt('--test262') || process.env.TEST262_SRC, out = opt('--out');
  if (!dir || !out) throw new Error('--run-intl requires --test262 <dir> --out <path>');
  verifySuiteManifest('intl402', { checkout: dir, strict: true });
  const tests = selectIntl402(dir);
  assert.equal(tests.length, loadManifest().suites.intl402.expectedCount, 'Unexpected Intl selection');
  const { runIntl402 } = await import('../test/intl-suite.mjs');
  const reference = flag('--chromium');
  if (reference && (opt('--host') || !process.env.CHROMIUM))
    throw new Error('For --chromium set CHROMIUM and omit --host');
  const results = await runIntl402(dir, tests, opt('--host'), reference && process.env.CHROMIUM);
  assert.ok(detectCoverage(tests.map(t => t.path), Object.keys(results)).ok, 'Incomplete Intl report');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify(results, null, 2) + '\n');
  const passed = Object.values(results).filter(r => r === 'PASS').length;
  if (reference) console.log('Chromium reference ' + process.env.CHROMIUM);
  console.log(passed + '/' + tests.length + ' selected Intl scripts passed');
  process.exit(passed === tests.length ? 0 : 1);
}

if (flag('--list-intl')) {
  const dir = opt('--test262');
  if (!dir) throw new Error('--list-intl requires --test262 <dir>');
  const selected = selectIntl402(dir);
  const out = opt('--out');
  if (out) writeFileSync(out, JSON.stringify(selected, null, 2) + '\n');
  else console.log(JSON.stringify({ count: selected.length, sample: selected.slice(0, 5) }, null, 2));
  process.exit(0);
}

if (flag('--diff')) {
  const alphaDir = opt('--alpha', join(ROOT, 'docs/releases/v0.1.0-alpha.1'));
  const report = diffAgainstAlpha({
    alphaDir,
    wptPath: opt('--wpt'),
    playwrightPath: opt('--playwright'),
    intlPath: opt('--intl'),
    hostPath: opt('--host'),
  });
  const outDir = opt('--out');
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    const stripped = { ...report, suites: {} };
    for (const [k, v] of Object.entries(report.suites)) {
      const { remainingRows, ...summary } = v;
      stripped.suites[k] = summary;
      if (k === 'wpt') writeTsv(join(outDir, 'wpt-remaining.tsv'), ['path', 'first', 'kitesurfExpected'], remainingRows);
      if (k === 'playwright') writeTsv(join(outDir, 'playwright-remaining.tsv'), ['test', 'status', 'kitesurfExpected'], remainingRows);
      if (k === 'intl402') writeTsv(join(outDir, 'intl-remaining.tsv'), ['test262', 'result'], remainingRows);
    }
    writeFileSync(join(outDir, 'scorecard-diff.json'), JSON.stringify(stripped, null, 2) + '\n');
    console.log(`Wrote scorecard diff to ${outDir}`);
  } else {
    console.log(JSON.stringify(report, null, 2));
  }
  process.exit(0);
}

console.error('Usage: node tools/scorecard.mjs [--check-manifest | --run-intl --test262 <dir> --out <path> [--host out/ks-serve | --chromium] | --list-intl --test262 <dir> | --diff --alpha <dir> ... | --self-test]');
process.exit(2);
