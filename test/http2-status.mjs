// The regular WPT server runs with --no-h2. Run its unmodified status
// assertions separately on a TLS server that only accepts HTTP/2.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createSecureServer} from 'node:http2';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');
const root = process.env.WPT_SRC ?? join(process.env.HOME,'.cache/kitesurf-wpt/src');
const harness = readFileSync(join(root,'resources/testharness.js'));
const cases = readFileSync(join(root,'fetch/api/basic/status.h2.any.js'));
const certs = process.argv[2];
const server = createSecureServer({
  key:readFileSync(join(certs,'server.key')), cert:readFileSync(join(certs,'server.pem')),
});
const statuses = [];
const report = `add_completion_callback((tests, result) => {
  const values = [result.status, tests.map(t => [t.status, t.message])];
  if (typeof document === 'object') window.report = values;
  else postMessage(values);
});`;
server.on('stream', (stream,headers) => {
  assert.equal(stream.session.alpnProtocol, 'h2');
  const url = new URL(headers[':path'], 'https://127.0.0.1');
  const send = (type,body) => {
    stream.respond({':status':200,'content-type':type,'cache-control':'no-store'});
    stream.end(body);
  };
  switch (url.pathname) {
    case '/xhr/resources/status.py': {
      // Mirror status.py's defaults. HTTP/2 carries no reason phrase.
      const status = Number(url.searchParams.get('code'));
      statuses.push(status);
      stream.respond({':status':status,'content-type':'','x-request-method':headers[':method']});
      return stream.end();
    }
    case '/testharness.js': return send('text/javascript',harness);
    case '/cases.js': return send('text/javascript',cases);
    case '/window': return send('text/html',`<!doctype html>
      <script src="/testharness.js"></script><script>${report}</script><script src="/cases.js"></script>`);
    case '/worker.js': return send('text/javascript',`
      importScripts('/testharness.js');
      ${report}
      importScripts('/cases.js');
      done();`);
    case '/worker': return send('text/html',`<!doctype html><script>
      const w = new Worker('/worker.js');
      w.onmessage = e => { if (Array.isArray(e.data)) window.report = e.data; };
    </script>`);
    default: stream.respond({':status':404}); stream.end();
  }
});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin = 'https://127.0.0.1:' + server.address().port;
const reference = process.argv.includes('--chromium');
const host = reference ? null : spawn(process.env.KS_HOST || 'out/ks-serve', ['--port','0'], {
  env:{...process.env, KS_FIXTURE_ORIGINS:origin}, stdio:['ignore','pipe','inherit'],
});
let browser;
try {
  if (reference) {
    browser = await chromium.launch({executablePath:process.env.CHROMIUM,
      env:{...process.env, HOME:join(certs,'home'), XDG_CONFIG_HOME:join(certs,'home/.config')}});
  } else {
    const [line] = await once(host.stdout,'data',{signal:AbortSignal.timeout(10000)});
    browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
  }
  const protocols = new Set();
  // Use fresh contexts so a cacheable response (e.g. 410) cannot
  // satisfy the worker check without reaching the HTTP/2 server.
  for (const kind of ['window','worker']) {
    const page = await browser.newPage();
    const cdp = await page.context().newCDPSession(page);
    cdp.on('Network.responseReceived', ({response}) => {
      if (response.url.startsWith(origin + '/xhr/')) protocols.add(response.protocol);
    });
    await cdp.send('Network.enable');
    page.setDefaultTimeout(10000);
    statuses.length = 0;
    await page.goto(origin+'/'+kind);
    await page.waitForFunction(() => window.report);
    const [status, tests] = await page.evaluate(() => window.report);
    assert.deepEqual(statuses,[200,210,400,404,410,500,502]);
    assert.equal(status,0);
    assert.deepEqual(tests.map(t => t[0]),Array(7).fill(0),JSON.stringify(tests));
    console.log(kind, '7/7 HTTP/2 status assertions passed');
    await page.close();
  }
  assert.deepEqual([...protocols], ['h2']);
} finally {
  await browser?.close();
  host?.kill();
  server.close();
}
