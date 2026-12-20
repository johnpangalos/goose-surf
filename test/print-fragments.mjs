import assert from "node:assert/strict";

// Independent controls. Equality with a reference alone cannot detect
// identical missing pages, blank ink or a missing forced break on both sides.
const style = `<!doctype html><style>
  @page {size:400px; margin:0;}
  body {margin:0; print-color-adjust:exact}
  section {break-inside:avoid}
  header {height:80px; background:blue}
  footer {height:120px; background:green}
  aside {position:absolute; width:0; height:0}
</style>`;
export const fragments = {
  before: style + `<header></header><section><aside></aside><div>
    <footer style="break-before:page"></footer></div></section>`,
  after: style + `<section><div><header style="break-after:page"></header></div>
    <aside></aside></section><footer></footer>`,
  avoid: style + `<header style="height:260px"></header>
    <section><header></header><footer></footer></section>`,
  trim: style + `<link rel="stylesheet" href="/fonts/ahem.css">
    <style>p {margin:0; text-box-trim:trim-both; font:20px/60px Ahem; background:yellow}
      div {height:380px; background:blue}</style>
    <p>X</p><div></div><div></div><p>X</p>`,
};

// Poppler produces binary RGB at 96 dpi, including page margins.
function sheet(image) {
  const header = /^P6\s+(\d+)\s+(\d+)\s+255\n/.exec(image.toString('ascii', 0, 64));
  if (!header) throw Error('Missing RGB sheet');
  const width = Number(header[1]), height = Number(header[2]), offset = header[0].length;
  if (image.length !== offset + width * height * 3) throw Error('Invalid sheet geometry');
  return {width, height, offset};
}

// Keep byte equality on the fast path. Report the location and extent
// of any difference even when CI retains logs without the PDF files.
export function assertSamePages(expected, actual, label) {
  assert.equal(actual.length, expected.length, label + ' sheet count');
  for (const [i, want] of expected.entries()) {
    const got = actual[i];
    if (want.equals(got)) continue;
    const name = label + ' sheet ' + (i + 1);
    const geometry = sheet(want);
    assert.deepEqual(sheet(got), geometry, name + ' dimensions');
    const {width, offset} = geometry;
    let count = 0, first;
    for (let at = offset; at < want.length; at += 3) {
      if (want.readUIntBE(at, 3) === got.readUIntBE(at, 3)) continue;
      const pixel = (at - offset) / 3;
      first ??= [pixel % width, Math.floor(pixel / width)];
      count++;
    }
    if (!count) assert.fail(name + ' header differs');
    assert.fail(`${name} has ${count} differing ${count === 1 ? 'pixel' : 'pixels'} starting at (${first})`);
  }
}

// Return every vertical run of a colour in CSS pixels.
export function bands(image, x) {
  const {width, height, offset} = sheet(image);
  if (x < 0 || x >= width) throw Error('Sample outside sheet');
  const rows = [];
  for (let y=0; y<height; y++) {
    const rgb = image.readUIntBE(offset + (y*width+x)*3,3).toString(16).padStart(6,'0');
    if (rows.at(-1)?.[1] !== rgb) rows.push([y,rgb]);
  }
  return [width,height,rows];
}

const white='ffffff', blue='0000ff', green='008000', purple='800080', gold='ffd700';
export function checkFragments(engine, key, sheets) {
  const actual = sheets.map(page => bands(page,120));
  const square = rows => [400,400,rows];
  console.log(engine, key, 'sheet bands', JSON.stringify(actual));
  if (key === 'trim') {
    const ink = sheets.map(page => bands(page,10));
    console.log(engine,key,'ink bands',JSON.stringify(ink));
    // Chromium 159 emits an extra blank page at this exact-fit boundary
    // and shifts Ahem by one pixel. Keep the discrepancy in the report.
    if (engine === 'chromium' && actual.length === 3) {
      assert.deepEqual(actual[2],square([[0,white]]));
      assert(sheets[2].subarray(-400*400*3).every(c => c===255));
      console.log(engine, 'extra blank sheet after trimmed text');
    } else assert.equal(actual.length,2);
    assert.deepEqual(actual.slice(0,2),[square([[0,'ffff00'],[20,blue]]),square([[0,blue],[380,'ffff00']])]);
    if (engine === 'goose') {
      assert.deepEqual(ink,[square([[0,'000000'],[20,blue]]),square([[0,blue],[380,'000000']])]);
    }
    return;
  }
  const expected = key === 'avoid'
    ? [[[0,blue],[260,white]], [[0,blue],[80,green],[200,white]]]
    : [[[0,blue],[80,white]], [[0,green],[120,white]]];
  assert.deepEqual(actual,expected.map(square),key+' break');
}

// Check the painted extents independently of the link rel=match pairing.
// These samples are away from labels and cross each repeated table section.
export function checkPrintedCase(engine, path, sheets) {
  const sample = (color, x=120) => sheets.map(page => {
    const [,height,rows] = bands(page,x);
    return rows.flatMap(([y,rgb],i) => rgb===color ? [[y,(rows[i+1]?.[0] ?? height)-y]] : []);
  });
  const check = (label,actual,expected) => {
    console.log(engine,path,label,JSON.stringify(actual));
    if (engine==='goose') assert.deepEqual(actual,expected,path+' '+label);
  };
  if (path.endsWith('avoid-multicol-001-print.html')) {
    check('green columns',sample(green),[[[48,192]],[[48,192]]]);
  } else if (path.endsWith('row-flex-fragmentation-063-print.html')) {
    // Six 48px flex rows, each with two 4px purple borders.
    const rows = [[96,163],[48,115,182],[48]];
    check('row borders',sample(purple),rows.map(line => line.flatMap(y => [[y,4],[y+44,4]])));
  } else if (path.includes('table-fragmentation-003')) {
    const clone = /003[cd]-/.test(path);
    check('headers',sample(blue),[96,clone?84:48,clone?84:48].map(y=>[[y,24]]));
    check('footers',sample(purple),(clone?[180,180,168]:[216,216,144]).map(y=>[[y,24]]));
    check('cell',sample(gold),clone ? [[[156,12]],[[120,48]],[[120,12]]] : [[[156,48]],[[84,120]],[[84,24]]]);
  } else if (path.endsWith('transform-024-print.html')) {
    const colors = ['ffff00','ffc0cb','00ffff','ffefd5','808000'];
    check('transformed panels',colors.map((color,i)=>sample(color,740)[i]),colors.map(()=>[[48,960]]));
  } else if (path.includes('/text-box-trim/')) {
    check('trimmed block',sample('ffff00'),[[[100,300]],[[0,path.endsWith('001-print.html') ? 180 : 200]]]);
  }
}
