// Observe only the pinned Playwright case. The original spec owns the route,
// response, navigation and diagnostic assertion. Never save console contents.
import { writeFileSync } from 'node:fs';

export const refusalId = 'frame-hierarchy.spec.ts::should refuse to display x-frame-options:deny iframe';

export async function observeRefusal(page, server, use, file) {
  const counts = { refusals: 0, errorDiagnostics: 0, detached: 0, navigations: 0 };
  const report = { counts, stage: 'fixture' };
  const main = page.mainFrame();
  const destination = server.PREFIX + '/title.html';
  let child;
  page.on('console', message => {
    if (!/Refused to display/i.test(message.text())) return;
    counts.refusals++;
    if (message.page() === page && message.type() === 'error') counts.errorDiagnostics++;
  });
  page.on('framedetached', frame => { if (frame === child) counts.detached++; });
  page.on('framenavigated', frame => {
    if (frame === main && frame.url() === destination) counts.navigations++;
  });

  // The page fixture closes the page and clears its context after this returns.
  await use(page);
  try {
    report.stage = 'removal';
    counts.children = main.childFrames().length;
    [child] = main.childFrames();
    if (counts.children !== 1 || new URL(page.url()).origin !== new URL(destination).origin) return;
    const [, removed] = await Promise.all([
      page.waitForEvent('framedetached', { predicate: frame => frame === child, timeout: 5000 }),
      page.evaluate(() => {
        const node = document.querySelector('iframe');
        if (!node?.isConnected) return false;
        node.remove();
        return !node.isConnected && !document.querySelector('iframe');
      }),
    ]);
    report.nodeRemoved = removed;
    report.frameRemoved = child.isDetached() && main.childFrames().length === 0 && page.frames().length === 1;
    report.stage = 'navigation';
    const response = await page.goto(destination, { waitUntil: 'load', timeout: 5000 });
    report.status = response?.status();
    report.destinationLoaded = page.url() === destination && await page.title() === 'Woof-Woof';
    report.stage = 'complete';
  } catch (error) {
    // The caller requires completion and all counts. Preserve the failed
    // stage while letting the pinned fixture run its normal teardown.
    report.error = error.name;
  } finally {
    writeFileSync(file, JSON.stringify(report));
  }
}
