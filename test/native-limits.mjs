// Exercise both directions of the page transport and reuse the engine slot.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const { chromium } = createRequire(deps + '/')('playwright-core');

// Hold six response bodies open. Cancel a queued request, then release a
// slot by aborting an active read. Only the surviving request should arrive.
async function checkConnections(page) {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push(req.url);
    res.setHeader('Content-Type', 'text/plain');
    res.write('start');
    if (!req.url.startsWith('/hold')) res.end('-end');
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const deadline = setTimeout(() => server.closeAllConnections(), 10000);
  try {
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    await page.evaluate(async () => {
      window.controllers = Array.from({length:7}, () => new AbortController());
      await Promise.all(controllers.slice(0, 6).map(async ({signal}, i) => {
        const reader = (await fetch('/hold' + i, {signal})).body.getReader();
        await reader.read();
        reader.read().catch(() => {});
      }));
    });
    const queued = page.waitForRequest('**/next', {timeout:5000});
    await page.evaluate(() => {
      window.cancelled = fetch('/cancel', {signal:controllers[6].signal}).catch(e => e.name);
      window.nextBody = fetch('/next').then(r => r.text());
    });
    await queued;
    assert.equal(await page.evaluate(() => { controllers[6].abort(); return cancelled; }), 'AbortError');
    assert.equal(await page.evaluate(() => { controllers[0].abort(); return nextBody; }), 'start-end');
    assert.equal(seen.filter(path => path.startsWith('/hold')).length, 6);
    assert.deepEqual(seen.filter(path => !path.startsWith('/hold')), ['/', '/next']);
    await page.evaluate(() => controllers.forEach(c => c.abort()));
    console.log('Queued and active HTTP cancellations released connection slots');
  } finally {
    clearTimeout(deadline);
    server.close();
    server.closeAllConnections();
  }
}
const host = spawn(process.env.KS_HOST ?? 'out/ks-serve', ['--port', '0'], {
  env: { ...process.env, KS_MAX_ENGINES: '2', KS_MAX_PAGE_BYTES: '32768' },
  stdio: ['ignore', 'pipe', 'inherit']
});
let browser;
try {
  const [line] = await once(host.stdout, 'data');
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
  const context = browser.contexts()[0];
  const page = await context.newPage();
  const peer = await context.newPage();
  await peer.evaluate(() => { window.answer = 42; });
  await assert.rejects(context.newPage(), /Cannot start page engine/);
  assert.equal(await page.evaluate(() => 6 * 7), 42);

  async function checkCrash(target, action) {
    await Promise.all([
      target.waitForEvent('crash', { timeout: 5000 }),
      assert.rejects(action(), /Target crashed/)
    ]);
  }
  // One protocol line includes the envelope and JSON escapes, in UTF-8.
  const [plain, escaped] = await Promise.all([
    page.evaluate(() => Array(8193).join('雪')),
    page.evaluate(() => 'a"\n'.repeat(5000))
  ]);
  assert.equal(plain, '雪'.repeat(8192));
  assert.equal(escaped, 'a"\n'.repeat(5000));
  assert.equal(await page.evaluate(() => 6 * 7), 42);
  // Even though the string alone fits, the serialized reply exceeds 32 KiB.
  await checkCrash(page, () => page.evaluate(() => 'x'.repeat(32768)));
  assert.equal(await peer.evaluate(() => window.answer), 42);
  const next = await context.newPage();
  await checkCrash(next, () => next.evaluate(s => s.length, 'x'.repeat(54000)));
  assert.equal(await peer.evaluate(() => window.answer), 42);
  const recovered = await context.newPage();
  assert.equal(await recovered.evaluate(() => 6 * 7), 42);
  console.log('Native engine limit, oversized replies and requests, and recovery passed');
  await checkConnections(recovered);
} finally {
  await browser?.close();
  host.kill();
}

// No tab can be evicted to satisfy a budget below the idle host and factory.
const idle = spawn(process.env.KS_HOST ?? 'out/ks-serve', ['--port', '0'], {
  env: {...process.env, KS_BROWSER_RSS_MIB:'1'}, stdio:['ignore','ignore','pipe']
});
let diagnostics = '';
idle.stderr.on('data', chunk => diagnostics += chunk);
const deadline = setTimeout(() => idle.kill(), 10000);
try {
  const [code] = await once(idle, 'close');
  assert.equal(code, 70, diagnostics);
  assert.match(diagnostics, /KS_BROWSER_RSS_MIB exceeded/);
  console.log('Native whole-browser budget enforced with no tabs');
} finally { clearTimeout(deadline); }
