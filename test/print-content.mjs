// Independent content checks for the WPT paper output of page-rules.mjs --all
// or page-rules.mjs --breaks (supply --breaks after the output directory).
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
  if (process.argv.includes('--breaks')) {
    const text = name => pages(name).map(s => s.trim().replace(/\s+/g, ' '));
    for (const name of ['flexbox_multi-line-row-flex-fragmentation-081a',
      'flexbox_single-line-column-flex-fragmentation-068c']) {
      check(name, text(name).join('|') === 'Before Flexbox 1 2|3 4 After Flexbox');
    }
    const inline = 'block-in-inline-015';
    check(inline, text(inline).join('|') === 'one|two|three|four');
    const footer = 'table_repeated-section_fixedpos-in-footer-forced-break';
    const lines = text(footer);
    check(footer, lines.length === 4 && ['first','second','third','fourth'].every((ordinal,i) =>
      lines[i] === 'On the ' + ordinal + ' page. On every page. At the bottom of every page.'));
    const solid = (name, sheet, x, y, color) => existsSync(prefix(name) + '-' + sheet + '.ppm') &&
      region(name, x, y, 3, 3, sheet).every(rgb => rgb === color);
    const grid = 'grid_monolithic-overflow';
    check(grid, [2,3].every(n => [72,272].every(x => solid(grid,n,x,72,0x800080))));
    const span = 'table_table-row-group-break-inside-avoid-forced-break-moved-by-rowspan';
    check(span, solid(span,1,16,16,0x008000) && solid(span,2,16,16,0x0000ff) &&
      solid(span,2,120,260,0xffa500) && solid(span,3,16,16,0x800080));
    for (const direction of ['vlr','vrl']) {
      const name = 'block-001-wm-' + direction;
      const x = direction === 'vlr' ? 50 : 428;
      check(name, solid(name,1,x,100,0x0000ff) && solid(name,2,200,69,0x00ff00) &&
        solid(name,3,x,69,0x00ff00) && solid(name,3,200,69,0xffffff));
    }
    console.log(engine, passed + '/' + total, 'fragmentation content checks passed');
    if (passed !== total) process.exitCode = 1;
    continue;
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
