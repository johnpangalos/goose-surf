// Launch the browser with the isolated certificate store set up by http2-status.sh.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const deps = process.env.KITESURF_TEST_DEPS ?? join(process.env.HOME, '.cache/kitesurf-goose-deps');
const {chromium} = createRequire(deps + '/')('playwright-core');

export async function withBrowser(origin, certs, check) {
  const reference = process.argv.includes('--chromium');
  const host = reference ? null : spawn(process.env.KS_HOST || 'out/ks-serve', ['--port','0'], {
    env:{...process.env, KS_FIXTURE_ORIGINS:origin}, stdio:['ignore','pipe','inherit'],
  });
  let browser;
  try {
    if (reference) {
      browser = await chromium.launch({executablePath:process.env.CHROMIUM,
        env:{...process.env, HOME:join(certs,'home'), XDG_CONFIG_HOME:join(certs,'home/.config')}});
    } else {
      const [line] = await once(host.stdout,'data',{signal:AbortSignal.timeout(10000)});
      browser = await chromium.connectOverCDP(/ws:\S+/.exec(String(line))[0]);
    }
    await check(browser);
  } finally {
    await browser?.close();
    host?.kill();
  }
}
