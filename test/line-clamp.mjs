import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const deps = resolve(process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps'));
const { chromium } = createRequire(deps + '/')('playwright-core');
assert(process.env.CHROMIUM, 'Set CHROMIUM to the pinned headless shell');
// Some pages use scrollHeight > clientHeight to decide whether to offer
// expansion. Measure a single live element after each change in both engines.
async function measure(browser) {
  const page = await browser.newPage({ viewport: {width: 480, height: 180} });
  try {
    await page.setContent(`<!doctype html><style>
      div { font:16px/20px monospace; white-space:pre; display:-webkit-box;
            -webkit-box-orient:vertical; overflow:hidden; -webkit-line-clamp:2 }
    </style><div>A\nB\nC\nD\nE</div><aside>After</aside>`);
    return await page.evaluate(() => {
      const box = document.querySelector('div'), after = document.querySelector('aside');
      const results = [];
      const lineTop = offset => {
        const r = document.createRange();
        r.setStart(box.firstChild, offset);
        r.setEnd(box.firstChild, offset + 1);
        return r.getBoundingClientRect().top;
      };
      const record = () => {
        const c = getComputedStyle(box);
        results.push([c.webkitLineClamp, c.display, box.clientHeight, box.scrollHeight, after.offsetTop, lineTop(8) - lineTop(0)]);
      };
      record();
      for (const [name, value] of [
        ['-webkit-line-clamp','3'], ['-webkit-box-orient','horizontal'], ['-webkit-box-orient','vertical'],
        ['display','block'], ['display','-webkit-box'], ['-webkit-line-clamp','none'],
        ['-webkit-line-clamp','1'], ['-webkit-line-clamp','2'], ['-webkit-line-clamp','var(--n)'], ['--n','4'],
      ]) {
        box.style.setProperty(name, value);
        record();
      }
      return results;
    });
  } finally { await page.close(); }
}

async function checkMarker(browser) {
  const page = await browser.newPage({ viewport: {width: 200, height: 80} });
  try {
    await page.setContent(`<!doctype html><style>
      div { font:28px/36px monospace; width:4.1ch; white-space:pre; line-clamp:1 }
    </style><div>ABm\u0301<span>DE</span>\nNext</div>`);
    const clamped = await page.screenshot();
    await page.evaluate(() => {
      const box = document.querySelector('div');
      box.style.lineClamp = 'none';
      box.textContent = 'ABm\u0301…';
    });
    const expected = await page.screenshot();
    assert(clamped.equals(expected), 'The last visible character should retain its accent');
    await page.evaluate(() => { document.querySelector('div').textContent = 'ABm…'; });
    assert(!expected.equals(await page.screenshot()), 'The selected font must render the accent');
  } finally { await page.close(); }
}

// Canonically equivalent strings should occupy the same space and paint
// the same ink. Ranges must still count the author's original code units.
async function checkAccents(browser) {
  const page = await browser.newPage({viewport:{width:320,height:90}});
  try {
    await page.setContent(`<!doctype html><style>
      body {margin:0}
      div {font:28px/40px monospace; white-space:nowrap; padding:0 8px}
    </style><div></div><div dir="rtl"></div>`);
    const render = async value => {
      const extents = await page.evaluate(value => {
        return [...document.querySelectorAll('div')].map(box => {
          box.textContent = value;
          const range = document.createRange();
          range.selectNodeContents(box.firstChild);
          return [range.endOffset, range.getBoundingClientRect().width];
        });
      }, value);
      return {extents, pixels:await page.screenshot()};
    };
    for (const letter of ['é','ä','ñ','Å','ỳ','ü','ê','ç']) {
      const plain = await render(letter.repeat(4));
      const split = await render(letter.normalize('NFD').repeat(4));
      for (const i of [0,1]) {
        assert.equal(plain.extents[i][0], 4);
        assert.equal(split.extents[i][0], 8);
        assert.equal(plain.extents[i][1], split.extents[i][1], letter);
      }
      assert(plain.pixels.equals(split.pixels), 'Accent placement for ' + letter);
      const unaccented = await render(letter.normalize('NFD')[0].repeat(4));
      assert(!split.pixels.equals(unaccented.pixels), 'Missing accent for ' + letter);
    }
    // At 4.5ch there is room for three characters and the ellipsis.
    // Check both inline directions against a manually shortened line.
    await page.addStyleTag({content:'div {width:4.5ch; padding:0; overflow:hidden; text-overflow:ellipsis}'});
    const clipped = await render('e\u0301'.repeat(7));
    const shortened = await render('ééé…');
    assert(clipped.pixels.equals(shortened.pixels), 'Ellipsis must follow three complete characters');
  } finally { await page.close(); }
}

async function checkEditors(browser) {
  const page = await browser.newPage({viewport:{width:180,height:75}});
  try {
    const results = [];
    for (const tag of ['textarea','input']) {
      await page.setContent(`<!doctype html><style>
        input,textarea {appearance:none;border:0;padding:0;resize:none;outline:none;
          font:16px/20px monospace;width:10.5ch;height:40px;overflow:hidden}
        </style><${tag}></${tag}>`);
      for (const mode of tag === 'textarea' ? ['nowrap','pre','pre-wrap','off'] : ['nowrap']) {
        const metrics = await page.evaluate(mode => {
          const field = document.body.firstElementChild;
          field.style.whiteSpace = mode === 'off' ? '' : mode;
          if (mode === 'off') field.wrap = 'off';
          field.value = 'a'.repeat(49);
          return [getComputedStyle(field).whiteSpace, field.clientWidth, field.scrollWidth, field.scrollHeight];
        }, mode);
        results.push([tag,mode,...metrics]);
        const paint = async (overflow,value) => {
          await page.evaluate(([overflow,value]) => {
            const field = document.body.firstElementChild;
            field.style.textOverflow = overflow;
            field.value = value;
          }, [overflow,value]);
          return page.screenshot();
        };
        const full = 'a'.repeat(49);
        const clipped = await paint('clip',full);
        for (const [style,marker] of [['ellipsis','…'],['"[...]"','[...]']]) {
          const marked = await paint(style,full);
          const wrapped = mode === 'pre-wrap';
          assert.equal(marked.equals(clipped),wrapped,`${tag} ${mode} ${style} visibility`);
          if (!wrapped) {
            const expected = await paint('clip','a'.repeat(10-marker.length)+marker);
            assert(marked.equals(expected),`${tag} ${mode} ${style} placement`);
          }
        }
      }
    }
    return results;
  } finally { await page.close(); }
}

const host = spawn(process.env.KS_HOST || 'out/ks-serve', ['--port','0'], {stdio:['ignore','pipe','inherit']});
let goose, chrome;
try {
  const lines = createInterface({input:host.stdout});
  const first = await lines[Symbol.asyncIterator]().next();
  const endpoint = first.value?.match(/ws:\/\/\S+/)?.[0];
  assert(endpoint, 'No browser endpoint from host');
  goose = await chromium.connectOverCDP(endpoint);
  chrome = await chromium.launch({executablePath:process.env.CHROMIUM});
  assert.match(chrome.version(), /^159\.0\.8154\.6$/);
  const expected = await measure(chrome), actual = await measure(goose);
  assert.equal(expected.length, 11);
  assert(expected[0][3] > expected[0][2], 'The reference must contain hidden lines');
  assert.equal(expected[0][5], 80, 'The hidden fifth line must keep its position');
  assert.deepEqual(actual, expected);
  console.log('All 11 legacy clamp states match Chromium in style, visible height, scroll height, sibling position and text ranges');
  await checkAccents(chrome);
  await checkAccents(goose);
  console.log('Both browsers preserve DOM offsets and match composed and decomposed ink for eight accents in both directions');
  assert.deepEqual(await checkEditors(goose), await checkEditors(chrome));
  console.log('Five editor layouts match Chromium in wrapping and scroll sizes, with both markers checked against visible text');
  await checkMarker(goose);
  console.log('The block ellipsis preserves a combining accent');
} finally {
  await Promise.allSettled([chrome?.close(), goose?.close()]);
  host.kill();
}
