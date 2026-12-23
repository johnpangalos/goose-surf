// Behaviour checks of features that became Baseline in 2026 and that Goose Surf lacked when each
// check was written. A check runs in a page from a local server and returns the first thing that is
// wrong; anything but nothing at all is a failure.
//   node test/baseline-2026.mjs <name>...            run these checks; an unknown name is an error
//   node test/baseline-2026.mjs --all                run every check
//   node test/baseline-2026.mjs --none <name>...     succeed only if every one of them fails
//   node test/baseline-2026.mjs --chromium <path>    use this Chromium: every check passes there
// The browser is KS_HOST (default out/ks-serve), playwright-core comes from KITESURF_TEST_DEPS.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

// Page helpers: `need` stops at the first wrong thing, `threw` names what a call throws.
const HELPERS = `
  const need = (ok, what) => { if (!ok) throw new Error('CHECK ' + what); };
  const same = (got, want, what) => need(JSON.stringify(got) === JSON.stringify(want), what + ': got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
  const threw = f => { try { f(); } catch (e) { return e.name; } return 'nothing'; };
  const wait = ms => new Promise(r => setTimeout(r, ms));`;

const checks = {
  'iterator-zip': { body: `
    for (const name of ['zip', 'zipKeyed']) {
      const d = Object.getOwnPropertyDescriptor(Iterator, name);
      need(d && typeof d.value === 'function', 'no Iterator.' + name);
      need(!d.enumerable && d.writable && d.configurable && d.value.name === name && d.value.length === 1, 'Iterator.' + name + ' has the wrong attributes, name or length');
    }
    same([...Iterator.zip([[1, 2, 3], ['a', 'b']])], [[1, 'a'], [2, 'b']], 'zip stops at the shortest');
    same([...Iterator.zip([])], [], 'zip of nothing');
    same([...Iterator.zip([[1], [2, 3, 4]], { mode: 'longest', padding: ['p', 'q'] })], [[1, 2], ['p', 3], ['p', 4]], 'longest pads');
    const bare = [...Iterator.zip([[1], [2, 3]], { mode: 'longest' })];
    need(bare.length === 2 && bare[1][0] === undefined && bare[1][1] === 3, 'longest without padding gives undefined');
    same([...Iterator.zip([[1, 2], [3, 4]], { mode: 'strict' })], [[1, 3], [2, 4]], 'strict with equal lengths');
    same(threw(() => [...Iterator.zip([[1], [2, 3]], { mode: 'strict' })]), 'TypeError', 'strict, first one shorter');
    same(threw(() => [...Iterator.zip([[1, 2], [3]], { mode: 'strict' })]), 'TypeError', 'strict, second one shorter');
    const rows = [...Iterator.zipKeyed({ x: [1, 2], y: [3, 4, 5] })];
    same(rows, [{ x: 1, y: 3 }, { x: 2, y: 4 }], 'zipKeyed');
    need(Object.getPrototypeOf(rows[0]) === null, 'zipKeyed results have a null prototype');
    same([...Iterator.zipKeyed({ x: [1], y: [2, 3] }, { mode: 'longest', padding: { x: 'p' } })], [{ x: 1, y: 2 }, { x: 'p', y: 3 }], 'zipKeyed longest pads by key');
    const it = Iterator.zip([[1], [2]]);
    need(it instanceof Iterator && it[Symbol.toStringTag] === 'Iterator Helper' && typeof it.map === 'function', 'the result is an iterator helper');
    same(threw(() => Iterator.zip([[1]], { mode: 'other' })), 'TypeError', 'an unknown mode, before any step');
    same(threw(() => Iterator.zip()), 'TypeError', 'no argument');
    same(threw(() => Iterator.zip(['ab', 'cd'])), 'TypeError', 'strings are not taken as iterables');
    same(threw(() => Iterator.zip([[1]], 5)), 'TypeError', 'options that are not an object');
    const log = [];
    const source = (name, n) => ({ [Symbol.iterator]() { let i = 0; return { next() { return i < n ? { value: i++, done: false } : { value: undefined, done: true }; }, return() { log.push(name); return {}; } }; } });
    [...Iterator.zip([source('a', 5), source('b', 1), source('c', 5)])];
    same(log, ['c', 'a'], 'the others are closed, last first, when one ends');
    log.length = 0;
    const open = Iterator.zip([source('a', 5), source('b', 5)]);
    open.next(); open.return();
    same(log, ['b', 'a'], 'return() closes every source, last first');
    same(open.next().done, true, 'done after return()');` },

  'autocorrect': { body: `
    const d = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'autocorrect');
    need(d && d.get && d.set && d.enumerable && d.configurable, 'no autocorrect accessor on HTMLElement.prototype');
    const make = (tag, attrs = {}) => { const e = document.createElement(tag); for (const k in attrs) e.setAttribute(k, attrs[k]); return e; };
    for (const tag of ['div', 'input', 'textarea']) same(make(tag).autocorrect, true, tag + ' without the attribute');
    for (const [v, want] of [['on', true], ['', true], ['off', false], ['OFF', false], ['nonsense', true]]) same(make('div', { autocorrect: v }).autocorrect, want, 'autocorrect="' + v + '"');
    const e = make('div');
    e.autocorrect = false; same([e.getAttribute('autocorrect'), e.autocorrect], ['off', false], 'set to false');
    e.autocorrect = true; same([e.getAttribute('autocorrect'), e.autocorrect], ['on', true], 'set to true');
    e.autocorrect = 0; same(e.getAttribute('autocorrect'), 'off', 'the setter converts to a boolean');
    for (const type of ['url', 'email', 'password']) same(make('input', { type, autocorrect: 'on' }).autocorrect, false, 'input type=' + type + ' is always off');
    same(make('input', { type: 'search', autocorrect: 'on' }).autocorrect, true, 'input type=search');
    document.body.innerHTML = '<form id=f autocorrect=off><input id=i><textarea id=t></textarea><input id=own autocorrect=on><div id=plain></div></form><input id=far form=f>';
    const at = id => document.getElementById(id).autocorrect;
    same([at('i'), at('t'), at('far')], [false, false, false], 'form controls take it from their form owner');
    same(at('own'), true, 'an own attribute wins over the form');
    same(at('plain'), true, 'an element that is not a form control does not take it from the form');
    document.getElementById('f').autocorrect = true; same(at('i'), true, 'a change on the form shows');
    need(!('autocorrect' in document.createElementNS('http://www.w3.org/2000/svg', 'g')), 'SVG elements do not have it');` },

  'media-pseudos': { body: `
    const names = ['playing', 'paused', 'seeking', 'buffering', 'stalled', 'muted', 'volume-locked'];
    for (const n of names) need(CSS.supports('selector(:' + n + ')'), ':' + n + ' does not parse');
    const is = e => names.filter(n => e.matches(':' + n)).join(' ');
    document.head.insertAdjacentHTML('beforeend', '<style>video { width: 10px } video:playing { width: 20px } video:muted { height: 30px } video:not(:muted) { height: 40px } p:has(+ video:playing) { width: 50px }</style>');
    document.body.innerHTML = '<p id=p></p><video id=v></video><audio id=a></audio><div id=d></div>';
    const [p, v, a, d] = ['p', 'v', 'a', 'd'].map(id => document.getElementById(id));
    const size = () => [getComputedStyle(v).width, getComputedStyle(v).height];
    same([is(v), is(a), is(d)], ['paused', 'paused', ''], 'at first');
    same(size(), ['10px', '40px'], 'style at first');
    v.muted = true;
    same([is(v), is(a)], ['paused muted', 'paused'], 'after muted = true');
    same(size(), ['10px', '30px'], 'style after muted = true');
    v.play().catch(() => {});
    need(v.paused === false, 'play() with no source leaves paused true');
    same(is(v), 'playing muted', 'after play()');
    same(size(), ['20px', '30px'], 'style after play()');
    same(getComputedStyle(p).width, '50px', ':has(+ video:playing) after play()');
    same([...document.querySelectorAll(':playing')].map(e => e.id), ['v'], 'querySelectorAll(":playing")');
    v.pause();
    same(is(v), 'paused muted', 'after pause()');
    same(size(), ['10px', '30px'], 'style after pause()');
    v.muted = false;
    same([is(v), size()], ['paused', ['10px', '40px']], 'after muted = false');
    a.play().catch(() => {});
    same(is(a), 'playing', 'audio after play()');
    a.pause();
    document.body.insertAdjacentHTML('beforeend', '<video id=m muted></video>');
    same(is(document.getElementById('m')), 'paused muted', '<video muted> from the parser');
    const fresh = document.createElement('video');
    same(is(fresh), 'paused', 'a video outside the document');
    same(threw(() => v.matches(':playing(x)')), 'SyntaxError', ':playing takes no argument');` },

  'reporting-observer': { path: '/csp', body: `
    need(typeof ReportingObserver === 'function', 'no ReportingObserver');
    need(typeof CSPViolationReportBody === 'function', 'no CSPViolationReportBody');
    same(threw(() => new ReportingObserver()), 'TypeError', 'a callback is required');
    same(threw(() => ReportingObserver(() => {})), 'TypeError', 'it needs new');
    same(threw(() => new CSPViolationReportBody()), 'TypeError', 'CSPViolationReportBody has no public constructor');
    for (const n of ['observe', 'disconnect', 'takeRecords']) need(typeof ReportingObserver.prototype[n] === 'function', 'no ' + n + '()');
    const calls = [], other = [], gone = [];
    const o = new ReportingObserver((reports, self) => calls.push([reports, self]));
    const wrong = new ReportingObserver(r => other.push(r), { types: ['deprecation'] });
    const left = new ReportingObserver(r => gone.push(r));
    o.observe(); wrong.observe(); left.observe(); left.disconnect();
    const block = text => document.head.append(Object.assign(document.createElement('style'), { textContent: text }));
    block('body { color: rgb(1, 2, 3) }');
    same(calls.length, 0, 'the callback runs later, not during the violation');
    await wait(100);
    need(getComputedStyle(document.body).color !== 'rgb(1, 2, 3)', 'the policy did not block the style');
    same(calls.length, 1, 'callback calls after one violation');
    const [reports, self] = calls[0], r = reports[0];
    need(Array.isArray(reports) && reports.length === 1 && self === o, 'the callback gets the reports and the observer');
    same([r.type, r.url], ['csp-violation', location.href], 'type and url');
    need(r.body instanceof CSPViolationReportBody, 'the body is a CSPViolationReportBody');
    same([r.body.documentURL, r.body.blockedURL, r.body.effectiveDirective, r.body.disposition, r.body.statusCode], [location.href, 'inline', 'style-src-elem', 'enforce', 200], 'body');
    need(r.body.originalPolicy.includes("style-src 'self'") && r.body.originalPolicy.includes('script-src'), 'originalPolicy is the whole policy: ' + r.body.originalPolicy);
    const plain = JSON.parse(JSON.stringify(r));
    same([plain.type, plain.body.effectiveDirective], ['csp-violation', 'style-src-elem'], 'JSON of a report');
    same([other.length, gone.length], [0, 0], 'other types, and an observer that left, get nothing');
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: 'http://other.invalid/a.css' });
    document.head.append(link);
    await wait(100);
    same(calls.length, 2, 'callback calls after a second violation');
    same([calls[1][0][0].body.blockedURL, calls[1][0][0].body.effectiveDirective], ['http://other.invalid/a.css', 'style-src-elem'], 'a blocked stylesheet URL');
    const late = new ReportingObserver(() => {}, { types: ['csp-violation'], buffered: true });
    late.observe();
    same([late.takeRecords().length, late.takeRecords().length], [2, 0], 'a buffered observer takes both earlier reports, once');
    const now = new ReportingObserver(() => {});
    now.observe();
    same(now.takeRecords().length, 0, 'an observer that is not buffered gets no earlier reports');` },

  'supports-at-rule': { body: `
    const yes = n => CSS.supports('at-rule(' + n + ')');
    for (const n of ['media', 'supports', 'import', 'font-face', 'keyframes', 'layer', 'namespace', 'page', 'container', 'property', 'function', 'scope', 'starting-style', 'position-try', 'counter-style']) need(yes('@' + n), 'at-rule(@' + n + ') is false');
    need(yes('@MEDIA') && yes(' @media '), 'case and spaces do not matter');
    for (const n of ['@bogus', '@charset', 'media', '', '@media screen', '@media @scope', '@media;', '@media (width > 1px)']) need(!yes(n), 'at-rule(' + n + ') is true');
    need(CSS.supports('not at-rule(@bogus)') && !CSS.supports('not at-rule(@scope)'), 'with not');
    need(CSS.supports('(at-rule(@scope)) and (display: grid)') && !CSS.supports('at-rule(@scope) and at-rule(@bogus)'), 'with and');
    document.head.insertAdjacentHTML('beforeend', '<style>#t { width: 1px; height: 1px } @supports at-rule(@starting-style) { #t { width: 20px } } @supports at-rule(@bogus) { #t { width: 30px } } @supports not at-rule(@bogus) { #t { height: 40px } } @supports at-rule(@media screen) { #t { height: 50px } }</style>');
    document.body.innerHTML = '<div id=t></div>';
    const s = getComputedStyle(document.getElementById('t'));
    same([s.width, s.height], ['20px', '40px'], '@supports at-rule() in a style sheet');
    const sheet = new CSSStyleSheet();
    sheet.replaceSync('@supports at-rule(@position-try) { #t { width: 60px } }');
    document.adoptedStyleSheets = [sheet];
    same(getComputedStyle(document.getElementById('t')).width, '60px', '@supports at-rule() in a constructed sheet');` },
};

const args = process.argv.slice(2);
const at = args.indexOf('--chromium');
const chromiumPath = at < 0 ? '' : args.splice(at, 2)[1];
const none = args.includes('--none');
const names = args.includes('--all') ? Object.keys(checks) : args.filter(a => a !== '--none');
const unknown = names.filter(n => !Object.hasOwn(checks, n));
if (!names.length || unknown.length) {
  console.log(unknown.length ? `FAIL no check named ${unknown.join(', ')}` : 'FAIL name the checks to run, or --all');
  process.exit(2);
}

const { chromium } = createRequire(`${resolve(process.env.KITESURF_TEST_DEPS ?? 'examples')}/`)('playwright-core');
const server = createServer((req, res) => {
  const headers = { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' };
  if (req.url === '/csp') headers['Content-Security-Policy'] = "script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self'";
  res.writeHead(200, headers);
  res.end('<!doctype html><title>baseline 2026</title><body>');
}).listen(0, '127.0.0.1');
await once(server, 'listening');

let host, browser;
let passed = 0;
try {
  if (chromiumPath) browser = await chromium.launch({ executablePath: chromiumPath });
  else {
    const bin = resolve(process.env.KS_HOST ?? 'out/ks-serve'), dir = dirname(bin);
    host = spawn(bin, ['--engine', join(dir, 'ks-engine'), '--assets', join(dir, 'assets'), '--port', '0'], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] });
    const [line] = await once(host.stdout, 'data', { signal: AbortSignal.timeout(10000) });
    browser = await chromium.connectOverCDP(/ws:\S+/.exec(line)[0]);
  }
  for (const name of names) {
    const { path = '/', body } = checks[name];
    const page = await browser.newPage();
    let wrong = '';
    try {
      await page.goto(`http://127.0.0.1:${server.address().port}${path}`, { timeout: 15000 });
      await Promise.race([
        page.evaluate(`(async () => { ${HELPERS} ${body} })()`),
        new Promise((_, no) => setTimeout(() => no(new Error('timed out after 15 s')), 15000).unref()),
      ]);
      passed++;
    } catch (e) {
      wrong = e.message.split('\n')[0].replace(/^.*?CHECK /, '');
    }
    console.log(wrong ? `FAIL ${name}: ${wrong}` : `ok   ${name}`);
    await page.close().catch(() => {});
  }
} finally {
  await browser?.close().catch(() => {});
  host?.kill();
  server.close();
}
console.log(`${passed} of ${names.length} checks passed`);
process.exit(passed === (none ? 0 : names.length) ? 0 : 1);
