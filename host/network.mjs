// Page-initiated HTTP: redirects, cookies, interception, CDP Network events.
import { AsyncLocalStorage } from 'node:async_hooks';
import { subscribe } from 'node:diagnostics_channel';

// How many body bytes a fetch received, before decompression.
const fetching = new AsyncLocalStorage(), counters = new WeakMap();
subscribe('undici:request:create', ({ request }) => { const c = fetching.getStore(); if (c) counters.set(request, c); });
subscribe('undici:request:bodyChunkReceived', ({ request, chunk }) => { const c = counters.get(request); if (c) { c.bytes += chunk.length; c.framing += chunk.length.toString(16).length + 4; } });

const MAX_REDIRECTS = 20;
const MAX_BODY = 64 * 1024 * 1024;
const KEEP_BODIES = 200;
const TYPES = { document: 'Document', stylesheet: 'Stylesheet', image: 'Image', script: 'Script', fetch: 'Fetch', xhr: 'XHR', eventsource: 'EventSource', worker: 'Script' };
const ACCEPT = {
  document: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  stylesheet: 'text/css,*/*;q=0.1', image: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
};
// Headers a page may not set.
const FORBIDDEN = /^(accept-charset|accept-encoding|access-control-request-.*|connection|content-length|cookie2?|date|dnt|expect|host|keep-alive|origin|referer|set-cookie|te|trailer|transfer-encoding|upgrade|via|proxy-.*|sec-.*)$/i;

const errorText = e => {
  const code = e?.cause?.code ?? e?.code;
  if (code === 'ECONNREFUSED') return 'net::ERR_CONNECTION_REFUSED';
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') return 'net::ERR_NAME_NOT_RESOLVED';
  if (code === 'ECONNRESET' || code === 'UND_ERR_SOCKET') return 'net::ERR_CONNECTION_RESET';
  if (code === 'ETIMEDOUT' || code === 'UND_ERR_CONNECT_TIMEOUT') return 'net::ERR_CONNECTION_TIMED_OUT';
  if (/CERT|SIGNED|SSL|TLS/.test(String(code))) return 'net::ERR_CERT_AUTHORITY_INVALID';
  if (e?.name === 'AbortError') return 'net::ERR_ABORTED';
  return 'net::ERR_FAILED';
};
// The Referer a policy lets a document at `from` send to `target`.
const refererFor = (policy, from, target) => {
  const f = new URL(from), same = f.origin === target.origin, full = f.origin + f.pathname + f.search, down = f.protocol === 'https:' && target.protocol === 'http:';
  switch (policy) {
    case 'no-referrer': return null;
    case 'no-referrer-when-downgrade': return down ? null : full;
    case 'origin': return f.origin + '/';
    case 'origin-when-cross-origin': return same ? full : f.origin + '/';
    case 'same-origin': return same ? full : null;
    case 'strict-origin': return down ? null : f.origin + '/';
    case 'unsafe-url': return full;
    default: return same ? full : down ? null : f.origin + '/';
  }
};
// Cross-origin scripts must ask first before sending anything a plain form could not.
const SIMPLE_TYPE = /^\s*(application\/x-www-form-urlencoded|multipart\/form-data|text\/plain)\s*(;|$)/i;
const unsafeHeaders = headers => headers.filter(([k, v]) => !FORBIDDEN.test(k) && !(/^(accept|accept-language|content-language|range)$/i.test(k) || (/^content-type$/i.test(k) && SIMPLE_TYPE.test(v)))).map(([k]) => k.toLowerCase()).sort();
const listed = (value, name) => value.split(',').some(x => x.trim().toLowerCase() === name.toLowerCase());
const headerObject = list => {
  const out = {};
  for (const [k, v] of list) out[k] = k in out ? out[k] + (k === 'set-cookie' ? '\n' : ', ') + v : v;
  return out;
};
export const globToRegExp = pattern => new RegExp('^' + pattern.replace(/\\([*?\\])|([*?])|[.+^${}()|[\]\\/]/g, (m, esc, wild) => (esc ? '\\' + esc : wild === '*' ? '.*' : wild === '?' ? '.' : '\\' + m)) + '$', 's');

// Can a response replace the page's document?
export const displayable = r => r.status !== 204 && r.status !== 205 && !/^attachment/i.test(r.disposition) && (!r.mime || /^text\/|html|xml|json|javascript|^image\//.test(r.mime));

// Width and height of an image, from its first bytes.
export const imageSize = (bytes, type) => {
  const b = bytes;
  if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47) return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.length > 10 && b.toString('latin1', 0, 3) === 'GIF') return [b.readUInt16LE(6), b.readUInt16LE(8)];
  if (b.length > 30 && b.toString('latin1', 8, 12) === 'WEBP') {
    const kind = b.toString('latin1', 12, 16);
    if (kind === 'VP8X') return [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1];
    if (kind === 'VP8 ') return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
    if (kind === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
  }
  if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) {
    let at = 2;
    while (at + 9 < b.length && b[at] === 0xff) {
      const m = b[at + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return [b.readUInt16BE(at + 7), b.readUInt16BE(at + 5)];
      at += 2 + b.readUInt16BE(at + 2);
    }
  }
  if (/svg/.test(type)) {
    const tag = /<svg\b[^>]*>/.exec(b.toString('utf8', 0, 4096))?.[0] ?? '';
    const size = k => Number(new RegExp(`\\s${k}\\s*=\\s*["']?([\\d.]+)`).exec(tag)?.[1]);
    const box = /viewBox\s*=\s*["']([^"']+)/.exec(tag)?.[1].trim().split(/[\s,]+/).map(Number);
    return [size('width') || box?.[2] || 300, size('height') || box?.[3] || 150];
  }
  return [0, 0];
};
const decode = (bytes, type) => {
  const charset = /charset\s*=\s*["']?([^\s;"']+)/i.exec(type)?.[1] ?? (/html/.test(type) ? /<meta[^>]+charset\s*=\s*["']?([\w-]+)/i.exec(bytes.toString('latin1', 0, 1024))?.[1] : null);
  try { return new TextDecoder(charset ?? 'utf-8').decode(bytes); } catch { return new TextDecoder().decode(bytes); }
};

export class PageNetwork {
  #page;
  #nextId = 0;
  #bodies = new Map();
  #paused = new Map();
  #inflight = new Map();
  patterns = null; // Fetch.enable patterns, or null
  fetchSession = null;
  extraHeaders = {};
  blocked = [];
  offline = false;

  constructor(page) { this.#page = page; }

  // Does the frame's document have requests under way?
  busy(frame) { return [...this.#inflight.values()].some(r => r.frame === frame && !r.quiet); }
  // Abandons every request of the frame's document.
  cancel(frame) { for (const r of this.#inflight.values()) if (r.frame === frame) r.control.abort(); }

  // Loads a URL for a frame. Resolves to {error} or {status, statusText, headers, url, bytes, type}.
  async load(frame, { kind, url, method = 'GET', headers = [], body = null, redirect = 'follow', credentials = 'same-origin', mode = 'cors', referer, loaderId, requestId, control = new AbortController(), part }) {
    const page = this.#page;
    const id = requestId ?? `${page.id}.${++this.#nextId}`;
    this.#inflight.set(id, { control, frame, quiet: kind === 'eventsource' });
    const type = TYPES[kind] ?? 'Other';
    const started = performance.now() / 1000;
    const fail = text => {
      page.emit('Network', 'Network.loadingFailed', { requestId: id, timestamp: performance.now() / 1000, type, errorText: text, canceled: text === 'net::ERR_ABORTED' });
      return { error: text };
    };
    const script = kind === 'fetch' || kind === 'xhr' || kind === 'eventsource';
    const origin = frame.origin;
    const refuse = (hop, why) => {
      frame.console('error', `Access to ${kind === 'xhr' ? 'XMLHttpRequest' : kind} at '${hop}' from origin '${origin}' has been blocked by CORS policy: ${why}`);
      return fail('net::ERR_FAILED');
    };
    let tainted = false; // some hop left the page's origin
    try {
      let hop = url, redirected = null;
      for (let n = 0; n <= MAX_REDIRECTS; n++) {
        const target = new URL(hop);
        const from = kind === 'document' ? frame.navigationSource : frame.site;
        const crossOrigin = kind !== 'document' && /^https?:$/.test(target.protocol) && target.origin !== origin;
        if (crossOrigin) tainted = true;
        const login = target.username ? 'Basic ' + Buffer.from(`${decodeURIComponent(target.username)}:${decodeURIComponent(target.password)}`).toString('base64') : null;
        target.username = target.password = '';
        const bare = target.href;
        const h = new Headers({ accept: ACCEPT[kind] ?? '*/*', 'accept-language': 'en-US,en;q=0.9', 'user-agent': page.userAgent });
        for (const [k, v] of headers) if (!FORBIDDEN.test(k)) h.set(k, v);
        for (const [k, v] of Object.entries(this.extraHeaders)) h.set(k, v);
        if (login) h.set('authorization', login);
        if (from && /^https?:/.test(from)) {
          const r = refererFor(frame.referrerPolicy, from, target);
          if (r) h.set('referer', r);
          if (method !== 'GET' && method !== 'HEAD') h.set('origin', new URL(from).origin);
        }
        if (script && tainted) h.set('origin', origin);
        if (referer) h.set('referer', referer);
        const cookie = script && (credentials === 'omit' || (credentials !== 'include' && crossOrigin)) ? '' : page.context.cookies.header(target.href, from && /^https?:/.test(from) ? from : null, kind === 'document');
        if (cookie) h.set('cookie', cookie);
        let request = { url: hop, method, headers: [...h], body };
        page.emit('Network', 'Network.requestWillBeSent', {
          requestId: id, loaderId: loaderId ?? frame.loaderId, documentURL: kind === 'document' ? hop : frame.url,
          request: this.#describe(request), timestamp: performance.now() / 1000, wallTime: Date.now() / 1000,
          initiator: { type: kind === 'document' ? 'other' : kind === 'fetch' || kind === 'xhr' ? 'script' : 'parser' }, redirectHasExtraInfo: false,
          ...(redirected ? { redirectResponse: redirected } : {}), type, frameId: frame.id, hasUserGesture: false,
        });
        if (this.offline) return fail('net::ERR_INTERNET_DISCONNECTED');
        if (this.blocked.some(p => globToRegExp('*' + p + '*').test(hop))) return fail('net::ERR_BLOCKED_BY_CLIENT');
        let response = null, wire = null;
        if (this.patterns?.some(p => (!p.requestStage || p.requestStage === 'Request') && (!p.resourceType || p.resourceType === type) && globToRegExp(p.urlPattern ?? '*').test(hop))) {
          const verdict = await this.#pause(id, request, type, control.signal, frame);
          if (verdict.action === 'fail') return fail(verdict.reason === 'Aborted' ? 'net::ERR_ABORTED' : 'net::ERR_' + verdict.reason.replace(/([a-z])([A-Z])/g, '$1_$2').toUpperCase().replace(/^FAILED$/, 'FAILED'));
          if (verdict.action === 'fulfill') response = verdict.response;
          else request = { ...request, ...verdict.request };
        }
        if (!response) {
          if (!/^https?:$/.test(target.protocol)) return fail('net::ERR_UNKNOWN_URL_SCHEME');
          if (script && tainted && mode !== 'no-cors') {
            const unsafe = unsafeHeaders(request.headers.filter(([k]) => headers.some(([x]) => x.toLowerCase() === k.toLowerCase())));
            if (!/^(GET|HEAD|POST)$/.test(request.method) || unsafe.length) {
              let ok;
              try {
                ok = await fetch(request.url, { method: 'OPTIONS', redirect: 'manual', signal: control.signal, headers: { accept: '*/*', origin, 'access-control-request-method': request.method, ...(unsafe.length ? { 'access-control-request-headers': unsafe.join(',') } : {}), 'user-agent': page.userAgent } });
                await ok.body?.cancel();
              } catch (e) { return fail(errorText(e)); }
              const say = k => ok.headers.get('access-control-' + k) ?? '';
              const open = credentials !== 'include', anyway = k => open && say(k).trim() === '*';
              const why = !ok.ok ? 'It does not have HTTP ok status.' : say('allow-origin') !== origin && !anyway('allow-origin') ? `No matching 'Access-Control-Allow-Origin' header is present on the requested resource.`
                : !open && say('allow-credentials') !== 'true' ? `The value of the 'Access-Control-Allow-Credentials' header in the response is '${say('allow-credentials')}' which must be 'true'.`
                : !/^(GET|HEAD|POST)$/.test(request.method) && !listed(say('allow-methods'), request.method) && !anyway('allow-methods') ? `Method ${request.method} is not allowed by Access-Control-Allow-Methods in preflight response.`
                : unsafe.some(k => !listed(say('allow-headers'), k) && (k === 'authorization' || !anyway('allow-headers'))) ? `Request header field ${unsafe.find(k => !listed(say('allow-headers'), k))} is not allowed by Access-Control-Allow-Headers in preflight response.` : '';
              if (why) return refuse(hop, 'Response to preflight request doesn\'t pass access control check: ' + why);
            }
          }
          let r;
          wire = { bytes: 0, framing: 5 };
          try {
            r = await fetching.run(wire, () => fetch(request.url === hop ? bare : request.url, {
              method: request.method, headers: request.headers, redirect: 'manual', signal: control.signal,
              body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body ?? undefined,
            }));
          } catch (e) { return fail(errorText(e)); }
          const list = [...r.headers].filter(([k]) => k !== 'set-cookie');
          for (const c of r.headers.getSetCookie()) list.push(['set-cookie', c]);
          response = { status: r.status, statusText: r.statusText, headers: list, stream: r };
        }
        for (const [k, v] of response.headers) if (k.toLowerCase() === 'set-cookie') page.context.cookies.setHeader(hop, v);
        const get = k => response.headers.find(([x]) => x.toLowerCase() === k)?.[1] ?? '';
        const mime = get('content-type').split(';')[0].trim().toLowerCase();
        const described = {
          url: hop, status: response.status, statusText: response.statusText, headers: headerObject(response.headers), mimeType: mime, charset: /charset=([^;]+)/i.exec(get('content-type'))?.[1] ?? '',
          connectionReused: false, connectionId: 0, fromDiskCache: false, fromServiceWorker: false, fromPrefetchCache: false, encodedDataLength: 0,
          timing: { requestTime: started, proxyStart: -1, proxyEnd: -1, dnsStart: -1, dnsEnd: -1, connectStart: -1, connectEnd: -1, sslStart: -1, sslEnd: -1, workerStart: -1, workerReady: -1, workerFetchStart: -1, workerRespondWithSettled: -1, sendStart: 0, sendEnd: 0, pushStart: 0, pushEnd: 0, receiveHeadersStart: 0, receiveHeadersEnd: (performance.now() / 1000 - started) * 1000 },
          responseTime: Date.now(), protocol: 'http/1.1', alternateProtocolUsage: 'unspecifiedReason', securityState: target.protocol === 'https:' ? 'secure' : 'insecure',
        };
        const location = get('location');
        if ([301, 302, 303, 307, 308].includes(response.status) && location && redirect !== 'manual') {
          await response.stream?.body?.cancel();
          if (redirect === 'error') return fail('net::ERR_FAILED');
          redirected = described;
          const next = new URL(location, hop);
          if (next.origin !== target.origin) headers = headers.filter(([k]) => !/^(authorization|proxy-authorization|cookie|host)$/i.test(k));
          hop = next.href;
          if (!next.hash && target.hash) hop += target.hash;
          if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) { method = 'GET'; body = null; headers = headers.filter(([k]) => !/^content-/i.test(k)); }
          continue;
        }
        // A cross-origin response is readable only with the server's leave.
        if (script && tainted && mode !== 'no-cors') {
          const allow = get('access-control-allow-origin'), include = credentials === 'include';
          const why = allow !== origin && !(allow === '*' && !include) ? `No matching 'Access-Control-Allow-Origin' header is present on the requested resource.` : include && get('access-control-allow-credentials') !== 'true' ? `The value of the 'Access-Control-Allow-Credentials' header in the response is '${get('access-control-allow-credentials')}' which must be 'true' when the request's credentials mode is 'include'.` : '';
          if (why) {
            await response.stream?.body?.cancel();
            page.emit('Network', 'Network.responseReceived', { requestId: id, loaderId: frame.loaderId, timestamp: performance.now() / 1000, type, response: described, hasExtraInfo: false, frameId: frame.id });
            return refuse(hop, why);
          }
        }
        page.emit('Network', 'Network.responseReceived', { requestId: id, loaderId: loaderId ?? frame.loaderId, timestamp: performance.now() / 1000, type, response: described, hasExtraInfo: false, frameId: frame.id });
        let bytes = response.bytes;
        if (kind === 'eventsource') part({ more: true, status: response.status, headers: response.headers, url: hop });
        if (!bytes) {
          const parts = [];
          let size = 0;
          try {
            if (response.stream.body) for await (const chunk of response.stream.body) {
              if (kind === 'eventsource') {
                page.emit('Network', 'Network.dataReceived', { requestId: id, timestamp: performance.now() / 1000, dataLength: chunk.length, encodedDataLength: chunk.length });
                part({ more: true, chunk: Buffer.from(chunk).toString('latin1') });
                continue;
              }
              size += chunk.length;
              if (size > MAX_BODY) { control.abort(); return fail('net::ERR_INSUFFICIENT_RESOURCES'); }
              parts.push(chunk);
            }
          } catch (e) { return fail(errorText(e)); }
          bytes = Buffer.concat(parts);
        }
        this.#bodies.set(id, { bytes, mime });
        if (this.#bodies.size > KEEP_BODIES) this.#bodies.delete(this.#bodies.keys().next().value);
        page.emit('Network', 'Network.dataReceived', { requestId: id, timestamp: performance.now() / 1000, dataLength: bytes.length, encodedDataLength: bytes.length });
        const last = { status: response.status, statusText: response.statusText, headers: response.headers.filter(([k]) => !/^set-cookie/i.test(k)), url: hop, bytes, type: get('content-type'), mime, disposition: get('content-disposition'), opaque: script && tainted && mode === 'no-cors' };
        // a document that will not be shown ends as a canceled load
        if (kind === 'document' && !displayable(last)) fail('net::ERR_ABORTED');
        else page.emit('Network', 'Network.loadingFinished', { requestId: id, timestamp: performance.now() / 1000, encodedDataLength: 17 + response.statusText.length + response.headers.reduce((n, [k, v]) => n + k.length + v.length + 4, 0) + (wire ? wire.bytes + (get('transfer-encoding') === 'chunked' ? wire.framing : 0) : bytes.length) });
        return last;
      }
      return fail('net::ERR_TOO_MANY_REDIRECTS');
    } finally {
      this.#inflight.delete(id);
      frame.networkChanged();
    }
  }

  // Loads for the page's scripts, in the form the engine expects: bodies are
  // strings with one unit per byte, except that the host decodes the kinds
  // which are always text.
  // `part` gets the pieces of a response that streams, and `control` the
  // means to abort it.
  async loadForPage(frame, o, { control, part }) {
    const abort = new AbortController();
    control(abort);
    const r = await this.load(frame, { ...o, control: abort, part, body: o.body && Buffer.from(o.body, 'latin1') });
    if (r.error) return { error: r.error };
    const out = { status: r.status, statusText: r.statusText, headers: r.headers, url: r.url, body: '', cookies: this.#page.context.cookies.forScript(frame.site) };
    if (r.opaque) return { opaque: true };
    if (o.kind === 'image') [out.width, out.height] = imageSize(r.bytes, r.mime);
    out.body = o.kind === 'fetch' || o.kind === 'xhr' || o.kind === 'image' ? r.bytes.toString('latin1') : decode(r.bytes, r.type);
    return out;
  }
  text(r) { return decode(r.bytes, r.type); }

  body(requestId) {
    const b = this.#bodies.get(requestId);
    if (!b) throw new Error('No resource with given identifier found');
    const text = /^text\/|json|javascript|xml/.test(b.mime);
    return { body: b.bytes.toString(text ? 'utf8' : 'base64'), base64Encoded: !text };
  }

  #describe(r) {
    const u = new URL(r.url);
    return {
      url: u.href.split('#')[0], ...(u.hash ? { urlFragment: u.hash } : {}), method: r.method, headers: headerObject(r.headers),
      ...(r.body ? { postData: r.body.toString(), hasPostData: true, postDataEntries: [{ bytes: r.body.toString('base64') }] } : {}),
      mixedContentType: 'none', initialPriority: 'High', referrerPolicy: 'strict-origin-when-cross-origin', isSameSite: true,
    };
  }

  // ------------------------------------------------------ Fetch domain
  #pause(networkId, request, type, signal, frame) {
    const requestId = `interception-${networkId}-${++this.#nextId}`;
    return new Promise(resolve => {
      const done = v => { this.#paused.delete(requestId); resolve(v); };
      this.#paused.set(requestId, done);
      signal.addEventListener('abort', () => done({ action: 'fail', reason: 'Aborted' }), { once: true });
      this.#page.emit('Fetch', 'Fetch.requestPaused', { requestId, request: this.#describe(request), frameId: frame.id, resourceType: type, networkId });
    });
  }
  #resume(id, verdict) {
    const p = this.#paused.get(id);
    if (!p) throw Object.assign(new Error('Invalid InterceptionId.'), { code: -32602 });
    p(verdict);
    return {};
  }
  continueRequest(p) {
    const request = {};
    if (p.url) request.url = p.url;
    if (p.method) request.method = p.method;
    if (p.postData !== undefined) request.body = Buffer.from(p.postData, 'base64');
    if (p.headers) request.headers = p.headers.filter(h => !/^(host|content-length|connection)$/i.test(h.name)).map(h => [h.name, h.value]);
    return this.#resume(p.requestId, { action: 'continue', request });
  }
  fulfillRequest(p) {
    const headers = (p.responseHeaders ?? []).map(h => [h.name.toLowerCase(), h.value]);
    return this.#resume(p.requestId, { action: 'fulfill', response: { status: p.responseCode, statusText: p.responsePhrase ?? '', headers, bytes: Buffer.from(p.body ?? '', 'base64') } });
  }
  failRequest(p) { return this.#resume(p.requestId, { action: 'fail', reason: p.errorReason }); }
  disableFetch() {
    this.patterns = null;
    for (const done of [...this.#paused.values()]) done({ action: 'continue', request: {} });
  }
}
