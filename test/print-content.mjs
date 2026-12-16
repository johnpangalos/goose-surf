// Independent content checks for the WPT paper output of page-rules.mjs --all.
// A test and its reference can agree when a feature is missing in both.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = process.argv[2];
if (!root) throw Error('Usage: node test/print-content.mjs out/page-rules-…');

for (const engine of ['goose', 'chromium']) {
  if (engine === 'chromium' && !existsSync(join(root, 'chromium.json'))) continue;
  const prefix = name => join(root, engine + '-' + name + '-print');
  const pages = name => execFileSync('pdftotext', ['-layout', prefix(name) + '.pdf', '-'],
    {encoding:'utf8'}).trimEnd().split('\f');
  // Poppler P6 RGB. Only count the region reserved for the artwork, away
  // from the label, border and page margins. Coordinates are CSS pixels.
  function region(name, x, y, w, h, page = 1) {
    const file = prefix(name) + '-' + page + '.ppm';
    const bytes = readFileSync(file);
    const header = /^P6\s+(\d+)\s+(\d+)\s+255\n/.exec(bytes.toString('ascii', 0, 64));
    if (!header) throw Error('Expected an RGB PPM from pdftoppm for ' + file);
    const width = Number(header[1]), height = Number(header[2]);
    if (bytes.length !== header[0].length + 3 * width * height || x + w > width || y + h > height)
      throw Error('Unexpected image dimensions for ' + file);
    const rgb = [];
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++)
      rgb.push(bytes.readUIntBE(header[0].length + (j * width + i) * 3, 3));
    return rgb;
  }

  let total = 0, passed = 0;
  function check(name, ok) {
    total++;
    if (ok) passed++;
    else console.log(engine, name, 'missing or incorrect content');
  }
  const lines = pages('fixedpos-001');
  check('fixedpos-001', lines.length === 3 && lines.every(p => p.includes('This should repeat on every page.')));
  for (const name of ['fixedpos-with-iframe', 'remote-origin-iframe']) {
    // The parent also mentions "PASS" in its instructions.
    check(name, /^\s*PASS\s*$/m.test(pages(name)[0]));
  }
  // The pencil mask should leave ink and unpainted paper on both pages.
  check('fixedpos-009', [1,2].every(page => {
    const pencil = region('fixedpos-009',396,204,36,36,page);
    return pencil.includes(0) && pencil.includes(0xffffff);
  }));
  for (const [id,x,y,w,h] of [['001',48,48,100,100], ['002',0,0,100,50],
    ['003',0,0,100,250], ['005',40,40,80,80]]) {
    const name = 'page-background-' + id;
    const cat = region(name,x,y,w,h);
    check(name, cat.includes(0) && cat.includes(0xffffff));
  }
  // The same green PNG supplies a print-only element and a sheet background.
  for (const name of ['background-image-only-for', 'page-background-image']) {
    const patch = region(name,75,145,10,10);
    check(name, patch.every(c => (c >> 16) < 10 && ((c >> 8) & 255) > 245 && (c & 255) < 10));
  }
  // #f008 over blue, with the text well above the sample.
  check('page-box-003', region('page-box-003',15,200,1,1)[0] === 0x880077);
  console.log(engine, passed + '/' + total, 'content checks passed');
  if (passed !== total) process.exitCode = 1;
}
