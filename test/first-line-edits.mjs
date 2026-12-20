// Additional --ahem --edits probes for test/first-line.mjs. Geometry uses
// fixed advances, independent of both the first-line CSSOM and glyph paint.
import { isDeepStrictEqual } from 'node:util';

export async function firstLineEdits({page, face, image, compare, name, failures}) {
  const style = `<style>${face}
    body { margin:0; color:blue; font:20px/20px MissingFamily,Ahem,monospace }
    .line::first-line { color:red; float:left; display:flex }
    .ref { color:red }
  </style>`;
  const load = async (html, quirks = false) => {
    await page.setContent((quirks ? '' : '<!doctype html>') + style + html);
    await page.evaluate(async () => {
      if (!(await document.fonts.load('20px Ahem')).length) throw Error('Missing Ahem');
      await document.fonts.ready;
    });
  };
  const check = (label, actual, expected) => {
    console.log(name, label, JSON.stringify(actual));
    if (!isDeepStrictEqual(actual, expected)) failures.push(name + ' ' + label);
  };
  // Both lines must paint. A blank image or an inherited red second line
  // cannot satisfy this oracle, even if the two captures agree.
  const live = async () => {
    const rgb = await image();
    for (const channel of [0, 2]) {
      const seen = rgb.some((_, i) => i%3 === 0 && rgb[i+channel] === 255 && rgb[i+1] === 0 && rgb[i+2-channel] === 0);
      if (!seen) failures.push(name + ' missing ' + (channel ? 'ordinary' : 'first-line') + ' ink');
    }
    return rgb;
  };
  const words = '<bdi dir="ltr">AB</bdi> <span dir="rtl"><bdi dir="ltr">CD</bdi></span> EF';
  const widths = [80, 120, 80];
  await load(`<div class="line" style="width:80px">${words}</div>`);
  check('pseudo display', await page.evaluate(() =>
    getComputedStyle(document.querySelector('.line'), '::first-line').display), 'inline');
  const captures = [];
  for (const w of widths) {
    await page.evaluate(w => document.querySelector('.line').style.width = w + 'px', w);
    check('nested isolates at ' + w, await page.evaluate(() => {
      const div = document.querySelector('.line');
      return [div.offsetHeight, div.querySelector('span').getBoundingClientRect().top];
    }), w === 80 ? [60,20] : [40,0]);
    captures.push(await live());
  }
  for (const [i, w] of widths.entries()) {
    const end = words.indexOf(w === 80 ? ' <span' : ' EF');
    await load(`<div style="width:${w}px"><span class="ref">${words.slice(0,end)}</span>${words.slice(end)}</div>`);
    compare('nested isolates ' + i, captures[i], await live());
  }

  const decorated = 'style="width:80px;line-height:30px;text-decoration:overline green;text-decoration-skip-ink:none"';
  await load(`<div class="line" ${decorated}>A B C D</div>`);
  const decoration = await live();
  await load(`<div ${decorated}><span class="ref">A B</span> C D</div>`);
  const explicit = await live();
  await load('<div style="width:80px;line-height:30px"><span class="ref">A B</span> C D</div>');
  check('decoration visible', !explicit.equals(await live()), true);
  compare('decorated fallback', decoration, explicit);

  await load('<div contenteditable>A <span><div>B</div></span>C</div>' +
    '<div contenteditable>A <div>B</div>C</div><div contenteditable>A B</div>' +
    '<div id="last" style="width:200px;text-align-last:justify"><span>XX XX<div>XXX</div>XX</span></div>');
  check('interrupting blocks', await page.evaluate(() => {
    const range = document.createRange();
    const widths = Array.from(document.querySelectorAll('[contenteditable]'), div => {
      range.selectNodeContents(div.firstChild);
      return range.getBoundingClientRect().width;
    });
    const span = document.getElementById('last').firstChild;
    range.selectNodeContents(span.firstChild);
    return [...widths, range.getBoundingClientRect().width];
  }), [20,20,60,200]);

  await load('<div style="font-size:10px;tab-size:5em"><div style="font-size:20px;white-space:pre">\t<span>X</span></div></div>');
  check('inherited tab', await page.evaluate(() => document.querySelector('span').getBoundingClientRect().left), 50);
  await load('<div style="white-space:pre-line"><span style="line-height:80px">&#10;</span></div>', true);
  const preserved = await page.evaluate(() => [document.compatMode, document.querySelector('div').offsetHeight]);
  console.log(name, 'preserved break', JSON.stringify(preserved));
  // The pinned Chromium also fails the upstream preserved-break reftest.
  if (name === 'Goose') check('quirks line height', preserved, ['BackCompat',80]);

  // CSS Text 3, phase I. Bidi formatting characters do not separate
  // collapsible spaces. Keep a preformatted and a visible-letter control.
  await load('<div></div>');
  const widthsByControl = await page.evaluate(() => {
    const div = document.querySelector('div');
    const measure = (value, pre) => {
      div.style.whiteSpace = pre ? 'pre' : 'normal';
      div.innerHTML = '<span>' + value + '</span>';
      return div.firstChild.offsetWidth;
    };
    return ['A B', 'A X B', 'A \u200e B', 'A \u200f\t\nB', 'A <i>\u2067</i> \u2069B',
      'A \u202e\n B\u202c', 'A \u202b\t B\u202c', 'A \u200f B', 'A \u200e\u200f',
      'A \u200eX B', 'A \u061c B'].map((s,i) => measure(s, i === 7));
  });
  console.log(name, 'space advances', JSON.stringify(widthsByControl));
  if (name === 'Goose') check('bidi collapse', widthsByControl, [60,100,60,60,60,60,60,80,20,100,60]);
}
