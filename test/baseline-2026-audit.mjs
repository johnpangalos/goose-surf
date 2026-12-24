// One behaviour check for each of the 86 features that became Baseline in 2026 (webstatus.dev,
// 2026-12-22), under its web-features id. A pass means that the feature works in its plain use,
// not that it is complete.
//   node audit.mjs [<id>...]                        run these checks, or all; exit 0 if all pass
//   node audit.mjs --chromium <path> [<id>...]      the same in this Chromium
// The browser is KS_HOST (default out/ks-serve), playwright-core comes from KITESURF_TEST_DEPS.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import * as zlib from 'node:zlib';

const HELPERS = String.raw`
  const need = (ok, what) => { if (!ok) throw new Error('CHECK ' + what); };
  const same = (got, want, what = 'value') => need(JSON.stringify(got) === JSON.stringify(want), what + ': got ' + JSON.stringify(got) + ', want ' + JSON.stringify(want));
  const threw = f => { try { f(); } catch (e) { return e.name; } return 'nothing'; };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const frames = () => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
  const css = text => { const s = document.createElement('style'); s.textContent = text; document.head.append(s); return s.sheet; };
  const html = text => { document.body.innerHTML = text; return document.body.firstElementChild; };
  const $ = s => document.querySelector(s);
  const cs = (s, p, pseudo) => getComputedStyle(typeof s === 'string' ? $(s) : s, pseudo)[p];
  const box = s => (typeof s === 'string' ? $(s) : s).getBoundingClientRect();
  const says = (port, ask) => new Promise((ok, no) => { port.onmessage = e => ok(e.data); setTimeout(() => no(new Error('CHECK no answer from the worker')), 5000); port.postMessage(ask); });
  const bytes = (...b) => new Uint8Array([0, 0x61, 0x73, 0x6d, 1, 0, 0, 0, ...b]);`;

const rootUnit = unit => `
  css('html { font-size: 20px } #t { width: 10${unit} }'); html('<div id=t></div>');
  const small = box('#t').width; need(small > 0, 'no width'); document.documentElement.style.fontSize = '40px';
  need(Math.abs(box('#t').width / small - 2) < 0.1, 'does not follow the root font: ' + small + ' then ' + box('#t').width);`;
const indent = (value, want) => `
  css('#t { width: 300px; font: 20px monospace; text-indent: 30px ${value} }'); html('<div id=t><i>a</i><br><i>b</i><br><i>c</i></div>');
  same([...document.querySelectorAll('i')].map(i => Math.round(box(i).left - box('#t').left)), ${JSON.stringify(want)}, 'indents');`;
const shared = type => `
  const w = new SharedWorker('/shared${type ? '-module' : ''}.js', { name: 'x'${type ? ", type: 'module'" : ''} });
  same(await says(w.port, 20), ${type ? 41 : 21}, 'answer');`;

const checks = {
  'active-view-transition': `
    const t = document.startViewTransition({ update() {}, types: ['slide'] }); await t.ready;
    need(document.documentElement.matches(':active-view-transition'), ':active-view-transition');
    need(document.documentElement.matches(':active-view-transition-type(slide)') && !document.documentElement.matches(':active-view-transition-type(fade)'), 'type');
    t.skipTransition(); await t.finished; need(!document.documentElement.matches(':active-view-transition'), 'still active');`,
  'js-modules-service-workers': `
    const reg = await navigator.serviceWorker.register('/sw-module.js', { type: 'module', scope: '/none/' });
    const w = reg.installing || reg.waiting || reg.active;
    if (w.state !== 'activated') await new Promise((ok, no) => { w.onstatechange = () => w.state === 'activated' ? ok() : w.state === 'redundant' && no(new Error('CHECK redundant')); setTimeout(() => no(new Error('CHECK not activated')), 5000); });
    const { port1, port2 } = new MessageChannel(); const answer = new Promise(r => port1.onmessage = e => r(e.data)); w.postMessage(1, [port2]); same(await Promise.race([answer, wait(3000)]), 21, 'answer');`,
  'navigation': `
    const n = navigation.entries().length; let seen;
    navigation.onnavigate = e => { seen = [e.navigationType, e.hashChange, e.canIntercept]; };
    await navigation.navigate('#x', { state: { a: 1 } }).finished;
    same(seen, ['push', true, true], 'event'); same(navigation.currentEntry.getState(), { a: 1 }, 'state'); same(navigation.entries().length, n + 1, 'entries');
    navigation.onnavigate = e => e.intercept({ async handler() { await wait(10); document.title = 'in'; } });
    await navigation.navigate('/app').finished; same([location.pathname, document.title], ['/app', 'in'], 'intercept');`,
  'rcap': rootUnit('rcap'), 'rch': rootUnit('rch'), 'rex': rootUnit('rex'), 'ric': rootUnit('ric'),
  'zstd': `same(await (await fetch('/zstd')).text(), 'zstd works', 'body');`,
  'getorinsert': `
    const m = new Map([['a', 1]]); same([m.getOrInsert('a', 2), m.getOrInsert('b', 3), m.getOrInsertComputed('c', k => k + '!'), m.get('c')], [1, 3, 'c!', 'c!']);
    const k = {}, w = new WeakMap(); same([w.getOrInsert(k, 1), w.getOrInsertComputed(k, () => 2)], [1, 1], 'WeakMap');`,
  'shape-function': `
    css('#t { width: 100px; height: 100px; background: red; clip-path: shape(from 0 0, line to 100px 0, line to 0 100px, close) } body { margin: 0 }'); html('<div id=t></div>');
    need(cs('#t', 'clipPath').startsWith('shape('), 'computed ' + cs('#t', 'clipPath'));
    same([document.elementFromPoint(20, 20)?.id, document.elementFromPoint(90, 90)?.id], ['t', ''], 'hits');`,
  'trusted-types': { path: '/trusted', body: `
    need(threw(() => { document.body.innerHTML = '<b>x</b>'; }) === 'TypeError', 'a string is accepted');
    const p = trustedTypes.createPolicy('p', { createHTML: s => s.toUpperCase() }); const h = p.createHTML('<b>x</b>');
    need(h instanceof TrustedHTML && trustedTypes.isHTML(h), 'TrustedHTML'); document.body.innerHTML = h; same(document.body.textContent, 'X', 'content');` },
  'wasm-branch-hinting': `
    // () -> i32: if (0) unreachable; 7, with the hint "unlikely" on the if at offset 3.
    const name = [...new TextEncoder().encode('metadata.code.branch_hint')];
    const hint = [name.length, ...name, 1, 0, 1, 3, 1, 0];
    const m = await WebAssembly.instantiate(bytes(1, 5, 1, 0x60, 0, 1, 0x7f, 3, 2, 1, 0, 7, 5, 1, 1, 0x66, 0, 0, 0, hint.length, ...hint, 10, 12, 1, 10, 0, 0x41, 0, 4, 0x40, 0, 0x0b, 0x41, 7, 0x0b));
    same(m.instance.exports.f(), 7);`,
  'text-indent-each-line': indent('each-line', [30, 30, 30]),
  'text-indent-hanging': indent('hanging', [0, 30, 30]),
  'baseline-shift': `
    css('#b { baseline-shift: 10px }'); html('<svg width=200 height=100><text y=50 font-size=20><tspan id=a>x</tspan><tspan id=b>x</tspan></text></svg>');
    same([cs('#b', 'baselineShift'), Math.round($('text').getStartPositionOfChar(0).y - $('text').getStartPositionOfChar(1).y)], ['10px', 10], 'raised by');`,
  'devicepixelratio': `need(devicePixelRatio > 0 && matchMedia('(resolution: ' + devicePixelRatio + 'dppx)').matches, 'resolution');`,
  'font-family-math': `css('#t { font-family: math }'); html('<p id=t>x</p>'); same(cs('#t', 'fontFamily'), 'math');`,
  'highlight': `
    css('::highlight(h) { color: rgb(1, 2, 3) }'); html('<p id=t>hello</p>'); const r = new Range(); r.selectNodeContents($('#t'));
    CSS.highlights.set('h', new Highlight(r)); same([CSS.highlights.size, CSS.highlights.get('h').has(r)], [1, true], 'registry'); same(cs('#t', 'color', '::highlight(h)'), 'rgb(1, 2, 3)', 'style');`,
  'iterator-concat': `same([...Iterator.concat([1], new Set([2, 3]), [])], [1, 2, 3]); same(threw(() => Iterator.concat(1)), 'TypeError', 'a number');`,
  'readable-byte-streams': `
    const s = new ReadableStream({ type: 'bytes', pull(c) { const v = c.byobRequest.view; v[0] = 7; c.byobRequest.respond(1); } });
    const { value } = await s.getReader({ mode: 'byob' }).read(new Uint8Array(4)); same([...value], [7]);`,
  'reporting': `const o = new ReportingObserver(() => {}, { buffered: true }); o.observe(); need(Array.isArray(o.takeRecords()), 'takeRecords'); o.disconnect();`,
  'reporting-csp-violations': { path: '/csp', body: `
    const got = new Promise(r => new ReportingObserver(r, { types: ['csp-violation'] }).observe()); css('p {}');
    const [r] = await Promise.race([got, wait(2000).then(() => [])]); need(r, 'no report'); same([r.type, r.body.blockedURL, r.body.effectiveDirective], ['csp-violation', 'inline', 'style-src-elem']);` },
  'scope': `
    css('p { color: rgb(0, 0, 0) } @scope (.a) to (.b) { p { color: rgb(1, 1, 1) } :scope { top: 3px } }'); html('<div class=a><p id=x></p><div class=b><p id=y></p></div></div>');
    same([cs('#x', 'color'), cs('#y', 'color'), cs('.a', 'top')], ['rgb(1, 1, 1)', 'rgb(0, 0, 0)', '3px']);`,
  'webtransport': `need(typeof WebTransport === 'function', 'missing'); same(threw(() => new WebTransport('http://x/')), 'SyntaxError', 'an http URL');`,
  'contrast-color': `css('#t { color: contrast-color(black); background-color: contrast-color(white) }'); html('<p id=t></p>'); same([cs('#t', 'color'), cs('#t', 'backgroundColor')], ['rgb(255, 255, 255)', 'rgb(0, 0, 0)']);`,
  'math-sum-precise': `same([Math.sumPrecise([1e20, 0.1, -1e20]), Object.is(Math.sumPrecise([]), -0)], [0.1, true]); same(threw(() => Math.sumPrecise(['1'])), 'TypeError', 'a string');`,
  'js-modules-shared-workers': shared(true), 'shared-workers': shared(false),
  'container-name-queries': `css('.c { container-name: side } @container side { #x, #y { top: 4px } }'); html('<div><div class=c><p id=x></p></div><p id=y></p></div>'); same([cs('#x', 'top'), cs('#y', 'top')], ['4px', 'auto']);`,
  'crisp-edges': `css('#t { image-rendering: crisp-edges }'); html('<img id=t>'); same(cs('#t', 'imageRendering'), 'crisp-edges');`,
  'text-decoration-skip-ink-all': `css('#t { text-decoration-skip-ink: all }'); html('<p id=t></p>'); same(cs('#t', 'textDecorationSkipInk'), 'all');`,
  'open-pseudo': `html('<div><details open id=a></details><details id=b></details><dialog open id=c></dialog></div>'); same(['#a', '#b', '#c'].map(s => $(s).matches(':open')), [true, false, true]);`,
  'toggleevent-source': `
    html('<div><button id=b></button><p popover id=p></p></div>'); const got = []; for (const t of ['beforetoggle', 'toggle']) $('#p').addEventListener(t, e => got.push(e.source === $('#b')));
    $('#p').showPopover({ source: $('#b') }); await wait(50); same(got, [true, true]); same(new ToggleEvent('x').source, null, 'default');`,
  'container-style-queries': `css('.c { --v: a } @container style(--v: a) { p { top: 5px } }'); html('<div><div class=c><p id=x></p></div><p id=y></p></div>'); same([cs('#x', 'top'), cs('#y', 'top')], ['5px', 'auto']);`,
  'field-sizing': `
    css('textarea, input { field-sizing: content; font: 20px monospace }'); html('<div><textarea></textarea><input></div>'); const at = () => [box('textarea').height, box('input').width], before = at();
    $('textarea').value = 'a\\nb\\nc\\nd'; $('input').value = 'a long value, longer than that'; const after = at(); need(after[0] > before[0] + 40 && after[1] > before[1] + 100, before + ' then ' + after);`,
  'alignment-baseline': `
    css('#b { alignment-baseline: hanging }'); html('<svg width=200 height=100><text y=50 font-size=20><tspan id=a>x</tspan><tspan id=b>x</tspan></text></svg>');
    same(cs('#b', 'alignmentBaseline'), 'hanging', 'computed'); const y = [0, 1].map(n => $('text').getExtentOfChar(n).y); need(y[1] > y[0] + 5, 'not moved: ' + y);`,
  'intl-locale-info': `const us = new Intl.Locale('en-US'); same([us.getWeekInfo().firstDay, new Intl.Locale('ar').getTextInfo().direction, us.getHourCycles()[0], us.getCalendars()[0]], [7, 'rtl', 'h12', 'gregory']);`,
  'sibling-count': `css('i { display: block; width: calc(sibling-index() * 10px); height: calc(sibling-count() * 1px) }'); html('<div><i></i><i id=t></i><i></i></div>'); same([cs('#t', 'width'), cs('#t', 'height')], ['20px', '3px']);`,
  'text-box': `css('p { font: 40px/60px monospace } #b { text-box: trim-both cap alphabetic }'); html('<div><p id=a>X</p><p id=b>X</p></div>'); same(box('#a').height, 60, 'untrimmed'); const h = box('#b').height; need(h > 15 && h < 40, 'trimmed height ' + h);`,
  'progress-function': `css('#t { width: calc(progress(5px, 0px, 10px) * 100px) }'); html('<p id=t></p>'); same(cs('#t', 'width'), '50px');`,
  'autocorrect': `const i = document.createElement('input'); same(i.autocorrect, true, 'default'); i.autocorrect = false; same([i.getAttribute('autocorrect'), i.autocorrect], ['off', false]); i.type = 'email'; i.autocorrect = true; same(i.autocorrect, false, 'on an email field');`,
  'alpha': `css('#t { color: alpha(from rgb(10 20 30) / 0.5) }'); html('<p id=t></p>'); need(CSS.supports('color', 'alpha(from red / 50%)'), 'unsupported'); const c = document.createElement('canvas').getContext('2d'); c.fillStyle = cs('#t', 'color'); c.fillRect(0, 0, 1, 1); need(Math.abs(c.getImageData(0, 0, 1, 1).data[3] - 128) < 3, cs('#t', 'color'));`,
  'animations-css-animation-accessors': `
    css('@keyframes k { to { left: 9px } } #t { animation: k 1s; transition: top 1s; top: 0 }'); html('<p id=t></p>'); const [a] = $('#t').getAnimations(); need(a instanceof CSSAnimation, 'CSSAnimation'); same(a.animationName, 'k');
    cs('#t', 'top'); $('#t').style.top = '5px'; const t = $('#t').getAnimations().find(x => x instanceof CSSTransition); same(t?.transitionProperty, 'top');`,
  'arianotify': `for (const x of [document, document.body]) need(x.ariaNotify('hi', { priority: 'high' }) === undefined, 'returns something'); same(threw(() => document.ariaNotify()), 'TypeError', 'no message');`,
  'async-iterable-streams': `
    const make = () => new ReadableStream({ start(c) { c.enqueue(1); c.enqueue(2); c.close(); } }); const got = []; for await (const v of make()) got.push(v); same(got, [1, 2]);
    const s = make(); for await (const v of s.values({ preventCancel: true })) break; same((await s.getReader().read()).value, 2, 'after preventCancel');`,
  'light-dark-image': `
    css('#t { color-scheme: dark; background-image: light-dark(linear-gradient(red, red), linear-gradient(blue, blue)) }'); html('<p id=t></p>');
    const v = cs('#t', 'backgroundImage'); need(/rgb\\(0, 0, 255\\)|blue/.test(v) && !/255, 0, 0|red/.test(v), 'computed ' + v);`,
  'overflow-anchor': `
    css('#s { height: 100px; overflow: auto } #s.off { overflow-anchor: none } p { height: 50px; margin: 0 }');
    const run = async off => { html('<div id=s class="' + off + '">' + '<p>x</p>'.repeat(20) + '</div>'); $('#s').scrollTop = 200; await frames(); $('#s').prepend(Object.assign(document.createElement('div'), { style: 'height: 70px' })); await frames(); return $('#s').scrollTop; };
    same([await run(''), await run('off')], [270, 200], 'scrollTop');`,
  'revert-rule': `css('p { color: rgb(1, 1, 1) } #t { color: rgb(2, 2, 2) } #t.t { color: revert-rule }'); html('<p id=t class=t></p>'); same(cs('#t', 'color'), 'rgb(2, 2, 2)');`,
  'top-level-await': `same((await import('/tla.js')).default, 'waited');`,
  'wasm-jspi': `
    // imports e.f: () -> i32; exports g: () -> i32 { f() + 1 }
    const m = new WebAssembly.Module(bytes(1, 5, 1, 0x60, 0, 1, 0x7f, 2, 7, 1, 1, 0x65, 1, 0x66, 0, 0, 3, 2, 1, 0, 7, 5, 1, 1, 0x67, 0, 1, 10, 9, 1, 7, 0, 0x10, 0, 0x41, 1, 0x6a, 0x0b));
    const i = new WebAssembly.Instance(m, { e: { f: new WebAssembly.Suspending(async () => { await wait(5); return 41; }) } });
    const p = WebAssembly.promising(i.exports.g)(); need(p instanceof Promise, 'no promise'); same(await p, 42);`,
  'ext-texture-norm16': `const x = document.createElement('canvas').getContext('webgl2').getExtension('EXT_texture_norm16'); need(x, 'no extension'); same([x.R16_EXT, x.RGBA16_EXT], [0x822a, 0x805b]);`,
  'scoped-custom-element-registries': `
    const reg = new CustomElementRegistry(); reg.define('x-a', class extends HTMLElement { connectedCallback() { this.textContent = 'scoped'; } });
    const root = html('<div></div>').attachShadow({ mode: 'open', customElementRegistry: reg }); root.innerHTML = '<x-a></x-a>'; same([root.textContent, customElements.get('x-a') === undefined, root.customElementRegistry === reg], ['scoped', true, true]);`,
  'scroll-driven-animations': `
    css('@keyframes k { from { left: 0px } to { left: 100px } } #s { height: 100px; overflow: auto; position: relative } #t { position: relative; height: 300px; animation: k linear; animation-timeline: scroll() }'); html('<div id=s><div id=t></div></div>');
    await frames(); same(cs('#t', 'left'), '0px', 'at the start'); $('#s').scrollTop = 100; await frames(); same(cs('#t', 'left'), '50px', 'half way');`,
  'media-pseudos': `const v = html('<video></video>'); need(v.matches(':paused') && !v.matches(':playing') && !v.matches(':muted'), 'at first'); v.muted = true; need(v.matches(':muted'), 'muted'); need(!document.body.matches(':paused'), 'body');`,
  'css-typed-om': `
    const e = html('<p style="margin-top: 1px"></p>'); e.attributeStyleMap.set('width', CSS.px(42)); same(e.style.width, '42px', 'set'); const m = e.attributeStyleMap.get('margin-top'); same([m.value, m.unit], [1, 'px'], 'get');
    css('p { height: calc(10px + 5px) }'); same(e.computedStyleMap().get('height').toString(), '15px', 'computed'); same(CSSStyleValue.parse('width', '3em').unit, 'em', 'parse');`,
  'numeric-factory-functions': `same([CSS.px(3), CSS.percent(5), CSS.dvh(1), CSS.number(2), CSS.turn(0.5)].map(String), ['3px', '5%', '1dvh', '2', '0.5turn']); need(Math.abs(CSS.cm(1).to('mm').value - 10) < 1e-6, 'to');`,
  'anchor-positioning': `
    css('body { margin: 0 } #a { anchor-name: --a; position: absolute; left: 50px; top: 60px; width: 70px; height: 20px } #t { position: absolute; position-anchor: --a; top: anchor(bottom); left: anchor(left); width: anchor-size(width); height: 5px } #u { position: absolute; position-anchor: --a; position-area: right; }'); html('<div><div id=a></div><div id=t></div><div id=u>x</div></div>');
    const b = box('#t'); same([b.top, b.left, b.width, box('#u').left], [80, 50, 70, 120]);`,
  'background-clip-border-area': `css('#t { background-clip: border-area }'); html('<p id=t></p>'); same(cs('#t', 'backgroundClip'), 'border-area');`,
  'blocking-render': `for (const n of ['script', 'style', 'link']) { const e = document.createElement(n); need(e.blocking?.supports('render') && !e.blocking.supports('x'), n + '.blocking'); e.blocking.add('render'); same(e.getAttribute('blocking'), 'render'); }`,
  'cross-document-view-transitions': `
    const [r] = css('@view-transition { navigation: auto; types: a b }').cssRules; need(r instanceof CSSViewTransitionRule, 'rule'); same([r.navigation, [...r.types]], ['auto', ['a', 'b']]);
    need('onpagereveal' in window && 'onpageswap' in window && new PageRevealEvent('pagereveal').viewTransition === null, 'events');`,
  'import-maps-multiple': `
    for (const n of ['one', 'two']) document.head.append(Object.assign(document.createElement('script'), { type: 'importmap', textContent: JSON.stringify({ imports: { [n]: '/m.js?' + n } }) }));
    same([(await import('one')).n, (await import('two')).n], [20, 20]);`,
  'link-rel-expect': { path: '/expect', body: `same(firstFrame, true, 'the first frame waited for #late');` },
  'attr': `css('#t { width: attr(data-w px); color: attr(data-c type(<color>)); height: attr(data-none type(<length>), 7px) }'); html('<p id=t data-w=33 data-c="rgb(1, 2, 3)"></p>'); same([cs('#t', 'width'), cs('#t', 'color'), cs('#t', 'height')], ['33px', 'rgb(1, 2, 3)', '7px']);`,
  'closewatcher': `const w = new CloseWatcher(); let n = 0; w.onclose = () => n++; w.close(); w.close(); same(n, 1, 'close events'); const v = new CloseWatcher(); v.onclose = () => n++; v.destroy(); v.close(); same(n, 1, 'after destroy'); need(typeof w.requestClose === 'function', 'requestClose');`,
  'dialog-closedby': `const d = html('<dialog closedby=any></dialog>'); same(d.closedBy, 'any'); d.closedBy = 'none'; same(d.getAttribute('closedby'), 'none'); d.removeAttribute('closedby'); d.showModal(); same(d.closedBy, 'closerequest', 'modal'); d.close(); d.show(); same(d.closedBy, 'none', 'not modal');`,
  'explicit-resource-management': `
    const log = await (0, eval)("(async () => { const log = []; { using a = { [Symbol.dispose]() { log.push('a'); } }; await using b = { async [Symbol.asyncDispose]() { log.push('b'); } }; log.push('in'); } const s = new DisposableStack(); s.defer(() => log.push('s')); s.dispose(); return log; })()");
    same(log, ['in', 'b', 'a', 's']); need(typeof SuppressedError === 'function' && typeof AsyncDisposableStack === 'function', 'globals');`,
  'fetch-request-streams': `
    const body = () => new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('up')); c.close(); } });
    let asked = false; const r = new Request('/', { method: 'POST', body: body(), get duplex() { asked = true; return 'half'; } }); need(asked && !r.headers.has('content-type') && r.duplex === 'half', 'Request'); same(await r.text(), 'up'); same(threw(() => new Request('/', { method: 'POST', body: body() })), 'TypeError', 'no duplex');`,
  'font-metric-overrides': `
    const f = new FontFace('x', 'local(monospace)', { ascentOverride: '50%', descentOverride: '10%', lineGapOverride: '0%' }); same([f.ascentOverride, f.descentOverride, f.lineGapOverride], ['50%', '10%', '0%']);
    same(css('@font-face { font-family: y; src: local(x); ascent-override: 90% }').cssRules[0].style.getPropertyValue('ascent-override'), '90%', 'rule');`,
  'getallrecords': `
    const ask = r => new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); const o = indexedDB.open('g', 1); o.onupgradeneeded = () => { const s = o.result.createObjectStore('s'); for (const k of [1, 2, 3]) s.put('v' + k, k); };
    const db = await ask(o); const got = await ask(db.transaction('s').objectStore('s').getAllRecords({ direction: 'prev', count: 2 })); same(got.map(r => [r.key, r.primaryKey, r.value]), [[3, 3, 'v3'], [2, 2, 'v2']]);`,
  'gpc': `same([typeof navigator.globalPrivacyControl, 'globalPrivacyControl' in Navigator.prototype], ['boolean', true]);`,
  'highlightsfrompoint': `
    html('<p id=t style="font: 20px monospace">hello</p>'); const r = new Range(); r.selectNodeContents($('#t')); const h = new Highlight(r); CSS.highlights.set('h', h); await frames(); const b = r.getBoundingClientRect();
    const got = CSS.highlights.highlightsFromPoint(b.left + 5, b.top + 5); same([got.length, got[0]?.highlight === h, got[0]?.ranges[0] === r], [1, true, true]); same(CSS.highlights.highlightsFromPoint(b.right + 50, b.top + 5).length, 0, 'outside');`,
  'hyphenate-limit-chars': `css('#t { hyphenate-limit-chars: 6 3 2 } #u { hyphenate-limit-chars: 7 }'); html('<div><p id=t></p><p id=u></p></div>'); same([cs('#t', 'hyphenateLimitChars'), cs('#u', 'hyphenateLimitChars')], ['6 3 2', '7']);`,
  'iterator-includes': `const it = () => [1, NaN].values(); same([it().includes(1), it().includes(NaN), it().includes(2)], [true, true, false]);`,
  'iterator-join': `same([[1, 2].values().join(), [1, null, 2].values().join('-'), [].values().join()], ['1,2', '1--2', '']);`,
  'iterator-zip-zipkeyed': `same([...Iterator.zip([[1, 2], ['a']], { mode: 'longest' })], [[1, 'a'], [2, null]]); same([...Iterator.zipKeyed({ x: [1], y: [2] })], [{ x: 1, y: 2 }]);`,
  'marker': `css('li::marker { color: rgb(1, 2, 3); content: "x" }'); html('<ul><li id=t>a</ul>'); same([cs('#t', 'color', '::marker'), cs('#t', 'content', '::marker')], ['rgb(1, 2, 3)', '"x"']);`,
  'navigation-precommit-handlers': `
    let during; navigation.onnavigate = e => e.intercept({ async precommitHandler(c) { await wait(10); during = location.pathname; c.redirect('/later'); } });
    await navigation.navigate('/first').finished; same([during, location.pathname], ['/', '/later']);`,
  'popover-hint': `
    html('<div><p popover id=a></p><p popover=hint id=h></p><p popover=hint id=i></p></div>'); same($('#h').popover, 'hint'); $('#a').showPopover(); $('#h').showPopover(); same([$('#a'), $('#h')].map(e => e.matches(':popover-open')), [true, true], 'auto and hint');
    $('#i').showPopover(); same([$('#a'), $('#h'), $('#i')].map(e => e.matches(':popover-open')), [true, false, true], 'a second hint');`,
  'random-function': `
    css('p { width: random(10px, 1000px); height: random(--h, 10px, 1000px); top: random(10px, 50px, 20px) }'); html('<div><p></p><p></p><p></p></div>'); const all = [...document.querySelectorAll('p')], w = all.map(e => parseFloat(cs(e, 'width')));
    need(w.every(x => x >= 10 && x <= 1000), 'range ' + w); same(new Set(all.map(e => cs(e, 'height'))).size, 1, 'a named one is shared'); need(all.every(e => ['10px', '30px', '50px'].includes(cs(e, 'top'))), 'steps ' + cs('p', 'top'));`,
  'supports-at-rule': `same([CSS.supports('at-rule(@scope)'), CSS.supports('at-rule(@nope)'), CSS.supports('not at-rule(@nope)')], [true, false, true]); css('@supports at-rule(@media) { p { top: 6px } }'); html('<p id=t></p>'); same(cs('#t', 'top'), '6px');`,
  'temporal': `
    same([Temporal.PlainDate.from('2026-01-31').add({ months: 1 }), Temporal.Duration.from('PT90M').round({ largestUnit: 'hour' }), Temporal.ZonedDateTime.from('2026-03-29T01:30+01:00[Europe/Paris]').add({ hours: 1 }).toPlainTime()].map(String), ['2026-02-28', 'PT1H30M', '03:30:00']);
    same(new Date(5).toTemporalInstant().epochMilliseconds, 5, 'toTemporalInstant');`,
  'text-modules': `same((await import('/t.txt', { with: { type: 'text' } })).default, 'plain text');`,
  'user-select': `css('#n { user-select: none }'); html('<p>a<b id=n>b</b>c</p>'); same(cs('#n', 'userSelect'), 'none', 'computed'); getSelection().selectAllChildren($('p')); same(getSelection().toString().trim(), 'ac', 'selected');`,
  'wasm-memory64': `need(WebAssembly.validate(bytes(5, 3, 1, 4, 1)), 'module'); const m = new WebAssembly.Memory({ address: 'i64', initial: 1n }); same([m.buffer.byteLength, String(m.grow(1n))], [65536, '1']);`,
  'wasm-multi-memory': `
    // two memories; f: store 5 in the second at 0, return the first's 0 plus the second's 0
    const m = await WebAssembly.instantiate(bytes(1, 5, 1, 0x60, 0, 1, 0x7f, 3, 2, 1, 0, 5, 5, 2, 0, 1, 0, 1, 7, 5, 1, 1, 0x66, 0, 0, 10, 24, 1, 22, 0, 0x41, 0, 0x41, 5, 0x36, 0x42, 1, 0, 0x41, 0, 0x28, 2, 0, 0x41, 0, 0x28, 0x42, 1, 0, 0x6a, 0x0b));
    same(m.instance.exports.f(), 5);`,
  'wasm-simd-relaxed': `
    // f: i32x4 lane 0 of relaxed_madd(2, 3, 4) as a float, truncated
    const f = x => [0x43, 0, 0, ...x, 0xfd, 0x13]; const code = [0, ...f([0, 0x40]), ...f([0x40, 0x40]), ...f([0x80, 0x40]), 0xfd, 0x85, 2, 0xfd, 0x1f, 0, 0xa8, 0x0b];
    const m = await WebAssembly.instantiate(bytes(1, 5, 1, 0x60, 0, 1, 0x7f, 3, 2, 1, 0, 7, 5, 1, 1, 0x66, 0, 0, 10, code.length + 2, 1, code.length, ...code)); same(m.instance.exports.f(), 10);`,
};

const args = process.argv.slice(2);
const at = args.indexOf('--chromium');
const chromiumPath = at < 0 ? '' : args.splice(at, 2)[1];
const names = args.length ? args : Object.keys(checks);
const unknown = names.filter(n => !Object.hasOwn(checks, n));
if (unknown.length) {
  console.log(`FAIL no check named ${unknown.join(', ')}`);
  process.exit(2);
}

const js = body => ['text/javascript', body];
const page = csp => ['text/html', '<!doctype html><title>audit</title><body>', csp && { 'Content-Security-Policy': csp }];
const files = {
  '/csp': page("script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self'"),
  '/trusted': page("require-trusted-types-for 'script'"),
  '/m.js': js('export const n = 20;'),
  '/tla.js': js('export default await new Promise(r => setTimeout(r, 20, "waited"));'),
  '/t.txt': ['text/plain', 'plain text'],
  '/sw-module.js': js('import { n } from "/m.js"; onmessage = e => e.ports[0].postMessage(n + e.data);'),
  '/shared.js': js('onconnect = e => { e.ports[0].onmessage = m => m.target.postMessage(m.data + 1); };'),
  '/shared-module.js': js('import { n } from "/m.js"; onconnect = e => { e.ports[0].onmessage = m => m.target.postMessage(n + m.data + 1); };'),
  '/zstd': ['text/plain', zlib.zstdCompressSync?.('zstd works') ?? 'this node has no zstd', { 'Content-Encoding': 'zstd' }],
};
const server = createServer((req, res) => {
  // A page whose #late arrives 300 ms after the rest, and which notes if its first frame had it.
  if (req.url === '/expect') {
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.write(`<!doctype html><link rel=expect href="#late" blocking=render><script>requestAnimationFrame(() => { window.firstFrame = !!document.getElementById('late'); })</script><body><p>early</p>${' '.repeat(5000)}`);
    return void setTimeout(() => res.end('<p id=late>late</p>'), 300);
  }
  const [type, body, more] = files[req.url.split('?')[0]] ?? page();
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', ...more });
  res.end(body);
}).listen(0, '127.0.0.1');
await once(server, 'listening');

const { chromium } = createRequire(`${resolve(process.env.KITESURF_TEST_DEPS ?? 'examples')}/`)('playwright-core');
let host, browser;
const failed = [];
const stop = async () => {
  await Promise.race([browser?.close().catch(() => {}), new Promise(r => setTimeout(r, 2000))]);
  host?.kill('SIGKILL');
};
const start = async () => {
  if (chromiumPath) return void (browser = await chromium.launch({ executablePath: chromiumPath }));
  const bin = resolve(process.env.KS_HOST ?? 'out/ks-serve'), dir = dirname(bin);
  host = spawn(bin, ['--engine', join(dir, 'ks-engine'), '--assets', join(dir, 'assets'), '--port', '0'], { cwd: dir, stdio: ['ignore', 'pipe', 'inherit'] });
  const [line] = await once(host.stdout, 'data', { signal: AbortSignal.timeout(10000) });
  browser = await chromium.connectOverCDP(/ws:\S+/.exec(line)[0]);
};
// A feature may crash or hang the browser: the next check then gets a new one.
const newPage = async () => {
  const late = () => new Promise((_, no) => setTimeout(() => no(new Error('no page')), 10000).unref());
  try { return await Promise.race([browser.newPage(), late()]); }
  catch { await stop(); await start(); return await Promise.race([browser.newPage(), late()]); }
};
try {
  await start();
  for (const name of names) {
    const { path = '/', body = checks[name] } = checks[name];
    const p = await newPage();
    let wrong = '';
    try {
      await p.goto(`http://127.0.0.1:${server.address().port}${path}`, { timeout: 10000 });
      let timer;
      await Promise.race([
        p.evaluate(`(async () => { ${HELPERS} ${body} })()`),
        new Promise((_, no) => { timer = setTimeout(() => no(new Error('timed out after 10 s')), 10000); }),
      ]).finally(() => clearTimeout(timer));
    } catch (e) {
      wrong = e.message.split('\n')[0].replace(/^.*?CHECK /, '').slice(0, 200) || 'failed';
      failed.push(name);
    }
    console.log(wrong ? `FAIL ${name}: ${wrong}` : `ok   ${name}`);
    await Promise.race([p.close().catch(() => {}), new Promise(r => setTimeout(r, 2000))]);
  }
} finally {
  await stop();
  server.close();
}
console.log(`${names.length - failed.length} of ${names.length} work${failed.length ? `; not: ${failed.join(' ')}` : ''}`);
process.exit(failed.length ? 1 : 0);
