// A page's WebSocket: Node's client, the page's cookies, CDP Network events.
import { subscribe } from 'node:diagnostics_channel';
import { now } from './common.mjs';

const handshakes = new WeakMap();
subscribe('undici:websocket:open', ({ websocket, handshakeResponse }) => handshakes.set(websocket, handshakeResponse));

// Connects for a frame; `tell` hears {opened}, {text}, {bytes}, {sent}, {failed} and {closed}.
export class PageSocket {
  #ws = null;
  #page;
  #id;
  #tell;
  #over = false;

  constructor(frame, { id, url, protocols }, tell) {
    const { page } = frame, { network } = page;
    const href = url.replace(/^ws/, 'http'), jar = page.context.cookies;
    this.#page = page;
    this.#id = `${page.id}.ws${id}`;
    this.#tell = m => {
      if (m.failed !== undefined) frame.console('error', `WebSocket connection to '${url}' failed: ${m.failed}`);
      tell(m);
    };
    this.#emit('Created', { url, initiator: { type: 'script' } });
    if (page.browser.blockRequest?.(url,'WebSocket')) { this.#fail('net::ERR_BLOCKED_BY_CLIENT'); return; }
    if (network.unreachable(href)) { this.#fail('net::ERR_FAILED'); return; }
    const cookie = jar.header(href, /^https?:/.test(frame.site) ? frame.site : null);
    const headers = { ...network.extraHeaders, Origin: frame.origin, 'User-Agent': page.userAgent, ...(cookie ? { Cookie: cookie } : {}) };
    this.#emit('WillSendHandshakeRequest', { timestamp: now(), wallTime: Date.now() / 1000, request: { headers } });
    let ws;
    try { ws = new WebSocket(url, { protocols, headers }); } catch (e) { this.#fail(e.message); return; }
    this.#ws = ws;
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      const r = handshakes.get(ws), list = r?.headers ?? {};
      const cookies = [list['set-cookie'] ?? []].flat();
      for (const c of cookies) jar.setHeader(href, c);
      this.#emit('HandshakeResponseReceived', { timestamp: now(), response: { status: r?.status ?? 101, statusText: r?.statusText ?? '', headers: Object.fromEntries(Object.entries(list).map(([k, v]) => [k, [v].flat().join('\n')])) } });
      this.#tell({ more: true, opened: { protocol: ws.protocol, extensions: ws.extensions }, cookies: cookies.length ? jar.forScript(frame.site) : undefined });
    };
    ws.onmessage = ({ data }) => {
      const text = typeof data === 'string';
      this.#frame('Received', text, data);
      this.#tell(text ? { more: true, text: data } : { more: true, bytes: Buffer.from(data).toString('latin1') });
    };
    ws.onerror = e => {
      this.#emit('FrameError', { timestamp: now(), errorMessage: e.message || 'Error during WebSocket handshake' });
      this.#tell({ more: true, failed: e.message || 'Error during WebSocket handshake' });
    };
    ws.onclose = e => this.#end({ code: e.code, reason: e.reason, clean: e.wasClean });
  }
  send({ text, bytes }) {
    if (this.#ws?.readyState !== WebSocket.OPEN) return;
    const isText = text !== undefined, data = isText ? text : Buffer.from(bytes, 'latin1');
    this.#frame('Sent', isText, data);
    this.#ws.send(data);
    this.#tell({ more: true, sent: isText ? Buffer.byteLength(text) : data.length });
  }
  close({ code, reason } = {}) {
    if (code === undefined) this.#ws?.close();
    else this.#ws?.close(code, reason);
  }
  // The document that opened it is gone.
  drop() {
    this.#tell = () => {};
    this.#ws?.close();
  }
  #emit(name, params) { this.#page.emit('Network', 'Network.webSocket' + name, { requestId: this.#id, ...params }); }
  #frame(way, text, data) {
    this.#emit('Frame' + way, { timestamp: now(), response: { opcode: text ? 1 : 2, mask: way === 'Sent', payloadData: text ? data : Buffer.from(data).toString('base64') } });
  }
  #fail(text) {
    this.#emit('FrameError', { timestamp: now(), errorMessage: text });
    queueMicrotask(() => { this.#tell({ more: true, failed: text }); this.#end({ code: 1006, reason: '', clean: false }); });
  }
  #end(closed) {
    if (this.#over) return;
    this.#over = true;
    this.#emit('Closed', { timestamp: now() });
    this.#tell({ closed });
  }
}

// The sockets of one document.
export class Sockets {
  #all = new Map();
  // Answers a post from the document; `tell(id, message)` reaches it.
  post(frame, what, data, tell) {
    if (what === 'socket') {
      this.#all.set(data.id, new PageSocket(frame, data, m => { if (m.closed) this.#all.delete(data.id); tell(data.id, m); }));
      return;
    }
    const s = this.#all.get(data.id);
    if (what === 'socketSend') s?.send(data);
    else s?.close(data);
  }
  drop() {
    for (const s of this.#all.values()) s.drop();
    this.#all.clear();
  }
}
