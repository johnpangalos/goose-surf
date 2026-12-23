import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { capturePairs, pixelDiff } from './tools/compare-layout.mjs';

// Fonts a page brings along: which one is chosen, how it is adjusted, and
// which of its glyphs and colours show.
const root = process.env.WPT_SRC;
assert(root, 'Set WPT_SRC to the pinned Web Platform Tests');
const read = path => readFileSync(`${root}/css/css-fonts/${path}`);
const link = font => `url(data:font/ttf;base64,${font.toString('base64')})`;
const file = path => link(read(path));
const weights = n => file(`variations/resources/csstest-weights-${n}-kerned.ttf`);
const roboto = file('support/fonts/RobotoExtremo-VF.subset.ttf');
const inter = file('support/fonts/Inter-VF.subset.ttf');
const exo = [file('support/fonts/Exo2-SemiBoldCondensed.otf'), file('support/fonts/Exo2-SemiBold.otf'), file('support/fonts/Exo2-SemiBoldExpanded.otf')];
const ahem = [file('resources/ahem-ex-250.otf'), file('resources/ahem-ex-500.otf')];
const fancy = file('support/fonts/FontWithFancyFeatures.otf');
const colors = file('resources/COLR-palettes-test-font.ttf');
const slanted = [file('variations/resources/FontStyleTest-slnt-VF.woff2'), file('variations/resources/FontStyleTest-ital-VF.woff2')];

const cases = [];
const face = (family, src, more = '') => `@font-face { font-family: ${family}; src: ${src}; ${more} }`;
const page = (name, style, body) => cases.push([name, `<!doctype html><style>
  body { margin: 20px; font-size: 40px }
  p { margin: 0 0 10px }
  span { background: #ddd }
  ${style}</style>${body}`]);
const line = (style, text = 'Aa12') => `<p><span style="${style}">${text}</span></p>`;

for (const wanted of ['50%', 'condensed', '95%', 'normal', '110%', 'expanded', '200%'])
  page(`width ${wanted}`, face('w', exo[0], 'font-stretch: 75%') + face('w', exo[1]) + face('w', exo[2], 'font-width: 125%'),
    line(`font-family: w; font-stretch: ${wanted}`, 'Exo'));
page('width before weight', face('w', exo[0], 'font-stretch: 75%; font-weight: 400') + face('w', exo[2], 'font-stretch: 125%; font-weight: 700'),
  line('font-family: w; font-stretch: 75%; font-weight: 700', 'Exo') + line('font: 400 expanded 40px w', 'Exo'));
page('weights', [1, 4, 7, 9].map(n => face('w', weights(`1479-w${n}`), `font-weight: ${n}00`)).join(''),
  [100, 300, 400, 450, 500, 600, 700, 800].map(n => `<span style="font-family: w; font-weight: ${n}">A</span> `).join(''));

const vary = 'font-weight: 100 900; font-stretch: 50% 200%';
for (const axes of ['normal', '"wght" 700', '"wght" 250, "wdth" 75', '"XXXX" 3'])
  page(`axes ${axes}`, face('v', roboto, vary) + face('v2', inter, vary), line(`font-family: v; font-variation-settings: ${axes.replaceAll('"', "'")}`, 'RABab') +
    line(`font-family: v2; font-weight: 800; font-variation-settings: ${axes.replaceAll('"', "'")}`, 'RABab'));
page('axes of the rule', face('v', roboto, `${vary}; font-variation-settings: "wght" 800`), line('font-family: v; font-weight: 200', 'RAB'));
// The table that moves the points can claim more axes than the font has.
for (const axes of [0, 64, 65535]) {
  const font = read('support/fonts/RobotoExtremo-VF.subset.ttf');
  const tables = Array.from({ length: font.readUInt16BE(4) }, (_, i) => 12 + i * 16);
  const gvar = tables.find(at => font.toString('latin1', at, at + 4) === 'gvar');
  font.writeUInt16BE(axes, font.readUInt32BE(gvar + 8) + 4);
  page(`gvar with ${axes} axes`, face('v', link(font), vary), line('font-family: v; font-weight: 800', 'RABab'));
}
// Chromium's hinter makes the letters of other angles a pixel wider or narrower.
for (const style of ['italic', 'oblique', 'oblique 15deg', 'oblique 20deg'])
  page(`style ${style}`, face('s', slanted[0], 'font-style: oblique 0deg 20deg') + face('i', slanted[1]),
    line(`font-family: s; font-style: ${style}`, 'Nn') + line(`font-family: i; font-style: ${style}`, 'Nn'));

for (const [name, more] of Object.entries({
  'size-adjust': 'size-adjust: 150%', ascent: 'ascent-override: 50%', descent: 'descent-override: 90%', gap: 'line-gap-override: 100%',
  all: 'size-adjust: 80%; ascent-override: 120%; descent-override: 10%; line-gap-override: 20%',
})) page(name, face('a', ahem[0], more), `${line('font-family: a', 'XpX')}${line('font-family: a, serif', 'Xg')}`);
for (const adjust of ['none', '0.25', '1', 'from-font', 'cap-height 0.4', 'ch-width 0.5'])
  page(`font-size-adjust ${adjust}`, face('a', ahem[0]) + face('b', ahem[1]),
    line(`font-family: a; font-size-adjust: ${adjust}`, 'Xp') + line(`font-family: b; font-size-adjust: ${adjust}`, 'Xp'));

// Its glyphs are ticks and crosses that say which of the features are on.
const all = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const fwf = face('fwf', fancy);
for (const style of ['', 'font-variant-ligatures: none', 'font-variant-ligatures: no-contextual', 'font-variant: small-caps',
  'font-variant-numeric: oldstyle-nums slashed-zero', "font-feature-settings: 'salt' 2", "font-feature-settings: 'ss01', 'liga' off", "font-feature-settings: 'cv01' 1, 'nalt' 9"])
  page(`features ${style}`, fwf, line(`font: 24px fwf; ${style}`, all));
page('features of the rule', face('fwf', fancy, 'font-feature-settings: "ss02", "calt" 0'), line('font: 24px fwf', all) + line("font: 24px fwf; font-feature-settings: 'ss02' 0", all));
const named = `@font-feature-values other, FWF { @styleset { one: 1; two: 2 3 } @stylistic { alt: 2 } @swash { s: 1 } @ornaments { o: 2 } @annotation { n: 1 } @character-variant { c: 2 } }`;
for (const said of ['styleset(one)', 'styleset(one, two)', 'stylistic(alt)', 'swash(s)', 'ornaments(o)', 'annotation(n)', 'character-variant(c)', 'styleset(missing)', 'historical-forms stylistic(alt)'])
  page(`alternates ${said}`, fwf + named, line(`font: 24px fwf; font-variant-alternates: ${said}`, all));
page('named in layers', `${fwf} @layer a, b; @layer b { @font-feature-values fwf { @styleset { x: 1 } } } @layer a { @font-feature-values fwf { @styleset { x: 2; y: 3 } } }`,
  line('font: 24px fwf; font-variant-alternates: styleset(x)', all) + line('font: 24px fwf; font-variant-alternates: styleset(y)', all));

const palettes = `${face('c', colors)} @font-palette-values --a { font-family: c; base-palette: 1 }
  @font-palette-values --b { font-family: "c"; base-palette: 2; override-colors: 3 rgb(200 0 0), 7 #0008 }
  @font-palette-values --l { font-family: c; base-palette: dark } @font-palette-values --x { font-family: d; base-palette: 5 }`;
for (const said of ['normal', 'light', 'dark', '--a', '--b', '--l', '--x', '--missing', 'palette-mix(in srgb, --a, --b)', 'palette-mix(in oklab, --a 20%, palette-mix(in srgb, dark, --b))'])
  page(`palette ${said}`, palettes, line(`font-family: c; font-palette: ${said}`, 'A!Zq') + line(`font-family: c; opacity: .5; font-palette: ${said}`, 'KA'));

const expression = `(async () => {
  await document.fonts.ready;
  return [...document.querySelectorAll('span')].map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
})()`;
const close = (x, y) => Array.isArray(y) ? x?.length === y.length && y.every((v, i) => close(x[i], v)) : Math.abs(x - y) <= 1 / 4;
const different = [];
let count = 0;
for await (const { label, got, want, actual, expected } of
  capturePairs(cases, { width: 800, height: 400 }, expression, process.env.RUNTIME, { experimental: true })) {
  count++;
  if (!close(got, want)) different.push({ label, got: got.join(' | '), want: want.join(' | ') });
  else if (!actual.equals(expected)) {
    const pixels = pixelDiff(actual, expected, 800);
    if (pixels.diff > 60 && pixels.maxDelta > 100) different.push({ label, ...pixels });
  }
}
console.log(`${count - different.length}/${cases.length} font cases match Chromium`);
assert.equal(count, cases.length);
assert.deepEqual(different, []);
