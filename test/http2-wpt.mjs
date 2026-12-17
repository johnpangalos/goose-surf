// Run the actual HTTP/2 handlers. The main WPT runner serves these same
// paths over HTTP/1, where the .h2.py resources cannot handle requests.
import {withBrowser} from './http2-browser.mjs';
import {once} from 'node:events';
import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
import {join} from 'node:path';
import assert from 'node:assert/strict';

async function serve(root, certs) {
  const temp = createServer();
  temp.listen(0, '127.0.0.1');
  await once(temp,'listening');
  const port = temp.address().port;
  await new Promise(resolve => temp.close(resolve));
  const config = join(certs,'wpt.json');
  writeFileSync(config,JSON.stringify({
    browser_host:'127.0.0.1', server_host:'127.0.0.1', bind_address:true,
    check_subdomains:false, alternate_hosts:{alt:'localhost'},
    ports:{http:['auto','auto'],https:['auto','auto'],h2:[port],ws:['auto'],wss:['auto'],dns:['auto']},
    ssl:{type:'pregenerated',pregenerated:{
      host_key_path:join(certs,'server.key'),host_cert_path:join(certs,'server.pem'),
      ca_cert_path:join(certs,'ca.pem'),
    }},
  }));
  const proc = spawn('python3',['wpt','serve','--config',config], {
    cwd:root, detached:true, stdio:['ignore','ignore','inherit'],
  });
  const close = async () => {
    if (proc.exitCode !== null || proc.signalCode !== null) return;
    proc.kill('SIGINT');
    await once(proc,'exit');
  };
  return {origin:'https://127.0.0.1:'+port,close};
}

async function run(browser, origin) {
  const files = [
    ['/fetch/api/basic/status.h2.any.html',7],
    ['/fetch/api/basic/status.h2.any.worker.html',7],
    ['/xhr/status.h2.window.html',7],
    ['/fetch/api/redirect/redirect-upload.h2.any.html',5],
    ['/fetch/api/redirect/redirect-upload.h2.any.worker.html',5],
    ['/fetch/api/basic/request-upload.h2.any.html',12],
  ];
  for (const [path, count] of files) {
    const page = await browser.newPage();
    const session = await page.context().newCDPSession(page);
    const protocols = new Set();
    session.on('Network.responseReceived', ({response}) => {
      if (response.url.startsWith(origin + '/')) protocols.add(response.protocol);
    });
    await session.send('Network.enable');
    for (let attempt=0;;attempt++) {
      try { await page.goto(origin+path, {timeout:10000}); break; }
      catch (e) { if (attempt>=45 || !/CONNECTION_REFUSED/.test(e.message)) throw e; await delay(200); }
    }
    const result = await page.evaluate(() => new Promise(resolve => {
      const t = setTimeout(()=>resolve({status:'timeout',tests:[]}), 15000);
      add_completion_callback((tests,status) => {
        clearTimeout(t);
        resolve({status:status.status, message:status.message, tests:tests.map(t=>[t.name,t.status,t.message])});
      });
    }));
    const failed = result.tests.filter(t=>t[1] !== 0);
    console.log(path, result.tests.length-failed.length, '/', result.tests.length, ...protocols);
    assert.deepEqual([...protocols], ['h2']);
    assert.equal(result.status, 0, result.message);
    assert.equal(result.tests.length, count);
    assert.deepEqual(failed, []);
    await page.close();
  }
}

const root = process.env.WPT_SRC ?? join(process.env.HOME, '.cache/kitesurf-wpt/src');
const certs = process.argv[2];
const {origin,close} = await serve(root, certs);
try {
  await withBrowser(origin, certs, browser => run(browser, origin));
} finally {
  await close();
}
