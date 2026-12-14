// Fonts for characters that a page's own lack, from what the system has.
import { execFile } from 'node:child_process';

const match = args => new Promise(done => execFile('fc-match', ['-f', '%{file}\t%{index}\t%{weight}\t%{family}\t%{charset}\n', ...args], { maxBuffer: 1 << 26 }, (error, out) => {
  const fonts = [];
  for (const line of error ? [] : out.split('\n')) {
    const [file, index, weight, family, charset] = line.split('\t');
    // the only places an engine may read them from
    if (charset && /^\/usr\/(local\/)?share\/fonts\//.test(file)) fonts.push({ file, index: Number(index) & 0xffff, bold: Number(weight) >= 180, family: family.split(',')[0], ranges: charset.split(' ').map(r => r.split('-').map(x => parseInt(x, 16))) });
  }
  done(fonts);
}));
const has = (font, cp) => font.ranges.some(([a, z = a]) => cp >= a && cp <= z);
const said = f => `${+f.bold}|${f.index}|${f.file}`;
let all = null; // the system's fonts, the likeliest first
const heavy = new Map();
// The font for a character: `1|0|/a/file.ttc` for a bold one that's the first
// of a file, or nothing.
export const fontFor = async ({ cp, bold, emoji, mono }) => {
  if (mono) {
    const [f] = await match([bold ? 'monospace:bold' : 'monospace']);
    return f && has(f, cp) ? said(f) : null;
  }
  if (emoji) { const [f] = await match(['emoji']); return f && has(f, cp) ? said(f) : null; }
  const font = (await (all ??= match(['-s', ':scalable=true']))).find(f => has(f, cp));
  if (!font) return null;
  if (bold) {
    const key = font.family;
    if (!heavy.has(key)) heavy.set(key, match([`${key.replace(/[\\:,-]/g, '\\$&')}:bold:scalable=true`]));
    const [f] = await heavy.get(key);
    if (f && f.family === font.family && has(f, cp)) return said(f);
  }
  return said(font);
};
