// Exercise the patched executor with in-memory screenshots only. Each reference
// can declare either relation and can independently match the original pixels.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFileSync, readFileSync, symlinkSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {ROOT} from './manifest.mjs';

export async function checkReferences(dir, upstream) {
  const file = join(dir, 'wpt-exec.mjs');
  for (const name of ['wpt-exec.mjs','wpt-ref-cache.mjs','wpt-shared.mjs'])
    copyFileSync(join(upstream,'scripts',name), join(dir,name));
  symlinkSync(resolve(upstream,'node_modules'), join(dir,'node_modules'));
  execFileSync('git',['apply','--no-index',join(ROOT,'test/wpt-exec.patch')],{cwd:dir});

  // Export the same functions the runner calls, without starting the CLI.
  const parts = readFileSync(file,'utf8').split('\nmain().catch(');
  assert.equal(parts.length,2);
  writeFileSync(file, parts[0].replace('function readReftest() {',
    'function readReftest(document, location) {') + '\nexport {readReftest, runReftest, PNG};\n');
  const {readReftest,runReftest,PNG} = await import(pathToFileURL(file));
  const images = [0,200].map(level => {
    const png = new PNG({width:2,height:1});
    png.data.fill(255);
    png.data[1] = level;
    return PNG.sync.write(png);
  });

  let count = 0;
  for (let n=1; n<=4; n++) {
    for (let mask=0; mask<4**n; mask++) {
      const location = new URL('http://localhost/' + count + '/test.html');
      const links = Array.from({length:n}, (_,i) => ({
        rel: mask & (1 << i) ? 'match' : 'mismatch',
        href: new URL(i+'.html', location).href,
        different: !!(mask & (1 << (i+n))),
        getAttribute(key) { return this[key]; }
      }));
      const document = {
        baseURI:location.href, documentElement:{classList:{contains:()=>false}},
        querySelector:()=>null, querySelectorAll:q=>q.startsWith('link') ? links : []
      };
      const info = readReftest(document, location);
      let active, shots = 0;
      const page = {
        url:()=>location.href,
        evaluate:async fn=>typeof fn === 'string' ? 0 : false,
        async goto(href) { active = links.find(link=>link.href===href); assert(active); },
        async screenshot() {
          if (!active) shots++;
          return images[active?.different ? 1 : 0];
        }
      };
      const result = await runReftest(page, {...info, origin:location.origin,
        pathname:location.pathname, testPath:location.pathname},31000,Date.now()+31000);
      const matches = links.filter(link=>link.rel==='match');
      const mismatches = links.filter(link=>link.rel==='mismatch');
      const pass = (!matches.length || matches.some(link=>!link.different)) &&
        mismatches.every(link=>link.different);
      assert.equal(result.actual, pass ? 'PASS' : 'FAIL', JSON.stringify(links));
      assert.equal(shots,1,'all references must use one test image');
      count++;
    }
  }
  console.log('WPT reference combinations checked',count);
}
