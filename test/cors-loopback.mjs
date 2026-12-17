// Exercise CORS with two loopback ports. The original expose-headers
// test uses an IDN subdomain outside the native host's allowed origins.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {readFileSync} from 'node:fs';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');
const root = process.env.WPT_SRC ?? join(process.env.HOME,'.cache/kitesurf-wpt/src');
const cases = JSON.parse(readFileSync(join(root,'cors/resources/access-control-expose-headers.json')));
assert.equal(cases.length, 15);

async function requests({other, scope, count}) {
  const exposed = [];
  for (let i=0; i<count; i++) {
    const r = await fetch(other+'/expose/'+i);
    exposed.push([r.status,r.headers.get('content-language'),r.headers.get('bb-8')]);
  }
  const results = [];
  for (const header of ['X-Probe','x-probe','X-Other']) {
    const r = await fetch(other+'/'+scope, {
      method:'PUT',headers:{[header]:'1'},body:'hello',keepalive:header === 'x-probe',
    });
    results.push([r.type,r.status,r.headers.get('x-public'),r.headers.get('x-private'),await r.text()]);
  }
  const denied = await fetch(other+'/'+scope,{method:'PUT',headers:{'X-Denied':'1'}})
    .then(() => false, e => e.name === 'TypeError');
  const bodies = [];
  for (const kind of ['empty','repeated','charset','quoted']) {
    const response = await fetch(other+'/mime/'+kind);
    const blob = await response.blob();
    bodies.push([response.headers.get('content-type'),blob.type,[...new Uint8Array(await blob.arrayBuffer())]]);
  }
  return {exposed,results,denied,bodies};
}
const events = [];
const source = createServer((req,res) => {
  if (req.url === '/worker.js') return res.writeHead(200,{'Content-Type':'text/javascript'}).end(
    'onmessage = e => (' + requests.toString() + ')(e.data).then(r => postMessage(r), e => postMessage(String(e)))');
  res.writeHead(200,{'Content-Type':'text/html'}).end('ok');
});
const target = createServer((req,res) => {
  if (req.url.startsWith('/expose/')) {
    // Match WPT's expose-headers.py, including repeated fields and
    // characters that the Node response header API cannot serialize.
    const {input} = cases[Number(req.url.slice('/expose/'.length))];
    req.socket.end('HTTP/1.1 221 Exposed\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n'+
      'BB-8: hey\r\nContent-Language: mkay\r\n'+input+'\r\n\r\n','latin1');
    return;
  }
  if (req.url.startsWith('/mime/')) {
    const types = {
      empty:'', repeated:['text/plain','application/octet-stream'],
      charset:'text/html;charset=GBK', quoted:'text/plain;note="a, b"',
    };
    return res.writeHead(200, {
      'Access-Control-Allow-Origin':origin,'Content-Type':types[req.url.slice('/mime/'.length)],
    }).end(Buffer.from([0,128,255,1]));
  }
  const h = req.headers;
  events.push([req.method,h['access-control-request-headers'] ?? null,h['access-control-request-method'] ?? null,
    h.origin,h.referer,h['sec-fetch-mode'],h['sec-fetch-site'],h['sec-fetch-dest']]);
  res.setHeader('Access-Control-Allow-Origin',origin);
  if (req.method === 'OPTIONS') return res.writeHead(204,{
    'Access-Control-Allow-Methods':'PUT',
    'Access-Control-Allow-Headers':h['access-control-request-headers'] === 'x-other' ? 'x-other' : 'x-probe',
    'Access-Control-Max-Age':'60',
  }).end();
  res.writeHead(200,{'Access-Control-Expose-Headers':'x-public','X-Public':'allowed','X-Private':'hidden'});
  req.pipe(res);
});
async function listen(server) {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  return 'http://127.0.0.1:'+server.address().port;
}
const origin = await listen(source), other = await listen(target);
let host, browser;
try {
  if (process.argv.includes('--chromium')) {
    browser = await chromium.launch({executablePath:process.env.CHROMIUM});
  } else {
    const cmd = process.env.KS_HOST;
    host = spawn(cmd || process.execPath, [...(cmd ? [] : ['host/ks-serve.mjs']),'--port','0'],
      {stdio:['ignore','pipe','inherit']});
    const [out] = await once(host.stdout,'data',{signal:AbortSignal.timeout(10000)});
    browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(out))[0]);
  }
  const page = await browser.newPage();
  await page.goto(origin+'/doc');
  for (const scope of ['window','worker']) {
    const args = {other,scope,count:cases.length};
    const result = scope === 'window' ? await page.evaluate(requests,args) :
      await page.evaluate(args => new Promise((resolve,reject) => {
        const w = new Worker('/worker.js');
        w.onmessage = e => { w.terminate(); resolve(e.data); };
        w.onerror = e => reject(new Error(e.message));
        w.postMessage(args);
      }),args);
    assert.deepEqual(result.exposed,cases.map(c => [221,'mkay',c.exposed?'hey':null]));
    assert.deepEqual(result.results,Array(3).fill(['cors',200,'allowed',null,'hello']));
    assert.equal(result.denied,true);
    const bytes = [0,128,255,1];
    // Fetch's parsed MIME type keeps parameter case and picks the last
    // valid type. Chromium 159 lowercases the combined header instead.
    const repeated = 'text/plain, application/octet-stream';
    assert.deepEqual(result.bodies,[
      ['','',bytes],
      [repeated,host?'application/octet-stream':repeated,bytes],
      ['text/html;charset=GBK',host?'text/html;charset=GBK':'text/html;charset=gbk',bytes],
      ['text/plain;note="a, b"','text/plain;note="a, b"',bytes],
    ]);
    const meta = [origin,origin+'/','cors','same-site','empty'];
    const put = ['PUT',null,null,...meta];
    assert.deepEqual(events.splice(0),[
      ['OPTIONS','x-probe','PUT',...meta],put,put,['OPTIONS','x-other','PUT',...meta],put,
      ['OPTIONS','x-denied','PUT',...meta],
    ]);
    console.log(scope, cases.length, 'exposure cases, 3 PUTs, 3 preflights, request metadata and 4 MIME cases passed');
  }
} finally {
  await browser?.close();
  host?.kill();
  source.close();
  target.close();
}
