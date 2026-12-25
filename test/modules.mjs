// Scripts and modules: how they are asked for, what goes wrong with them and
// how the page hears of it, and what import() starts from.
// KS_HOST names a native host; COMPARE_CHROMIUM a browser to compare with; without
// either the Node host runs.
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(process.env.KITESURF_TEST_DEPS ? process.env.KITESURF_TEST_DEPS + '/' : new URL('../examples/', import.meta.url))('playwright-core');
let host, browser, passed = 0, failed = 0;
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++; console.log(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};
// Two sites that serve the same files. /open/ lets others read what is there.
let files = {}, asked = [];
const serve = async () => {
  const s = createServer((req, res) => {
    const path = req.url.split('?')[0], open = path.startsWith('/open/'), body = files[path.replace(/^\/open/, '')];
    asked.push({path: req.url, port: s.address().port, referer: req.headers.referer ?? null, cookie: req.headers.cookie ?? null, origin: req.headers.origin ?? null, accept: req.headers.accept, dest: req.headers['sec-fetch-dest']});
    const type = {js: 'text/javascript', json: 'application/json', css: 'text/css', html: 'text/html'}[path.split('.').pop()];
    const headers = {'content-type': type ?? 'text/plain', 'cache-control': 'no-store'};
    if (path === '/away.js') { res.writeHead(302, {location: files.away}); res.end(); return; }
    if (path.includes('quiet')) headers['referrer-policy'] = 'no-referrer';
    if (open && req.headers.origin) { headers['access-control-allow-origin'] = req.headers.origin; headers['access-control-allow-credentials'] = 'true'; }
    res.writeHead(body === undefined ? 404 : 200, headers);
    res.end(body);
  }).listen(0, '127.0.0.1');
  await once(s, 'listening');
  return s;
};
const servers = [await serve(), await serve()], [here, there] = servers.map(s => `http://127.0.0.1:${s.address().port}`);
try {
  if (process.env.COMPARE_CHROMIUM) browser = await chromium.launch({executablePath: process.env.COMPARE_CHROMIUM, args: ['--no-sandbox']});
  else {
    const native = process.env.KS_HOST;
    host = spawn(native || process.execPath, [...(native ? [] : [fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url))]), '--port', '0'], {stdio: ['ignore', 'pipe', 'inherit']});
    const [line] = await once(host.stdout, 'data');
    browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
  }
  const page = await browser.newPage();
  page.setDefaultTimeout(20000);
  const LOG = `<script>window.log = []; onerror = (m, file, line, col, e) => { log.push([m.replace(/http:\\S+\\//g, ''), file.split('/').pop(), line]); errors.push(e); return true; }; errors = [];
    addEventListener('unhandledrejection', e => { log.push('unhandled'); e.preventDefault(); })</script>`;
  // Loads a page made of these files and gives what it logged.
  const load = async (html, more = {}) => {
    files = {...more, '/page.html': '<!doctype html><meta charset=utf-8>' + LOG + html};
    asked = [];
    await page.goto(here + '/page.html');
    return page.evaluate(() => new Promise(r => setTimeout(() => r(log), 50)));
  };
  const tag = (src, more = '') => `<script type=module src="${src}" ${more} onload="log.push('load')" onerror="log.push('error')"></script>`;
  const sent = path => asked.find(a => a.path === path);

  // Variables of a loop at the top of a module are new each time round.
  check('closures in loops', await load(`<script type=module>
    const all = []; for (const [k, v] of Object.entries({a: 1, b: 2})) all.push(() => k + v); for (let i = 0; i < 3; i++) all.push(() => i);
    log.push(all.map(f => f()).join());</script>`), ['a1,b2,0,1,2']);

  // What goes wrong, and in which order the page hears of it.
  check('a module that throws', await load(tag('throw.js') + tag('nested.js') + tag('throw.js'), {
    '/throw.js': '\n queueMicrotask(() => log.push("job")); log.push("run"); throw new Error("no");', '/nested.js': 'import "./throw.js"; log.push("never")',
  }), ['run', 'job', ['Uncaught Error: no', 'throw.js', 2], 'load', ['Uncaught Error: no', 'throw.js', 2], 'load', ['Uncaught Error: no', 'throw.js', 2], 'load']);
  check('is one error', await page.evaluate(() => new Set(errors).size), 1);
  const exports = {'/a.js': 'export let a = 1', '/lacks.js': 'import {b} from "./a.js"; log.push("never")', '/stars.js': 'export * from "./a.js"; export * from "./a2.js"',
    '/a2.js': 'export let a = 2', '/both.js': 'import {a} from "./stars.js"', '/x.js': 'export {q} from "./y.js"', '/y.js': 'export {q} from "./x.js"', '/bad.js': 'let a = = 1', '/usesbad.js': 'import "./bad.js"; import "./lacks.js"',
    '/lost.js': 'import "./bad.js"; import "./gone.js"', '/bare.js': 'import "bare"'};
  const names = async src => (await load(tag(src) + tag(src), exports)).map(l => typeof l === 'string' ? l : l[0].split(':')[0]);
  for (const src of ['lacks.js', 'both.js', 'x.js', 'bad.js', 'usesbad.js']) {
    check(`${src} is a syntax error`, await names(src), ['Uncaught SyntaxError', 'load', 'Uncaught SyntaxError', 'load']);
    if (src !== 'both.js') check(`${src}: a new one when linking`, await page.evaluate(() => errors[0] === errors[1]), src.includes('bad'));
  }
  check('a missing file comes first', await names('lost.js'), ['error', 'error']);
  check('a bare name is a type error', await names('bare.js'), ['Uncaught TypeError', 'load', 'Uncaught TypeError', 'load']);
  check('import() of a missing file fails anew each time', await page.evaluate(async () => { const [a, b] = await Promise.all([1, 2].map(() => import('./gone.js').catch(e => e))); return [a.name, a === b]; }), ['TypeError', false]);
  check('load does not wait for a top-level await', await load(tag('wait.js'), {'/wait.js': 'log.push(1); await new Promise(r => setTimeout(r, 5)); log.push(2)'}), [1, 'load', 2]);
  check('an inline module runs in a task', await load(`<script>const s = document.createElement('script'); s.type = 'module'; s.async = true; s.text = "log.push('ran')"; document.head.append(s); log.push('added'); queueMicrotask(() => log.push('job'))</script>`), ['added', 'job', 'ran']);
  check('a name that is not there has a place', await load('<script>\n\n nope()</script><script type=module>\n\n nope</script><script>\n (function () { let a = 1; return a + nope; })()</script>'),
    [['Uncaught ReferenceError: nope is not defined', 'page.html', 4], ['Uncaught ReferenceError: nope is not defined', 'page.html', 7], ['Uncaught ReferenceError: nope is not defined', 'page.html', 6]]);

  // Other sites.
  const run = {'/run.js': 'log.push("ran")', '/dep.js': `import "${there}/open/run.js"`, '/throw.js': 'throw new Error("secret")', '/later.js': 'function later() { nothere }; function sel() { document.querySelector("::!") }', '/data.json': '{"a":[1]}', '/s.css': 'p{color:red}', '/t.txt': 'hi', '/syntax.js': 'let a = ='};
  check('a module needs leave', await load(tag(there + '/run.js') + tag(there + '/open/run.js'), run), ['error', 'ran', 'load']);
  check('a classic script does not, unless it asks', await load(`<script src="${there}/run.js"></script><script crossorigin src="${there}/run.js" onerror="log.push('error')"></script><script crossorigin src="${there}/open/run.js"></script>`, run), ['ran', 'error', 'ran']);
  check('its errors are not told', await load(['throw', 'syntax', 'later'].map(n => `<script src="${there}/${n}.js"></script>`).join('') + '<script>later()</script><script>sel()</script><script src=throw.js></script>', run),
    [...Array(4).fill(['Script error.', '', 0]), ['Uncaught Error: secret', 'throw.js', 1]]);
  check('nor is the error itself', await page.evaluate(() => errors.map(e => e === null)), [true, true, true, true, false]);
  check('unless it has leave', await load(`<script crossorigin src="${there}/open/throw.js"></script>`, run), [['Uncaught Error: secret', 'throw.js', 1]]);
  check('a way round is still another site', await load('<script src=away.js></script>', {...run, away: there + '/throw.js'}), [['Script error.', '', 0]]);

  // Requests.
  await page.context().addCookies([{name: 'c', value: '1', url: here}]);
  const cookies = async more => { await load(tag('dep.js?' + more, more) + tag(there + '/open/a.js', more), {...run, '/a.js': `import "./a2.js"`, '/a2.js': ''}); return [sent('/dep.js?' + more).cookie, sent('/open/run.js').cookie, sent('/open/a2.js').cookie]; };
  check('no credentials for others', await cookies('crossorigin'), ['c=1', null, null]);
  check('unless asked', await cookies('crossorigin=use-credentials'), ['c=1', 'c=1', 'c=1']);
  await load(tag('m.js') + tag('quiet.js') + tag('b.js', 'referrerpolicy=origin') + '<script>import("./dyn.js")</script><script src=cl.js></script>',
    {'/m.js': 'import "./m2.js"; import j from "./data.json" with {type: "json"}; import s from "./s.css" with {type: "css"}; log.push(j.a[0], s.cssRules.length)', '/m2.js': '', '/data.json': run['/data.json'], '/s.css': run['/s.css'],
      '/quiet.js': 'import "./q2.js"', '/q2.js': '', '/b.js': 'import "./b2.js"', '/b2.js': 'import("./b3.js")', '/b3.js': '', '/dyn.js': '', '/cl.js': 'import("./cl2.js")', '/cl2.js': ''});
  check('JSON and CSS', await page.evaluate(() => log.filter(x => typeof x === 'number')), [1, 1]);
  const from = path => sent(path)?.referer?.replace(here, '') ?? null;
  check('referrers', ['/m.js', '/m2.js', '/q2.js', '/b.js', '/b2.js', '/b3.js', '/dyn.js', '/cl2.js'].map(from), ['/page.html', '/m.js', null, '/', '/', '/', '/page.html', '/cl.js']);
  check('what is asked for', ['/m2.js', '/data.json', '/s.css'].map(p => [sent(p).accept.split(',')[0], sent(p).dest]), [['*/*', 'script'], ['application/json', 'json'], ['text/css', 'style']]);
  const hash = text => 'sha256-' + createHash('sha256').update(text).digest('base64');
  check('integrity', await load(tag('run.js', `integrity="${hash('x')}"`) + tag('ok.js', `integrity="${hash('log.push(1)')}"`), {...run, '/ok.js': 'log.push(1)'}), ['error', 1, 'load']);
  check('integrity in an import map', await load(`<script type=importmap>{"integrity":{"./run.js":"${hash('x')}","./ok.js":"${hash('log.push(1)')}"}}</script>` + tag('run.js') + tag('ok.js') + tag('uses.js'), {...run, '/ok.js': 'log.push(1)', '/uses.js': 'import "./run.js"'}), ['error', 1, 'load', 'error']);

  // import() starts from the script that says it, also in code made from text.
  check('import() from a folder', await load('<script>addEventListener("click", () => {})</script><script src=d/one.js></script><script type=module src=d/two.js></script><i id=i onclick="import(\'./w.js\')"></i><script>i.click()</script>', {
    '/d/one.js': 'import("./w.js"); eval("import(\'./w.js?e\')"); Function("import(\'./w.js?f\')")();', '/d/two.js': 'eval("import(\'./w.js?m\')")', '/d/w.js': 'log.push("d" + import.meta.url.split("w.js")[1])', '/w.js': 'log.push("top")',
  }).then(l => l.sort()), ['d', 'd?e', 'd?f', 'd?m', 'top']);

  // The element.
  check('text and supports', await load(`<script>const s = document.createElement('script'); s.append('log.', 'push(1)', document.createElement('b')); s.querySelector('b').append('log.push(2)');
    log.push(s.text, HTMLScriptElement.supports('module'), HTMLScriptElement.supports('text/javascript')); document.head.append(s); s.text = null; log.push(s.text)</script>`), ['log.push(1)', true, false, 1, 'null']);
  check('for and event', await load(`<script for=window event=onload>log.push(1)</script><script for=window event=onclick>log.push(2)</script><script for=x>log.push(3)</script>`), [1, 3]);
  check('a bad URL', await load(`<script src="http://a b/" onerror="log.push('error')"></script><script>log.push('next')</script>`).then(l => l.sort()), ['error', 'next']);

  console.log(`${passed} passed, ${failed} failed`);
} finally {
  await browser?.close();
  host?.kill();
  for (const s of servers) { s.closeAllConnections(); s.close(); }
}
process.exitCode = failed ? 1 : 0;
