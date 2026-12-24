// Customizable selects: `appearance: base-select`, its picker, and the copy of
// the selected option that <selectedcontent> shows.
// KS_HOST names a native host; COMPARE_CHROMIUM a browser to compare with; without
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
  if (process.env.COMPARE_CHROMIUM) browser = await chromium.launch({executablePath: process.env.COMPARE_CHROMIUM, args: ['--no-sandbox']});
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
  check('a frame parsed inside an option', await page.evaluate(() => [c.querySelector('b')?.textContent, f.contentDocument.querySelector('selectedcontent').textContent]), ['two', 'inner']);

  // Of several options marked as selected, the last one is.
  await load('<form id=f><select id=s><option selected>a<option selected>b<option>c</select></form>');
  const chosen = () => page.evaluate(() => [[...s].map(o => +o.selected).join(''), [...s].map(o => +o.matches(':checked')).join(''), s.value]);
  check('two marked options', await chosen(), ['010', '010', 'b']);
  await page.evaluate(() => { s.selectedIndex = 2; f.reset(); });
  check('two marked options after a reset', await chosen(), ['010', '010', 'b']);
  await page.evaluate(() => { s.multiple = true; s.multiple = false; });
  check('no longer multiple', await chosen(), ['010', '010', 'b']);
  await page.setContent('<select id=s multiple><option selected>a<option selected>b</select>');
  check('multiple', await chosen(), ['11', '11', 'a']);
  await page.evaluate(() => { s.multiple = false; });
  check('one choice left of two', await chosen(), ['10', '10', 'a']);

  // A letter typed in one select doesn't make a space part of a word in the next.
  await load('<select id=s><option>one<option>two</select><select id=b><option>x</select>');
  await page.focus('#s');
  for (const key of ['t', 'Tab', 'Space']) await page.keyboard.press(key);
  check('a space in the next select', await page.evaluate(() => [s.value, b.matches(':open')]), ['two', true]);

  // One row of a select that takes several is a menu.
  await page.setContent('<select id=s multiple size=1><option>one<option>two</select>');
  await page.click('#s', {position: {x: 9, y: 9}});
  check('several from one row', await page.evaluate(() => [s.matches(':open'), s.selectedOptions.length, s.options[0].getClientRects().length > 1]), [true, 0, false]);

  // Nothing is pressed any more once a drag has ended.
  await page.setContent('<div id=d draggable=true style="height:50px">x</div><div id=t style="height:90px" ondragover="event.preventDefault()"></div>');
  await page.evaluate(() => { window.ended = 0; ondragend = () => ended++; });
  await page.mouse.move(20, 20);
  await page.mouse.down();
  await page.mouse.move(30, 100, {steps: 5});
  await page.mouse.up();
  check('a drag', await page.evaluate(() => [ended, d.matches(':active')]), [1, false]);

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

  // One option at most is selected, however the marks came about.
  await load('<form id=f><select id=s><option selected>a<option selected>b<option>c</select></form>');
  const marked = () => page.evaluate(() => [...s.options].map(o => [o.selected, o.matches(':checked')].join()).join(' '));
  check('two marked options', await marked(), 'false,false true,true false,false');
  await page.evaluate(() => { s.value = 'c'; f.reset(); });
  check('and after a reset', await marked(), 'false,false true,true false,false');
  await page.evaluate(() => { s.options[0].defaultSelected = true; });
  check('a mark that was there', [await marked(), await page.evaluate(() => s.value)], ['false,false true,true false,false', 'b']);
  await load('<select id=s><button><selectedcontent id=c></selectedcontent></button><div id=h><div id=w><option>a</div></div><option>b</select>');
  check('options in a wrapper', await page.evaluate(async () => {
    const seen = [], w = document.getElementById('w'), turn = () => new Promise(done => setTimeout(() => { seen.push(s.value + c.textContent); done(); }));
    w.remove(); await turn();
    w.firstChild.selected = true; h.append(w); await turn();
    h.innerHTML = ''; await turn();
    return seen.join();
  }), 'bb,aa,bb');
  await load('<label id=l for=s>name</label><select id=s><button id=b>x</button><option>a</select><input id=i>');
  await page.evaluate(() => { window.log = []; addEventListener('click', e => log.push(e.target.id)); });
  await page.click('#l');
  check('its label', await page.evaluate(() => [log.join(), s.matches(':open')]), ['l,s', true]);
  await page.keyboard.press('Escape');
  await page.focus('#s');
  await page.keyboard.press('Tab');
  check('its button is not a tab stop', await page.evaluate(() => document.activeElement.id), 'i');
  await load('<div id=o><div id=d draggable=true style="width:90px;height:40px"></div></div>');
  await page.mouse.move(20, 20);
  await page.mouse.down();
  await page.mouse.move(40, 60);
  await page.mouse.move(60, 90);
  await page.mouse.up();
  check('nothing stays pressed after a drag', await page.evaluate(() => o.matches(':active')), false);

  // Which option is selected after a script changed things. Expected values are Chromium's.
  await load('<div id=d></div>');
  const now = steps => page.evaluate(([steps]) => new Function('steps', `
    const seen = [];
    // The loop has the engine compile what adds the options.
    for (const [html, ...todo] of steps) {
      d.innerHTML = '<select>' + html + '</select>';
      const s = d.firstChild, o = [...s.options];
      for (const step of todo) new Function('s', 'o', step)(s, o);
      seen.push(s.selectedIndex);
    }
    return seen;`)(steps), [steps]);
  const two = '<option>0<option>1', three = two + '<option>2';
  check('an option marked after another was chosen', await now([[three, 'o[1].selected = true', 'o[1].selected = false', 'o[2].defaultSelected = true']]), [2]);
  check('disabling an option', await now([
    [two, 'o[0].disabled = true'],
    [two, 's.selectedIndex = -1', 'o[0].disabled = true'],
    ['<option disabled>0<option>1', 'o[0].disabled = false'],
    ['<optgroup disabled><option>0</optgroup><option>1', 's.firstChild.disabled = false'],
  ]), [0, 1, 1, 1]);
  check('a list and back', await now([[two, 's.size = 3'], [two, 's.selectedIndex = -1', 's.size = 3', 's.size = 1']]), [0, 0]);
  check('taking back what is not selected', await now([[two, 's.selectedIndex = -1', 'o[1].selected = false'], [two, 's.selectedIndex = -1', 'o[1].defaultSelected = false']]), [-1, -1]);
  check('adding an option in compiled script', await page.evaluate(() => {
    const seen = [];
    for (const add of ['append', 'appendChild']) {
      d.innerHTML = '<select><option>0<option>1</select>';
      const s = d.firstChild;
      s.selectedIndex = -1;
      if (add === 'append') s.append(document.createElement('option')); else s.appendChild(document.createElement('option'));
      seen.push(s.selectedIndex);
      const o = document.createElement('option');
      o.setAttribute('selected', '');
      if (add === 'append') s.append(o); else s.appendChild(o);
      seen.push(s.selectedIndex);
      o.remove();
      seen.push(s.selectedIndex);
    }
    return seen;
  }), [0, 3, 0, 0, 3, 0]);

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

  check('an option outside a select keeps what a script chose', await page.evaluate(() => {
    const o = document.createElement('option'), seen = [];
    for (const v of [false, true]) { o.selected = v; o.defaultSelected = true; seen.push(o.selected); o.defaultSelected = false; seen.push(o.selected); }
    return seen;
  }), [false, false, true, true]);
  check('page errors', errors, []);
  console.log(`${passed} passed, ${failed} failed`);
} finally {
  await browser?.close();
  host?.kill();
}
process.exitCode = failed ? 1 : 0;
