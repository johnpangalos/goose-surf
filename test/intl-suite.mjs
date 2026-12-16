// Run each synchronous script in a new page. CDP is used only for the
// transport. The test and its declared harness files run in the page VM.
import {spawn} from 'node:child_process';
import {createRequire} from 'node:module';
import {createInterface} from 'node:readline';
import {homedir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {readFileSync} from 'node:fs';
import {ROOT} from './manifest.mjs';

export async function runIntl402(dir, tests, host, reference) {
  const deps = process.env.KITESURF_TEST_DEPS ?? join(homedir(), '.cache/kitesurf-goose-deps');
  const {chromium} = createRequire(join(deps, 'package.json'))('playwright-core');
  let child, browser;
  try {
    if (reference) {
      browser = await chromium.launch({executablePath: reference, headless: true});
    } else {
      const bin = host && dirname(resolve(host));
      const args = host ? ['--engine',join(bin,'ks-engine'),'--assets',join(bin,'assets')] : [join(ROOT,'host/ks-serve.mjs')];
      child = spawn(host || process.execPath, [...args, '--port','0'],
        {stdio:['ignore','pipe','inherit']});
      const lines = createInterface({input:child.stdout});
      const endpoint = await new Promise((resolve,reject) => {
        child.once('error',reject);
        child.once('exit',code => reject(new Error('Host exited before startup with code '+code)));
        lines.on('line',line => {
          const match = /ws:\/\/\S+/.exec(line);
          if (match) resolve(match[0]);
        });
      });
      browser = await chromium.connectOverCDP(endpoint);
    }
    const context = reference ? await browser.newContext() : browser.contexts()[0];
    const cache = new Map(), records = [];
    const include = name => {
      if (!cache.has(name)) cache.set(name, readFileSync(join(dir,name),'utf8'));
      return cache.get(name);
    };
    let next = 0;
    async function worker() {
      while (next < tests.length) {
        const i = next++, test = tests[i];
        const src = readFileSync(join(dir,'test',test.path),'utf8');
        const code = [test.onlyStrict ? '"use strict";' : '',...test.includes.map(include),src].join('\n');
        const page = await context.newPage();
        try {
          const result = await page.evaluate(source => {
            globalThis.$262 = {
              createRealm() {
                const f = document.createElement('iframe');
                document.body.appendChild(f);
                return {global:f.contentWindow, evalScript:s => f.contentWindow.eval(s)};
              }
            };
            try {
              (0,eval)(source);
              return 'PASS';
            } catch (e) {
              return 'FAIL ' + (e?.name || 'Error') + ': ' + (e?.message ?? e);
            }
          },code);
          // Tests can intentionally replace Array.prototype methods. A
          // primitive result avoids serializing an object through that realm.
          if (typeof result !== 'string' || (result !== 'PASS' && !result.startsWith('FAIL ')))
            throw new Error('Missing test result for ' + test.path);
          records[i] = [test.path,result === 'PASS' ? 'PASS' : {status:'FAIL',message:result.slice(5)}];
        } finally {
          await page.close();
        }
      }
    }
    await Promise.all(Array.from({length:4},worker));
    return Object.fromEntries(records);
  } finally {
    await browser?.close().catch(()=>{});
    child?.kill();
  }
}
