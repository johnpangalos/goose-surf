// Details elements: the summary they show by themselves, ::details-content,
// toggle events, names, and what is in a closed one.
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
  const load = async html => { await page.goto('about:blank'); await page.setContent('<!doctype html><body style="margin:0;font:16px/20px sans-serif">' + html); };
  const ev = (f, arg) => page.evaluate(f, arg);
  const later = ms => ev(ms => new Promise(r => setTimeout(r, ms)), ms);

  // The summary that a details element without one shows.
  await load('<button id=a>a</button><details id=d style="padding:0"><p>x</p></details><button id=b>b</button>');
  check('focus() does not reach its own summary', await ev(() => { d.focus(); return [document.activeElement === document.body, d.tabIndex]; }), [true, -1]);
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  check('Tab does', await ev(() => [document.activeElement.id, d.matches(':focus'), d.matches(':focus-within')]), ['d', false, true]);
  await page.keyboard.press('Enter');
  check('Enter opens', await ev(() => d.open), true);
  await page.keyboard.press('Space');
  check('Space closes', await ev(() => d.open), false);
  await page.keyboard.press('Tab');
  check('and Tab goes on', await ev(() => document.activeElement.id), 'b');
  const box = await ev(() => { const r = d.getBoundingClientRect(); return [r.x, r.y]; });
  await ev(() => { window.seen = []; d.onclick = e => seen.push(e.target.id); });
  await page.mouse.click(box[0] + 30, box[1] + 8);
  check('a click opens and gives the focus', await ev(() => [d.open, document.activeElement.id, seen]), [true, 'd', ['d']]);
  const inside = await ev(() => { const r = d.querySelector('p').getBoundingClientRect(); return [r.x + 3, r.y + 8]; });
  await page.mouse.click(...inside);
  check('a click on what it opened does not close', await ev(() => [d.open, document.activeElement === document.body]), [true, true]);
  check('nor does click()', await ev(() => { d.click(); return d.open; }), true);
  await ev(() => { d.onclick = e => e.preventDefault(); });
  await page.mouse.click(box[0] + 30, box[1] + 8);
  check('a page can prevent it', await ev(() => d.open), true);
  await page.keyboard.press('Tab');
  check('a summary takes over', await ev(() => { const s = document.createElement('summary'); s.textContent = 'S'; d.append(s); return [d.innerText, getComputedStyle(s).display, s.getBoundingClientRect().y === d.getBoundingClientRect().y]; }), ['x\n\nS', 'list-item', true]);

  // ::details-content
  await load(`<style>#d::details-content{padding:5px;border:1px solid red;display:grid;grid-template-columns:1fr 1fr;color:rgb(0,128,0)}
    #d::details-content:hover{color:rgb(0,0,255)} #d::details-content::before{content:attr(id);grid-column:1/3}</style>
    <details id=d open><summary>B</summary><i id=x>1</i><i id=y>2</i><summary id=s>second</summary></details>`);
  check('its box', await ev(() => { const c = getComputedStyle(d, '::details-content'); return [c.width, c.display, c.contentVisibility, getComputedStyle(x).color, y.offsetLeft - x.offsetLeft, x.offsetTop, getComputedStyle(s).display]; }), ['788px', 'grid', 'visible', 'rgb(0, 128, 0)', 394, 46, 'block']);
  await page.mouse.move(3, 23);
  check('hover on its padding', await ev(() => getComputedStyle(x).color), 'rgb(0, 0, 255)');
  await page.mouse.move(3, 8);
  check('hover on the summary', await ev(() => getComputedStyle(x).color), 'rgb(0, 128, 0)');
  check('without its summary the next one is it', await ev(() => { d.querySelector('summary').remove(); return [getComputedStyle(s).display, getComputedStyle(s).color]; }), ['list-item', 'rgb(0, 0, 0)']);
  await load(`<style>#d::details-content{height:0;overflow:clip;transition:height .6s linear,content-visibility .6s allow-discrete}#d[open]::details-content{height:100px}</style>
    <details id=d><summary>A</summary><p>x</p></details>`);
  await ev(() => { d.offsetHeight; d.open = true; });
  check('it can move while it opens', await ev(() => new Promise(r => setTimeout(() => r(d.offsetHeight > 20 && d.offsetHeight < 120), 200))), true);
  await later(700);
  check('and arrives', await ev(() => d.offsetHeight), 136);
  await ev(() => { d.open = false; });
  check('what it holds shows while it closes', await ev(() => new Promise(r => setTimeout(() => r([d.offsetHeight > 20, getComputedStyle(d, '::details-content').contentVisibility]), 200))), [true, 'visible']);

  // What is in a closed one.
  await load('<details id=d><summary>S</summary><div id=x style="width:100px;height:50px">text <button id=b>b</button></div></details><button id=c>c</button>');
  check('closed: has a place, but does not show', await ev(() => { const r = x.getBoundingClientRect(); return [r.y, r.width, r.height, x.checkVisibility(), document.body.innerText, d.offsetHeight, getComputedStyle(x).display]; }), [20, 100, 50, false, 'S\nc', 20, 'block']);
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  check('closed: Tab passes it by', await ev(() => document.activeElement.id), 'c');
  check('closed: nothing there to hit', await ev(() => document.elementFromPoint(3, 25).id !== 'x'), true);
  await load('<details><summary>A</summary><details open><summary>B</summary>in</details></details>after');
  check('closed around an open one', await ev(() => [document.body.innerText, document.querySelectorAll('details')[1].checkVisibility()]), ['A\nafter', false]);

  await load('<style>details{display:inline-block}</style><details><summary>A</summary>in<p>side</p></details><details open><summary>B</summary>seen</details>');
  check('closed and inline: what is in it is no text', await ev(() => [document.body.innerText.includes('in'), document.body.innerText.includes('side'), document.body.innerText.includes('seen')]), [false, false, true]);

  // Toggle events and names.
  await load('<script>window.seen = [];const hear = e => seen.push(e.target.id + e.oldState[0] + e.newState[0])</script><details id=p open ontoggle="hear(event)">x</details>');
  await later(50);
  check('the parser opens one', await ev(() => seen), ['pco']);
  await ev(() => { document.body.insertAdjacentHTML('beforeend', '<details id=q open ontoggle="hear(event)">x</details><details id=r ontoggle="hear(event)">x</details>'); });
  await later(50);
  check('so does innerHTML', await ev(() => seen), ['pco', 'qco']);
  await load('<details name=g id=a open></details><details name=g id=b open></details><details name=h id=c open></details>');
  const states = () => ev(() => [...document.querySelectorAll('details')].map(d => +d.open).join(''));
  check('one of a name stays open', await states(), '101');
  await ev(() => { b.open = true; });
  check('the last to open does', await states(), '011');
  await ev(() => { c.name = 'g'; });
  check('one that gets the name closes', await states(), '010');
  check('added ones close too', await ev(() => {
    const f = document.createDocumentFragment();
    for (let i = 0; i < 300; i++) { const d = document.createElement('details'); d.setAttribute('name', i < 200 ? 'g' : 'k'); d.setAttribute('open', ''); if (i % 2) document.body.append(d); else f.append(d); }
    document.body.append(f);
    return [document.querySelectorAll('[name=g][open]').length, document.querySelectorAll('[name=k][open]').length];
  }), [1, 1]);

  // Speed: none of these may grow with the square of the page.
  const quick = async (name, html, act) => { await load(html); const start = Date.now(); await act(); check(`${name} is quick`, Date.now() - start < 4000, true); };
  await quick('a press among 20,000 inline elements', '<i>text</i>'.repeat(20000), async () => { for (let i = 0; i < 5; i++) { await page.mouse.click(200, 200 + i); } });
  await quick('moving over 500 nested elements', '<div>'.repeat(500) + '<b style="display:block;height:40px"></b>', async () => { for (let i = 0; i < 10; i++) await page.mouse.move(100, i % 2 ? 10 : 300); });
  await quick('opening 3,000 of them', '<details><summary>s</summary><p>text</details>'.repeat(3000), async () => { await ev(() => { for (const d of document.querySelectorAll('details')) d.open = true; return document.body.offsetHeight; }); await later(0); });

  check('page errors', errors, []);
  console.log(`${passed} passed, ${failed} failed`);
} finally {
  await browser?.close();
  host?.kill();
}
process.exitCode = failed ? 1 : 0;
