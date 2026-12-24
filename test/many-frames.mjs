// A page with hundreds of frames. The engine lays one document out at a time
// and only asks frames for news that can have any, so these check that the
// others still notice what happens to them, and that it stays quick.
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
  const inner = '<!doctype html><style>body{margin:0;height:900px}@media(max-width:150px){p{color:red}}@media(prefers-color-scheme:dark){p{height:7px}}</style><p>x';
  const load = n => page.setContent(`<!doctype html><style>iframe{width:200px;height:100px;border:0}.s iframe{width:120px}</style>${`<iframe srcdoc="${inner}"></iframe>`.repeat(n)}`);

  const start = Date.now();
  await load(200);
  await page.screenshot();
  await page.screenshot();
  // It took 15 seconds when every frame had every other one laid out again.
  check('200 frames are quick', Date.now() - start < 8000, true);
  const all = f => page.evaluate(f => { const seen = new Set(); for (const w of [...document.querySelectorAll('iframe')].map(x => x.contentWindow)) seen.add(String((0, eval)(f)(w))); return [...seen]; }, String(f));
  check('their sizes', await all(w => [w.innerWidth, w.innerHeight]), ['200,100']);
  check('their styles', await all(w => w.getComputedStyle(w.document.querySelector('p')).color), ['rgb(0, 0, 0)']);
  await page.evaluate(() => { document.body.className = 's'; });
  check('sizes in the same task as a change', await all(w => [w.innerWidth, w.getComputedStyle(w.document.querySelector('p')).color]), ['120,rgb(255, 0, 0)']);

  await load(12);
  const heard = what => page.evaluate(what => new Promise(done => {
    const w = frames[7], doc = w.document, timer = setTimeout(() => done('nothing'), 4000);
    const got = x => { clearTimeout(timer); done(x); };
    // The frame has been idle. Only the page above it runs.
    setTimeout(() => (0, eval)(what)(w, doc, got), 200);
  }), String(what));
  check('an animation another page starts', await heard((w, doc, got) => { doc.querySelector('p').animate([{opacity: 0}, {opacity: 1}], 50).onfinish = () => got('finish'); }), 'finish');
  // The last thing that happens is that the engine sees the animation is over.
  check('an animation that ends just before its timer', await heard(async (w, doc, got) => {
    for (let i = 0; i < 20; i++) {
      const start = performance.now(), a = doc.querySelector('p').animate([{opacity: 0}, {opacity: 1}], 20.1);
      setTimeout(() => { while (performance.now() < start + 20.6); }, 20);
      if (await Promise.race([new Promise(done => { a.onfinish = done; }), new Promise(done => setTimeout(done, 150, 'late'))]) === 'late') return got('late');
    }
    got('finish');
  }), 'finish');
  check('a transition another page starts', await heard((w, doc, got) => {
    const p = doc.querySelector('p');
    p.style.transition = 'opacity 50ms'; p.style.opacity = 1; w.getComputedStyle(p).opacity;
    p.ontransitionend = () => got('end'); p.style.opacity = 0;
  }), 'end');
  check('a scroll from another page', await heard((w, doc, got) => { w.onscroll = () => got(w.scrollY); w.scrollTo(0, 300); }), 300);
  check('a resize from another page', await heard((w, doc, got) => { w.onresize = () => got(w.innerWidth); document.querySelectorAll('iframe')[7].style.width = '90px'; }), 90);
  check('a size observer of another page', await heard((w, doc, got) => { let n = 0; new ResizeObserver(() => { if (++n === 1) doc.querySelector('p').style.height = '40px'; else got(n); }).observe(doc.querySelector('p')); }), 2);
  check('a frame of its own', await heard((w, doc, got) => w.requestAnimationFrame(() => got('frame'))), 'frame');

  await page.evaluate(() => { window.changes = 0; for (let i = 0; i < 12; i++) frames[i].matchMedia('(prefers-color-scheme: dark)').onchange = () => changes++; });
  await page.emulateMedia({colorScheme: 'dark'});
  await page.waitForFunction(() => changes === 12).catch(() => {});
  check('a color scheme reaches all frames', await page.evaluate(() => [changes, ...new Set(Array.from(frames).map(w => w.getComputedStyle(w.document.querySelector('p')).height))]), [12, '7px', '40px']);
  await page.evaluate(() => { const f = document.createElement('iframe'); f.srcdoc = document.querySelector('iframe').srcdoc; return new Promise(done => { f.onload = done; document.body.append(f); }); });
  check('and one that comes later', await page.evaluate(() => { const w = frames[12]; return w.getComputedStyle(w.document.querySelector('p')).height; }), '7px');

  // The first frame of a tab after its text was collected.
  const other = await browser.newPage();
  other.setDefaultTimeout(20000);
  await other.setContent('<p>x');
  await other.evaluate(() => { window.kept = []; for (let i = 0; i < 100000; i++) { const s = `text ${i} ${i * 7}`; if (i % 10 === 0) kept.push([s, {s}]); } });
  for (let i = 0; i < 4; i++) await other.evaluate(() => 1);
  check('a first frame after a collection', await other.evaluate(() => new Promise(done => {
    const f = document.createElement('iframe');
    f.srcdoc = '<p>in';
    f.onload = () => done([f.contentDocument.body.textContent, kept.length, kept[9999][1].s]);
    document.body.append(f);
  })).catch(e => String(e).split('\n')[0]), ['in', 10000, 'text 99990 699930']);

  console.log(`${passed} passed, ${failed} failed`);
} finally {
  await browser?.close();
  host?.kill();
}
process.exitCode = failed ? 1 : 0;
