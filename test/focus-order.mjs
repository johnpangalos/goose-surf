// Where Tab, the arrow keys, clicks and scripts move the focus.
// KS_HOST names a native host; COMPARE_CHROMIUM a browser to compare with; without
// either the Node host runs.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(process.env.KITESURF_TEST_DEPS ? process.env.KITESURF_TEST_DEPS + '/' : new URL('../examples/', import.meta.url))('playwright-core');
let host, browser, passed = 0, failed = 0;
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++; console.log(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};
try {
  if (process.env.COMPARE_CHROMIUM) browser = await chromium.launch({executablePath: process.env.COMPARE_CHROMIUM, args: ['--no-sandbox']});
  else {
    const native = process.env.KS_HOST;
    host = spawn(native || process.execPath, [...(native ? [] : [fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url))]), '--port', '0'], {stdio: ['ignore', 'pipe', 'inherit']});
    const [line] = await once(host.stdout, 'data');
    browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
  }
  const page = await browser.newPage({viewport: {width: 800, height: 600}});
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  // Load a page, press some keys and tell where the focus is after each:
  // the ids, with - for none.
  const focused = () => page.evaluate(() => {
    let a = document.activeElement;
    while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
    return a?.id || '-';
  });
  const press = async keys => {
    const seen = [];
    for (const k of keys.split(' ')) { await page.keyboard.press(k === '>' ? 'Tab' : k === '<' ? 'Shift+Tab' : 'Arrow' + k); seen.push(await focused()); }
    return seen.join(' ');
  };
  const order = async (name, html, keys, want, before) => {
    await page.goto('about:blank');
    await page.setContent('<!doctype html><body>' + html);
    if (before) await page.evaluate(before);
    check(name, await press(keys), want);
  };
  const shown = () => { for (const p of document.querySelectorAll('[popover]')) p.showPopover({source: document.querySelector(`[popovertarget=${p.id}]`)}); };

  await order('what is written first', '<button id=a>a</button><a href="#" id=b>b</a><a id=c>c</a><input id=d disabled><button id=e tabindex=-1>e</button><p id=f tabindex=0>f</p>', '> > > > < <', 'a b f - f b');
  await order('positive tabindex', '<button id=a>a</button><button id=b tabindex=2>b</button><button id=c tabindex=1>c</button>', '> > > >', 'c b a -');
  await order('radio buttons', '<input type=radio name=r id=a><input type=radio name=r id=b checked><input type=radio name=r id=c checked><button id=d>d</button>', '> > < <', 'c d c -');
  await order('a box that scrolls', '<div id=s style="overflow:auto;height:20px">x<br>y<br>z</div><div id=t style="overflow:auto;height:20px">x<br>y<br><button id=b>b</button></div>', '> > >', 's b -');
  await order('an open popover', '<button id=a popovertarget=p>a</button><button id=b>b</button><div popover id=p><button id=c>c</button></div><button id=d>d</button>', '> > > > < < <', 'a c b d b c a', shown);
  await order('a popover opened from a disabled button', '<button id=a>a</button><fieldset disabled><button id=o popovertarget=p>o</button><div popover=manual id=p><a href="#" id=l>l</a><a href="#" tabindex=1 id=m>m</a></div></fieldset><button id=z>z</button>', '> > > > >', 'a m l z -', shown);
  await order('slots', '<div id=h><template shadowrootmode=open></template></div><div id=k><button id=a slot=x>a</button><button id=b>b</button></div>', '> > > >', 'c b a -', () => {
    k.attachShadow({mode: 'open'}).innerHTML = '<button id=c>c</button><slot></slot><slot name=x></slot>';
  });
  await order('grid items as they are seen', '<div style="display:grid;grid-template-columns:1fr 1fr;reading-flow:grid-rows"><button id=a style="order:3">a</button><button id=b>b</button><button id=c style="order:1">c</button></div>', '> > > < <', 'b c a c b');
  await order('a row that is reversed', '<div style="display:flex;flex-direction:row-reverse;reading-flow:flex-visual"><button id=a>a</button><button id=b>b</button><button id=c style="reading-order:-1">c</button></div>', '> > > >', 'c b a -');
  const bar = '<button id=o>o</button><div focusgroup=toolbar><button id=a>a</button><button id=b>b</button><button id=c focusgroupstart>c</button></div><button id=z>z</button>';
  await order('a group is one stop', bar, '> > Left > < Left Left', 'o c b z b a a');
  await order('a group that goes round', '<div focusgroup=tablist><button id=a>a</button><button id=b>b</button></div>', '> Right Right Left Down', 'a b a b b');
  await order('a menu goes up and down', '<div focusgroup="menu nomemory"><button id=a>a</button><button id=b>b</button></div><button id=z>z</button>', '> Right Down > <', 'a a b z a');
  await order('right to left', '<div dir=rtl focusgroup=toolbar><button id=a>a</button><button id=b>b</button></div>', '> Left Right', 'a b a');
  await order('a text field keeps its arrow keys', '<div focusgroup=toolbar><button id=a>a</button><input id=b value=x><button id=c>c</button></div>', '> Right Right >', 'a b b c');

  // Tab goes on from where the focus or the last click was.
  const three = '<button id=a>a</button><button id=b>b</button><p id=t>text</p><button id=c>c</button>';
  await page.setContent(three);
  await page.click('#t');
  check('after a click on text', await press('> < <'), 'c b a');
  await order('after the element that had it is gone', three, '>', 'c', () => { b.focus(); b.remove(); });
  await order('and backwards', three, '<', 'a', () => { b.focus(); b.remove(); });
  await order('after a blur', three, '>', 'c', () => { b.focus(); b.blur(); });
  await order('after its parent is gone', '<button id=a>a</button><div id=d><i><button id=b>b</button></i></div><button id=c>c</button>', '>', 'c', () => { b.focus(); d.remove(); });
  await page.setContent(three);
  await page.evaluate(() => { location.hash = 't'; });
  check('after going to a fragment', await press('>'), 'c');

  // The focus leaves what can't have it.
  const leaves = async (name, change) => {
    await page.setContent('<!doctype html><fieldset id=f><div id=d><button id=b>b</button></div></fieldset><button id=c>c</button>');
    check(name, await page.evaluate(async change => {
      const seen = [];
      b.onblur = () => seen.push('blur');
      b.focus();
      (0, eval)(change)();
      seen.push(document.activeElement.id);
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      return [...seen, document.activeElement.id || '-'];
    }, String(change)), ['b', 'blur', '-']);
    check(name + ', then Tab', await press('>'), 'c');
  };
  await leaves('disabled', () => { b.disabled = true; });
  await leaves('hidden', () => { d.hidden = true; });
  await leaves('inert', () => { d.inert = true; });
  await page.setContent('<!doctype html><fieldset id=f><button id=b>b</button></fieldset>');
  await page.evaluate(() => { b.focus(); f.disabled = true; });
  await page.waitForFunction(() => document.activeElement === document.body, null, {polling: 100, timeout: 3000}).catch(() => {});
  check('without asking for a frame', await focused(), '-');

  // Of a group of radio buttons one is checked.
  await page.setContent('<!doctype html><input type=radio name=r checked><input type=radio name=r checked><form><input type=radio name=r checked></form><p id=p></p>');
  const checked = () => page.evaluate(() => [...document.querySelectorAll('input')].map(x => +x.checked).join(''));
  check('radio buttons as parsed', await checked(), '011');
  await page.evaluate(() => { p.innerHTML = '<input type=radio name=r checked><input type=radio name=r checked>'; });
  check('and as added', await checked(), '00101');
  await page.evaluate(() => { for (let i = 0; i < 3; i++) { const r = document.createElement('input'); r.type = 'radio'; r.name = 'r'; r.checked = true; p.append(r); } });
  check('and one by one', await checked(), '00100001');

  // Large pages.
  for (const shadow of [false, true]) {
    await page.goto('about:blank');
    await page.setContent('<!doctype html><body>' + '<div><span>x</span><button>b</button></div>'.repeat(7000));
    if (shadow) await page.evaluate(() => { document.querySelector('div').attachShadow({mode: 'open'}).innerHTML = '<slot></slot>'; });
    await page.keyboard.press('Tab');
    const start = Date.now();
    for (let i = 0; i < 20; i++) await page.keyboard.press('Tab');
    check('20 times Tab among 21,000 elements', Date.now() - start < 8000, true);
    check('and where that is', await page.evaluate(() => [...document.querySelectorAll('button')].indexOf(document.activeElement)), 20);
  }

  check('page errors', errors, []);
  console.log(`${passed} passed, ${failed} failed`);
} finally {
  await browser?.close();
  host?.kill();
}
process.exitCode = failed ? 1 : 0;
