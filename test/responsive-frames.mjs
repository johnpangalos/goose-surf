// Frames that take a size from the document in them: `frame-sizing`, the
// `responsive-embedded-sizing` meta element and `requestResize()`.
// KS_HOST names a native host; without it the Node host runs.
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(process.env.KITESURF_TEST_DEPS ? process.env.KITESURF_TEST_DEPS + '/' : new URL('../examples/', import.meta.url))('playwright-core');
const meta = allow => `<meta name=responsive-embedded-sizing content="allow-origins=${allow}">`;
const doc = (head, body = '<div style="width:100px;height:400px"></div>') =>
  `<!doctype html><head><style>*{margin:0}</style>${head}</head>${body}`;
let near, far;
const pages = {
  plain: () => doc(''),
  sized: () => doc(meta('*')),
  small: () => doc(meta('*'), '<div style="height:40px"></div>'),
  wide: () => doc(meta('*') + '<style>html{width:420px;height:90px}</style>', ''),
  text: () => doc(meta('*'), '<body style="font:0/0 a"><div style="display:inline-block;width:70px;height:30px"></div><div style="display:inline-block;width:60px;height:30px"></div>'),
  sticksOut: () => doc(meta('*') + '<style>html,body{height:100%}</style>', '<div style="height:320px"></div>'),
  near: () => doc(meta(near)),
  far: () => doc(meta(far)),
  self: () => doc(meta("'self'")),
  none: () => doc(meta("'none'")),
  inBody: () => doc('', '<body>' + meta('*') + '<div style="height:400px"></div>'),
  removed: () => doc(meta('*') + '<script>document.querySelector("meta").remove()</script>'),
  asks: () => doc(meta('*'), '<div id=d></div><script>onmessage=e=>{d.style.height=e.data;requestResize()}</script>'),
  seen: () => doc(`<script>parent.postMessage(innerHeight,'*')</script>` + meta('*'), '<div style="height:250px"></div>'),
};
const answer = (request, response) => {
  const name = new URL(request.url, near).pathname.slice(1);
  response.setHeader('content-type', 'text/html');
  response.end(name === 'top' ? '<!doctype html><style>*{margin:0}iframe{border:0;display:block}</style>' : pages[name]?.() ?? '');
};
const servers = [http.createServer(answer), http.createServer(answer)];
for (const server of servers) { server.listen(0, '127.0.0.1'); await once(server, 'listening'); }
near = `http://127.0.0.1:${servers[0].address().port}`;
far = `http://localhost:${servers[1].address().port}`;

const height = 'frame-sizing:content-height', width = 'frame-sizing:content-width';
// style, page, from another origin?, the size expected
const cases = [
  [height, 'sized', false, '300x400'], [height, 'sized', true, '300x400'],
  [height, 'small', false, '300x40'], [height, 'small', true, '300x40'],
  ['', 'sized', false, '300x150'], ['', 'sized', true, '300x150'],
  [height, 'plain', false, '300x150'], [height, 'plain', true, '300x150'],
  [width, 'wide', false, '420x150'], [width, 'text', false, '130x150'],
  ['frame-sizing:content-inline-size', 'wide', false, '420x150'],
  ['frame-sizing:content-block-size', 'wide', false, '300x90'],
  ['frame-sizing:content-block-size;writing-mode:vertical-rl', 'wide', false, '420x150'],
  [height + ';max-height:200px;width:50%', 'sized', false, '400x200'],
  [height, 'sticksOut', false, '300x320'],
  [height, 'near', false, '300x400'], [height, 'near', true, '300x400'],
  [height, 'far', false, '300x150'], [height, 'far', true, '300x150'],
  [height, 'self', false, '300x400'], [height, 'self', true, '300x150'],
  [height, 'none', false, '300x150'],
  [height, 'inBody', false, '300x150'], [height, 'removed', false, '300x400'],
];
const size = () => { const f = document.querySelector('iframe'); return f.offsetWidth + 'x' + f.offsetHeight; };
let host, browser, failed = 0, passed = 0;
const check = (name, got, want) => {
  if (got === want) { passed++; return; }
  failed++; console.log(`${name}: expected ${want}, got ${got}`);
};
try {
  const native = process.env.KS_HOST;
  host = spawn(native || process.execPath, [...(native ? [] : [fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url))]), '--port', '0'], {stdio:['ignore', 'pipe', 'inherit']});
  const [line] = await once(host.stdout, 'data');
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
  const page = await browser.newPage({viewport:{width:800, height:600}});
  const open = async (style, url, sandbox) => {
    await page.goto(near + '/top');
    await page.evaluate(([style, url, sandbox]) => new Promise(done => {
      window.said = [];
      onmessage = e => said.push(e.data);
      const f = document.createElement('iframe');
      if (sandbox) f.setAttribute('sandbox', sandbox);
      f.style.cssText = style; f.src = url;
      f.onload = done;
      document.body.append(f);
    }), [style, url, sandbox]);
  };
  const becomes = want => page.waitForFunction(([size, want]) => (0, eval)(`(${size})()`) === want, [String(size), want], {timeout:3000}).catch(() => {});
  for (const [style, name, other, want] of cases) {
    await open(style, (other ? far : near) + '/' + name);
    await becomes(want);
    check(`${name}${other ? ' of another origin' : ''} {${style}}`, await page.evaluate(size), want);
  }
  for (const other of [false, true]) {
    const at = other ? far : near, label = other ? ' of another origin' : '';
    await open(height, at + '/asks');
    for (const want of [120, 700, 30]) {
      await page.evaluate(h => frames[0].postMessage(h + 'px', '*'), want);
      await becomes('300x' + want);
      check('requestResize ' + want + label, await page.evaluate(size), '300x' + want);
    }
    // The size stays while another page of the origin loads, and goes with
    // the first that isn't sized. Another origin's page never learns it.
    await open(height, near + '/sized');
    await becomes('300x400');
    await page.evaluate(url => { document.querySelector('iframe').src = url; }, at + '/seen');
    await becomes('300x250');
    check('navigated' + label, await page.evaluate(size), '300x250');
    check('height the page saw' + label, String(await page.evaluate(() => said[0])), other ? '150' : '400');
    await page.evaluate(url => { document.querySelector('iframe').src = url; }, at + '/plain');
    await becomes('300x150');
    check('navigated to a plain page' + label, await page.evaluate(size), '300x150');
  }
  // Without allow-same-origin, no two pages in a frame share an origin.
  for (const other of [false, true]) {
    await open(height, near + '/sized', 'allow-scripts');
    await becomes('300x400');
    await page.evaluate(url => { document.querySelector('iframe').src = url; }, (other ? far : near) + '/seen');
    await becomes('300x250');
    check('height a sandboxed page saw', String(await page.evaluate(() => said[0])), '150');
  }
  // One that isn't shown is measured too, and has its size when it is.
  await open(height + ';display:none', near + '/sized');
  await page.evaluate(() => { document.querySelector('iframe').style.display = 'block'; });
  check('shown later', await page.evaluate(size), '300x400');
  await page.evaluate(() => { document.querySelector('iframe').style.setProperty('frame-sizing', 'auto'); });
  check('turned off', await page.evaluate(size), '300x150');
  check('requestResize at the top', await page.evaluate(() => { try { requestResize(); } catch (e) { return e.name; } }), 'NotAllowedError');
  console.log(`${passed} of ${passed + failed} sized frames are right`);
  if (failed) process.exitCode = 1;
} finally {
  await browser?.close();
  host?.kill();
  for (const server of servers) server.close();
}
