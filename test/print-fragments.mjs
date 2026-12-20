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

// Return every vertical run of a colour in CSS pixels. The PPM header
// comes from Poppler at 96 dpi, so dimensions include page margins.
export function bands(image, x) {
  const header = /^P6\s+(\d+)\s+(\d+)\s+255\n/.exec(image.toString('ascii',0,64));
  if (!header) throw Error('Missing RGB sheet');
  const width = Number(header[1]), height = Number(header[2]);
  if (x < 0 || x >= width || image.length !== header[0].length + width*height*3) throw Error('Invalid sheet geometry');
  const rows = [];
  for (let y=0; y<height; y++) {
    const rgb = image.readUIntBE(header[0].length + (y*width+x)*3,3).toString(16).padStart(6,'0');
    if (rows.at(-1)?.[1] !== rgb) rows.push([y,rgb]);
  }
  return [width,height,rows];
}
