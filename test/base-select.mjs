// Customizable selects: `appearance: base-select`, its picker, and the copy of
// the selected option that <selectedcontent> shows.
// KS_HOST names a native host; CHROMIUM a browser to compare with; without
// either the Node host runs.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const {chromium} = createRequire(process.env.KITESURF_TEST_DEPS ? process.env.KITESURF_TEST_DEPS + '/' : new URL('../examples/', import.meta.url))('playwright-core');
const look = '<!doctype html><style>select,::picker(select){appearance:base-select}select{width:60px;height:20px}select,option{font:0/0 a;padding:0}option{height:20px}option::checkmark{display:none}</style>';
const many = (n, f) => Array.from({length: n}, (_, i) => f(i)).join('');

let host, browser, passed = 0, failed = 0;
const check = (name, got, want) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return; }
  failed++; console.log(`${name}: expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`);
};
try {
  if (process.env.CHROMIUM) browser = await chromium.launch({executablePath: process.env.CHROMIUM, args: ['--no-sandbox']});
  else {
    const native = process.env.KS_HOST;
    host = spawn(native || process.execPath, [...(native ? [] : [fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url))]), '--port', '0'], {stdio: ['ignore', 'pipe', 'inherit']});
    const [line] = await once(host.stdout, 'data');
    browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
  }
  const page = await browser.newPage({viewport: {width: 400, height: 300}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const load = html => page.setContent(look + html);
  const open = () => page.evaluate(() => s.matches(':open'));

  // Keys. Both input and change follow a choice, after which the picker goes.
  await load('<select id=s><option>one<option disabled>two<option>three<option>four</select>');
  await page.evaluate(() => { window.log = []; for (const n of ['input', 'change']) s.addEventListener(n, () => log.push(n + ' ' + s.value)); });
  check('has a picker', await page.evaluate(() => getComputedStyle(s, '::picker(select)').appearance), 'base-select');
  await page.focus('#s');
  await page.keyboard.press('Space');
  check('space opens', [await open(), await page.evaluate(() => document.activeElement.text)], [true, 'one']);
  await page.keyboard.press('ArrowDown');
  check('down passes a disabled option', await page.evaluate(() => [document.activeElement.text, s.value]), ['three', 'one']);
  await page.keyboard.press('Escape');
  check('escape', [await open(), await page.evaluate(() => [s.value, document.activeElement === s, log.length])], [false, ['one', true, 0]]);
  await page.keyboard.press('Space');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  check('enter chooses', [await open(), await page.evaluate(() => [s.value, log.join()])], [false, ['four', 'input four,change four']]);

  // The mouse.
  await load('<select id=s><option id=a>one<option id=b>two</select><p id=p style="margin-top:150px">text</p>');
  await page.click('#s', {position: {x: 3, y: 3}});
  check('a click opens', await open(), true);
  await page.click('#b');
  check('a click chooses', [await open(), await page.evaluate(() => s.value)], [false, 'two']);
  await page.click('#s', {position: {x: 3, y: 3}});
  await page.mouse.click(390, 290);
  check('a click elsewhere closes', [await open(), await page.evaluate(() => s.value)], [false, 'two']);

  // Whose option is it?
  await load('<select id=s><option id=a>a</option><div><option id=b>b</option></div><optgroup><option id=c>c</option></optgroup></select>');
  check('options', await page.evaluate(() => {
    const inside = document.createElement('option'), rule = document.createElement('hr'), ruled = document.createElement('option'), group = document.createElement('optgroup'), nested = document.createElement('option');
    a.append(inside); rule.append(ruled); s.append(rule); group.append(nested); c.parentNode.append(group);
    return [[...s.options].map(o => o.id), inside.form === null, inside.index, ruled.index];
  }), [['a', 'b', 'c'], true, 0, 0]);

  // <selectedcontent> shows the choice, not later changes to it.
  await load('<select id=s><button><selectedcontent id=c></selectedcontent></button><option><b>one</b><option id=o><i>two</i><option>three</select>');
  check('the parser copies', await page.evaluate(() => c.innerHTML), '<b>one</b>');
  check('a script chooses', await page.evaluate(() => { s.selectedIndex = 1; return c.innerHTML; }), '<i>two</i>');
  check('later changes', await page.evaluate(() => { o.append('!'); return c.innerHTML; }), '<i>two</i>');
  check('the option goes', await page.evaluate(async () => { o.remove(); await 0; return [c.innerHTML, s.selectedIndex]; }), ['<b>one</b>', 0]);
  check('nothing is selected', await page.evaluate(() => { s.selectedIndex = -1; return [c.innerHTML, s.value]; }), ['', '']);

  check('parsed from a string', await page.evaluate(() => {
    const html = '<font><select><selectedcontent></selectedcontent><option>one</option></font><option selected>two</select>';
    const div = document.createElement('div');
    div.innerHTML = html;
    return [new DOMParser().parseFromString(html, 'text/html').body, div].map(x => x.textContent);
  }), ['twoonetwo', 'twoonetwo']);

  // A frame is parsed while an option of the page around it is still open.
  await load(`<iframe id=f></iframe><select><button><selectedcontent id=c></selectedcontent></button><option>one<script>
    const inner = f.contentDocument;
    inner.open();
    inner.write('<select><selectedcontent></selectedcontent><option>in<b>ner</b></select>');
    inner.close();
  </script><b>two</b></option></select>`);
  check('a frame parsed inside an option', await page.evaluate(() => [c.textContent, f.contentDocument.querySelector('selectedcontent').textContent]), ['onetwo', 'inner']);

  // Its parts take styles, and a list has no picker.
  await load('<style>select::picker-icon{color:rgb(1,2,3)}::picker(select){color:rgb(4,5,6)}</style><select id=s><option>a</select><select id=l size=3><option>a<option>b</select><select disabled><button id=d>x</button><option>a</select>');
  check('parts', await page.evaluate(() => ['::picker-icon', '::picker(select)'].map(p => getComputedStyle(s, p).color)), ['rgb(1, 2, 3)', 'rgb(4, 5, 6)']);
  check('the button of a disabled select', await page.evaluate(() => { d.focus(); return document.activeElement === d; }), false);
  await page.click('#l option:nth-child(2)');
  check('a list', await page.evaluate(() => [l.value, l.matches(':open')]), ['b', false]);

  // It moves in from @starting-style, though it was styled while it was closed.
  await load('<style>::picker(select){transition:color 100s steps(1,jump-both) allow-discrete;transition-property:display,overlay,color;color:#000}select:open::picker(select){color:rgb(200,0,0)}@starting-style{select:open::picker(select){color:#000}}</style><select id=s><option id=o>a</select>');
  await page.evaluate(() => getComputedStyle(o).color);
  await page.click('#s', {position: {x: 3, y: 3}});
  check('starting style', await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(getComputedStyle(o).color))))), 'rgb(100, 0, 0)');

  // Sizes at which work for every option of every option would show.
  await page.setDefaultTimeout(20000);
  await load(`<select id=s><button><selectedcontent id=c></selectedcontent></button>${many(20000, i => `<option>${i}`)}</select>`);
  check('20,000 options', await page.evaluate(() => { s.selectedIndex = 19999; return [c.textContent, s.length]; }), ['19999', 20000]);
  await load(`<select id=s>${many(3000, i => `<optgroup><option>${i}</optgroup>`)}</select>`);
  await page.focus('#s');
  await page.keyboard.press('Space');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  check('3,000 groups', await page.evaluate(() => s.value), '2999');
  await load('<select id=s><button><selectedcontent id=c></selectedcontent></button><option id=o>a</select>');
  check('copies of itself', await page.evaluate(() => { for (let i = 0; i < 30; i++) { o.append(document.createElement('selectedcontent')); s.append(o); } return o.childNodes.length; }), 31);

  check('page errors', errors, []);
  console.log(`${passed} passed, ${failed} failed`);
} finally {
  await browser?.close();
  host?.kill();
}
process.exitCode = failed ? 1 : 0;
