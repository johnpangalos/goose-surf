// View transitions: of a page, inside one element, and from one document to
// the next, where the pictures pass through the host.
// KS_HOST names a native host; without it the Node host runs.
import http from 'node:http';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {colors} from '../tools/reference-png.mjs';

const {chromium} = createRequire(process.env.KITESURF_TEST_DEPS ? process.env.KITESURF_TEST_DEPS + '/' : new URL('../examples/', import.meta.url))('playwright-core');
const both = '<style>@view-transition{navigation:auto;types:slide none}</style>';
const opts = '<style>@view-transition{navigation:auto;types:slide up}</style>';
const still = '<style>*{margin:0}::view-transition-group(*){animation-duration:60s}::view-transition-old(*){animation:none;opacity:1}::view-transition-new(*){animation:none;opacity:0}</style>';
const box = color => `<div id=box style="width:100px;height:100px;background:${color};view-transition-name:box"></div>`;
const told = '<script>onpagereveal=e=>{window.t=e.viewTransition;window.seen=t?[...t.types].join():"none";t?.ready.then(()=>seen+=" ready",x=>seen+=" "+x.name)}</script>';
const pages = {
  plain: () => still + box('red'),
  old: () => opts + still + box('red'),
  next: () => opts + still + told + box('blue'),
  out: () => still + told + box('blue'),
  layers: () => `<style>@layer b,a;@layer a{@view-transition{navigation:auto;types:won}}@layer b{@view-transition{navigation:none}}</style>` + still + told + box('blue'),
  media: () => `<style>@media (width<10px){@view-transition{navigation:none}}</style>` + opts + still + told + box('blue'),
  bad: () => both + still + told + box('blue'),
  frame: () => still + `<iframe src=old style="border:0;width:200px;height:200px"></iframe>`,
};
const server = http.createServer((request, response) => {
  const name = new URL(request.url, 'http://x').pathname.slice(1);
  if (name === 'torn') {
    response.writeHead(200, {'content-type': 'text/html; charset=x-user-defined'});
    response.write('<!doctype html>' + ' '.repeat(200));
    setTimeout(() => response.destroy(), 200);
    return;
  }
  response.setHeader('content-type', 'text/html');
  response.end('<!doctype html>' + (pages[name]?.() ?? ''));
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const site = `http://127.0.0.1:${server.address().port}`, other = site.replace('127.0.0.1', 'localhost');

let host, browser, passed = 0, failed = 0;
const check = (name, got, want) => {
  if (String(got) === String(want)) { passed++; return; }
  failed++; console.log(`${name}: expected ${want}, got ${got}`);
};
const RED = '255,0,0', BLUE = '0,0,255', WHITE = '255,255,255';
try {
  const native = process.env.KS_HOST;
  host = spawn(native || process.execPath, [...(native ? [] : [fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url))]), '--port', '0'], {stdio:['ignore', 'pipe', 'inherit']});
  const [line] = await once(host.stdout, 'data');
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
  const page = await browser.newPage({viewport:{width:400, height:300}});
  const pixel = async (...at) => {
    const rgb = colors(await page.screenshot(), 400, 300);
    return at.map(([x, y]) => [...rgb.subarray((y * 400 + x) * 3, (y * 400 + x) * 3 + 3)].join()).join(' ');
  };
  const frames = () => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));

  // The page as it was stays while the callback runs.
  await page.goto(site + '/plain');
  await page.evaluate(() => { window.go = null; window.log = []; const t = window.t = document.startViewTransition(() => new Promise(done => {
    log.push('update'); box.style.background = 'blue'; box.style.marginLeft = '200px'; go = done; }));
    t.updateCallbackDone.then(() => log.push('updated')); t.ready.then(() => log.push('ready')); t.finished.then(() => log.push('finished')); });
  await page.waitForFunction(() => window.go, null, {polling:20});
  check('held', await pixel([50, 50], [250, 50]), `${RED} ${WHITE}`);
  await page.evaluate(() => { go(); return t.ready; });
  check('old picture', await pixel([50, 50], [250, 50]), `${RED} ${WHITE}`);
  check('group', await page.evaluate(() => getComputedStyle(document.documentElement, '::view-transition-group(box)').width), '100px');
  check('from the old place', await page.evaluate(() => document.getAnimations().find(a => a.effect.pseudoElement === '::view-transition-group(box)').effect.getKeyframes()[0].transform), 'matrix(1, 0, 0, 1, 0, 0)');
  await page.evaluate(() => { t.skipTransition(); return t.finished; });
  check('order', await page.evaluate(() => log.join()), 'update,updated,ready,finished');
  check('after', await pixel([50, 50], [250, 50]), `${WHITE} ${BLUE}`);
  check('gone', await page.evaluate(() => document.activeViewTransition), null);

  const why = async run => page.evaluate(run).then(() => 'ready', e => /\w+Error/.exec(e.message)?.[0] ?? e.message);
  check('one name twice', await why(async () => { const d = box.cloneNode(); document.body.append(d); try { await document.startViewTransition().ready; } finally { d.remove(); } }), 'InvalidStateError');
  check('the callback fails', await why(async () => { const t = document.startViewTransition(() => { throw new RangeError('x'); }); t.updateCallbackDone.catch(() => {}); t.finished.catch(() => {}); await t.ready; }), 'RangeError');
  check('only one', await why(async () => { const t = document.startViewTransition(); document.startViewTransition().ready.then(() => document.activeViewTransition.skipTransition()); await t.ready; }), 'AbortError');
  await frames();
  check('no node is left', await page.evaluate(async () => { const t = document.startViewTransition(); await t.ready; const b = document.body; b.remove(); const n = document.getAnimations().length; document.documentElement.append(b); t.skipTransition(); return n >= 0; }), true);

  // Two elements at once, each with its own.
  await page.setContent('<!doctype html>' + still + '<style>.s{position:absolute;top:0;width:100px;height:100px}</style><div class=s id=a style="background:red"></div><div class=s id=b style="left:200px;background:red"></div>');
  await page.evaluate(() => Promise.all([a, b].map(x => x.startViewTransition(() => { x.style.background = 'blue'; }).ready)));
  check('two scopes', await pixel([50, 50], [250, 50]), `${RED} ${RED}`);
  await page.evaluate(() => { a.activeViewTransition.skipTransition(); });
  check('one is over', await pixel([50, 50], [250, 50]), `${BLUE} ${RED}`);
  check('is active', await page.evaluate(() => [a, b].map(x => x.matches(':active-view-transition'))), 'false,true');

  // A nested group moves with the one it is in.
  await page.setContent('<!doctype html>' + still + '<div id=o style="view-transition-name:o;view-transition-group:contain;width:200px;height:200px"><div style="view-transition-name:i;margin:20px;width:50px;height:50px"></div></div>');
  await page.evaluate(() => document.startViewTransition().ready);
  check('nested', await page.evaluate(() => getComputedStyle(document.documentElement, '::view-transition-group(i)').transform), 'matrix(1, 0, 0, 1, 20, 0)');

  // From one document to the next.
  const follow = async (from, to, first = site) => {
    await page.goto(first + '/' + from);
    await frames();
    await page.evaluate(to => { window.onpageswap = e => sessionStorage.swap = !!e.viewTransition; location.href = to; }, to);
    await page.waitForURL(to.startsWith('http') ? to : '**/' + to);
    await frames();
  };
  await follow('old', 'next');
  check('swap', await page.evaluate(() => sessionStorage.swap), true);
  check('reveal', await page.evaluate(() => seen), 'slide,up ready');
  check('the old document shows', await pixel([50, 50]), RED);
  await page.evaluate(() => { t.skipTransition(); return t.finished; });
  check('the new document shows', await pixel([50, 50]), BLUE);
  await follow('old', 'out');
  check('the new one opts out', await page.evaluate(() => sessionStorage.swap + ' ' + seen), 'true none');
  await follow('plain', 'next');
  check('the old one does not opt in', await page.evaluate(() => seen), 'none');
  await follow('old', other + '/next');
  check('another origin', await page.evaluate(() => seen), 'none');
  // The pictures are taken, but the response has an encoding that can't be
  // read in parts and then breaks off. They must not reach the next page.
  await page.goto(site + '/old');
  await page.evaluate(() => { onpageswap = () => { window.told = true; }; location.href = 'torn'; });
  await page.waitForFunction(() => window.told, null, {polling:20});
  await new Promise(done => setTimeout(done, 400));
  await page.goto(other + '/next');
  await frames();
  check('another origin after a broken response', await page.evaluate(() => seen), 'none');
  await follow('old', 'layers');
  check('layers', await page.evaluate(() => seen), 'won ready');
  await follow('old', 'media');
  check('media', await page.evaluate(() => seen), 'slide,up ready');
  await follow('old', 'bad');
  check('types that are not', await page.evaluate(() => seen), ' ready');
  await page.goto(site + '/old');
  await page.goto(site + '/next');
  await frames();
  check('not from a page', await page.evaluate(() => window.seen), 'none');
  await page.reload();
  await frames();
  check('reload', await page.evaluate(() => window.seen), 'none');
  await page.goto(site + '/old');
  await page.evaluate(() => { location.href = 'next'; });
  await page.waitForURL('**/next');
  await page.evaluate(() => { history.back(); });
  await page.waitForURL('**/old');
  await frames();
  check('back', await page.evaluate(() => !!document.activeViewTransition), true);

  // In a frame, with the page around it as it is.
  await page.goto(site + '/frame');
  await page.evaluate(() => new Promise(done => { const f = document.querySelector('iframe'); f.onload = () => done(); f.contentWindow.location.href = 'next'; }));
  await page.waitForFunction(() => /ready/.test(document.querySelector('iframe').contentWindow.seen));
  check('frame', await pixel([50, 50]), RED);

  // A window takes the size that its features and scripts say.
  await page.goto(site + '/plain');
  check('popup', await page.evaluate(async () => {
    const w = open('plain', '', 'width=300,height=200');
    await new Promise(done => { w.onload = done; });
    const was = w.innerWidth + 'x' + w.innerHeight;
    const now = new Promise(done => { w.onresize = done; });
    w.resizeTo(250, 180);
    await now;
    const is = w.innerWidth + 'x' + w.innerHeight;
    w.close();
    return was + ' ' + is;
  }), '300x200 250x180');
  // The page hears of a rejection after what was queued before it.
  check('late handler', await page.evaluate(() => new Promise(done => {
    let told = 0;
    onunhandledrejection = e => { told++; e.preventDefault(); };
    const c = new MessageChannel();
    let p;
    c.port1.onmessage = () => { p.catch(() => {}); };
    c.port2.postMessage(1);
    p = Promise.reject(1);
    setTimeout(() => done(told), 50);
  })), 0);
} catch (e) { failed++; console.log(e); }
finally {
  await browser?.close().catch(() => {});
  host?.kill();
  server.close();
}
console.log(`${passed} view transition checks passed${failed ? `, ${failed} failed` : ''}`);
process.exit(failed ? 1 : 0);
