// Runs the web-platform-tests upstream Kitesurf curates, with upstream's own
// runner, and compares the result with what upstream records for itself.
//   node test/wpt-suite.mjs [--list] [--passing] [--groups] [--chromium | --chromium-experimental] [--fresh-context] [path prefix or substring...]
// WPT_SRC is a web-platform-tests checkout at upstream's revision, KITESURF_SRC
// an upstream Kitesurf checkout that can import puppeteer-core and pngjs.
import { execFileSync, spawn } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIds, detectCoverage, verifySuiteManifest, writeTsv } from './manifest.mjs';

const wpt = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
const upstream = resolve(process.env.KITESURF_SRC ?? '/tmp/ks-upstream/repo');
const manifestCheck = verifySuiteManifest('wpt', { upstream, checkout: wpt, strict: !!process.env.VERIFY_MANIFEST });
const nativeHost = process.env.KS_HOST || null;
// Optional second measurement for fixtures using WPT's alternate site.
// The native broker accepts both loopback names. Subdomains and HTTPS
// still have the same restrictions as in the default run.
const loopbackSites = process.env.WPT_LOOPBACK_SITES === '1';
const wptHost = process.env.WPT_HOST ?? (loopbackSites ? 'localhost' : nativeHost ? '127.0.0.1' : 'web-platform.test');
if (loopbackSites && (!nativeHost || wptHost !== 'localhost'))
  throw new Error('WPT_LOOPBACK_SITES requires KS_HOST and WPT_HOST=localhost or unset');
const json = path => JSON.parse(readFileSync(path, 'utf8'));
const here = name => fileURLToPath(new URL(name, import.meta.url));
const words = process.argv.slice(2).filter(a => !a.startsWith('--'));
const flag = name => process.argv.includes(name);
// Keep experimental platform checks separate. For example, Grid Lanes
// can pass a reftest in the default shell when both pages fall back to block.
const experimental = flag('--chromium-experimental');
if (experimental && flag('--chromium')) throw new Error('Choose a single Chromium configuration');
const reference = experimental || flag('--chromium');
if (reference && (nativeHost || !process.env.CHROMIUM || !process.env.RESULTS))
  throw new Error('For Chromium runs set CHROMIUM and a separate RESULTS file and unset KS_HOST');
const sample = +(process.env.SAMPLE ?? 1), lanes = +(process.env.WORKERS ?? 10);
const expectations = json(join(upstream, 'tests/wpt-expectations.json'));
const upstreamTests = json(join(upstream, 'tests/wpt-tests.json'));
const listed = new Set(upstreamTests);
// PASS is Kitesurf's default inside its selection. Extra WPT files have
// no comparison result, but still have to pass when we run them.
const theirs = t => listed.has(t) ? expectations[t]?.expected ?? 'PASS' : 'UNLISTED';
const required = t => !listed.has(t) || theirs(t) === 'PASS';
const tests = (process.env.TESTS ? json(process.env.TESTS) : upstreamTests)
  .filter(t => !words.length || words.some(w => (w.startsWith('/') ? t.startsWith(w) : t.includes(w))))
  .filter(t => !flag('--passing') || required(t))
  .filter((t, i) => i % sample === 0);
// The order spreads slow neighbours over the lanes and is the same every time.
const spread = tests.map((t, i) => [(i * 7919) % 10007, t]).sort((a, b) => a[0] - b[0]).map(p => p[1]);
const out = mkdtempSync(join(tmpdir(), 'ks-wpt-'));
// Apply navigation and accessibility support to a private runner copy. Keep
// the checkout untouched and fail loudly if the patch no longer applies.
const runner = join(out, 'wpt-exec.mjs');
copyFileSync(join(upstream, 'scripts/wpt-exec.mjs'), runner);
copyFileSync(join(upstream, 'scripts/wpt-testdriver.mjs'), join(out, 'wpt-testdriver.mjs'));
for (const name of ['wpt-shared.mjs', 'wpt-ref-cache.mjs'])
  symlinkSync(join(upstream, 'scripts', name), join(out, name));
symlinkSync(join(upstream, 'node_modules'), join(out, 'node_modules'));
execFileSync('git', ['apply', '--no-index', here('wpt-exec.patch'), here('wpt-testdriver.patch')], { cwd: out });
if (flag('--fresh-context'))
  execFileSync('git', ['apply', '--no-index', here('wpt-fresh-context.patch')], { cwd: out });

// Keep first-attempt evidence when the local font IDL page registers no tests.
// This function is copied into the temporary executor, never into the page.
function observeFontScripts(page, url) {
  const scripts = new Map(['testharness', 'testharnessreport', 'WebIDLParser', 'idlharness']
    .map(name => [new URL('/resources/' + name + '.js', url).href, name]));
  // Later events refer to the request's array index, including duplicate loads.
  const events = [], requests = new WeakMap();
  function record(...fields) {
    if (events.length < 24) events.push(fields);
    else if (events.length === 24) events.push(['truncated']);
  }
  const listeners = {
    request(req) {
      const name = scripts.get(req.url());
      if (!name || events.length > 24) return;
      requests.set(req, events.length);
      record('request', name);
    },
    response(res) {
      const req = res.request();
      if (requests.has(req)) record('response', requests.get(req), res.status());
    },
    requestfinished(req) { if (requests.has(req)) record('finished', requests.get(req)); },
    requestfailed(req) { if (requests.has(req)) record('failed', requests.get(req)); },
    pageerror(error) {
      try { if (page.url() !== url) return; } catch { return; }
      const kind = ['ReferenceError', 'SyntaxError', 'TypeError'].includes(error?.name) ? error.name : 'Error';
      const missing = /^(?:ReferenceError: )?idl_test is not defined$/.test(error?.message);
      record('pageerror', kind, missing ? 'idl_test is not defined' : 'other');
    },
  };
  for (const [event, fn] of Object.entries(listeners)) page.on(event, fn);
  function stop() {
    for (const [event, fn] of Object.entries(listeners)) page.off(event, fn);
  }
  return { events, stop };
}

const fontIdl = '/css/css-font-loading/idlharness.https.html';
if (manifestCheck.ok && process.env.ONCE === '1' && !reference && !nativeHost &&
    !flag('--fresh-context') && wptHost === 'web-platform.test' && tests.includes(fontIdl)) {
  const source = readFileSync(runner, 'utf8');
  const start = 'inFlight.set(laneTag, { testPath, idx, startedAt: t0, engine });';
  const stop = 'inFlight.delete(laneTag);';
  const row = '\n        subtests: r.subtests,';
  if ([start, stop, row].some(anchor => source.split(anchor).length !== 2))
    console.warn('Skipping font script diagnostics for an unexpected WPT runner');
  else writeFileSync(runner, source
    .replace(start, () => start + `\n      const trace = testPath === ${JSON.stringify(fontIdl)}
        ? (${observeFontScripts})(page, WPT_BASE + testPath) : null;`)
    .replace(stop, '$&\n        trace?.stop();')
    .replace(row, `$&
        ...(trace && !r.subtests.length && !Object.values(r.counts ?? {}).some(Boolean)
          ? { fontScripts: trace.events } : {}),`));
}
if (reference) {
  // Keep the upstream liveness probe, using Chromium's discovery endpoint.
  const source = readFileSync(runner, 'utf8');
  const probe = '"/health"),';
  if (source.split(probe).length !== 2) throw new Error('Unexpected WPT health probe');
  writeFileSync(runner, source.replace(probe, '"/json/version"),'));
}
// Every result is measured, so what upstream fails must not shorten a test.
writeFileSync(join(out, 'expectations.json'), '{}');

// Two runs can see the same server on port 8000. If the owner exits
// first, the other run silently loses its fixtures. An abstract socket
// shares the ports' network namespace and disappears on process exit.
async function reserveServer() {
  if (process.platform !== 'linux') return;
  let waiting = false;
  for (;;) {
    const lock = createServer(socket => socket.destroy());
    try {
      lock.listen('\0goose-surf-wpt-8000');
      await once(lock, 'listening');
      return lock;
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error;
      if (!waiting) console.error('Waiting for another Goose Surf WPT run to release port 8000');
      waiting = true;
      await delay(250);
    }
  }
}
const testId = r => r.testPath ?? r.test ?? r.path;
const rows = [];
async function batch(base, list, concurrency) {
  if (!list.length) return;
  // A long HTTP run can exhaust a host. Start the HTTPS batch with
  // fresh processes and a separate output file, even after a failure.
  const protocol = new URL(base).protocol.slice(0,-1);
  const report = join(out, protocol+'-report.json');
  const selection = join(out, protocol+'-tests.json');
  writeFileSync(selection, JSON.stringify(list));
  const hosts = [], browsers = [], endpoints = [];
  try {
    for (let i = 0; i < Math.min(concurrency, list.length); i++) {
      if (reference) {
        const puppeteer = createRequire(runner)('puppeteer-core');
        const browser = await puppeteer.launch({
          executablePath: process.env.CHROMIUM, headless: 'shell',
          acceptInsecureCerts: protocol === 'https',
          args: [...(experimental ? ['--enable-experimental-web-platform-features'] : []),
            '--host-resolver-rules=MAP *.web-platform.test 127.0.0.1, MAP web-platform.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
        });
        browsers.push(browser);
        endpoints.push('--ws', browser.wsEndpoint());
        continue;
      }
      const cmd = nativeHost || process.execPath;
      const hostArgs = nativeHost ? ['--port', '0'] : ['--import', here('./wpt-hosts.mjs'), here('../host/ks-serve.mjs'), '--port', '0'];
      const host = spawn(cmd, hostArgs, {
        stdio: ['ignore', 'pipe', flag('--verbose') ? 'inherit' : 'ignore'],
        env: { ...process.env, KS_TOUCH: '1', NODE_TLS_REJECT_UNAUTHORIZED: '0', NODE_NO_WARNINGS: '1' },
      });
      hosts.push(host);
      const [line] = await Promise.race([
        once(host.stdout, 'data'),
        once(host, 'exit').then(([code, signal]) => { throw new Error('WPT host exited during startup: '+(signal ?? code)); }),
      ]);
      endpoints.push('--ws', /ws:\S+/.exec(String(line))[0]);
    }
    const run = spawn(process.execPath, ['--import', here('./wpt-hosts.mjs'), runner,
      ...endpoints, '--base', base, '-j', String(hosts.length + browsers.length), '--tests-file', selection,
      '--expectations', join(out, 'expectations.json'), '--json-out', report, '--timeout', process.env.TIMEOUT ?? '12000',
      ...(process.env.ONCE ? ['--no-rerun-crashes'] : []),
      ...(process.env.SAVE_DIFF ? ['--save-diff', process.env.SAVE_DIFF] : [])], {
        stdio: ['ignore', flag('--verbose') ? 'inherit' : 'ignore', 'inherit'],
        env: { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: '0', NODE_NO_WARNINGS: '1' },
      });
    const [code, signal] = await once(run, 'exit');
    // Upstream also exits 1 on test failures. Validate the report itself.
    if (signal || code > 1) throw new Error(protocol+' WPT runner exited: '+(signal ?? code));
    const raw = json(report);
    const results = Array.isArray(raw) ? raw : raw.results;
    const pending = new Set(list);
    for (const result of results) {
      if (!pending.delete(testId(result))) throw new Error('Duplicate or unrelated WPT result: '+testId(result));
    }
    if (pending.size) throw new Error('Incomplete '+protocol+' WPT report, missing '+pending.size+' tests including '+pending.values().next().value);
    rows.push(...results);
  } finally {
    for (const host of hosts) host.kill();
    await Promise.all(browsers.map(browser => browser.close()));
  }
}

// Dedicated worker tests run two engines at once. On small CI runners,
// let the page drain worker messages without competing with other tests.
async function runProtocol(base, list) {
  if (!flag('--serial-workers')) return batch(base, list, lanes);
  const worker = path => path.includes('.worker.');
  await batch(base, list.filter(worker), 1);
  await batch(base, list.filter(path => !worker(path)), lanes);
}

const lock = await reserveServer();
let server;
try {
  const up = () => fetch('http://127.0.0.1:8000/resources/testharness.js').then(r => r.ok, () => false);
  const running = await up();
  if (running && loopbackSites) throw new Error('WPT_LOOPBACK_SITES needs its own WPT server on port 8000');
  if (!running) {
    const sites = loopbackSites ? { browser_host: wptHost, alternate_hosts: { alt: '127.0.0.1' } } : {};
    writeFileSync(join(out, 'config.json'), JSON.stringify({ ...sites, check_subdomains: false, server_host: '127.0.0.1', bind_address: true, ports: { http: [8000, 8001], https: [8443, 8444], ws: [8002], wss: [8445] } }));
    server = spawn('python3', ['wpt', 'serve', '--config', join(out, 'config.json'), '--no-h2'], { cwd: wpt, stdio: 'ignore', detached: true });
    for (let i = 0; i < 300 && !(await up()); i++) await delay(200);
  }
  await runProtocol(`http://${wptHost}:8000`, spread.filter(t => !t.includes('.https.')));
  if (!nativeHost) await runProtocol(`https://${wptHost}:8443`, spread.filter(t => t.includes('.https.')));
} finally {
  try {
    if (server && server.exitCode === null && server.signalCode === null) {
      process.kill(-server.pid);
      await once(server, 'exit');
    }
  } finally {
    lock?.close();
  }
}

const results = {}, groups = {};
const actualCounts = {}, seenIds = [];
let both = 0, missing = [], extra = 0, neither = 0, lostContext = 0, retryCount = 0;
let unlisted = 0, unlistedPass = 0;
for (const r of rows) {
  const id = testId(r);
  seenIds.push(id);
  const failed = (r.subtests ?? []).filter(s => s.status !== 'PASS');
  const reason = r.reason ?? r.harness?.message ?? null;
  if (reason && /context|destroyed|target closed|detached/i.test(String(reason))) lostContext++;
  if (r.retried || r.attempts > 1) retryCount++;
  actualCounts[r.actual] = (actualCounts[r.actual] ?? 0) + 1;
  results[id] = { actual: r.actual, theirs: theirs(id), reason, pass: (r.subtests ?? []).length - failed.length, failed: failed.map(s => [s.name, s.status, s.message]) };
  if (id === fontIdl && r.fontScripts) results[id].fontScripts = r.fontScripts;
  const g = (groups[id.split('/').slice(1, id.startsWith('/css/') || id.startsWith('/html/') || id.startsWith('/dom/') ? 3 : 2).join('/')] ??= [0, 0]);
  if (required(id)) {
    g[1]++;
    if (!listed.has(id)) unlisted++;
    if (r.actual === 'PASS') {
      g[0]++;
      if (listed.has(id)) both++;
      else unlistedPass++;
    } else missing.push(id);
  } else r.actual === 'PASS' ? extra++ : neither++;
}
const upstreamMisses = missing.length - (unlisted - unlistedPass);
const expectedRan = nativeHost ? spread.filter(t => !t.includes('.https.')) : spread;
const coverage = detectCoverage(expectedRan, seenIds);
missing.sort();
if (flag('--list') || words.length) for (const id of missing) {
  const r = results[id];
  console.log(`MISSING ${id} ${r.actual}${r.reason ? ' ' + String(r.reason).slice(0, 200) : ''}`);
  for (const f of r.failed.slice(0, words.length ? 8 : 2)) console.log(`        ${f[1]} ${f[0].slice(0, 100)}: ${String(f[2]).slice(0, 200)}`);
}
if (flag('--groups')) for (const [g, [a, b]] of Object.entries(groups).sort((x, y) => (y[1][1] - y[1][0]) - (x[1][1] - x[1][0]))) if (b > a) console.log(`${String(b - a).padStart(6)} missing of ${String(b).padStart(5)}  ${g}`);
writeFileSync(process.env.RESULTS ?? '/tmp/ks-wpt-results.json', JSON.stringify(results, null, 1));
if (process.env.TSV) {
  const tsvRows = Object.entries(results).filter(([, r]) => r.actual !== 'PASS').sort(([a], [b]) => (a < b ? -1 : 1)).map(([id, r]) => [id, r.actual, r.theirs]);
  writeTsv(process.env.TSV, ['path', 'first', 'kitesurfExpected'], tsvRows);
}
if (process.env.SUMMARY) {
  writeFileSync(process.env.SUMMARY, JSON.stringify({
    suite: 'wpt',
    build: reference ? { ...(experimental && {experimentalWebPlatformFeatures:true}), chromium: execFileSync(process.env.CHROMIUM, ['--version'], {encoding:'utf8'}).trim() } : buildIds({ hostPath: nativeHost }),
    manifest: manifestCheck,
    workers: lanes,
    ...(flag('--serial-workers') && { serialWorkers: true }),
    timeoutMs: Number(process.env.TIMEOUT ?? 12000),
    once: Boolean(process.env.ONCE),
    freshContext: flag('--fresh-context'),
    wptHost,
    ...(loopbackSites ? { alternateHost: '127.0.0.1' } : {}),
    ...(nativeHost ? {
      nativeLimitations: {
        skippedHttpsCount: spread.filter(t => t.includes('.https.')).length,
        unavailableRouting: ['wpt-hosts.mjs DNS override for *.web-platform.test', 'self-signed HTTPS bypass'],
        loadingPolicyPreserved: true,
      },
    } : {}),
    total: Object.keys(results).length,
    actual: actualCounts,
    lostContext,
    retries: retryCount,
    unlisted,
    unlistedPass,
    upstreamPass: both + upstreamMisses,
    bothPass: both,
    remainingUpstreamPasses: upstreamMisses,
    additionalPasses: extra,
    neither,
    coverage,
  }, null, 2) + '\n');
}
if (rows.length > unlisted) {
  console.log(`Matched ${both}/${both + upstreamMisses} expected Kitesurf passes. Of the other listed tests, ${extra} passed and ${neither} did not.`);
}
if (unlisted) console.log(`${unlistedPass}/${unlisted} passed outside Kitesurf's selection.`);
const browser = experimental ? 'Chromium (experimental features)' : reference ? 'Chromium' : nativeHost ? 'Goose Surf (native)' : 'Goose Surf (Node)';
console.log(`${browser} passed ${actualCounts.PASS ?? 0}/${rows.length} WPT files against their assertions or reference pages.`);
process.exit(missing.length || !coverage.ok ? 1 : 0);
