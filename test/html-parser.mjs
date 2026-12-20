// Compares the HTML parser with the html5lib tests that web-platform-tests
// carries (WPT_SRC): KS_HOST=out/ks-serve node test/html-parser.mjs [--verbose] [--chromium]
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const wpt = process.env.WPT_SRC ?? join(homedir(), '.cache/kitesurf-wpt/src');
const { chromium } = createRequire(join(process.env.PLAYWRIGHT_SRC ?? join(homedir(), '.cache/kitesurf-pw/src'), 'package.json'))('playwright-core');
const native = process.env.KS_HOST;
let browser, host;
if (process.argv.includes('--chromium')) {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM });
} else {
  const serve = fileURLToPath(new URL('../host/ks-serve.mjs', import.meta.url));
  host = spawn(native || process.execPath, [...(native ? [] : [serve]), '--port', '0'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const endpoint = /ws:\S+/.exec(await new Promise(f => host.stdout.once('data', d => f(String(d)))))[0];
  browser = await chromium.connectOverCDP(endpoint);
}
const page = await (browser.contexts()[0] ?? await browser.newContext()).newPage();

const dir = join(wpt, 'html/syntax/parsing/resources');
const tests = [];
for (const file of readdirSync(dir).filter(f => f.endsWith('.dat'))) {
  let t = null, part = '', index = 0;
  for (const line of readFileSync(join(dir, file), 'utf8').split('\n')) {
    if (line === '#data') { t = { file, index: ++index, parts: {} }; tests.push(t); }
    if (t && /^#(data|errors|new-errors|document-fragment|script-on|script-off|document|description)$/.test(line)) { part = line.slice(1); t.parts[part] = []; } else if (t) t.parts[part].push(line);
  }
}
const run = t => page.evaluate(([html, fragment]) => {
  const NS = { 'http://www.w3.org/2000/svg': 'svg ', 'http://www.w3.org/1998/Math/MathML': 'math ' };
  const out = [];
  const dump = (n, depth) => {
    const pad = '| ' + '  '.repeat(depth);
    if (n.nodeType === 1) {
      out.push(`${pad}<${NS[n.namespaceURI] ?? ''}${n.localName}>`);
      const attrs = [...n.attributes].map(a => `${/^xlink:|^xml:(lang|space)$|^xmlns:xlink$/.test(a.name) && NS[n.namespaceURI] ? a.name.replace(':', ' ') : a.name === 'xmlns' && NS[n.namespaceURI] ? 'xmlns xmlns' : a.name}="${a.value}"`).sort();
      for (const a of attrs) out.push(`${pad}  ${a}`);
      if (n.localName === 'template' && n.content) { out.push(`${pad}  content`); for (const c of n.content.childNodes) dump(c, depth + 2); }
    } else if (n.nodeType === 3) out.push(`${pad}"${n.data}"`);
    else if (n.nodeType === 7) out.push(`${pad}<?${n.target} ${n.data}?>`);
    else if (n.nodeType === 8) out.push(`${pad}<!-- ${n.data} -->`);
    else if (n.nodeType === 10) out.push(`${pad}<!DOCTYPE ${n.name}${n.publicId || n.systemId ? ` "${n.publicId}" "${n.systemId}"` : ''}>`);
    for (const c of n.childNodes) dump(c, depth + 1);
  };
  let root;
  if (fragment) {
    const [ns, name] = fragment.includes(' ') ? fragment.split(' ') : ['', fragment];
    root = document.createElementNS({ svg: 'http://www.w3.org/2000/svg', math: 'http://www.w3.org/1998/Math/MathML', '': 'http://www.w3.org/1999/xhtml' }[ns], name);
    root.innerHTML = html;
    if (root.content) root = root.content;
  } else root = new DOMParser().parseFromString(html, 'text/html');
  for (const c of root.childNodes) dump(c, 0);
  return out.join('\n');
}, [t.parts.data.join('\n'), t.parts['document-fragment']?.[0]]);

let passed = 0, failed = 0, skipped = 0;
for (const t of tests) {
  const context = t.parts['document-fragment']?.[0];
  // what depends on running or ignoring scripts needs a page of its own
  if ('script-off' in t.parts || ('script-on' in t.parts && !context)) { skipped++; continue; }
  while (t.parts.document.at(-1) === '') t.parts.document.pop();
  const want = t.parts.document.join('\n');
  const got = await run(t).catch(e => String(e).split('\n')[0]);
  if (got === want) { passed++; continue; }
  failed++;
  console.log(`mismatch ${t.file}#${t.index}`);
  if (process.argv.includes('--verbose')) console.log(`--- ${t.file} ${context ?? ''}\n${t.parts.data.join('\n')}\nexpected\n${want}\ngot\n${got}`);
}
console.log(`${passed} parsed as expected, ${failed} did not, ${skipped} skipped`);
await browser.close();
host?.kill();
process.exit(failed ? 1 : 0);
