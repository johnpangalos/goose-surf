import assert from 'node:assert/strict';
import { colors } from '../tools/reference-png.mjs';

const width = 180, height = 132;

// Read the emphasis and the base independently. A reftest can pass with
// missing glyphs on both sides, particularly for the sesame shapes.
function ink(rgb, channel) {
  const points = [];
  for (let i = 0; i < rgb.length; i += 3) {
    if (rgb[i + channel] > rgb[i + 1] + 8 && rgb[i + channel] > rgb[i + 2 - channel] + 8)
      points.push(i / 3);
  }
  return points;
}

// Use the same 50% mask as the direct Ahem/Chromium comparison.
function solid(image, name) {
  return image[name].filter(i=>image.rgb[i*3+1] < 128);
}

function square(x, y, size = 10) {
  return Array.from({length: size * size}, (_, i) =>
    (y + Math.floor(i / size)) * width + x + i % size);
}

export async function emphasisMarks({page, reference}, base) {
  await page.setViewportSize({width, height});
  await page.goto(base + '/two');
  await page.setContent(`<!doctype html><style>
    @font-face{font-family:Blocks;src:url(/fonts/Ahem.ttf)}
    @font-face{font-family:Readings;src:url(/fonts/mplus-1p-regular.woff)}
    body{background:white;margin:0}
    main,textarea{font:20px/4 Blocks;color:blue;text-emphasis:"X" red}
    rt{color:blue}
    textarea{display:block;border:0;padding:0;margin:0;resize:none;width:120px;height:100px;line-height:1}
  </style>`);
  const loads = await page.evaluate(async () => {
    const faces = await Promise.all([document.fonts.load('20px Blocks','X'),
      document.fonts.load('36px Readings','﹅﹆')]);
    await document.fonts.ready;
    return faces.map(group => group.map(f=>f.status));
  });
  assert.deepEqual(loads, [['loaded'],['loaded']]);
  async function capture(css, text = 'X.X', tag = 'main') {
    const scroll = await page.evaluate(([css,text,tag])=>{
      document.body.innerHTML = '<' + tag + '>' + text + '</' + tag + '>';
      const el = document.body.firstElementChild;
      el.style.cssText = css;
      return el.scrollHeight;
    }, [css,text,tag]);
    const rgb = colors(await page.screenshot(), width, height);
    return {red:ink(rgb,0), blue:ink(rgb,2), rgb, scroll};
  }

  for (const [shape,full,open] of [
    ['dot','•','◦'], ['circle','●','○'], ['double-circle','◉','◎'],
    ['triangle','▲','△'], ['sesame','﹅','﹆'],
  ]) {
    const css = 'font:36px/3 ' + (shape === 'sesame' ? 'Readings' : 'monospace') + ';text-emphasis-style:';
    let filled;
    for (const [fill,glyph] of [['filled',full],['open',open]]) {
      const label = fill + ' ' + shape;
      const mark = await capture(css + label);
      const literal = await capture(css + '"' + glyph + '"');
      assert(mark.red.length && mark.blue.length && mark.red.at(-1) < mark.blue[0], label);
      assert(mark.rgb.equals(literal.rgb), label + ' must paint the literal glyph');
      if (label === 'filled dot') assert(mark.rgb.equals((await capture(css + 'dot')).rgb));
      if (filled) assert(!mark.rgb.equals(filled), shape + ' must distinguish open from filled');
      filled = mark.rgb;
    }
  }
  // A host without a CJK font must still paint both shapes. Chromium
  // sometimes paints identical missing-glyph boxes here.
  if (!reference) {
    const css = 'font:40px/3 serif;text-emphasis-style:';
    const full = await capture(css + 'filled sesame');
    const open = await capture(css + 'open sesame');
    assert(full.red.length && open.red.length && !full.rgb.equals(open.rgb));
    for (const mode of ['vertical-rl','vertical-lr']) {
      const vertical = 'writing-mode:' + mode + ';text-orientation:upright;' + css;
      const filled = await capture(vertical + 'filled', 'XX');
      const literal = await capture(vertical + '"﹅"', 'XX');
      assert(filled.red.length && filled.blue.length && filled.rgb.equals(literal.rgb));
      assert(Math.min(...filled.red.map(i=>i%width)) > Math.max(...filled.blue.map(i=>i%width)));
    }
  }

  const row = await capture('text-emphasis-style:"XY"', 'X<span style="color:green">#%&@</span>!.X');
  assert.deepEqual(solid(row, 'red'), [0,1,2,3,4,7].flatMap(i=>square(5 + i*20,20)).sort((a,b)=>a-b));

  // CSS Text Decoration §3.1 skips bare spaces, but draws one mark on
  // a space carrying combining characters. Keep the same two neighbors.
  const outside = [...square(5,20), ...square(45,20)].sort((a,b)=>a-b);
  const all = [...outside, ...square(25,20)].sort((a,b)=>a-b);
  const samples = [
    [' ',outside], ['\u00a0',outside], ['\u3000',outside], [' \u200d',outside], ['.\u0301',outside],
    [' \u0301',all], [' \u0301\u0302',all], ['\u00a0\u0301',all], ['\u3000\u0301',all], ['#\u0301',all],
    ['  \u0301',all,'normal'], [' \u0301',all,'normal'],
  ];
  const measured = [];
  for (const [middle,, whitespace = 'pre'] of samples) {
    const image = await capture('white-space:' + whitespace, 'X' + middle + 'X');
    measured.push(solid(image,'red'));
  }
  // Chromium 159 skips the combined spaces and can shift the following letter.
  console.log('emphasis pixels for spaces and controls',measured.map(m=>m.length).join(','));
  for (const [i,[middle,expected]] of samples.entries()) {
    if (!reference || middle.length === 1) assert.deepEqual(measured[i],expected,JSON.stringify(middle));
    else if (middle === '#\u0301' || middle === '.\u0301') assert.equal(measured[i].length,expected.length);
  }

  const current = await capture('text-emphasis-color:currentColor', 'X<span style="color:red">X</span>');
  assert.deepEqual(solid(current, 'red'), [...square(25,20), ...square(20,30,20)]);
  assert.deepEqual(solid(current, 'blue'), [...square(5,20), ...square(0,30,20)]);

  // With the annotation on the marked side, move only the middle
  // mark out by another half em. Both rows must contain visible ink.
  for (const mode of ['horizontal-tb','vertical-rl','vertical-lr']) for (const under of [false,true]) {
    const vertical = mode !== 'horizontal-tb';
    const side = under ? 'under' : 'over';
    const css = 'color:transparent;width:80px;height:80px;text-orientation:upright;writing-mode:' + mode +
      ';ruby-position:' + side + ';text-emphasis-position:' + side + (under ? ' left' : ' right');
    const stack = await capture(css, 'X<ruby>X<rt>YY</rt></ruby>X');
    const cell = (i,j) => vertical ? square(j,i) : square(i,j);
    const before = vertical === under;
    const edge = before ? 20 : 50;
    const outside = before ? 10 : 60;
    const marks = [...cell(5,edge), ...cell(45,edge)];
    // Chromium 159 omits the middle Ahem mark on the right, even with
    // transparent rt ink. Both Goose hosts must put it outside the ruby.
    if (reference && vertical && !under) {
      console.log('Chromium 159 Ahem right-side ruby has two visible marks', mode);
    } else {
      marks.push(...cell(25,outside));
    }
    assert.deepEqual(solid(stack, 'red'), marks.sort((a,b)=>a-b), css);
    assert.deepEqual(solid(stack, 'blue'), [...cell(20,edge), ...cell(30,edge)].sort((a,b)=>a-b), css);
  }

  // With no spare leading, each marked row needs an extra half em.
  for (const under of [false,true]) {
    const css = 'text-emphasis-position:' + (under ? 'under left' : 'over right');
    const field = await capture(css, 'X\nX\nX', 'textarea');
    assert.deepEqual(solid(field, 'red'), [0,30,60].flatMap(y=>square(5,y+(under ? 20 : 0))));
    assert.deepEqual(solid(field, 'blue'), [0,30,60].flatMap(y=>square(0,y+(under ? 0 : 10),20)));
    // The second base is on row two even below the unmarked second line.
    await page.mouse.click(4, under ? 44 : 52);
    assert.equal(await page.evaluate(()=>document.querySelector('textarea').selectionStart), 2);
    for (const [line,extent] of [[1,60],[1.5,under ? 70 : 65],[2,80]]) {
      const clipped = await capture(css + ';height:30px;line-height:' + line, 'X\nX', 'textarea');
      assert.equal(clipped.scroll, extent, css + ' line-height ' + line);
    }
  }
}
