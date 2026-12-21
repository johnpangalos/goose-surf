// Run from the project root on Linux. Only generated, local content is loaded.
// node tools/bench-browser.mjs goose [static|script|startup|dom|app|compute|wasmValidation|wasmDecode|typedArrays|typedInputs|collation|array|collections|resize|motion|stream|paint|canvas|mixed|cards|sparse|separated|layers|children|masks|backdrop|lifetime|churn|resources|frames|live|http|scene]
// For matched local navigation and PNG checks see docs/navigation.md (stock navigation).
// CHROMIUM=/path/to/chrome-headless-shell node tools/bench-browser.mjs chromium
// KITESURF_WS=ws://127.0.0.1:8787/devtools/browser KITESURF_PID=... node tools/bench-browser.mjs kitesurf
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once, EventEmitter } from 'node:events';
import { readFileSync, readdirSync, realpathSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { colors } from './reference-png.mjs';

const env = process.env;
const deps = env.KITESURF_TEST_DEPS ?? join(env.HOME, '.cache/kitesurf-goose-deps');
const require = createRequire(join(deps, 'package.json'));
const { chromium } = require('playwright-core');

const target = process.argv[2] ?? 'goose';
const runs = Number(env.RUNS ?? 5);
assert(Number.isInteger(runs) && runs >= 1);
const workload = process.argv[3] ?? 'static';
const assetsPath = env.KS_ASSETS ?? 'out/assets';
const surfAssets = workload === 'navigation' ? realpathSync(assetsPath) : assetsPath;
assert(['static', 'script', 'startup', 'dom', 'app', 'compute', 'wasmValidation', 'wasmDecode', 'typedArrays', 'typedInputs', 'collation', 'array', 'collections', 'resize', 'motion', 'stream', 'paint', 'canvas', 'mixed', 'cards', 'sparse', 'separated', 'layers', 'children', 'masks', 'backdrop', 'effects', 'lifetime', 'churn', 'resources', 'frames', 'live', 'http', 'scene', 'navigation'].includes(workload));
const rows = 500;
const vars = Array.from({length: 250}, (_, i) => '--v' + i + ':' + (i + 1) + 'px;').join('');
const style = `<!doctype html><style>
  :root{${vars}}body{margin:0;font:14px Arial}
  main{width:720px}.row{height:var(--v23);background:#eee}
  .row:nth-child(odd){background:#ddd}
  .row span{display:inline-block;width:var(--v179)}
  .row b{color:#145} .row.selected{height:32px}
</style>`;
const html = ['script', 'startup', 'scene'].includes(workload) ? style + `<main></main><script>
  const list = document.querySelector('main');
  for (let i = 0; i < ${rows}; i++) {
    const row = document.createElement('div');
    row.className = 'row';
    const name = document.createElement('span');
    name.textContent = 'Item ' + i;
    const desc = document.createElement('b');
    desc.textContent = 'Details';
    row.append(name, desc);
    list.appendChild(row);
  }
</script>` : style + '<main>' + Array.from({length:rows}, (_, i) =>
  `<div class="row"><span>Item ${i}</span><b>Details</b></div>`).join('') + '</main>';

function processKiB(dir) {
  return Number(/^Pss:\s+(\d+)/m.exec(readFileSync(dir + '/smaps_rollup', 'utf8'))[1]);
}

// Linux proportional set size counts shared pages only once across processes.
const treeKiB = pid => treeSample(pid, null);

// With a CPU snapshot, total the runtime deltas of surviving threads.
// A prior page may exit during this iteration. Subtracting tree totals
// would incorrectly subtract all the work done by that earlier page.
function treeSample(pid, cpu, seen = new Set(), breakdown) {
  if (seen.has(pid)) return 0;
  seen.add(pid);
  const dir = '/proc/' + pid;
  let sum = 0;
  try {
    if (!cpu) sum = processKiB(dir);
    for (const tid of readdirSync(dir + '/task')) {
      let children;
      try {
        const task = dir + '/task/' + tid;
        if (cpu) {
          const ms = Number(readFileSync(task + '/schedstat', 'utf8').split(' ')[0]) / 1e6;
          const delta = ms - (cpu.get(tid) ?? 0);
          sum += delta;
          if (breakdown?.root === pid) breakdown.hostMs += delta;
          cpu.set(tid, ms);
        }
        children = readFileSync(task + '/children', 'utf8');
      }
      catch (e) { if (e.code === 'ENOENT' || e.code === 'ESRCH') continue; throw e; }
      for (const child of children.trim().split(/\s+/)) if (child) sum += treeSample(Number(child), cpu, seen, breakdown);
    }
  } catch (e) { if (e.code !== 'ENOENT' && e.code !== 'ESRCH') throw e; }
  return sum;
}

async function browserEndpoint(host, stream) {
  let output = '';
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('Endpoint timeout ' + output)), 15000);
      host.once('error', reject);
      host.once('exit', () => reject(new Error('Browser exited ' + output)));
      stream.on('data', function read(data) {
        output += data;
        const match = /ws:\/\/\S+(?=\s)/.exec(output);
        if (!match) return;
        stream.off('data', read);
        resolve(match[0]);
      });
    });
  } finally { clearTimeout(timer); }
}

const close = [];
async function launch(kind) {
  let host, server, browser, pid, profile, spawned, endpoint;
  close.push(async () => {
    try { await browser?.close(); }
    finally {
      if (host?.pid && host.exitCode === null && host.signalCode === null) {
        const exited = once(host, 'exit');
        host.kill();
        await exited;
      }
      if (profile) await rm(profile, {recursive:true, force:true, maxRetries:3});
      await server?.close();
    }
  });
  if (kind === 'firefox' && workload === 'navigation') {
    const { firefox } = require('playwright-core');
    server = await firefox.launchServer({host:'127.0.0.1'});
    browser = await firefox.connect(server.wsEndpoint());
    assert.equal(browser.version(), '159.0');
    return {context:await browser.newContext(), pid:server.process().pid};
  }
  if (kind === 'chromium' && workload !== 'startup' && workload !== 'navigation') {
    server = await chromium.launch({executablePath: env.CHROMIUM, chromiumSandbox: env.CHROMIUM_SANDBOX === '1', args: ['--remote-debugging-port=0', '--enable-automation']});
    const session = await server.newBrowserCDPSession();
    const info = await session.send('SystemInfo.getProcessInfo');
    pid = info.processInfo.find(p => p.type === 'browser').id;
    const cmd = await session.send('Browser.getBrowserCommandLine');
    const dir = cmd.arguments.find(a => a.startsWith('--user-data-dir=')).slice(16);
    // Playwright's pipe may be ready before Chromium publishes the TCP
    // endpoint. Wait for both lines before starting any measurements.
    const active = join(dir, 'DevToolsActivePort');
    let port, path;
    for (let attempt=0; attempt<200; attempt++) {
      try { [port,path] = readFileSync(active, 'utf8').trim().split('\n'); }
      catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (port && path) break;
      await new Promise(resolve => setTimeout(resolve,25));
    }
    assert(port && path, 'No Chromium endpoint in ' + active);
    endpoint = 'ws://127.0.0.1:' + port + path;
  } else {
    endpoint = env.KITESURF_WS;
    pid = Number(env.KITESURF_PID);
    let program, args;
    if (kind === 'chromium') {
      // Start both browsers directly. Polling DevToolsActivePort in the
      // warm benchmark would charge Chromium an arbitrary polling delay.
      profile = await mkdtemp(join(tmpdir(), 'ks-startup-'));
      program = env.CHROMIUM || chromium.executablePath();
      args = ['--headless', '--no-first-run', '--disable-background-networking',
              '--user-data-dir=' + profile, '--remote-debugging-port=0', 'about:blank'];
    } else if (kind === 'goose' || kind === 'baseline') {
      const engine = kind === 'goose' ? env.KS_ENGINE ?? 'out/ks-engine' : env.BASE_ENGINE;
      const assets = kind === 'goose' ? surfAssets : env.BASE_ASSETS;
      assert(engine && assets, 'A baseline requires BASE_ENGINE and BASE_ASSETS');
      const native = kind === 'goose' ? env.KS_HOST : env.BASE_HOST;
      program = native || process.execPath;
      args = [...(native ? [] : ['host/ks-serve.mjs']), '--port', '0', '--engine', engine, '--assets', assets];
    } else assert.equal(kind, 'kitesurf');
    if (program) {
      const chrome = kind === 'chromium';
      spawned = performance.now();
      host = spawn(program, args, {stdio:['ignore', 'pipe', chrome ? 'pipe' : 'inherit']});
      pid = host.pid;
      endpoint = await browserEndpoint(host, chrome ? host.stderr : host.stdout);
    }
  }
  if (workload === 'stream') {
    browser = await streamClient(endpoint);
    return {kind, stream:browser, pid, data:[], peak:0};
  }
  browser = await chromium.connectOverCDP(endpoint);
  const context = browser.contexts()[0] ?? await browser.newContext();
  return { kind, context, pid, spawned, data: [], peak: 0 };
}

// Measure callback cadence under synchronous layout reads. A timestamp
// cannot tell us whether the compositor actually presented a frame.
async function measureMotion(page) {
  await page.setContent('<style>div{width:80px;height:40px;position:absolute;top:50px;left:100px;background:red}</style>');
  const frames = await page.evaluate(async () => {
    const targets = Array.from({length:48}, () => {
      const el = document.createElement('div');
      document.body.append(el);
      el.animate({
        transform:['translateX(10px) rotate(0deg)', 'translateX(90px) rotate(360deg)'],
        opacity:[0.5, 1],
      }, {duration:2000, fill:'both', iterations:Infinity});
      return el;
    });
    const samples = [];
    for (let i = 0; i <= 60; i++) {
      await new Promise(resolve => requestAnimationFrame(t => {
        samples.push([t, document.timeline.currentTime, targets[0].getBoundingClientRect().x]);
        resolve();
      }));
    }
    return samples;
  });
  assert(frames.every(([t, timeline, x]) => t === timeline && Number.isFinite(x)));
  assert(new Set(frames.map(f => f[2])).size > 30, 'Animation did not advance');
  const gaps = frames.slice(1).map(([t], i) => t - frames[i][0]).sort((a,b) => a-b);
  assert(gaps[0] > 0, 'Non-increasing frame timestamps');
  return {medianIntervalMs:(gaps[29]+gaps[30])/2, p90IntervalMs:gaps[53]};
}

// Some CDP servers send a second attachedToTarget event to the top-level
// session when Playwright requests another session on its own page. Use
// one flattened session per page for all three browsers.
async function streamClient(endpoint) {
  const ws = new WebSocket(endpoint);
  await once(ws, 'open', {signal:AbortSignal.timeout(15000)});
  const pending = new Map(), events = new EventEmitter();
  let next = 0, active;
  const send = (method, params = {}, sessionId) => new Promise((resolve,reject) => {
    const id = ++next;
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error('Timed out waiting for '+method));
    }, 90000);
    pending.set(id, {resolve, reject, timeout});
    ws.send(JSON.stringify({id, method, params, sessionId}));
  });
  ws.onmessage = ({data}) => {
    const {id, result, error, method, sessionId, params} = JSON.parse(data);
    const call = pending.get(id);
    if (call) {
      pending.delete(id);
      clearTimeout(call.timeout);
      if (error) call.reject(new Error(error.message));
      else call.resolve(result);
    } else if (method && active && sessionId === active) events.emit(method, params);
  };
  ws.onclose = () => {
    for (const {timeout, reject} of pending.values()) {
      clearTimeout(timeout);
      reject(new Error('Disconnected while streaming'));
    }
    pending.clear();
  };
  return {
    close() { ws.close(); },
    async openPage(errors) {
      const {targetId} = await send('Target.createTarget',{url:'about:blank'});
      const {sessionId} = await send('Target.attachToTarget',{targetId, flatten:true});
      active = sessionId;
      const call = (method, params) => send(method, params, sessionId);
      events.on('Runtime.exceptionThrown', ({exceptionDetails}) => errors.push(exceptionDetails.text));
      await call('Runtime.enable');
      await call('Page.enable');
      // Start the document first. Kitesurf can otherwise defer the
      // override until the next document is written.
      await call('Runtime.evaluate', {expression:'document.readyState'});
      await call('Emulation.setDeviceMetricsOverride', {width:640,height:360,deviceScaleFactor:1,mobile:false});
      return {
        events, send:call,
        async evaluate(fn, value) {
          const {result, exceptionDetails} = await call('Runtime.evaluate', {
            expression:'('+fn+')('+JSON.stringify(value)+')', awaitPromise:true, returnByValue:true});
          assert(!exceptionDetails, exceptionDetails?.exception?.description || exceptionDetails?.text);
          return result.value;
        },
        async close() {
          active = undefined;
          events.removeAllListeners();
          await send('Target.closeTarget', {targetId});
        }
      };
    }
  };
}

// Count pictures received over CDP while script, style and layout advance.
// A binary counter in the image identifies the page frame even if the
// client receives duplicates. Decode after capture, outside the timed loop.
async function measureStream(cdp) {
  const count = Number(env.CAST_FRAMES ?? 180);
  assert(Number.isInteger(count) && count >= 32 && count <= 1023);
  const samples = [], acks = [], stages = [], ackMs = [];
  const profileStages = env.CAST_STAGE_PROFILE === '1';
  const clockOnly = env.CAST_CLOCK_ONLY === '1';
  assert(!(clockOnly && profileStages));
  const variant = env.CAST_CLOCK_VARIANT ?? 'full';
  assert(['full','no-animation','no-flush','translate-only','opacity-only'].includes(variant));
  assert(clockOnly || variant === 'full');
  let ackError;
  await cdp.evaluate(html => { document.open(); document.write(html); document.close(); }, `<!doctype html><style>
    body{margin:0;overflow:hidden;background:#fff}
    header{display:flex;height:24px}
    i{display:block;width:24px;height:24px}
    section{height:8px;background:#ff6500}
    b{position:absolute;width:50px;height:30px;background:#3a40ed}
  </style><header>${'<i></i>'.repeat(10)}</header><section></section>`);
  const onFrame = ({data, sessionId, metadata}) => {
    const at = performance.now();
    samples.push([at, data]);
    let ack = cdp.send('Page.screencastFrameAck', {sessionId});
    if (profileStages) {
      stages.push(metadata?.captureStages);
      ack = ack.then(() => { ackMs.push(performance.now() - at); });
    }
    acks.push(ack.catch(e => { ackError = e; }));
  };
  if (!clockOnly) cdp.events.on('Page.screencastFrame', onFrame);
  let timeline;
  try {
    if (!clockOnly) await cdp.send('Page.startScreencast', {format:'png', maxWidth:640, maxHeight:360, minFrameIntervalMs:16, ...(profileStages ? {profileStages} : {})});
    timeline = await cdp.evaluate(async ([count, variant]) => {
      const bits = [...document.querySelectorAll('i')], bar = document.querySelector('section');
      const cards = Array.from({length:48}, (_, i) => {
        const card = document.createElement('b');
        card.style.left = (8 + i % 8 * 80) + 'px';
        card.style.top = (44 + Math.floor(i / 8) * 52) + 'px';
        document.body.append(card);
        const keyframes = {};
        if (variant !== 'opacity-only') keyframes.transform = ['translateX(0px)', 'translateX(20px)'];
        if (variant !== 'translate-only') keyframes.opacity = [0.3,1];
        const anim = variant === 'no-animation' ? null :
          card.animate(keyframes, {duration:1000, iterations:Infinity, direction:'alternate', delay:-31*i});
        return {card, anim};
      });
      const times = [];
      for (let frame = 1; frame <= count; frame++) {
        await new Promise(resolve => requestAnimationFrame(time => {
          for (let bit = 0; bit < bits.length; bit++)
            bits[bit].style.background = frame & (1 << bit) ? '#000' : '#fff';
          bar.style.width = (40 + frame % 500) + 'px';
          const width = variant === 'no-flush' ? Number.parseInt(bar.style.width, 10) : bar.offsetWidth;
          const x = variant === 'no-flush' ? null : cards[0].card.getBoundingClientRect().x;
          times.push([time, document.timeline.currentTime, width, x]);
          resolve();
        }));
      }
      for (const {anim} of cards) anim?.pause();
      return times;
    }, [count, variant]);
  } finally {
    if (!clockOnly) {
      cdp.events.off('Page.screencastFrame', onFrame);
      await cdp.send('Page.stopScreencast');
    }
    await Promise.all(acks);
    if (ackError) throw ackError;
  }
  return () => {
    if (clockOnly) {
      verifyStreamTimeline(timeline, count, variant);
      return {callbacks:count, callbackFps:(count-1)*1000/(timeline.at(-1)[0]-timeline[0][0])};
    }
    const result = verifyStream(samples, timeline, count);
    if (!profileStages) return result;
    assert.equal(stages.length, ackMs.length);
    const fields = ['timerLateMs', 'captureMs', 'paintMs', 'encodeMs'];
    const values = Object.fromEntries(fields.map(key => [key, stages.map(stage => stage?.[key])]));
    values.ackRoundTripMs = ackMs;
    for (const [key, numbers] of Object.entries(values)) {
      assert(numbers.every(n => Number.isFinite(n) && n >= 0), 'Missing or invalid ' + key);
      numbers.sort((a,b) => a-b);
      result[key + 'P50'] = numbers[Math.floor(numbers.length / 2)];
      result[key + 'P95'] = numbers[Math.ceil(numbers.length * .95) - 1];
    }
    return result;
  };
}

function verifyStreamTimeline(timeline, count, variant = 'full') {
  assert.equal(timeline.length, count);
  assert(timeline.every(([t, clock, width], i) => t === clock && width === 40 + (i+1) % 500));
  if (variant === 'no-flush') assert(timeline.every(row => row[3] === null), 'Unexpected geometry read');
  else if (variant === 'no-animation' || variant === 'opacity-only')
    assert(timeline.every(row => row[3] === 8), 'A control without translation moved');
  else assert(new Set(timeline.map(row => row[3])).size > 10, 'Animation did not advance');
  assert(timeline.at(-1)[0] > timeline[0][0]);
}

function verifyStream(samples, timeline, count) {
  verifyStreamTimeline(timeline, count);
  const arrivals = [];
  let last = 0;
  for (const [at, data] of samples) {
    const rgb = colors(Buffer.from(data, 'base64'), 640, 360);
    let id = 0;
    for (let i=0; i<10; i++) if (rgb[3 * (12 * 640 + i * 24 + 12)] < 128) id |= 1 << i;
    if (!id) continue;
    assert(id >= last && id <= count, `Unexpected frame ${id} after ${last} (expected ${count} callbacks)`);
    const edge = 40 + id % 500;
    const color = x => rgb.readUIntBE(3 * (28 * 640 + x), 3);
    assert.equal(color(edge-2), 0xff6500, 'Progress bar too short');
    assert.equal(color(edge+2), 0xffffff, 'Progress bar too long');
    if (id > last) { arrivals.push([at, id]); last = id; }
  }
  assert(arrivals.length >= 3, 'Expected at least three advancing PNG frames, got ' + arrivals.length);
  const gaps = arrivals.slice(1).map(([at],i) => at - arrivals[i][0]).sort((a,b) => a-b);
  const span = arrivals.at(-1)[0] - arrivals[0][0];
  assert(span > 0 && timeline.at(-1)[0] > timeline[0][0]);
  const repeatedTime = timeline.slice(1).filter(([time],i) => time <= timeline[i][0]).length;
  return {callbacks:count, repeatedTime, distinct:arrivals.length, deliveredFps:(arrivals.length-1)*1000/span,
    callbackFps:(count-1)*1000/(timeline.at(-1)[0]-timeline[0][0]),
    p50GapMs:gaps[Math.floor((gaps.length-1)*0.5)], p95GapMs:gaps[Math.ceil(gaps.length*0.95)-1]};
}

// Seek rather than race a live clock. Every browser paints the same 14
// frames. The first two warm up the renderer and PNG encoder.
const nestedCards = ['layers','children','masks','backdrop','effects'].includes(workload);
async function animatedCards(page) {
  const nested = nestedCards ? `
    strong{display:block;position:absolute;left:8px;top:3px;transform:rotate(-7deg);opacity:.83;color:white;font:14px Arial;filter:saturate(.7)}
    canvas{position:absolute;top:26px;left:12px}
    ${workload === 'effects' ? `
      div{mix-blend-mode:screen;filter:drop-shadow(3px 4px 2px #1228)}
      div:nth-child(3n+2){mix-blend-mode:multiply;filter:blur(1.5px);background:#f86}
      div:nth-child(3n){clip-path:inset(1px round 18px);filter:saturate(1.4)}
      aside{position:absolute;width:135px;height:53px;border-radius:20px;
            backdrop-filter:blur(3px) contrast(160%);background:#0876}` : ''}
    ${workload === 'masks' ? 'strong{mask-image:linear-gradient(to right,#0003,black 70%)}' : ''}
    ${workload === 'backdrop' ? 'strong{transform:none;backdrop-filter:invert(.8)}' : ''}` : '';
  await page.setContent(`<style>body{margin:0;background:#112139}div{width:80px;height:60px;border-radius:20%;position:absolute;background:teal}${nested}</style>`);
  await page.evaluate(([scene,nested]) => {
    window.anims = Array.from({length:48}, (_, i) => {
      const el = document.createElement('div');
      el.style.left = 50 + 155 * (i % 8) + 'px';
      el.style.top = 42 + 125 * Math.floor(i / 8) + 'px';
      if (scene !== 'paint') {
        el.style.width = 80 + (i % 6) * 3 + 'px';
        el.style.borderRadius = 6 + (i % 6) * 7 + '%';
      }
      if (scene === 'cards' || scene === 'sparse' || scene === 'separated') el.innerHTML = '<span style="font:14px Arial;color:white">Snapshots</span>';
      if (nested) {
        el.innerHTML = '<strong>Track '+i+'</strong>';
        const c = document.createElement('canvas');
        c.width=56; c.height=23;
        const g=c.getContext('2d');
        g.fillStyle='orange';
        for (let j=0;j<7;j++) g.fillRect(8*j,0,6,(i+j*3)%23);
        el.append(c);
        if (i===10) window.chart=g;
      }
      document.body.append(el);
      if (i===10 && scene==='children') {
        window.caption=el.firstChild.animate({
          transform:['translateX(-4px) rotate(-8deg)','translateX(21px) rotate(17deg)'],
          opacity:[.35,1],
        },{duration:700,fill:'both'});
        window.caption.pause();
      }
      const a = el.animate({
        transform:['translateX(10px) rotate(0deg)', 'translateX(50px) rotate(360deg)'],
        opacity:[0.5, 1],
      }, {duration:2000, fill:'both', iterations:Infinity});
      a.pause();
      return a;
    });
    if (scene === 'effects') {
      // Fixed panels read the pixels behind both moving and stationary cards.
      for (const [left,top] of [[120,51],[384,192],[630,420]]) {
        const panel = document.createElement('aside');
        panel.style.left = left + 'px';
        panel.style.top = top + 'px';
        document.body.append(panel);
      }
    }
    if (scene === 'sparse' || scene === 'separated' || nested) {
      // Keep 46 cards fixed. Move two neighbours or two opposite corners.
      const second = scene === 'separated' ? window.anims.length - 1 : 1;
      for (let i=1; i<window.anims.length; i++) if (i !== second) window.anims[i].currentTime = 340;
      window.anims = [window.anims[0], window.anims[second]];
    }
  }, [workload,nestedCards]);
}

// Move a bar across a single 1000 × 640 canvas. Only two short strips of
// the image change. The transparency outside them still reveals the page.
async function measurePaint(page) {
  const canvas = workload === 'canvas';
  if (canvas) {
    await page.setContent('<style>body{margin:0;background:#112139}canvas{position:absolute;left:48px;top:48px}</style><canvas width=1000 height=640></canvas>');
    await page.evaluate(() => {
      const ctx = document.querySelector('canvas').getContext('2d');
      ctx.fillStyle = '#22bcaa';
      for (let i=1;i<=12;i++) ctx.fillRect(10, i*48, i*70, 18);
      window.drawBar = frame => {
        if (frame) ctx.clearRect(10+(frame-1)*60, 10, 64, 30);
        ctx.fillRect(10+frame*60, 10, 64, 30);
      };
    });
  } else await animatedCards(page);
  const times = [], seeks = [], screenshots = [], pngBytes = [];
  let first, last;
  for (let frame = 0; frame < 14; frame++) {
    const start = performance.now();
    if (canvas) await page.evaluate(f => window.drawBar(f), frame);
    else if (nestedCards) await page.evaluate(f=>{
      // Change one descendant in a stationary card, separate from both moving groups.
      if (window.caption) window.caption.currentTime=f*50;
      else {
        window.chart.clearRect(0,0,56,23);
        window.chart.fillStyle=f%2?'orange':'lime';
        window.chart.fillRect(f,1,24,16);
      }
      window.anims.forEach((a,i)=>a.currentTime=f*50+10*i);
    }, frame);
    else await page.evaluate(t => window.anims.forEach((a, i) => a.currentTime = t + 10 * i), frame * 50);
    const sought = performance.now();
    last = await page.screenshot();
    const end = performance.now();
    if (frame >= 2) {
      times.push(end - start);
      seeks.push(sought - start);
      screenshots.push(end - sought);
      pngBytes.push(last.length);
    }
    if (!frame) first = last;
  }
  // Check decoded pixels outside the timed section. The left edge of the
  // first box moves away from x=65. The canvas also keeps a fixed bar.
  const pixel = (rgb, x) => rgb.readUIntBE(3 * (1280 * 72 + x), 3);
  const before = colors(first, 1280, 800), after = colors(last, 1280, 800);
  assert.notEqual(pixel(before, 65), 0x112139);
  assert.equal(pixel(after, 65), 0x112139);
  if (canvas) {
    assert.equal(pixel(after, 845), 0x22bcaa);
    assert.equal(after.readUIntBE(3 * (1280 * 100 + 65), 3), 0x22bcaa);
  } else assert.notEqual(pixel(after, 110), 0x112139);
  if (nestedCards) {
    // The eleventh card is fixed at row two, column three.
    let changed=0;
    for (let y=148; y<250; y++) for (let x=346; x<490; x++) {
      const at=3*(y*1280+x);
      if (before.readUIntBE(at,3)!==after.readUIntBE(at,3)) changed++;
    }
    assert(changed>100, 'The stationary card did not update');
  }
  if (workload === 'effects') {
    // Movement shows through the first panel. The third panel and the
    // bottom two rows of filtered cards must stay unchanged.
    let changes = 0;
    for (let y=53; y<102; y++) for (let x=126; x<245; x++) {
      const at = 3 * (1280 * y + x);
      if (before.readUIntBE(at, 3) !== after.readUIntBE(at, 3)) changes++;
    }
    assert(changes > 100, 'The backdrop did not update');
    const from = 3 * 1280 * 400;
    assert(before.subarray(from).equals(after.subarray(from)), 'Stationary effects changed');
  }
  for (const samples of [times, seeks, screenshots, pngBytes]) samples.sort((a,b) => a-b);
  const mid = samples => (samples[5] + samples[6]) / 2;
  return {medianCaptureMs:mid(times), p90CaptureMs:times[10],
          medianSeekMs:mid(seeks), medianScreenshotMs:mid(screenshots), medianPngBytes:mid(pngBytes)};
}

async function measureRows(page, i, spawned) {
  const start = performance.now();
  await page.setContent(html);
  const height = await page.evaluate(() => document.querySelector('main').offsetHeight);
  const loaded = performance.now();
  assert.equal(height, rows * 24);
  const sum = workload === 'resize' ? await page.evaluate(() => {
    const main = document.querySelector('main');
    const last = main.lastElementChild;
    let total = 0;
    for (let j = 0; j < 20; j++) {
      main.style.width = j % 2 ? '720px' : '744px';
      total += last.offsetWidth + main.offsetHeight;
    }
    return total;
  }) : await page.evaluate(() => {
    const main = document.querySelector('main');
    let total = 0;
    for (let j = 0; j < 20; j++) {
      main.firstElementChild.className = j % 2 ? 'row' : 'row selected';
      total += main.offsetHeight;
    }
    return total;
  });
  const updated = performance.now();
  assert.equal(sum, rows * 24 * 20 + (workload === 'resize' ? 10 * (744 + 720) : 80));
  const png = await page.screenshot({type:'png'});
  const painted = performance.now();
  assert.equal(png.readUInt32BE(16), 1280);
  assert.equal(png.readUInt32BE(20), 800);
  if (!i) {
    const rgb = colors(png, 1280, 800);
    const pixel = (x, y) => rgb.readUIntBE(3 * (1280 * y + x), 3);
    assert.equal(pixel(650, 5), 0xdddddd);
    assert.equal(pixel(650, 29), 0xeeeeee);
    assert.equal(pixel(900, 5), 0xffffff);
    assert.equal(await page.evaluate(() => document.querySelector('main').lastElementChild.textContent), 'Item 499Details');
  }
  const startup = spawned === undefined ? {} : {startup:start-spawned};
  return {...startup, load: loaded-start, updates: updated-loaded, screenshot: painted-updated, total: painted-(spawned ?? start)};
}

// Keep the array reachable until the process tree has been sampled. Check
// each changed value and its two neighbors across the full index range.
// These three workloads stop before a screenshot. They separate script
// execution and DOM access from the cost of layout and PNG encoding.
async function measureScript(page) {
  const start = performance.now();
  await page.setContent('<!doctype html><main></main>');
  const result = await page.evaluate(task => {
    const main = document.querySelector('main');
    if (task === 'dom') {
      let count = 0;
      for (let round = 0; round < 5; round++) {
        main.textContent = '';
        for (let i = 0; i < 500; i++) {
          const row = document.createElement('div');
          row.className = 'row';
          const name = document.createElement('span');
          name.textContent = 'Item ' + i;
          const desc = document.createElement('b');
          desc.textContent = 'Details';
          row.append(name, desc);
          main.appendChild(row);
        }
        count += main.childNodes.length;
      }
      return [count, main.lastElementChild.textContent];
    }
    if (task === 'app') {
      const items = [];
      for (let id = 0; id < 500; id++) {
        items.push({id, title:'Row ' + id, score:(id * 73) % 500, active:id % 3 === 0});
      }
      for (const item of items) {
        const row = document.createElement('div');
        row.className = item.active ? 'row on' : 'row';
        row.setAttribute('data-id', String(item.id));
        const name = document.createElement('span');
        name.textContent = item.title;
        row.appendChild(name);
        main.appendChild(row);
      }
      let checksum = 0;
      const nodes = main.childNodes;
      for (let cycle = 0; cycle < 5; cycle++) {
        const sorted = items.filter(x => x.score >= 50).sort((a,b) => b.score - a.score || a.id - b.id);
        const top = sorted.slice(0,200);
        for (let i = 0; i < top.length; i++) {
          const row = nodes[i], item = top[i];
          row.className = (i + cycle) % 2 === 0 ? 'row active' : 'row';
          row.firstChild.textContent = item.title + ':' + (item.score + cycle);
          checksum += item.score;
        }
        const target = nodes[199];
        for (let i = 0; i < nodes.length; i++) {
          if (nodes[i] === target) { checksum += i; break; }
        }
      }
      return [nodes.length, checksum, nodes[0].className, nodes[0].textContent, nodes[199].textContent];
    }
    function sieve(n) {
      const flags = new Array(n + 1).fill(1);
      let count = 0;
      for (let i = 2; i <= n; i++) {
        if (!flags[i]) continue;
        count++;
        for (let j = i * i; j <= n; j += i) flags[j] = 0;
      }
      return count;
    }
    function score(rows) {
      let sum = 0;
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.active && r.kind === 'a') sum += r.x * r.y;
        else sum -= r.x;
      }
      return sum;
    }
    const rows = [];
    for (let i = 0; i < 1000; i++) rows.push({x:i, y:(i % 7) + 1, active:i % 2 === 0, kind:i % 3 ? 'a' : 'b'});
    let sum = 0;
    for (let i = 0; i < 50; i++) sum += score(rows);
    return [sieve(15000), sum];
  }, workload);
  const total = performance.now() - start;
  assert.deepEqual(result, {
    dom:[2500, 'Item 499Details'],
    app:[500, 400495, 'row active', 'Row 363:503', 'Row 100:304'],
    compute:[1754, 16509100]
  }[workload]);
  return {total};
}

// Sort mixed-script labels with accents and numbered suffixes. Vary the
// input each time so prior pairwise comparisons cannot answer a new run.
async function measureCollation(page, seed) {
  function labels(seed) {
    const names = ['Öster','Ada','Log','Goose','AI','Application','Ğör','Henri','Zeus','Ånd','çin',
      'Açaí','𐐒','ärger','Олег','Δίκη','aço','Basil','きん','李','ópera','Peter','Emma'];
    return Array.from({length:400}, (_, i) =>
      names[(i*213+seed) % names.length] + ((i*493+19) % 841) + ' ' + seed);
  }
  const input = labels(seed);
  const start = performance.now();
  const result = await page.evaluate(items => {
    return items.sort(new Intl.Collator('de-u-co-phonebk', {numeric:true}).compare);
  }, input);
  const total = performance.now()-start;
  assert.deepEqual(result, input.sort(new Intl.Collator('de-u-co-phonebk', {numeric:true}).compare));
  return {total};
}

async function measureArray(page) {
  const start = performance.now();
  const result = await page.evaluate(() => {
    const a = window.items = new Array(10000000).fill(1);
    for (let i=0; i<1024; ++i) a[3+i*9763] = i+2;
    let sum = 0;
    for (let i=0; i<1024; ++i) {
      const index = 3+i*9763;
      if (a[index-1] !== 1 || a[index+1] !== 1 || a[index] !== i+2) throw Error('Incorrect array value');
      sum += a[index];
    }
    return [a.length,a[0],a.at(-1),sum];
  });
  const total = performance.now()-start;
  assert.deepEqual(result,[10000000,1,1,1024*1027/2]);
  return {total};
}

// Compare a fixed NodeList and a live one over the same elements.
// Moving the first item changes every live index and leaves the snapshot alone.
async function measureCollections(page) {
  await page.setContent('<!doctype html><main>' + '<b></b>'.repeat(500) + '</main>');
  const start = performance.now();
  const result = await page.evaluate(() => {
    const parent = document.querySelector('main');
    const fixed = parent.querySelectorAll('b'), live = parent.childNodes;
    function find(nodes, node) {
      for (let i=0; i<nodes.length; i++) if (nodes[i] === node) return i;
      return -1;
    }
    let moves = 0, sum = 0;
    for (let i=0; i<2000; i++) {
      if (i%100 === 0) { parent.appendChild(parent.firstChild); moves++; }
      const index = i*47%500, target = fixed[index];
      const a = find(fixed, target), b = find(live, target);
      if (a !== index || b !== (index+500-moves)%500) throw Error('Incorrect collection index');
      sum += a;
    }
    return [fixed.length,live.length,moves,sum];
  });
  const total = performance.now()-start;
  assert.deepEqual(result,[500,500,20,499000]);
  return {total};
}

// Keep one input buffer live. A trailing custom section changes after each
// pair of calls without changing instructions. Its length is invalid on
// alternate pairs, so a failed parse also has to release the entire module.
async function measureWasmValidation(page) {
  await page.evaluate(() => {
    const leb = value => {
      const out = [];
      while (value >= 128) { out.push(128 | (value & 127)); value >>>= 7; }
      return [...out,value];
    };
    const section = (kind, data) => [kind,...leb(data.length),...data];
    const functions = 120;
    const body = [0,0x20,0];  // no locals, local.get 0
    for (let i=0; i<128; i++) body.push(0x41,i&63,0x6a);  // i32.const, i32.add
    body.push(0x0b);
    const code = [functions];
    for (let i=0; i<functions; i++) code.push(...leb(body.length),...body);
    const bytes = new Uint8Array([0,97,115,109,1,0,0,0,
      ...section(1,[1,0x60,1,0x7f,1,0x7f]),
      ...section(3,[functions,...new Array(functions).fill(0)]),
      ...section(7,[1,1,102,0,0]), ...section(10,code), ...section(0,[1,120,0])]);
    window.validateBatch = () => {
      for (let i=0; i<48; i++) {
        const valid = i % 2 !== 0;
        bytes[bytes.length-4] = valid ? 3 : 4;
        bytes[bytes.length-1] = i;
        for (let j=0; j<2; j++) {
          if (WebAssembly.validate(bytes) !== valid) throw Error('Wrong validation result at input '+i);
        }
      }
      return new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports.f(5);
    };
  });
  const start = performance.now();
  const result = await page.evaluate(() => window.validateBatch());
  const total = performance.now()-start;
  assert.equal(result,4037);
  return {total};
}

// Reconstruct 262,144 signed deltas, writing the decoded words to the
// second MiB of linear memory. The Wasm loop returns a rolling hash over
// every value. Check the hash and last stored word against a JS reference.
async function measureWasmDecode(page, seed) {
  const pattern = [seed + 1, -3, 5, 23, -8, 41, -241, 134, 169, -171, -7, 0, 3, 2, -44, 161];
  const count = 1 << 18;
  let sum = 0, hash = 0;
  for (let i=0; i<count; i++) {
    sum = (sum + pattern[i % pattern.length]) | 0;
    hash = Math.imul(hash ^ sum, 16777619);
  }
  const start = performance.now();
  await page.evaluate(({pattern, count}) => {
    const bytes = new Uint8Array([
      0,97,115,109,1,0,0,0,1,6,1,96,1,127,1,127,3,2,1,0,5,3,1,0,
      32,7,19,2,6,109,101,109,111,114,121,2,0,6,100,101,99,111,100,101,0,0,10,53,
      1,51,1,3,127,3,64,32,1,32,2,32,1,40,2,0,106,34,2,54,2,128,128,64,
      32,2,32,3,115,65,147,131,128,8,108,33,3,32,1,65,4,106,34,1,32,0,73,13,
      0,11,32,3,11
    ]);
    const { memory, decode } = new WebAssembly.Instance(new WebAssembly.Module(bytes)).exports;
    const words = new Int32Array(memory.buffer);
    words.set(pattern);
    for (let n=pattern.length; n<count; n*=2) words.copyWithin(n, 0, n);
    window.decodeDeltas = () => [decode(count * 4), words[2 * count - 1]];
  }, {pattern, count});
  const prepared = performance.now();
  const result = await page.evaluate(() => window.decodeDeltas());
  const end = performance.now();
  assert.deepEqual(result, [hash, sum]);
  return {total:end - start, setup:prepared - start, decode:end - prepared};
}

// Convert an unsigned sample block, retain the even results and verify their
// sum. Construction and both callback loops are included in the timing.
// Include source creation and check both ends of each new backing store.
async function measureTypedInputs(page, seed) {
  const count = 65536;
  const start = performance.now();
  const result = await page.evaluate(({count, seed}) => {
    const source = Array.from({length: count}, (_, i) => (i + seed) & 65535);
    let sum = 0;
    for (let i = 0; i < 5; i++) {
      const view = new Uint16Array(source);
      sum += view[0] + view[view.length - 1];
    }
    return sum;
  }, {count, seed});
  const total = performance.now() - start;
  assert.equal(result, 5 * ((seed & 65535) + ((seed - 1) & 65535)));
  return {total};
}

async function measureTypedArrays(page, seed) {
  const count = 65536;
  let check = 0;
  for (let i=0; i<count; i++) {
    const value = (i * 3 + seed) & 65535;
    if (!(value & 1)) check += value;
  }
  const start = performance.now();
  const result = await page.evaluate(({count, seed}) => {
    const samples = new Uint16Array(count);
    samples.fill(seed);
    const scaled = samples.map((x, i) => x + i * 3);
    const kept = scaled.filter(x => (x & 1) === 0);
    return [kept.length, kept.reduce((sum, x) => sum + x, 0), scaled[0], scaled[count - 1]];
  }, {count, seed});
  const total = performance.now() - start;
  assert.deepEqual(result, [count / 2, check, seed & 65535, (seed + (count - 1) * 3) & 65535]);
  return {total};
}

// The two Kitesurf endpoints can record an image or a display list. This
// measures delivery to the client, excluding replay and any later fetches.
async function measureScene(page, i, session, targets) {
  const {targetInfos} = await session.send('Target.getTargets');
  const pages = targetInfos.filter(t=>t.type==='page' && !targets.has(t.targetId));
  assert.equal(pages.length,1);
  const targetId = pages[0].targetId;
  await page.setContent(html);
  let prev, partial=0, encodedBytes=0;
  const times=[];
  const totalStart = performance.now();
  for (let j=0;j<60;j++) {
    await page.evaluate(x=>document.querySelectorAll('b')[x%24].textContent='Updated '+x,j);
    const start = performance.now();
    const r = await session.send('Kitesurf.recordScene',{targetId,inlineResources:true,allowPartial:true,
      ...(j ? {sinceSeq:prev,baseSeq:prev} : {})});
    const ms = performance.now()-start;
    assert(!r.error && !r.unchanged && r.sceneB64 && r.seq!==prev,r.error);
    if (r.partial) { assert.equal(r.baseSeq,prev); partial++; }
    if (j) times.push(ms);
    encodedBytes += r.resourceBatchB64.length+r.sceneB64.length;
    prev = r.seq;
  }
  const elapsed = performance.now()-totalStart;
  assert.equal(await page.evaluate(()=>document.querySelectorAll('b')[11].textContent),'Updated 59');
  return {total:elapsed,medianUpdateSceneMs:times.sort((a,b)=>a-b)[29],encodedBytes,partial};
}

async function measure(lane, i) {
  const { context, pid, data } = lane;
  const sample = () => pid ? treeKiB(pid) : null;
  // Sample during a separate, untimed iteration to keep /proc I/O out of latencies.
  let sampler, session;
  if (i > runs && pid) sampler = setInterval(() => { lane.peak = Math.max(lane.peak, sample()); }, 10);
  try {
    let targets;
    if (workload === 'scene') {
      session = await context.browser().newBrowserCDPSession();
      targets = new Set((await session.send('Target.getTargets')).targetInfos.map(t=>t.targetId));
    }
    const errors = [];
    const page = lane.stream ? await lane.stream.openPage(errors) : await context.newPage();
    if (lane.stream) {
      // The metrics override can be acknowledged while the compositor
      // still has the initial 800x600 surface. Give it a paint before
      // starting the cast, outside the measured CPU and frame intervals.
      const size = await page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve([innerWidth, innerHeight])))));
      assert.deepEqual(size, [640, 360], lane.kind + ' screencast viewport');
    } else {
      await page.setViewportSize({width:1280, height:workload==='scene' ? 720 : 800});
      page.on('pageerror', e => errors.push(e.message));
    }
    const run = {scene:measureScene, motion:measureMotion, stream:measureStream, paint:measurePaint, canvas:measurePaint, mixed:measurePaint, cards:measurePaint, sparse:measurePaint, separated:measurePaint, layers:measurePaint, children:measurePaint, masks:measurePaint, backdrop:measurePaint, effects:measurePaint, static:measureRows, script:measureRows, dom:measureScript, app:measureScript, compute:measureScript, wasmValidation:measureWasmValidation, wasmDecode:measureWasmDecode, typedArrays:measureTypedArrays, typedInputs:measureTypedInputs, collation:measureCollation, array:measureArray, collections:measureCollections, resize:measureRows}[workload];
    const cpu = env.CPU_TIME === '1' && pid ? new Map() : null;
    // A fresh launch includes all CPU time from process creation through
    // the first PNG. The other workloads start with an existing page.
    if (cpu && workload !== 'startup') treeSample(pid, cpu);
    const measured = workload === 'startup'
      ? await measureRows(page, i, lane.spawned)
      : await run(page, i, session, targets);
    const breakdown = cpu && lane.stream ? {root:pid, hostMs:0} : undefined;
    const cost = cpu && treeSample(pid, cpu, new Set(), breakdown);
    const times = lane.stream ? measured() : measured;
    if (cpu) times.cpuMs = cost;
    if (breakdown) times.hostCpuMs = breakdown.hostMs;
    assert.deepEqual(errors, []);
    const pss = sample();
    if (pid) assert(pss > 0, 'No browser memory sample available');
    lane.peak = Math.max(lane.peak, pss);
    const result = {...times, pss};
    if (i && i <= runs) data.push(result);
    if (env.VERBOSE) console.error(result);
    await page.close();
  } finally { clearInterval(sampler); await session?.detach(); }
}

// Use a fresh loopback URL for each same-origin document. Measure retained
// process-tree memory after each batch, without forcing a collection.
// Record process memory first, then collect and inspect the page VM in
// diagnostic runs. Keep normal measurements free of extra CDP traffic.
async function heapSampler(context, page, mode = env.HEAP_STATS === '1' ? 'forced' : 'off') {
  assert(['off', 'normal', 'forced'].includes(mode));
  if (mode === 'off') return null;
  assert.equal(target, 'goose', 'Heap profiling requires the Goose target');
  const session = await context.newCDPSession(page);
  const {targetInfo:{targetId}} = await session.send('Target.getTargetInfo');
  return {
    async read() {
      if (mode === 'forced') await session.send('Kitesurf.boaForceCollect',{targetId});
      return session.send('Kitesurf.getMemoryStats',{targetId});
    },
    close: () => session.detach()
  };
}

// Four documents keep their handlers and state. Four others repeatedly
// navigate in place. Check every load and sample the composited pixels.
async function measureLiveFrames({kind, context, pid}) {
  assert(pid, 'Frame measurements require a browser PID');
  const batches = Number(env.BATCHES ?? 6);
  const interval = Number(env.HEAP_EVERY ?? 1);
  assert(Number.isSafeInteger(batches) && batches > 0);
  assert(Number.isSafeInteger(interval) && interval > 0);
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    const match = /^\/frame\?(\d+)$/.exec(request.url);
    if (!match) {
      response.end('<!doctype html><style>body{margin:0}iframe{position:absolute;top:0;width:96px;height:40px;border:0}</style><body></body>');
      return;
    }
    const id = Number(match[1]);
    response.end(`<!doctype html><style>
      body{margin:0}.bar${id}{width:${20+id%50}px;height:12px;background:rgb(17,${id%211},119)}
      </style><div class="bar${id}"></div><output></output>
      <script>
        let count = 0;
        document.addEventListener('tick', () => {
          document.querySelector('output').textContent = '${id}#' + ++count;
        });
      </script>`);
  });
  const page = await context.newPage(), data = [];
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    await page.setViewportSize({width:800,height:64});
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    const heap = await heapSampler(context, page);
    // Sample the browser separately from the Playwright client and fixture
    // server. Threads that exit before the second snapshot are excluded.
    const cpu = env.CPU_TIME === '1' ? new Map() : null;
    if (cpu) treeSample(pid, cpu);
    for (let batch=0;batch<=batches;batch++) {
      const start = performance.now();
      const names = await page.evaluate(async batch => {
        await Promise.all(Array.from({length:batch ? 4 : 8},(_,j) => new Promise(resolve => {
          const i = batch ? j+4 : j;
          const frame = batch ? document.body.children[i] : document.createElement('iframe');
          frame.onload = () => resolve(true);
          frame.src = '/frame?' + (batch*4+i);
          if (!batch) {
            frame.style.left = i*100 + 'px';
            document.body.append(frame);
          }
        })));
        return Array.from(document.body.children, frame => {
          const doc = frame.contentDocument;
          doc.dispatchEvent(new Event('tick'));
          return [doc.querySelector('output').textContent,doc.querySelector('div').offsetWidth];
        });
      },batch);
      const ms = performance.now()-start;
      for (let i=0;i<8;i++) {
        const id = i<4 ? i : batch*4+i;
        assert.deepEqual(names[i],[id+'#'+(i<4 ? batch+1 : 1),20+id%50]);
      }
      if (batch%50 === 0 || batch === batches) {
        const rgb = colors(await page.screenshot(),800,64);
        for (let i=0;i<8;i++) {
          const id = i<4 ? i : batch*4+i;
          const p = (800*5+i*100+20+id%50)*3;
          assert.deepEqual([...rgb.subarray(p-3,p+3)], [17,id%211,119,255,255,255]);
        }
      }
      const sample = {replaced:batch*4,ms,pss:treeKiB(pid),host:processKiB('/proc/' + pid)};
      assert(sample.pss > 0);
      if (heap && (batch%interval === 0 || batch === batches)) {
        sample.heap = await heap.read();
        assert.equal(sample.heap.liveRealms, 9, 'parent plus eight current documents');
      }
      data.push(sample);
    }
    const cpuMs = cpu ? treeSample(pid, cpu) : undefined;
    if (heap) await heap.close();
    console.log(JSON.stringify({kind,workload:'live',unit:'KiB',cpuMs,data}));
  } finally {
    server.close();
    await page.close();
  }
}

async function measureFrames({kind, context, pid}) {
  assert(pid, 'Frame measurements require a browser PID');
  const batches = Number(env.BATCHES ?? 6);
  assert(Number.isSafeInteger(batches) && batches > 0);
  const varied = env.VARIED_FRAMES === '1';
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    const match = varied && /^\/frame\?(\d+)$/.exec(request.url);
    if (match) {
      // The URL, identifiers, style rule and script source all change.
      const id = match[1];
      response.end(`<!doctype html><meta charset="utf-8">
        <style>.entry${id}{width:${20+id%50}px}</style>
        <div class="entry${id}"></div>
        <script>
          function render${id}(item) {
            item.textContent = 'frame ${id}';
            return getComputedStyle(item).width;
          }
          document.title = render${id}(document.querySelector('.entry${id}'));
        </script>`);
      return;
    }
    if (varied) {
      response.end('<!doctype html><meta charset="utf-8"><style>iframe{position:absolute;visibility:hidden;width:96px;height:40px}</style><body></body>');
      return;
    }
    response.end('<!doctype html><meta charset="utf-8"><style>iframe{display:none}</style><body></body>');
  });
  const beforeOpenPss = treeKiB(pid);
  const page = await context.newPage(), data = [];
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    await page.goto('http://127.0.0.1:' + server.address().port + '/');
    const heap = await heapSampler(context, page, env.FRAME_HEAP_MODE);
    const heapEvery = Number(env.FRAME_HEAP_EVERY ?? 1);
    assert(Number.isSafeInteger(heapEvery) && heapEvery > 0);
    if (heap) data.push({removed:0,pss:treeKiB(pid),host:processKiB('/proc/' + pid),heap:await heap.read()});
    for (let batch=0;batch<batches;batch++) {
      const start = performance.now();
      const names = await page.evaluate(([batch, varied]) => Promise.all(Array.from({length:6},(_,i) =>
        new Promise(resolve => {
          const frame = document.createElement('iframe');
          frame.src = '/frame?' + (batch*6+i);
          frame.onload = () => {
            const doc = frame.contentDocument;
            const name = varied ? [doc.title, doc.querySelector('div')?.textContent] : doc.characterSet;
            frame.remove();
            resolve(name);
          };
          document.body.append(frame);
        })
      )),[batch,varied]);
      const ms = performance.now()-start;
      if (varied) assert.deepEqual(names,Array.from({length:6},(_,i) => [20+(batch*6+i)%50+'px','frame '+(batch*6+i)]));
      else assert.deepEqual(names,Array(6).fill('UTF-8'));
      const pss = treeKiB(pid);
      assert(pss > 0);
      const sample = {removed:(batch+1)*6,ms,pss,host:processKiB('/proc/' + pid)};
      if (heap && ((batch + 1) % heapEvery === 0 || batch + 1 === batches))
        sample.heap = await heap.read();
      data.push(sample);
    }
    if (heap) await heap.close();
    await page.close();
    // Give tab/process teardown time to settle without forcing collection.
    await new Promise(resolve => setTimeout(resolve,250));
    const afterClosePss = treeKiB(pid);
    assert(beforeOpenPss > 0 && afterClosePss > 0);
    console.log(JSON.stringify({kind,workload:varied?'variedFrames':'frames',unit:'KiB',beforeOpenPss,afterClosePss,data}));
  } finally {
    server.close();
    if (!page.isClosed()) await page.close();
  }
}

// Exercise transport, decoding and eviction as well as document replacement.
// A fresh origin and a distinct path prevent hits on a previous response.
async function measureHTTP({kind, context, pid}) {
  assert(pid, 'HTTP measurements require a browser PID');
  const payload = 'a'.repeat(32768);
  const server = createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    response.end('<p id=x>' + request.url.slice(1) + '</p><!--' + payload + '-->');
  });
  const page = await context.newPage(), data = [];
  try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const base = 'http://127.0.0.1:' + server.address().port + '/';
    for (let count = 1; count <= 80; ++count) {
      await page.goto(base + count);
      assert.equal(await page.evaluate(() => document.getElementById('x').textContent), String(count));
      if (count % 10 === 0) {
        const host = processKiB('/proc/' + pid);
        const pss = treeKiB(pid);
        assert(host > 0 && pss > 0);
        data.push({count, host, pss});
      }
    }
    console.log(JSON.stringify({kind, workload:'http', unit:'KiB', data}));
  } finally {
    server.close();
    await page.close();
  }
}

// Take samples in a single tab, keeping the browser and the client alive.
// Navigate between workloads so the next series starts in a fresh document.
// Each batch keeps one object from the first batch and drops the rest.
async function measureChurn({kind, context, pid}) {
  assert(pid, 'Churn measurements require a browser PID');
  const page = await context.newPage();
  const batches = Number(env.BATCHES ?? 30);
  assert(Number.isSafeInteger(batches) && batches > 0);
  try {
    const stages = workload === 'resources' ? ['bitmap', 'image', 'instance', 'import', 'shared', 'callback', 'background', 'pixels'] : ['bytes', 'dom', 'code', 'wasm', 'canvas'];
    if (env.STAGE) assert(stages.includes(env.STAGE), 'Unknown stage for ' + workload);
    for (const stage of stages) {
      if (env.STAGE && stage !== env.STAGE) continue;
      if (stage === 'background' || stage === 'pixels') await page.setViewportSize({width:320,height:200});
      await page.goto('data:text/html,<main></main>');
      if (workload === 'resources') {
        const ready = await page.evaluate(async stage => {
          if (['instance','import','shared','callback'].includes(stage)) {
            if (typeof WebAssembly !== 'object') return false;
            const source = stage === 'import' ? [2,10,1,3,101,110,118,1,109,2,0,1] :
              stage === 'callback' ? [1,4,1,96,0,0,2,9,1,3,101,110,118,1,102,0,0,5,3,1,0,4] : [5,3,1,0,4];
            window.moduleUnderTest = new WebAssembly.Module(new Uint8Array([
              0,97,115,109,1,0,0,0,...source,7,5,1,1,109,2,0]));
          } else {
            if (stage === 'bitmap' && typeof createImageBitmap !== 'function') return false;
            const c = document.createElement('canvas');
            c.width = 320; c.height = 200;
            const ctx = window.testContext = c.getContext('2d');
            ctx.fillStyle = '#13579b'; ctx.fillRect(0,0,320,200);
            window.imageURL = c.toDataURL();
            if (stage === 'background' || stage === 'pixels') {
              window.tile = document.querySelector('main');
              tile.style.cssText = 'width:320px;height:200px';
            }
            window.imageBlob = await new Promise(resolve => c.toBlob(resolve));
          }
          return true;
        }, stage);
        if (!ready) {
          console.log(JSON.stringify({kind, workload, stage, unavailable:true}));
          continue;
        }
      }
      const heap = await heapSampler(context, page);
      const data = [];
      for (let i=0; i<batches; ++i) {
        const result = workload === 'resources' ? await page.evaluate(async ([stage,i]) => {
          if (stage === 'background' || stage === 'pixels') {
            for (let j=0; j<4; j++) {
              if (stage === 'pixels') {
                const index = 4*i+j;
                testContext.fillStyle = 'rgb('+(index%256)+','+((index>>8)%256)+',42)';
                testContext.fillRect(0,0,2,2);
                window.imageURL = testContext.canvas.toDataURL();
              }
              tile.style.backgroundImage = 'url("' + imageURL + '#' + (4*i+j) + '")';
              if (tile.offsetWidth !== 320) return false;
            }
            return true;
          }
          if (['import','shared','callback'].includes(stage)) {
            for (let j=0; j<4; j++) {
              const m = stage === 'shared' ? new WebAssembly.Memory({initial:4,maximum:6,shared:true}) :
                new WebAssembly.Instance(moduleUnderTest, {env: stage === 'import'
                  ? {m:new WebAssembly.Memory({initial:4})} : {f(){}}}).exports.m;
              new Uint8Array(m.buffer).fill(42);
              if (!i && !j) window.firstItem = m;
            }
            return new Uint8Array(firstItem.buffer)[239000] === 42;
          }
          for (let j=0; j<6; j++) {
            let item;
            if (stage === 'instance') {
              item = new WebAssembly.Instance(window.moduleUnderTest);
              new Uint8Array(item.exports.m.buffer).fill(42);
            } else if (stage === 'bitmap') {
              item = await createImageBitmap(window.imageBlob);
            } else {
              item = new Image();
              item.src = window.imageURL + '#' + (6*i+j);
              await item.decode();
            }
            if (!i && !j) window.firstItem = item;
          }
          if (stage === 'instance') return new Uint8Array(window.firstItem.exports.m.buffer)[239000] === 42;
          const ctx = window.testContext;
          ctx.clearRect(0,0,320,200);
          ctx.drawImage(window.firstItem,0,0);
          return ctx.getImageData(22,31,1,1).data[0] === 19;
        }, [stage,i]) : await page.evaluate(([stage,i]) => {
          let count = 0;
          const keep = (j,obj) => { if (!i && !j) window.firstItem = obj; };
          if (stage === 'bytes') {
            for (let j=0; j<20; j++) {
              const v = new Uint8Array(65536+((i*3+j)%7)*1024);
              v[17] = j; v[1024] = j;
              count += v[17];
              keep(j,v);
            }
            return count === 190 && window.firstItem[1024] === 0;
          }
          if (stage === 'dom') {
            const root = document.querySelector('main');
            root.replaceChildren();
            for (let j=0; j<300; j++) {
              const e = document.createElement('span');
              e.className = 'item'; e.textContent = 'row '+j;
              root.appendChild(e);
              keep(j,e);
            }
            return root.childElementCount === 300 && window.firstItem.textContent === 'row 0';
          }
          if (stage === 'code') {
            for (let j=0; j<40; j++) {
              const f = new Function('v','return v + '+(i*40+j));
              count += f(j);
              keep(j,f);
            }
            return count === 1600*i+1560 && window.firstItem(42) === 42;
          }
          if (stage === 'wasm') {
            if (typeof WebAssembly !== 'object') return 'unavailable';
            for (let j=0; j<12; j++) {
              const m = new WebAssembly.Memory({initial:1});
              const v = new Uint8Array(m.buffer);
              v[17] = j; v[1024] = j;
              count += v[1024];
              keep(j,m);
            }
            return count === 66 && window.firstItem.buffer.byteLength === 65536;
          }
          for (let j=0; j<5; j++) {
            const c = document.createElement('canvas');
            c.width = 320; c.height = 200;
            c.getContext('2d').fillRect(0,0,320,200);
            count += c.height;
            keep(j,c);
          }
          return count === 1000 && window.firstItem.getContext('2d').getImageData(0,0,1,1).data[3] === 255;
        }, [stage,i]);
        if (result === 'unavailable') break;
        assert.equal(result,true,stage);
        if (stage === 'background' || stage === 'pixels') {
          // Screenshot requests can race asynchronous image decoding.
          const index = 4*i+3, expected = ((index%256)<<16) + (index&0xff00) + 42;
          let center, corner;
          for (let attempt=0; attempt<5; attempt++) {
            if (attempt) await new Promise(resolve => setTimeout(resolve,25));
            const rgb = colors(await page.screenshot(),320,200);
            center = rgb.readUIntBE(3*(320*32+32),3);
            corner = rgb.readUIntBE(3*(320*8+8),3);
            if (center === 0x13579b && (stage !== 'pixels' || corner === expected)) break;
          }
          assert.equal(center,0x13579b);
          if (stage === 'pixels') assert.equal(corner,expected);
        }
        if (!i || (i+1)%10 === 0 || i+1 === batches) {
          const pss = treeKiB(pid);
          assert(pss > 0);
          const sample = {batch:i+1,pss};
          if (heap) sample.heap = await heap.read();
          data.push(sample);
        }
      }
      if (heap) await heap.close();
      console.log(JSON.stringify({kind, workload, stage, unit:'KiB', data}));
    }
  } finally { await page.close(); }
}

async function measureLifetime({kind, context, pid}) {
  assert(pid, 'Lifetime measurements require a browser PID');
  const page = await context.newPage();
  const data = [];
  const sample = (stage, count) => {
    const pss = treeKiB(pid);
    assert(pss > 0);
    data.push({stage, count, pss});
  };
  try {
    await page.setContent('<main></main>');
    await page.evaluate(() => {
      window.spin = start => {
        let total = 0;
        for (let i=0; i<5000; i++) total += ('' + (start+i)).padStart(512, '0').length;
        return total;
      };
    });
    for (let i=0; i<100; i++) {
      assert.equal(await page.evaluate(start => window.spin(start), i*5000), 2560000);
      if (i%20 === 19) sample('paddedStrings', (i+1)*5000);
    }
    const navigations = Number(env.NAVIGATIONS ?? 100);
    assert(Number.isSafeInteger(navigations) && navigations > 0);
    const interval = Math.ceil(navigations / 5);
    for (let i=1; i<=navigations; i++) {
      await page.goto('data:text/html,' + encodeURIComponent('<p id="step">' + i + '</p>'));
      assert.equal(await page.evaluate(() => document.getElementById('step').textContent), String(i));
      if (i%interval === 0 || i === navigations) sample('navigations', i);
    }
    console.log(JSON.stringify({kind, workload:'lifetime', unit:'KiB', data}));
  } finally { await page.close(); }
}

function report({kind, data, peak}) {
  const median = {};
  for (const key of Object.keys(data[0])) {
    const values = data.map(d => d[key]).sort((a,b) => a-b);
    const mid = Math.floor(values.length / 2);
    median[key] = values[mid] === null ? null : runs % 2 ? values[mid] : (values[mid - 1] + values[mid]) / 2;
  }
  console.log(JSON.stringify({kind, workload, runs, median, peakSampleKiB: peak || null, data}));
}

try {
  const kinds = target === 'compare' ? ['goose', 'chromium', 'kitesurf']
    : target === 'stock-paired' ? ['baseline', 'goose', 'chromium']
    : target === 'stock' ? ['goose', 'chromium']
    : target === 'paired' ? ['baseline', 'goose'] : [target];
  if (target === 'compare' && env.BASE_ENGINE) kinds.unshift('baseline');
  if (workload === 'scene' && kinds.includes('chromium')) {
    assert(target==='compare','recordScene requires Goose or Kitesurf');
    kinds.splice(kinds.indexOf('chromium'),1);
  }
  if (workload === 'navigation') {
    assert.equal(target, 'stock', 'Use stock navigation for a fresh local reference and Surf');
    const { navigation } = await import('./navigation.mjs');
    await navigation({launch, stop:() => close.pop()(), treeSample, runs, assets:surfAssets,
      playwright:require('playwright-core/package.json').version});
  } else if (workload === 'startup') {
    // The upstream endpoint is already running. A comparable fresh launch
    // requires control over the process and its lifetime.
    assert(target !== 'kitesurf', 'The upstream Kitesurf host is already running');
    const fresh = kinds.filter(kind => kind !== 'kitesurf').map(kind => ({kind, data:[], peak:0}));
    for (let i = 0; i <= runs; i++) {
      for (let j = 0; j < fresh.length; j++) {
        const group = fresh[(i + j) % fresh.length];
        try {
          const lane = await launch(group.kind);
          await measure(lane, i);
          if (i) {
            group.data.push(lane.data[0]);
            group.peak = Math.max(group.peak, lane.peak);
          }
        } finally { await close.pop()(); }
      }
    }
    for (const group of fresh) report(group);
  } else await runWarm(kinds);
} finally {
  await Promise.all(close.map(stop => stop()));
}

async function runWarm(kinds) {
  const lanes = [];
  for (const kind of kinds) lanes.push(await launch(kind));
  if (workload === 'http') {
    for (const lane of lanes) await measureHTTP(lane);
  } else if (workload === 'live') {
    for (const lane of lanes) await measureLiveFrames(lane);
  } else if (workload === 'frames') {
    for (const lane of lanes) await measureFrames(lane);
  } else if (workload === 'churn' || workload === 'resources') {
    for (const lane of lanes) await measureChurn(lane);
  } else if (workload === 'lifetime') {
    for (const lane of lanes) await measureLifetime(lane);
  } else {
    // Rotate which browser goes first to spread out changes in machine load.
    for (let i = 0; i <= runs + 1; i++) {
      for (let j = 0; j < lanes.length; j++) {
        const lane = lanes[(i + j) % lanes.length];
        try { await measure(lane, i); }
        catch (cause) { throw new Error(`${lane.kind} ${workload} trial ${i} failed`, {cause}); }
      }
    }
    for (const lane of lanes) report(lane);
  }
}
