// A trusted loopback card. Both update routes send exactly the same HTML.
// The static reference has no marker, template or client-side repair step.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { colors } from '../tools/reference-png.mjs';

const head = '<!doctype html><style>body{margin:0;background:white}' +
  '#card{width:160px;height:40px;background:red;color:white;font:18px/40px sans-serif}' +
  '#card>span{display:block;background:#064}</style><body>';
const prefix = head + '<div id="card"><?start name="item"?>Loading...<?end?></div>';
const update = '<template for="item"><span>Ready &amp; set</span></template>';
const routes = new Map([
  ['/card/static', [head + '<div id="card"><span>Ready &amp; set</span></div>']],
  ['/card/placeholder', [prefix]],
  ['/card/one', [prefix + update]],
  ['/card/split', [prefix, update]],
]);

export function serveCard(path, res) {
  const parts = routes.get(path);
  if (!parts) return false;
  res.writeHead(200, {'Content-Type':'text/html', 'Cache-Control':'no-store'});
  // Wait for the prefix write to finish. This controls server writes only.
  if (parts.length === 2) res.write(parts[0], () => res.end(parts[1]));
  else res.end(parts[0]);
  return true;
}

function cardState() {
  const card = document.getElementById('card');
  const label = card.querySelector('span');
  const box = label || card;
  const {x,y,width,height} = box.getBoundingClientRect();
  return {url:document.URL, ready:document.readyState, viewport:[innerWidth,innerHeight,devicePixelRatio],
    text:card.textContent, tag:box.tagName, background:getComputedStyle(box).backgroundColor,
    rect:[x,y,width,height], templates:document.querySelectorAll('template').length};
}

// One untimed first PNG per fresh tab. Compare visible text against the
// same engine's static image so platform glyph rasterization is immaterial.
export async function checkCard({context,kind,origin,viewport,output,difference,records}) {
  const {width,height} = viewport;
  let reference;
  for (const path of routes.keys()) {
    const label = 'card-' + kind + '-' + path.split('/').pop();
    const url = origin + path;
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(15000);
    await page.setViewportSize(viewport);
    const response = await page.goto(url,{waitUntil:'load'});
    const state = await page.evaluate(cardState);
    const png = await page.screenshot({type:'png'});
    const rgb = colors(png,width,height);
    await writeFile(join(output,label+'.png'),png);
    if (path === '/card/static') reference = rgb;
    const diff = difference(reference,rgb);
    const pixel = rgb.readUIntBE((20*width+150)*3,3);
    records.push({label,status:response?.status(),state,pixel,...diff});
    assert.equal(response?.status(),200,label);
    assert.equal(page.url(),url,label);
    assert.deepEqual(errors,[],label);
    const placeholder = path === '/card/placeholder';
    assert.deepEqual(state,{url,ready:'complete',viewport:[width,height,1],
      text:placeholder?'Loading...':'Ready & set', tag:placeholder?'DIV':'SPAN',
      background:placeholder?'rgb(255, 0, 0)':'rgb(0, 102, 68)',rect:[0,0,160,40],templates:0},label);
    assert.equal(pixel,placeholder?0xff0000:0x006644,label);
    if (placeholder) assert(diff.count > 0,label);
    else assert.equal(diff.count,0,label);
    await page.close();
  }
}
