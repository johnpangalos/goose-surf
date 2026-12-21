// Shared manifest verification, coverage checks, and reproducible report helpers
// for the compatibility scorecard suites (WPT, Playwright, Puppeteer, Intl402).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const MANIFEST_PATH = join(ROOT, 'test/scorecard-manifest.json');

export function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export function gitRev(dir) {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

export function loadManifest() {
  return JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
}

export function buildIds({ hostPath = null, enginePath = null } = {}) {
  const engine = enginePath ?? join(ROOT, 'out/ks-engine');
  const library = join(dirname(engine), 'engine.so');
  const host = hostPath ?? join(ROOT, 'host/ks-serve.mjs');
  return {
    gitCommit: gitRev(ROOT),
    hostMode: hostPath ? 'native' : 'node',
    ksEngineSha256: existsSync(engine) ? sha256File(engine) : null,
    ...(existsSync(library) ? { ksEngineLibrarySha256: sha256File(library) } : {}),
    hostSha256: existsSync(host) ? sha256File(host) : null,
  };
}

export function verifySuiteManifest(suiteName, { upstream, checkout, strict = false } = {}) {
  const manifest = loadManifest();
  const suite = manifest.suites[suiteName];
  if (!suite) throw new Error(`Unknown scorecard suite: ${suiteName}`);
  const issues = [];
  const checkRev = (name, dir) => {
    const expected = manifest.revisions[name];
    if (!expected || !dir) return;
    if (!existsSync(dir)) { issues.push(`${name} checkout missing`); return; }
    const actual = gitRev(dir);
    if (actual !== expected) issues.push(`${name} revision mismatch: expected ${expected}, got ${actual}`);
  };
  checkRev('upstream', upstream);
  if (suiteName === 'intl402') checkRev('test262', checkout);
  if (suiteName === 'wpt' || suiteName === 'playwright' || suiteName === 'puppeteer') checkRev(suiteName, checkout);
  if (upstream && suite.testsFile) {
    const p = join(upstream, suite.testsFile);
    if (!existsSync(p)) issues.push(`Missing upstream ${suite.testsFile}`);
    else if (sha256File(p) !== suite.testsSha256) issues.push(`${suite.testsFile} digest mismatch`);
  }
  if (upstream && suite.expectationsFile) {
    const p = join(upstream, suite.expectationsFile);
    if (!existsSync(p)) issues.push(`Missing upstream ${suite.expectationsFile}`);
    else if (sha256File(p) !== suite.expectationsSha256) issues.push(`${suite.expectationsFile} digest mismatch`);
  }
  for (const [rel, expected] of Object.entries(suite.patches ?? {})) {
    const p = join(ROOT, rel);
    if (!existsSync(p)) issues.push(`Missing local patch ${rel}`);
    else if (sha256File(p) !== expected) issues.push(`Local patch digest mismatch for ${rel}`);
  }
  if (strict && issues.length) {
    throw new Error(`Scorecard manifest verification failed for ${suiteName}:\n  - ${issues.join('\n  - ')}`);
  }
  return { ok: issues.length === 0, issues, manifestVersion: manifest.schemaVersion, baselineRelease: manifest.baselineRelease };
}

export function detectCoverage(expectedIds, seenIds) {
  const expected = new Set(expectedIds);
  const seen = new Set();
  const duplicates = [];
  const unexpected = [];
  for (const id of seenIds) {
    if (seen.has(id)) duplicates.push(id);
    else seen.add(id);
    if (expected.size && !expected.has(id)) unexpected.push(id);
  }
  const missing = [...expected].filter(id => !seen.has(id)).sort();
  duplicates.sort();
  unexpected.sort();
  return { missing, duplicates, unexpected, ok: !missing.length && !duplicates.length && !unexpected.length };
}

export function writeTsv(path, columns, rows) {
  const lines = [columns.join('\t')];
  for (const row of rows) {
    lines.push(row.map(v => String(v ?? '').replace(/[\t\r\n]+/g, ' ')).join('\t'));
  }
  writeFileSync(path, lines.join('\n') + '\n');
}

export function readTsv(path) {
  const lines = readFileSync(path, 'utf8').split(/\r?\n/).filter(Boolean);
  if (!lines.length) return { columns: [], rows: [] };
  const columns = lines[0].split('\t');
  const rows = lines.slice(1).map(line => {
    const parts = line.split('\t');
    const obj = {};
    columns.forEach((c, i) => { obj[c] = parts[i] ?? ''; });
    return obj;
  });
  return { columns, rows };
}
