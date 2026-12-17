// Alternate two offline runtimes on identical local HTML. Timings include
// process startup, layout, paint, PNG encoding and copying the CDP reply.
// node tools/profile-paint.mjs BEFORE_DIR AFTER_DIR [fixture.html ...]
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { colors } from './reference-png.mjs';
import { pixelDiff } from './compare-layout.mjs';

const [before, after, ...files] = process.argv.slice(2);
assert(before && after, 'Pass two runtime directories, each containing ks-engine and assets');
const dirs = [resolve(before), resolve(after)];
const width = 640, height = 360;
const cases = files.length ? files.map(f => [f, readFileSync(f, 'utf8')]) :
  ['to right', 'to right in hsl longer hue', 'in oklab', 'to right in lch', '45deg in oklab']
    .map(name => [name, `<!doctype html><style>body{margin:0;height:360px;background:linear-gradient(${name},red,blue)}</style>`]);

for (const [label, html] of cases) {
  const input = [
    {t:'commit', url:'https://fixture.invalid/', html, metrics:{width,height,deviceScaleFactor:1}},
    {t:'cdp', id:1, method:'Page.captureScreenshot', params:{format:'png'}},
  ].map(r => JSON.stringify(r) + '\n').join('');
  const trials = [[], []];
  const frames = [];
  for (let i=0; i<10; i++) {
    for (const j of i%2 ? [1,0] : [0,1]) {
      const dir = dirs[j];
      const start = performance.now();
      const output = execFileSync(join(dir,'ks-engine'), [join(dir,'assets')],
        {input, env:{}, timeout:15000, maxBuffer:4_000_000, encoding:'utf8'});
      trials[j].push(performance.now()-start);
      const reply = output.trim().split('\n').map(line => JSON.parse(line)).find(r => r.id===1);
      assert(reply?.result?.data, JSON.stringify(reply));
      const rgb = colors(Buffer.from(reply.result.data, 'base64'),width,height);
      frames[j] ??= rgb;
      assert(rgb.equals(frames[j]), `Unstable pixels in ${dir} for ${label} on trial ${i+1}`);
    }
  }
  const [beforeMs,afterMs] = trials.map(samples => {
    const sorted = samples.toSorted((a,b) => a-b);
    return (sorted[4]+sorted[5])/2;
  });
  const diff = pixelDiff(frames[1],frames[0],width,'after','before');
  console.log(JSON.stringify({label,beforeMs,afterMs,trials,...diff}));
  if (diff.differentPixels) process.exitCode = 1;
}
