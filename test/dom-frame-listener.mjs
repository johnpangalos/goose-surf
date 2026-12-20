// Isolate the legacy document.domain prerequisite of the two incumbent-global
// WPT cases. Use only local test sites and the same DNS mapping as wpt-suite.
// node test/dom-frame-listener.mjs [--chromium]
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const deps = process.env.KITESURF_TEST_DEPS ?? fileURLToPath(new URL('../examples', import.meta.url));
const {chromium} = createRequire(deps + '/')('playwright-core');

const reference = process.argv.includes('--chromium');
const site = 'web-platform.test';
const server = createServer((request, response) => {
  response.setHeader('Content-Type', 'text/html');
  const path = request.url;
  const child = path === '/same' ? 'www1' : 'www2';
  if (path === '/child') {
    response.end(`<!doctype html><body><script>
      document.domain = '${site}';
      onmessage = e => {
        if (e.data === 'ping') parent.postMessage({domain:document.domain}, '*');
        else if (e.data === 'click') document.body.click();
        else if (e.data === 'bound') parent.postMessage({origin:e.origin}, '*');
      };
    </script>`);
  } else {
    response.end(`<!doctype html><iframe src="http://${child}.${site}:${port}/child"></iframe>
      <script>
        document.domain = '${site}';
        window.trace = [];
        onload = () => frames[0].postMessage('ping', '*');
        onmessage = e => {
          if (e.source !== frames[0]) return;
          if (e.data.domain) {
            trace.push([document.domain, e.data.domain, e.origin]);
            // No callback has been registered at this point.
            const doc = document.querySelector('iframe').contentDocument;
            if (!doc) { trace.push('separate documents'); return; }
            const child = frames[0];
            doc.body.addEventListener('click', child.postMessage.bind(child, 'bound', '*', undefined));
            child.postMessage('click', '*');
          } else trace.push(e.data.origin);
        };
      </script>`);
  }
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const {port} = server.address();
let browser, host;
try {
  if (reference) {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM, chromiumSandbox: true,
      args: ['--host-resolver-rules=MAP *.web-platform.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
    });
  } else {
    const here = name => fileURLToPath(new URL(name, import.meta.url));
    host = spawn(process.execPath, ['--import', here('wpt-hosts.mjs'), here('../host/ks-serve.mjs'),
                 '--port', '0'], {stdio:['ignore','pipe','inherit']});
    const [line] = await once(host.stdout, 'data');
    browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
  }
  const origin = `http://www1.${site}:${port}`;
  for (const fixture of ['same', 'different']) {
    const page = reference ? await browser.newPage() : await browser.contexts()[0].newPage();
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => console.log(fixture, e.message));
    await page.goto(origin + '/' + fixture);
    try {
      await page.waitForFunction(() => window.trace?.length === 2);
    } catch (error) {
      console.log(fixture, 'incomplete trace', await page.evaluate(() => window.trace));
      throw error;
    }
    const trace = await page.evaluate(() => window.trace);
    console.log(fixture, JSON.stringify(trace));
    assert.equal(trace[0][2], fixture === 'same' ? origin : origin.replace('www1.', 'www2.'));
    if (!reference) {
      assert.deepEqual(trace[0].slice(0, 2), [site,site]);
      assert.equal(trace[1], fixture === 'same' ? origin : 'separate documents');
    } else if (fixture === 'same' || trace[1] !== 'separate documents') {
      assert.equal(trace[1], origin);
    }
    await page.close();
  }
} finally {
  await browser?.close();
  host?.kill();
  server.close();
}
