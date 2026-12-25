// Putting HTML in a page: the set, append and replace methods, their streams,
// <template for> updates, the sanitizer, and long sources that stop the
// parser thousands of times.
// KS_HOST names a native host; COMPARE_CHROMIUM a browser to compare with; without
// either the Node host runs.
import {spawn} from 'node:child_process';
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
const PAGE = `<!doctype html><meta charset=utf-8><body><div id=a></div><script>
  window.log = [];
  customElements.define('x-e', class extends HTMLElement {
    constructor() { super(); log.push('made'); }
    connectedCallback() { log.push('in'); }
    disconnectedCallback() { log.push('out'); }
  });
  const show = n => n.innerHTML ?? n.getHTML();
  const stream = async (s, ...parts) => { const w = s.getWriter(); for (const p of parts) await w.write(p); await w.close(); };
</script>`;
const server = createServer((req, res) => { res.writeHead(200, {'content-type': 'text/html'}); res.end(PAGE); }).listen(0, '127.0.0.1');
await once(server, 'listening');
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
  // What `code` returns on a fresh page. It sees #a as `a`.
  const run = async code => {
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    return page.evaluate(`(async () => { const a = document.querySelector('#a'); ${code} })()`);
  };

  // Where each method puts its nodes.
  check('places', await run(`a.innerHTML = '<p>1</p>'; const p = a.firstChild;
    a.appendHTML('<b>2</b>'); a.prependHTML('<b>0</b>'); p.beforeHTML('x'); p.afterHTML('y'); const all = show(a); p.replaceWithHTML('<i>z</i>'); return [all, show(a)]`),
    ['<b>0</b>x<p>1</p>y<b>2</b>', '<b>0</b>x<i>z</i>y<b>2</b>']);
  check('context', await run(`a.innerHTML = '<table><tbody></tbody></table>'; a.querySelector('tbody').appendHTML('<tr><td>1<td>2'); return show(a)`),
    '<table><tbody><tr><td>1</td><td>2</td></tr></tbody></table>');
  // Scripts, handlers and links that run script are taken out by default.
  check('setHTML is safe', await run(`a.setHTML('<p onclick="log.push(1)" id=q>t<script>log.push(2)<\\/script><a href="javascript:log.push(3)">l</a><iframe></iframe></p><!--c-->'); return [show(a), log]`),
    ['<p>t<a>l</a></p>', []]);
  check('image is img', await run(`a.setHTML('<image src=/x onerror="log.push(1)">'); const got = [show(a)]; for (const o of [{removeElements: ['img']}, {removeElements: ['image']}, {elements: ['img'], attributes: ['title']}]) { a.setHTML('<image title=t onerror=x()>', {sanitizer: o}); got.push(show(a)); } return got`), ['', '', '<img title="t">', '<img title="t">']);
  check('unsafe keeps', await run(`a.setHTMLUnsafe('<p onclick=x()>t</p><!--c-->'); return show(a)`), '<p onclick="x()">t</p><!--c-->');
  check('plaintext is not escaped', await run(`a.setHTMLUnsafe('<plaintext>a<b>&amp;'); return show(a)`), '<plaintext>a<b>&amp;</plaintext>');
  check('noscript in a template is markup', await run(`const t = document.createElement('template'), got = [], h = '<noscript><b>x</b></noscript>', o = {sanitizer: {elements: ['noscript', 'b']}}; for (const f of ['setHTMLUnsafe', 'setHTML']) { t[f](h, o); got.push(t.content.querySelectorAll('b').length); } await stream(t.streamHTML(o), h); got.push(t.content.querySelectorAll('b').length); a.setHTML(h, o); got.push(a.querySelectorAll('b').length); return got`), [1, 1, 1, 0]);
  check('scripts run when asked', await run(`a.setHTMLUnsafe('<script>log.push(1)<\\/script>'); a.setHTMLUnsafe('<script>log.push(2)<\\/script>', {runScripts: true}); return log`), [2]);

  // Rules of a sanitizer's own.
  check('replaced with children', await run(`a.setHTML('<div><b>1<i>2</i></b>3</div>', {sanitizer: {replaceWithChildrenElements: ['b'], removeElements: ['i']}}); return show(a)`), '<div>13</div>');
  check('elements and attributes', await run(`a.setHTML('<p id=1 class=2 title=3>x<b id=4>y</b><u>z</u></p>', {sanitizer: {elements: ['b', {name: 'p', attributes: ['class']}], attributes: ['id']}}); return show(a)`), '<p id="1" class="2">x<b id="4">y</b></p>');
  check('implied parts have rules too', await run(`const got = []; for (const more of [[], ['tbody']]) { a.setHTML('<table><tr onclick=x()><td>1', {sanitizer: {elements: ['table', 'tr', 'td', ...more]}}); got.push(show(a)); } return got`), ['<table></table>', '<table><tbody><tr><td>1</td></tr></tbody></table>']);
  check('sanitizer edits', await run(`const s = new Sanitizer({elements: ['b']}); s.allowElement('i'); s.removeElement('b'); a.setHTML('<b>1</b><i>2</i>', {sanitizer: s}); return show(a)`), '<i>2</i>');

  // Streams put each part in the page as it comes.
  check('stream', await run(`const w = a.streamHTML().getWriter(), seen = []; for (const p of ['<p>on', 'e<b>tw', 'o</b', '></p>']) { await w.write(p); seen.push(show(a)); } await w.close(); return seen`),
    ['<p>on</p>', '<p>one<b>tw</b></p>', '<p>one<b>two</b></p>', '<p>one<b>two</b></p>']);
  check('stream is sanitized', await run(`await stream(a.streamHTML(), '<p oncl', 'ick=x()>a<scr', 'ipt>log.push(1)</scr', 'ipt>b'); return [show(a), log]`), ['<p>ab</p>', []]);
  check('stream runs scripts in order', await run(`await stream(a.streamHTMLUnsafe({runScripts: true}), '<script>log.push(a.childNodes.length)<\\/script><p></p><script>log.push(a.childNodes.length)<\\/script>'); return log`), [1, 3]);

  // Updates of what a marker names.
  check('update a range', await run(`a.innerHTML = '<?start name="p">old<i>w</i><?end><?marker name="m">'; a.appendHTMLUnsafe('<template for=m>M</template>'); a.setHTMLUnsafe('<?start name="p">old<?end>|<?marker name="m">|<template for="p"><b>new</b></template><template for=m>M</template><template for=no>x</template>'); return show(a)`),
    '<b>new</b>|M|<template for="no">x</template>');
  check('markers need quotes', await run(`a.setHTMLUnsafe('<?marker name=p>1<?marker name="p"x="y">2<?marker x="&no;" name="p">3<?marker name="p">4<template for=p>x</template>'); return a.textContent`), '123x4');
  check('attributes of instructions', await run(`const p = document.createProcessingInstruction('t', \`a='1' b = "&#x41;&lt;"\`), got = [p.getAttributeNames().join(), p.getAttribute('b')]; p.setAttribute('a', '"'); got.push(p.data);
    p.data = 'a="1" a="2"'; got.push(p.hasAttributes()); try { p.setAttribute('a b', 'x'); } catch (e) { got.push(e.name); } return got`), ['a,b', 'A<', 'a="&quot;" b="A&lt;"', false, 'InvalidCharacterError']);
  check('update from a stream', await run(`const seen = [], w = a.streamHTMLUnsafe().getWriter(); for (const p of ['<p><?start name="p">wait<?end></p>', '<template for="p"><b>ne', 'w</b>', '</template>.']) { await w.write(p); seen.push(a.textContent); } await w.close(); return seen`),
    ['wait', 'ne', 'new', 'new.']);
  check('observers hear of updates', await run(`const got = [], m = new MutationObserver(l => got.push(...l)); a.innerHTML = '<?start name="p">old<i>w</i><?end>'; m.observe(a, {childList: true, subtree: true}); await 0;
    const w = a.streamAppendHTMLUnsafe().getWriter(); await w.write('<template for=p>new</template>'); await w.close(); return got.map(r => [[...r.addedNodes].map(n => n.nodeName), [...r.removedNodes].map(n => n.nodeName)].join('/'))`), ['/#text', '/I', '#text/', '/start', '/end']);

  // Custom elements and shadow roots.
  check('reactions', await run(`a.setHTMLUnsafe('<x-e></x-e>'); a.setHTMLUnsafe(''); return log`), ['made', 'in', 'out']);
  check('declared shadow root', await run(`a.setHTMLUnsafe('<div><template shadowrootmode=open><b>s</b></template>l</div>'); const d = a.firstChild; return [show(d.shadowRoot), show(d)]`), ['<b>s</b>', 'l']);
  check('no shadow root from innerHTML', await run(`a.innerHTML = '<div><template shadowrootmode=open>s</template></div>'; return a.firstChild.shadowRoot`), null);

  // Whole documents.
  check('parseHTML', await run(`const d = Document.parseHTML('<title>t</title><p onclick=x()>1<script>2<\\/script>'); return [d.title, d.body.innerHTML, Document.parseHTMLUnsafe('<p onclick=x()>1').body.innerHTML]`), ['t', '<p>1</p>', '<p onclick="x()">1</p>']);
  check('noscript in the head', await run(`return Document.parseHTMLUnsafe('<head><noscript><link><p>x</noscript>y').documentElement.outerHTML`), '<html><head><noscript><link></noscript></head><body><p>xy</p></body></html>');

  // Long sources: every script, custom element and update stops the parser.
  const LONG = `const f = document.createElement('iframe'); document.body.append(f); const d = f.contentDocument, t = performance.now(); let out;`;
  const quick = 'performance.now() - t < 8000';
  check('8,000 updates', await run(`${LONG} new f.contentWindow.MutationObserver(() => {}).observe(d, {childList: true, subtree: true});
    let s = '<main>'; for (let i = 0; i < 8000; i++) s += '<p><?start name="p' + i + '"><i>w</i><?end></p><u>.</u>'; for (let i = 7999; i >= 0; i--) s += '<template for="p' + i + '"><b>' + i + '</b></template>';
    d.open(); d.write(s); d.close(); const b = d.querySelectorAll('p > b'); return [b.length, b[7].textContent, d.querySelectorAll('i').length, ${quick}]`), [8000, '7', 0, true]);
  check('5,000 scripts', await run(`${LONG} d.open(); d.write('<script>n = 0<\\/script>' + '<script>n++; if (n == 9) document.write("<b>mid</b>")<\\/script><p>text \\u00e9 \\ud83d\\ude00</p>'.repeat(5000) + '<i>end</i>'); d.close();
    return [f.contentWindow.n, d.querySelectorAll('p').length, d.querySelector('b').nextSibling.textContent, d.body.lastChild.textContent, ${quick}]`), [5000, 5000, 'text \u00e9 \u{1f600}', 'end', true]);
  // A piece can end anywhere in these.
  check('long tokens', await run(`${LONG} const text = 'ab\\u00e9 '.repeat(60000), odd = 'x < y <z '.repeat(20000);
    d.open(); d.write('<title>' + text + '</title><textarea>' + odd + '</textarea><!--' + odd + '--><p title="' + odd + '">' + text + '</p><pre>\\n' + '\\r\\n'.repeat(70000) + '</pre>'); d.close();
    const p = d.querySelector('p'); return [d.querySelector('title').text === text, d.querySelector('textarea').value === odd, d.querySelector('textarea').nextSibling.data === odd, p.title === odd, p.childNodes.length, p.textContent === text, d.querySelector('pre').textContent.length, ${quick}]`), [true, true, true, true, 1, true, 70000, true]);
  const STYLE = `'<style>@font-face { font-family: w; src: url(data:,x) } /*' + 'x'.repeat(100000) + '*/ i { color: red }</style><i>i</i>'`;
  check('a long style', await run(`${LONG} const s = ${STYLE}, got = []; for (const parts of [[s], [s.slice(0, 9), s.slice(9, 200), s.slice(200)]]) {
      d.open(); for (const p of parts) d.write(p); d.close(); got.push(d.fonts.size, f.contentWindow.getComputedStyle(d.querySelector('i')).color); } return got`), [1, 'rgb(255, 0, 0)', 1, 'rgb(255, 0, 0)']);
  check('a long stream', await run(`await stream(a.streamHTMLUnsafe(), '<p>' + '<x-e></x-e>t'.repeat(9000), '</p><i>end</i>'); return [a.querySelectorAll('x-e').length, a.textContent.length, a.lastChild.textContent, log.length]`), [9000, 9003, 'end', 18000]);
  check('unfinished end', await run(`a.setHTMLUnsafe('<p>x</p>'.repeat(20000) + '<b>y'); return [a.childNodes.length, a.lastChild.outerHTML]`), [20001, '<b>y</b>']);
} finally {
  await browser?.close().catch(() => {});
  host?.kill();
  server.close();
  server.closeAllConnections();
}
console.log(`HTML methods: ${passed} checks passed${failed ? `, ${failed} failed` : ''}`);
process.exit(failed ? 1 : 0);
