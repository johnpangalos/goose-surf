// Visible cases for the r4-js tasks.
export default {
  'fetch-nocors-opaque': {
    'a cross-origin HTML answer is an opaque response': { serve: { '/c': ['text/html', '<!doctype html><p>x'] }, body: `
      const r = await fetch(location.origin.replace('127.0.0.1', 'localhost') + '/c', { mode: 'no-cors' });
      same([r.type, r.status, r.ok, r.url, r.body], ['opaque', 0, false, '', null]);` },
    'a POST answered with JSON resolves': { serve: { '/c': ['application/json', '{"a":1}'] }, body: `
      const r = await fetch(location.origin.replace('127.0.0.1', 'localhost') + '/c', { mode: 'no-cors', method: 'POST', body: 'ping' });
      same(r.type, 'opaque');
      same([...r.headers], []);` },
  },
  'eventsource-reconnect-cors': {
    'it reconnects after the stream ends': { serve: { '/e': ['text/event-stream', 'retry: 20\ndata: a\n\n'] }, body: `
      const e = new EventSource('/e'); const errors = []; let n = 0;
      e.onmessage = () => n++; e.onerror = () => errors.push(e.readyState);
      await until(() => n >= 3); e.close();
      same(errors.slice(0, 2), [0, 0]);` },
    'a cross-origin stream with CORS delivers': { serve: { '/e': ['text/event-stream', 'data: hi\n\n', { 'Access-Control-Allow-Origin': '*' }] }, body: `
      const o = location.origin.replace('127.0.0.1', 'localhost');
      const e = new EventSource(o + '/e');
      const m = await new Promise((r, n) => { e.onmessage = r; e.onerror = () => n(new Error('CHECK error event')); });
      e.close();
      same([m.data, m.origin], ['hi', o]);` },
  },
  'csp-fetch-violation-events': {
    'a blocked fetch fires the event': { path: '/c', serve: { '/c': ['text/html', '<p>', { 'Content-Security-Policy': "default-src 'self' 'unsafe-eval'" }] }, body: `
      const url = location.origin.replace('127.0.0.1', 'localhost') + '/a';
      let v; document.addEventListener('securitypolicyviolation', e => v = e);
      same(await rejects(fetch(url)), 'TypeError');
      await until(() => v);
      same([v.effectiveDirective, v.blockedURI, v.disposition], ['connect-src', url, 'enforce']);` },
    'a blocked image fires the event': { path: '/c', serve: { '/c': ['text/html', '<p>', { 'Content-Security-Policy': "img-src 'self'" }] }, body: `
      let v; document.addEventListener('securitypolicyviolation', e => v = e);
      new Image().src = location.origin.replace('127.0.0.1', 'localhost') + '/i.png';
      same((await until(() => v)).violatedDirective, 'img-src');` },
  },
  'opfs-sync-access-handle': {
    'a worker writes and reads back': { serve: { '/w.js': ['text/javascript', `(async () => {
      try {
        const d = await navigator.storage.getDirectory();
        const f = await d.getFileHandle('v', { create: true });
        const h = await f.createSyncAccessHandle();
        const wrote = h.write(new Uint8Array([1, 2, 3]));
        const out = new Uint8Array(8);
        const read = h.read(out, { at: 0 });
        const size = h.getSize();
        h.close();
        postMessage([wrote, read, size, [...out.slice(0, 3)], (await f.getFile()).size]);
      } catch (e) { postMessage(e.name + ': ' + e.message); }
    })();`] }, body: `
      const w = new Worker('/w.js');
      same(await new Promise(r => w.onmessage = e => r(e.data)), [3, 3, 3, [1, 2, 3], 3]);` },
  },
  'sw-navigation-preload': {
    'a navigation gets the preloaded response': { serve: {
      '/sw.js': ['text/javascript', `onactivate = e => e.waitUntil(registration.navigationPreload.enable().then(() => clients.claim()));
        onfetch = e => { if (e.request.mode === 'navigate') e.respondWith((async () => {
          const p = await e.preloadResponse;
          return new Response('<p>preload:' + (p ? await p.text() : 'none'), { headers: { 'content-type': 'text/html' } });
        })()); };`],
      '/n': ['text/html', 'net'] }, body: `
      await navigator.serviceWorker.register('/sw.js');
      await until(() => navigator.serviceWorker.controller);
      const f = await frame('/n');
      same(f.contentDocument.body.textContent, 'preload:net');` },
  },
  'import-map-integrity': {
    'a wrong hash stops import()': { serve: { '/m.js': ['text/javascript', 'export default 1;'] }, body: `
      const s = document.createElement('script'); s.type = 'importmap';
      s.textContent = JSON.stringify({ integrity: { '/m.js': 'sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=' } });
      document.head.append(s);
      same(await rejects(import('/m.js')), 'TypeError');` },
  },
};
