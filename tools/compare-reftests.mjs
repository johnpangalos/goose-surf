// Diagnostic for self-contained, static HTML or XHTML from a trusted WPT checkout.
// node tools/compare-reftests.mjs PLAYWRIGHT_CORE CHROMIUM PATHS.json [--styles=prop,prop] [--fragments] [--reuse-references] [--text-ranges] [--chromium-experimental] [--wpt-client [--fixed-font=NAME] [--embed-png] [--check-layout]]
// PATHS contains the same JSON array of absolute WPT paths as TESTS in test/wpt-suite.mjs.
// Exact RGB differences here do not apply WPT fuzzy annotations or establish a pass.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { capturePairs, pixelDiff } from './compare-layout.mjs';

const [file, ...flags] = process.argv.slice(4);
const ranges = flags.includes('--text-ranges');
const fragments = flags.includes('--fragments');
const reuse = flags.includes('--reuse-references');
const experimental = flags.includes('--chromium-experimental');
const wptClient = flags.includes('--wpt-client');
const images = flags.includes('--embed-png');
const layout = flags.includes('--check-layout');
const styles = flags.find(f=>f.startsWith('--styles='))?.slice('--styles='.length).split(',');
if (styles) assert(styles.every(p => /^[a-zA-Z_-][a-zA-Z0-9_-]*$/.test(p)), 'Expected comma-separated CSS property names');
const fixed = flags.find(f=>f.startsWith('--fixed-font='))?.slice('--fixed-font='.length);
assert(file && (!layout || (wptClient && !reuse)) && (!images || wptClient) && (fixed === undefined || (fixed && wptClient)) &&
  flags.length === Number(layout)+Number(images)+Number(!!styles)+Number(reuse)+Number(fragments)+Number(ranges)+Number(experimental)+Number(wptClient)+Number(fixed !== undefined),
  'Expected PATHS.json [--styles=prop,prop] [--fragments] [--reuse-references] [--text-ranges] [--chromium-experimental] [--wpt-client [--fixed-font=NAME] [--embed-png] [--check-layout]]');
const root = resolve(process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src'));
const paths = JSON.parse(await readFile(file, 'utf8'));
assert(Array.isArray(paths) && paths.length);
const viewport = {width:800, height:600};
const selector = process.env.BOX_SELECTOR || 'body *';
const boxes = `Array.from(document.querySelectorAll(${JSON.stringify(selector)}), el => {
  const r = el.getBoundingClientRect();
  const box = {tag:el.localName,id:el.id,rect:[r.x,r.y,r.width,r.height]};
  ${fragments ? 'box.fragments = Array.from(el.getClientRects(), f => [f.x,f.y,f.width,f.height]);' : ''}
  ${styles ? `const style = getComputedStyle(el);
  box.styles = Object.fromEntries(${JSON.stringify(styles)}.map(name => [name,style.getPropertyValue(name)]));` : ''}
  return box;
})`;
// Element bounds alone can hide a line that moved to another column.
// Append text fragments in document order without wrapping the text or
// disturbing the line breaks under investigation.
const geometry = !ranges ? boxes : `(() => {
  const result = ${boxes};
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  let i = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    range.selectNodeContents(node);
    const id = String(i++);
    for (const r of range.getClientRects()) {
      result.push({tag:'#text',id,rect:[r.x,r.y,r.width,r.height]});
    }
  }
  return result;
})()`;
const expression = !images ? geometry : `(() => {
  for (const img of document.images) {
    if (!img.complete || !img.naturalWidth) throw new Error('Image did not load');
  }
  return ${geometry};
})()`;
const results = {};
const pages = [];
const origin = 'https://fixture.invalid';
async function localSource(url, extension, encoding = 'utf8') {
  const path = resolve(root, '.' + decodeURIComponent(url.pathname));
  if (url.origin !== origin || !path.startsWith(root + sep) || url.search || url.hash ||
      !extension.test(path)) return null;
  try { return await readFile(path, encoding); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
}
// The hosted pair can wait for web fonts. Inline only unconditional WPT
// font sheets and their local TrueType files. Relative URLs in the sheet
// resolve against the sheet itself. Other resources still require WPT.
async function withFontSheets(html, url) {
  const links = /<link\b(?=[^>]*\brel=["']stylesheet["'])(?=[^>]*\bhref=["']([^"']+)["'])(?:\s+(?:rel|href|type)=["'][^"']*["'])+\s*\/?>/gi;
  for (const [link, href] of html.matchAll(links)) {
    const sheet = new URL(href, url);
    if (layout && sheet.pathname.startsWith('/css/support/')) {
      const css = await localSource(sheet, /\.css$/i);
      if (!css || /<\/style|@(?:charset|namespace|import)\b|url\s*\(/i.test(css)) return null;
      html = html.replace(link, () => '<style>' + css + '</style>');
      continue;
    }
    if (!sheet.pathname.startsWith('/fonts/')) continue;
    const css = await localSource(sheet, /\.css$/i);
    if (!css || /<\/style|@(?:charset|namespace|import)\b/i.test(css)) continue;
    let embedded = css;
    for (const [src, , path] of css.matchAll(/url\(\s*(["']?)([^"'()\s]+)\1\s*\)/gi)) {
      const font = new URL(path, sheet);
      if (!font.pathname.startsWith('/fonts/')) return null;
      const data = await localSource(font, /\.ttf$/i, 'base64');
      if (!data) return null;
      embedded = embedded.replace(src, () => `url("data:font/ttf;base64,${data}")`);
    }
    if (/url\s*\((?!"data:font\/ttf;base64,)/i.test(embedded)) return null;
    html = html.replace(link, () => '<style>' + embedded + '</style>');
  }
  return html;
}
// Embed only simple, eager PNG fixtures from this checkout. Reject an
// entire page if any image needs resource selection or another loader.
async function withImages(html, url) {
  if (/<picture\b/i.test(html)) return null;
  const files = new Map();
  let copy = '', at = 0;
  for (const match of html.matchAll(/<img\b[^>]*>/gi)) {
    const tag = match[0];
    const attr = /\s+([a-z]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
    const attrs = [...tag.matchAll(attr)];
    if (!/^<img\s*\/?\s*>$/i.test(tag.replace(attr, '')) ||
        attrs.some(m => !/^(?:src|width|height|id|class|alt|style)$/i.test(m[1]))) return null;
    const sources = attrs.filter(m => m[1].toLowerCase() === 'src');
    if (sources.length !== 1) return null;
    const src = sources[0];
    const href = new URL(src[2] ?? src[3], url);
    if (!files.has(href.href)) files.set(href.href, await localSource(href, /\.png$/i, 'base64'));
    const data = files.get(href.href);
    if (!data) return null;
    const start = match.index + src.index;
    copy += html.slice(at, start) + ' src="data:image/png;base64,' + data + '"';
    at = start + src[0].length;
  }
  return copy + html.slice(at);
}
const isXML = url => /\.xht(ml)?$/i.test(url.pathname);
// Static checkLayout fixtures lack a reference page. Remove only the
// standard reporting scripts and a simple checkLayout call. Any other
// script, event handler or unresolved dependency disqualifies the page.
// This mode diagnoses geometry and never runs or scores WPT assertions.
function layoutFixture(html) {
  const harness = /<script\s+src=["']\/resources\/(testharness|testharnessreport|check-layout-th)\.js["']\s*>\s*<\/script>/gi;
  const scripts = new Set(Array.from(html.matchAll(harness), m => m[1]));
  if (!scripts.has('check-layout-th') || !scripts.has('testharness')) return null;
  html = html.replace(harness, '').replace(
    /<script(?:\s+type=["']text\/javascript["'])?\s*>\s*setup\(\s*\{\s*explicit_done:\s*true\s*\}\s*\);?\s*<\/script>/gi, '');
  const body = /<body\s+onload="([^"]*)"\s*>/i.exec(html);
  if (!body) return null;
  const check = body[1].trim().replace(
    /^document\.fonts\.ready\.then\(\(\)\s*=>\s*\{\s*(.*?)\s*\}\);?$/, '$1');
  if (!/^checkLayout\('[^']+'\);?$/.test(check)) return null;
  html = html.replace(body[0], '<body>');
  return /\son\w+\s*=/i.test(html) ? null : html;
}

async function load(url) {
  const xml = wptClient && isXML(url);
  let html = await localSource(url, xml ? /\.xht(ml)?$/i : /\.html?$/i);
  if (layout && html) html = layoutFixture(html);
  if (!html) return null;
  // Flatten a leading, unconditional import from the same checkout only
  // if the stylesheet is self-contained. Leave all other imports to WPT.
  const leadingImport = /(<style\b[^>]*>\s*)@import\s+(["'])([^"'\\]+)\2\s*;/gi;
  for (const [statement, start, , href] of html.matchAll(leadingImport)) {
    const css = await localSource(new URL(href,url), /\.css$/i);
    if (!css || /<\/style|@(?:charset|namespace|import)\b|url\s*\(/i.test(css)) return null;
    html = html.replace(statement, () => start + css + '\n');
  }
  if (/<(?:script|iframe|object|embed|base|canvas|video|audio)\b|@import\b|url\s*\(/i.test(html)) return null;
  if (/<img\b/i.test(html)) {
    if (!images) return null;
    html = await withImages(html,url);
    if (!html) return null;
  }
  if (wptClient) html = await withFontSheets(html,url);
  if (!html || /<link\b[^>]*stylesheet/i.test(html)) return null;
  return html;
}
for (const name of paths) {
  assert(typeof name === 'string' && name.startsWith('/') && !Object.hasOwn(results,name));
  const result = results[name] = {};
  const url = new URL(name,origin);
  const html = await load(url);
  if (!html) { result.skip = 'requires harness or resources'; continue; }
  if (layout) { pages.push([name, html, isXML(url)]); continue; }
  const links = html.replace(/<!--[\s\S]*?-->/g,'').match(/<link\b[^>]*\brel\s*=\s*["']?(?:mis)?match\b[^>]*>/gi) ?? [];
  // HTML permits bare paths. Keep XML strict and let load() enforce
  // the same local-only resource checks for either spelling.
  const attr = links[0]?.match(/\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'\x60=<>]+))/i);
  const href = attr && (attr[1] ?? attr[2] ?? (isXML(url) ? null : attr[3]));
  if (!href || links.length !== 1 || /\brel\s*=\s*["']?mismatch/i.test(links[0])) {
    result.skip = 'expected one match reference'; continue;
  }
  const ref = new URL(href,url);
  const reference = await load(ref);
  if (!reference) { result.skip = 'reference requires harness or resources'; continue; }
  result.reference = ref.pathname;
  pages.push([name,html,isXML(url)],[name,reference,isXML(ref)]);
}

const edges = ([x,y,w,h]) => [x,y,x+w,y+h].map(Math.round);

// Keep fragments grouped by element. An extra column in one box must
// not offset the comparison of every element that follows it.
function compareFragments(got,want) {
  let firstFragment = null;
  for (let i=0; i<Math.max(got.length,want.length); i++) {
    const a=got[i]?.fragments ?? [], b=want[i]?.fragments ?? [];
    for (let j=0; j<Math.max(a.length,b.length); j++) {
      if (JSON.stringify(a[j]) === JSON.stringify(b[j])) continue;
      const delta = {index:i,fragment:j,goose:a[j] ?? null,chromium:b[j] ?? null};
      firstFragment ??= delta;
      if (!a[j] || !b[j] || JSON.stringify(edges(a[j])) !== JSON.stringify(edges(b[j]))) {
        return {firstFragment, firstRoundedFragment:delta};
      }
    }
  }
  return {firstFragment, firstRoundedFragment:null};
}

// Computed values can differ even on pixel-identical pages. Keep these
// separate from geometry, and stop if document order no longer agrees.
function firstStyle(got, want) {
  for (let i=0; i<Math.min(got.length,want.length); i++) {
    const a=got[i], b=want[i];
    if (a.tag !== b.tag || a.id !== b.id) break;
    if (!a.styles) continue; // appended text range
    for (const property of styles) {
      if (a.styles[property] !== b.styles[property]) {
        return {index:i,property,goose:a.styles[property],chromium:b.styles[property]};
      }
    }
  }
  return null;
}

function compare(page) {
  const {got,want} = page;
  // Keep the exact first difference. Also locate the first change in
  // rounded edges so a 1/64 px width change doesn't hide a shifted sibling.
  let firstBox = null, firstRoundedBox = null;
  for (let i=0; i<Math.max(got.length,want.length); i++) {
    const a=got[i], b=want[i];
    if (a && b && a.tag === b.tag && a.id === b.id && JSON.stringify(a.rect) === JSON.stringify(b.rect)) continue;
    const delta = {index:i,goose:a ?? null,chromium:b ?? null};
    firstBox ??= delta;
    if (!a || !b || a.tag !== b.tag || a.id !== b.id ||
        JSON.stringify(edges(a.rect)) !== JSON.stringify(edges(b.rect))) {
      firstRoundedBox = delta;
      break;
    }
  }
  return {
    ...pixelDiff(page.actual,page.expected,viewport.width),
    firstBox, firstRoundedBox,
    ...(styles ? {firstStyle:firstStyle(got,want)} : {}),
    ...(fragments ? compareFragments(got,want) : {}),
    goose:got, chromium:want,
  };
}
// Retain the four most frequent static references within this capture
// only (two 800x600 RGB buffers per entry). Always capture each test.
// Leave reuse opt-in so reload and document-transition issues stay visible.
const counts = new Map();
if (reuse) for (const {reference} of Object.values(results)) {
  if (reference) counts.set(reference,(counts.get(reference) ?? 0)+1);
}
const popular = new Set([...counts].filter(([,n])=>n>1).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([ref])=>ref));
const scheduled = new Set();
const plan = pages.filter(([name],i)=>{
  const ref = results[name].reference;
  if (i%2 === 0 || !popular.has(ref)) return true;
  if (scheduled.has(ref)) return false;
  scheduled.add(ref);
  return true;
});
const cache = new Map();
let test;
for await (const captured of capturePairs(plan,viewport,expression,process.env.RUNTIME,{experimental,wptClient,fixed})) {
  if (layout) { results[captured.label].test = compare(captured); continue; }
  const ref = results[captured.label].reference;
  let page;
  if (!test) {
    test = captured;
    page = cache.get(ref);
    if (!page) continue;
  } else {
    page = captured;
    assert.equal(page.label,test.label);
    if (popular.has(ref)) cache.set(ref,page);
  }
  assert.equal(results[page.label].reference,results[test.label].reference);
  Object.assign(results[test.label],{
    test:compare(test), ref:compare(page),
    goose:pixelDiff(test.actual,page.actual,viewport.width,'test','reference'),
    chromium:pixelDiff(test.expected,page.expected,viewport.width,'test','reference'),
  });
  test = undefined;
}
assert(!test);
if (reuse) console.error(`${pages.length-plan.length} repeat reference captures avoided`);
const rows = Object.values(results);
const ran = rows.filter(r=>!r.skip);
console.error(`${ran.length} compared, ${rows.length-ran.length} skipped, ` +
  (layout ? `${ran.filter(r=>r.test.firstBox).length} fixtures differ in geometry` :
    `${ran.filter(r=>r.ref.differentPixels).length} references render differently across browsers`));
console.log(JSON.stringify({layout:layout || undefined,experimental,fixed,ranges,fragments,styles,images:images || undefined,client:wptClient?'puppeteer':'playwright',viewport,selector,results}));
