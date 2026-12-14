// Run from the extracted archive or a checkout with the native host built.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { chromium } from 'playwright-core';

const host = spawn('./out/ks-serve', ['--port', '0'], {
  stdio: ['ignore', 'pipe', 'inherit'],
});
const lines = createInterface({ input: host.stdout });
host.on('error', () => lines.close());
let browser;
try {
  const { value: first } = await lines[Symbol.asyncIterator]().next();
  const endpoint = first?.match(/ws:\/\/\S+/)?.[0];
  if (!endpoint) throw new Error('Could not start out/ks-serve. Run ./tools/check-runtime from the browser directory.');
  browser = await chromium.connectOverCDP(endpoint);
  const page = await browser.newPage({ viewport: { width: 720, height: 360 } });
  await page.setContent(`<!doctype html>
    <style>
      body { margin: 0; background: #152244; color: white; font: 24px Arial; }
      main { margin: 64px; }
      h1 { font-size: 56px; margin: 0 0 12px; }
      button { margin-top: 40px; padding: 14px 28px; border: 0; border-radius: 25px;
               background: #57efc3; color: #152244; font: bold 20px Arial; }
    </style>
    <main>
      <h1>Goose Surf</h1>
      <div>My first local screenshot</div>
      <button onclick="this.textContent = 'Clicked!'">Click me</button>
    </main>`);
  await page.getByRole('button').click();
  await page.getByText('Clicked!').waitFor();
  await page.screenshot({ path: 'out/first.png' });
  console.log('Saved out/first.png');
} finally {
  lines.close();
  try { await browser?.close(); } finally { host.kill(); }
}
