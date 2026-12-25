// Scroll buttons, scroll markers and links that act as markers.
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
  const frames = () => page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  const load = async html => { await page.goto('about:blank'); await page.setContent('<!doctype html><body>' + html); await frames(); };
  // Which markers are green, by the id of what they belong to.
  const current = () => page.evaluate(() => [...document.querySelectorAll('.i')].filter(e => getComputedStyle(e, '::scroll-marker').color === 'rgb(0, 128, 0)').map(e => e.id).join(' '));
  // Where the page shows some color, from its left and top.
  const colorAt = async (x, y) => {
    const url = 'data:image/png;base64,' + (await page.screenshot({clip: {x, y, width: 1, height: 1}})).toString('base64');
    return page.evaluate(async url => {
      const image = new Image(); image.src = url; await image.decode();
      const c = document.createElement('canvas').getContext('2d'); c.drawImage(image, 0, 0);
      return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)].join();
    }, url);
  };
  const base = `<style>body{margin:0}
    .s{overflow:auto;scrollbar-width:none;width:300px;height:100px}
    .s::scroll-marker-group{display:flex;height:20px;width:300px}
    .i{height:100px}
    .i::scroll-marker{content:"";width:20px;height:20px;color:red;background:red}
    .i::scroll-marker:target-current{color:green;background:lime}
    .i::scroll-marker:target-before{outline:1px solid blue}
  </style>`;
  const list = (id = 's', more = '') => `<div class=s id=${id} ${more}>${[1, 2, 3, 4].map(n => `<div class=i id=${id}${n}></div>`).join('')}</div>`;
  const place = id => page.evaluate(id => { const e = document.getElementById(id); return [e.getBoundingClientRect().top, e.scrollTop]; }, id);

  await load(base + '<style>#s{scroll-marker-group:before}</style>' + list());
  check('the group takes its place before', await place('s'), [20, 0]);
  check('the first marker is current', await current(), 's1');
  check('a marker is painted', [await colorAt(5, 5), await colorAt(45, 5), await colorAt(105, 5)], ['0,255,0', '255,0,0', '255,255,255']);
  await page.mouse.click(50, 10);
  await frames();
  check('a click scrolls to it', [await place('s'), await current()], [[20, 200], 's3']);
  check('a marker that went has the same style as one that never was', await page.evaluate(() => { const color = () => getComputedStyle(s4, '::scroll-marker').color; const was = color(); s4.className = ''; const without = color(), never = getComputedStyle(s4.appendChild(document.createElement('p')), '::scroll-marker').color; s4.textContent = ''; s4.className = 'i'; return [was, without, never, color(), getComputedStyle(document.body, '::scroll-marker').color]; }), ['rgb(255, 0, 0)', 'rgb(0, 0, 238)', 'rgb(0, 0, 238)', 'rgb(255, 0, 0)', '']);
  check('those before it', await page.evaluate(() => [s1, s2, s3, s4].map(e => getComputedStyle(e, '::scroll-marker').outlineStyle)), ['solid', 'solid', 'none', 'none']);
  await page.evaluate(() => { s.scrollTop = 100; });
  await frames();
  check('it follows the scroll position', await current(), 's2');
  check('events go to the element of a marker', await page.evaluate(() => new Promise(r => { document.addEventListener('pointerdown', e => { window.hit = e.target.id; }); r(document.elementFromPoint(50, 10).id); })), 's3');
  await page.evaluate(() => { s.style.scrollMarkerGroup = 'none'; });
  await frames();
  check('no group, no markers', [await place('s'), await page.evaluate(() => getComputedStyle(s1, '::scroll-marker').color)], [[0, 100], '']);
  await page.evaluate(() => { s.style.scrollMarkerGroup = 'after'; });
  await frames();
  check('and after it', [await place('s'), await colorAt(5, 105), await colorAt(25, 105)], [[0, 100], '255,0,0', '0,255,0']);
  await page.evaluate(() => { s4.remove(); s.append(Object.assign(document.createElement('div'), {className: 'i', id: 's5'}), Object.assign(document.createElement('div'), {className: 'i', id: 's6'})); });
  await frames();
  check('markers come and go', [await colorAt(65, 105), await colorAt(85, 105), await colorAt(105, 105)], ['255,0,0', '255,0,0', '255,255,255']);

  // What is laid out against a box outside of the scroll container isn't in it.
  await load(base + '<style>#s{scroll-marker-group:before}</style><div class=s id=s><div class=i id=a></div><div style="position:absolute"><div class=i id=b></div></div><div style="position:relative"><div class=i id=c style="position:absolute;width:9px"></div></div></div>');
  check('absolute positioning', [await colorAt(5, 5), await colorAt(25, 5), await colorAt(45, 5)], ['0,255,0', '255,0,0', '255,255,255']);

  // The keyboard.
  const tabs = `<style>.i::scroll-marker:focus{opacity:.5}.s::scroll-button(*):focus{opacity:.5}.s::scroll-button(down),.s::scroll-button(up){content:"x"}</style>`;
  const focus = () => page.evaluate(() => {
    const on = [...document.querySelectorAll('.i')].filter(e => getComputedStyle(e, '::scroll-marker').opacity === '0.5').map(e => e.id);
    for (const e of document.querySelectorAll('.s')) for (const w of ['up', 'down']) if (getComputedStyle(e, `::scroll-button(${w})`).opacity === '0.5') on.push(e.id + w);
    return (document.activeElement.id || '-') + (on.length ? ':' + on : '');
  });
  const press = async keys => { const seen = []; for (const k of keys.split(' ')) { await page.keyboard.press(k === '>' ? 'Tab' : k === '<' ? 'Shift+Tab' : k); await frames(); seen.push(await focus()); } return seen.join(' '); };
  await load(base + tabs + '<style>#s{scroll-marker-group:before links}</style><button id=a>a</button>' + list() + '<button id=b>b</button>');
  check('links are stops one by one', await press('> > > > > > > >'), 'a s:s1 s:s2 s:s3 s:s4 s:sdown s b');
  check('and backwards', await press('< < < <'), 's s:sdown s:s4 s:s3');
  await load(base + tabs + '<style>#s{scroll-marker-group:after tabs}</style><button id=a>a</button>' + list() + '<button id=b>b</button>');
  check('tabs are one stop', await press('> > > > >'), 'a s:s1 s:sdown s b');
  check('arrows go to the next tab and round', [await press('< < < ArrowRight'), await current(), await press('ArrowDown ArrowRight ArrowDown ArrowUp'), await current(), (await place('s'))[1]], ['s s:sdown s:s1 s:s2', 's2', 's:s3 s:s4 s:s1 s:s4', 's4', 300]);
  check('Enter on a button', [await press('> Enter'), (await place('s'))[1]], ['s:sup s:sup', 213]);

  // Scroll buttons.
  await load(`<style>body{margin:0}#s{overflow:auto;scrollbar-width:none;width:200px;height:100px}
    #s::scroll-button(*){position:absolute;left:0;top:150px;width:30px;height:20px;padding:0;border:0;background:lime}
    #s::scroll-button(block-end){content:"";left:100px}#s::scroll-button(up){content:""}
    #s::scroll-button(*):disabled{background:red}</style><div id=s><div style="height:250px"></div></div><p id=p>`);
  const buttons = async () => [await colorAt(5, 155), await colorAt(105, 155)];
  check('up is disabled at the start', await buttons(), ['255,0,0', '0,255,0']);
  await page.mouse.click(110, 160); await frames();
  check('a click scrolls most of a page', [(await place('s'))[1], await buttons()], [87, ['0,255,0', '0,255,0']]);
  await page.mouse.click(110, 160); await frames();
  check('down is disabled at the end', [(await place('s'))[1], await buttons()], [150, ['0,255,0', '255,0,0']]);
  await page.evaluate(() => { s.firstChild.style.height = '50px'; });
  await frames();
  check('and both with nothing to scroll', await buttons(), ['255,0,0', '255,0,0']);
  check('styles of a button', await page.evaluate(() => [getComputedStyle(s, '::scroll-button(down)').left, getComputedStyle(s, '::scroll-button(block-start)').width, getComputedStyle(s, '::scroll-button(sideways)').width]), ['100px', '30px', '']);
  if (!process.env.COMPARE_CHROMIUM) await page.evaluate(() => { s.style.writingMode = 'vertical-rl'; s.firstChild.style.cssText = 'width:500px'; });
  // Chromium keeps the directions that a button had first.
  if (!process.env.COMPARE_CHROMIUM) check('directions follow the writing mode', await page.evaluate(() => ['left', 'right', 'up', 'down'].map(w => getComputedStyle(s, `::scroll-button(${w})`).left)), ['100px', '0px', '0px', '0px']);

  // A marker for each column.
  await load(`<style>body{margin:0}#s{overflow:hidden;columns:1;column-fill:auto;gap:0;width:100px;height:50px;scroll-marker-group:after}
    #s::scroll-marker-group{display:flex;height:20px}#s::column::scroll-marker{content:"";width:20px;height:20px;background:red}
    #s::column::scroll-marker:target-current{background:lime}</style><div id=s><div id=d style="height:150px"></div></div>`);
  const row = async () => { const out = []; for (const x of [5, 25, 45, 65, 85]) out.push({'255,0,0': 'r', '0,255,0': 'g', '255,255,255': '-'}[await colorAt(x, 55)]); return out.join(''); };
  check('three columns', await row(), 'grr--');
  await page.mouse.click(45, 55); await frames();
  check('a click on the third', [await page.evaluate(() => s.scrollLeft), await row()], [200, 'rrg--']);
  await page.evaluate(() => { d.style.height = '200px'; }); await frames();
  check('one column more', await row(), 'rrgr-');
  await page.evaluate(() => { d.style.height = '60px'; }); await frames();
  // Chromium has no current one then.
  if (!process.env.COMPARE_CHROMIUM) check('and fewer', await row(), 'rg---');

  // Links in a scroll-target-group.
  const links = () => page.evaluate(() => [...document.querySelectorAll('nav a')].filter(a => getComputedStyle(a).color === 'rgb(0, 128, 0)').map(a => a.textContent).join());
  await load(`<style>body{margin:0}nav{position:fixed;scroll-target-group:auto}a{color:red}a:target-current{color:green}section{height:500px}</style>
    <nav><a href="#x">x</a><a href="#y">y</a><a href="#nowhere">n</a><a href="#z">z</a></nav><section id=x></section><section id=y></section><section id=z></section>`);
  const seen = [await links()];
  for (const y of [240, 260, 520, 900]) { await page.evaluate(y => scrollTo(0, y), y); await frames(); seen.push(await links()); }
  check('links follow the page', seen, ['x', 'x', 'y', 'y', 'z']);
  await page.evaluate(() => document.querySelector('nav').style.scrollTargetGroup = 'none'); await frames();
  // Chromium keeps the last one until the next scroll.
  if (!process.env.COMPARE_CHROMIUM) check('no group, no current link', await links(), '');

  // A group that scrolls shows its current marker.
  await load(base + '<style>#s{scroll-marker-group:before}#s::scroll-marker-group{width:40px;overflow:auto;scrollbar-width:none}.i::scroll-marker{flex:none}</style>' + list());
  await page.evaluate(() => { s.scrollTop = 300; }); await frames(); await frames();
  check('the current marker is in view', [await colorAt(5, 5), await colorAt(25, 5)], ['255,0,0', '0,255,0']);

  // An inert group takes no clicks, though its markers say auto.
  await load(base + '<style>#s{scroll-marker-group:before}#s::scroll-marker-group{interactivity:inert}.i::scroll-marker{interactivity:auto}</style>' + list());
  await page.mouse.click(30, 5); await frames();
  const still = await page.evaluate(() => s.scrollTop);
  await load(base + '<style>#s{scroll-marker-group:before}</style>' + list());
  await page.mouse.click(30, 5); await frames();
  check('an inert group', [still, await page.evaluate(() => s.scrollTop) > 0], [0, true]);

  // A body whose overflow is that of the page doesn't make a group.
  await load('<style>html,body{scroll-marker-group:before;margin:0}body{overflow:hidden}html::scroll-marker-group{height:30px;background:lime}body::scroll-marker-group{height:50px;background:red}</style><p style="margin:0" id=p>');
  const bodyTop = () => page.evaluate(() => p.getBoundingClientRect().top);
  const tops = [await bodyTop()];
  await page.evaluate(() => { document.documentElement.style.overflow = 'hidden'; }); await frames(); tops.push(await bodyTop());
  await page.evaluate(() => { document.documentElement.style.overflow = ''; }); await frames(); tops.push(await bodyTop());
  // Chromium leaves room for the group of the body too.
  if (!process.env.COMPARE_CHROMIUM) check('the overflow of the body', tops, [30, 80, 30]);

  check('no script errors', errors, []);
} finally {
  await browser?.close().catch(() => {});
  host?.kill();
}
console.log(`${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
