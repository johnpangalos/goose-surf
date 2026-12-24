// Containment, `content-visibility`, `hidden=until-found`, and what a page is
// told about them. KS_HOST names a native host; COMPARE_CHROMIUM a browser to
// compare with; without either the Node host runs.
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
  const page = await browser.newPage({viewport: {width: 400, height: 300}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const load = async html => {
    await page.setContent('<!doctype html><style>body{margin:0;font:16px/20px Arial}p{margin:16px 0}</style>' + html);
    await page.evaluate(() => {
      window.watcher?.disconnect();
      window.log = [];
      window.frames3 = async () => { for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(r)); };
      window.said = async () => { await frames3(); return log.splice(0).join(' '); };
    });
  };

  // Sizes. Contained contents do not count, and the last size can stand in.
  await load('<div id=a style="contain:size;width:50px"><p>text</p></div><div id=b style="contain:size;contain-intrinsic-size:70px 30px;float:left">text</div><div id=c style="contain:inline-size;float:left">text</div>');
  check('size containment', await page.evaluate(() => [a, b, c].map(e => e.offsetWidth + 'x' + e.offsetHeight)), ['50x0', '70x30', '0x20']);
  await load('<div id=a style="contain-intrinsic-size:auto 10px;height:auto"><div style="height:80px"></div></div>');
  check('the remembered size', await page.evaluate(async () => { await frames3(); a.style.contentVisibility = 'hidden'; await frames3(); return a.offsetHeight; }), 80);

  // Skipped contents have no text and cannot be hit or focused, but can be measured.
  await load('<div id=a style="content-visibility:hidden;width:90px"><button id=b style="width:40px;height:20px">x</button></div>');
  check('skipped contents', await page.evaluate(() => { b.focus(); return [a.offsetHeight, b.offsetWidth, a.innerText, document.activeElement === b, b.checkVisibility(), b.checkVisibility({contentVisibilityAuto: true})]; }), [0, 40, '', false, false, false]);

  // Sections that come into view as the page scrolls.
  await load('<div id=a class=s></div><style>.s{content-visibility:auto;contain-intrinsic-height:100px}.s div{height:100px;background:#0a0}</style>' + '<section class=s><div></div></section>'.repeat(60));
  await page.evaluate(async () => { document.querySelectorAll('section').forEach((e, i) => e.addEventListener('contentvisibilityautostatechange', x => log.push(i + (x.skipped ? '-' : '+')))); await frames3(); log.length = 0; scrollTo(0, 5700); });
  const told = await page.evaluate(() => said());
  check('sections in view', ['57+', '58+', '59+', '0-', '1-'].map(x => told.split(' ').includes(x)), [true, true, true, true, true]);
  const bottom = await page.screenshot();
  await load('<style>body{background:#0a0}</style>');
  check('a screenshot after scrolling', bottom.equals(await page.screenshot()), true);

  // A frame hears of its own contents, also when the page around it skips some
  // and has the same style sheet.
  await load('<style>.s{content-visibility:auto}</style><div style="height:3000px"></div><div class=s>x</div><iframe id=f style="position:fixed;top:0;height:100px" srcdoc="<style>.s{content-visibility:auto}</style><div style=height:3000px></div><div class=s>x</div><script>document.querySelector(\'.s\').addEventListener(\'contentvisibilityautostatechange\',e=>parent.log.push(e.skipped+\' \'+(e instanceof ContentVisibilityAutoStateChangeEvent)))</script>"></iframe>');
  check('in a frame', await page.evaluate(async () => {
    const heard = [];
    for (let i = 0; i < 5; i++) await said();
    for (const y of [9999, 0]) {
      f.contentWindow.scrollTo(0, y);
      for (let i = 0; i < 50 && !log.length; i++) await frames3();
      heard.push(await said());
    }
    return heard;
  }), ['false true', 'true true']);

  // Observers. Scrolling alone is enough, and skipped targets are not in view.
  await load('<div id=a>a</div><div id=b><div id=c>b</div></div><div style="height:3000px"></div><div id=d>c</div>');
  await page.evaluate(() => { const o = window.watcher = new IntersectionObserver(l => { for (const e of l) log.push(e.target.id + (e.isIntersecting ? '+' : '-')); }); for (const e of [a, b, c, d]) o.observe(e); });
  check('in view at first', await page.evaluate(() => said()), 'a+ b+ c+ d-');
  await page.evaluate(() => scrollTo(0, 9999));
  check('after scrolling', await page.evaluate(() => said()), 'a- b- c- d+');
  await page.evaluate(() => scrollTo(0, 0));
  check('and back', await page.evaluate(() => said()), 'a+ b+ c+ d-');
  await page.evaluate(() => { b.style.contentVisibility = 'hidden'; });
  check('skipped', await page.evaluate(() => said()), 'c-');

  // Animations of skipped contents stand still for the page until they are shown.
  await load('<style>@keyframes k{to{opacity:0}}#b{animation:k 10s 2}</style><div id=a><div id=b>x</div></div>');
  check('animation events', await page.evaluate(async () => {
    b.addEventListener('animationiteration', () => log.push('again'));
    const move = b.getAnimations()[0];
    await move.ready; await frames3();
    a.style.contentVisibility = 'hidden';
    move.currentTime = 15000;
    const hidden = await said();
    a.style.contentVisibility = 'visible';
    return [hidden, await said()];
  }), ['', 'again']);

  // Contents that a link's fragment finds.
  await load('<div id=a hidden=until-found><p id=b>found</p></div><details id=c><summary>s</summary><p id=d>too</p></details>');
  check('until-found', await page.evaluate(async () => {
    const before = [a.hidden, getComputedStyle(a).contentVisibility, a.offsetHeight];
    a.addEventListener('beforematch', () => log.push('match ' + a.hasAttribute('hidden')));
    location.hash = 'b'; await frames3();
    location.hash = 'd'; await frames3();
    return [before, log.join(), a.hidden, a.offsetHeight, c.open];
  }), [['until-found', 'hidden', 0], 'match true', false, 20, true]);

  // Margins meet through empty boxes.
  const tops = [];
  for (const [html, want] of [
    ['<div></div><p id=a>x</p>', 16],
    ['t<div><div style="margin:30px 0 40px"></div><p id=a>x</p></div>', 60],
    ['t<div><div style="margin:30px 0 40px"><div style="margin:50px 0 -20px"></div></div><p id=a style="margin:-10px 0">x</p></div>', 50],
    ['t<div><div style="min-height:1px"></div><p id=a>x</p></div>', 37],
    ['t<div style="padding-top:1px"><div style="margin:20px"></div><p id=a style="margin:35px">x</p></div>', 56],
  ]) { await load(html); tops.push([await page.evaluate(() => a.getBoundingClientRect().y), want]); }
  check('margins', tops.map(x => x[0]), tops.map(x => x[1]));

  // A box as wide as its contents grows with them.
  await load('<div id=a style="width:fit-content"><div><span id=b style="display:inline-block;width:20px">x</span></div></div>');
  check('fit-content', await page.evaluate(() => { const l = [a.offsetWidth]; b.style.width = '90px'; l.push(a.offsetWidth); b.style.width = '10px'; l.push(a.offsetWidth); return l; }), [20, 90, 10]);

  // Deep and wide pages end in time.
  await load('<div id=a></div>');
  check('nested sections', await page.evaluate(async () => {
    a.innerHTML = '<div style="content-visibility:auto">'.repeat(200) + 'x'; await frames3();
    const deep = a.offsetHeight;
    a.innerHTML = '<div>'.repeat(300) + '</div>'.repeat(300) + '<p id=b>x</p>';
    const top = b.getBoundingClientRect().y;
    a.innerHTML = '<div style="content-visibility:auto;contain-intrinsic-height:auto 20px">x</div>'.repeat(3000); await frames3();
    return [deep, top, a.offsetHeight];
  }), [20, 16, 60000]);

  check('no errors', errors, []);
  console.log(`containment: ${passed} passed, ${failed} failed`);
} finally {
  await browser?.close().catch(() => {});
  host?.kill();
}
process.exitCode = failed ? 1 : 0;
