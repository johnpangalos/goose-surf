// Raw HTTP/1.1 fallback for Node when Undici rejects spec-allowed header bytes
// (e.g. 0x01-0x08, 0x0B, 0x0C, 0x0E-0x1F, 0x7F) or 101 Switching Protocols.
import net from 'node:net';
import tls from 'node:tls';
import zlib from 'node:zlib';

const trimOWS = s => s.replace(/^[\t ]+|[\t ]+$/g, '');

function makeHeaders(raw) {
  const map = new Map();
  const cookies = [];
  for (const [k, v] of raw) {
    const low = k.toLowerCase();
    if (low === 'set-cookie') cookies.push(v);
    map.set(low, map.has(low) ? map.get(low) + ', ' + v : v);
  }
  return {
    get(k) { return map.get(String(k).toLowerCase()) ?? null; },
    getSetCookie() { return cookies.slice(); },
    [Symbol.iterator]() { return map.entries(); },
  };
}

function emptyBody() {
  return {
    [Symbol.asyncIterator]() { return this; },
    next() { return Promise.resolve({ done: true, value: undefined }); },
    cancel() {},
    async return() { return { done: true, value: undefined }; },
  };
}

export function rawFetch(url, { method = 'GET', headers = [], body = null, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    const u = new URL(url);
    const secure = u.protocol === 'https:';
    const port = Number(u.port) || (secure ? 443 : 80);
    const hostHeader = u.port ? `${u.hostname}:${u.port}` : u.hostname;
    const target = (u.pathname || '/') + u.search;
    const payload = body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(body);

    const outHeaders = [];
    const seen = new Set();
    const push = (k, v) => { outHeaders.push([k, v]); seen.add(k.toLowerCase()); };
    push('host', hostHeader);
    push('connection', 'close');
    for (const [k, v] of headers) {
      const low = k.toLowerCase();
      if (low === 'host' || low === 'connection' || low === 'content-length') continue;
      outHeaders.push([k, v]);
      seen.add(low);
    }
    if (!seen.has('accept-encoding')) push('accept-encoding', seen.has('range') ? 'identity' : 'gzip, deflate');
    if (payload !== null && method !== 'GET' && method !== 'HEAD') push('content-length', String(payload.length));
    else if (method === 'POST' || method === 'PUT') push('content-length', '0');

    const headStr = `${method} ${target} HTTP/1.1\r\n` +
      outHeaders.map(([k, v]) => `${k}: ${v}\r\n`).join('') + '\r\n';
    const headBuf = Buffer.from(headStr, 'latin1');

    const connectHost = u.hostname.startsWith('[') ? u.hostname.slice(1, -1)
      : u.hostname.endsWith('.') ? u.hostname.slice(0, -1) : u.hostname;
    const socket = secure
      ? tls.connect({ host: connectHost, port, servername: net.isIP(connectHost) ? undefined : connectHost })
      : net.connect({ host: connectHost, port });

    let settled = false;
    let buf = Buffer.alloc(0);
    let bytesRead = 0;

    const fail = err => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener?.('abort', onAbort);
      socket.destroy();
      reject(err);
    };
    const onAbort = () => fail(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    signal?.addEventListener?.('abort', onAbort, { once: true });

    socket.on('error', err => {
      if (!settled) fail(err);
    });
    socket.on(secure ? 'secureConnect' : 'connect', () => {
      socket.write(headBuf);
      if (payload?.length) socket.write(payload);
    });

    const wire = { rawRequestHeaders: outHeaders, bytes: 0, framing: 0 };

    const parseBlocks = (eof = false) => {
      while (!settled) {
        const s = buf.toString('latin1');
        const m = /\r?\n\r?\n/.exec(s);
        let headText, rest;
        if (m) {
          if (m[0] !== '\r\n\r\n' && m[0] !== '\n\n') return fail(new Error('Malformed HTTP header terminator'));
          const end = m.index + m[0].length;
          headText = s.slice(0, end);
          rest = buf.subarray(end);
        } else if (eof && s.length && /^HTTP\/\d\.\d\s+\d{1,3}(?:[\t \r\n]|$)/i.test(s)) {
          if (s.includes('\0') || /\r(?!\n)/.test(s)) return fail(new Error('Invalid control byte in HTTP headers'));
          headText = s.endsWith('\n') ? s + '\n' : s + '\r\n\r\n';
          rest = Buffer.alloc(0);
        } else return;
        if (headText.includes('\0') || /\r(?!\n)/.test(headText)) return fail(new Error('Invalid control byte in HTTP headers'));
        buf = rest;
        const lines = headText.replace(/\r?\n\r?\n$/, '').split(/\r?\n/);
        const statusLine = /^HTTP\/\d\.\d\s+(\d{1,3})(?:[\t ]+(.*))?$/i.exec(lines[0]);
        if (!statusLine) return fail(new Error('Malformed HTTP status line'));
        const status = Number(statusLine[1]);
        const statusText = statusLine[2] ?? '';
        const rawHeaders = [];
        for (let i = 1; i < lines.length; i++) {
          const line = lines[i];
          const colon = line.indexOf(':');
          if (colon <= 0) return fail(new Error('Malformed HTTP header line'));
          const k = line.slice(0, colon);
          if (/[\t ]/.test(k)) return fail(new Error('Invalid HTTP header name'));
          rawHeaders.push([k, trimOWS(line.slice(colon + 1))]);
        }
        if (status >= 100 && status < 200) {
          if (status === 101) {
            settled = true;
            signal?.removeEventListener?.('abort', onAbort);
            wire.rawResponseHeaders = rawHeaders;
            wire.headersText = headText;
            wire.headerBytes = headText.length;
            socket.destroy();
            return resolve({ status, statusText, headers: makeHeaders(rawHeaders), body: emptyBody(), wire, ok: false });
          }
          continue; // ignore 100/102/103/199 interim responses and wait for final block
        }

        // Validate Content-Length headers if repeated.
        const cls = rawHeaders.filter(([k]) => k.toLowerCase() === 'content-length').flatMap(([, v]) => v.split(',').map(x => trimOWS(x)));
        let contentLength = null;
        if (cls.length) {
          const first = cls[0];
          if (cls.some(v => v !== first)) return fail(new Error('Invalid Content-Length'));
          if (/^\d+$/.test(first)) contentLength = Number(first);
        }

        settled = true;
        signal?.removeEventListener?.('abort', onAbort);
        wire.rawResponseHeaders = rawHeaders;
        wire.headersText = headText;
        wire.headerBytes = headText.length;
        const hObj = makeHeaders(rawHeaders);
        const noBody = method === 'HEAD' || status === 204 || status === 205 || status === 304;
        if (noBody) {
          socket.destroy();
          return resolve({ status, statusText, headers: hObj, body: emptyBody(), wire, ok: status >= 200 && status < 300 });
        }

        const te = (hObj.get('transfer-encoding') || '').toLowerCase();
        const chunked = te.split(',').map(x => x.trim()).includes('chunked');
        const ce = (hObj.get('content-encoding') || '').toLowerCase().trim();
        const decoder = ce === 'gzip' || ce === 'x-gzip' ? zlib.createGunzip()
          : ce === 'deflate' ? zlib.createInflate()
          : ce === 'br' ? zlib.createBrotliDecompress() : null;

        const chunks = [];
        let waiter = null;
        let done = false, inputEnded = false;
        let streamErr = null;
        const notify = () => { if (waiter) { const w = waiter; waiter = null; w(); } };
        const pushDecoded = chunk => { if (chunk.length) { chunks.push(chunk); notify(); } };
        const finishStream = err => {
          if (done) return;
          done = true;
          if (err) streamErr = err;
          signal?.removeEventListener?.('abort', abortBody);
          socket.destroy();
          notify();
        };
        const abortBody = () => finishStream(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
        signal?.addEventListener?.('abort', abortBody, { once: true });

        if (decoder) {
          decoder.on('data', pushDecoded);
          decoder.on('end', () => finishStream(null));
          decoder.on('error', err => finishStream(err));
        }
        const feed = data => {
          if (!data.length) return;
          if (decoder) decoder.write(data);
          else pushDecoded(data);
        };
        const endFeed = () => {
          if (inputEnded) return;
          inputEnded = true; // Decoder output may still be pending at socket EOF.
          if (decoder) decoder.end();
          else finishStream(null);
        };

        let remain = contentLength;
        let cbuf = Buffer.alloc(0);
        let chunkState = 'size';
        let chunkRemain = 0;

        const processRaw = data => {
          if (done || inputEnded) return;
          if (chunked) {
            cbuf = Buffer.concat([cbuf, data]);
            while (!done) {
              if (chunkState === 'size') {
                const nl = cbuf.indexOf('\r\n');
                if (nl === -1) return;
                const szText = cbuf.subarray(0, nl).toString('latin1').split(';')[0].trim();
                if (!/^[0-9a-fA-F]+$/.test(szText)) return finishStream(new Error('Bad chunk size'));
                wire.framing += nl + 2;
                cbuf = cbuf.subarray(nl + 2);
                chunkRemain = parseInt(szText, 16);
                if (chunkRemain === 0) {
                  wire.framing += 2;
                  endFeed();
                  return;
                }
                chunkState = 'data';
              } else if (chunkState === 'data') {
                if (!cbuf.length) return;
                const take = Math.min(chunkRemain, cbuf.length);
                const slice = cbuf.subarray(0, take);
                wire.bytes += slice.length;
                cbuf = cbuf.subarray(take);
                chunkRemain -= take;
                feed(slice);
                if (chunkRemain === 0) chunkState = 'crlf';
              } else {
                if (cbuf.length < 2) return;
                wire.framing += 2;
                cbuf = cbuf.subarray(2);
                chunkState = 'size';
              }
            }
          } else if (remain !== null) {
            const slice = data.length > remain ? data.subarray(0, remain) : data;
            wire.bytes += slice.length;
            remain -= slice.length;
            feed(slice);
            if (remain === 0) endFeed();
          } else {
            wire.bytes += data.length;
            feed(data);
          }
        };

        socket.removeAllListeners('data');
        socket.removeAllListeners('end');
        socket.removeAllListeners('close');
        socket.removeAllListeners('error');
        socket.on('data', processRaw);
        socket.on('error', err => finishStream(err));
        socket.on('end', () => {
          if (done || inputEnded) return;
          if (chunked || (remain !== null && remain > 0))
            finishStream(Object.assign(new Error('Premature EOF'), { code: 'ECONNRESET' }));
          else endFeed();
        });
        socket.on('close', () => {
          if (!done && !inputEnded) {
            if (chunked || (remain !== null && remain > 0))
              finishStream(Object.assign(new Error('Connection closed'), { code: 'ECONNRESET' }));
            else endFeed();
          }
        });

        const asyncBody = {
          [Symbol.asyncIterator]() { return this; },
          async next() {
            while (!chunks.length && !done) await new Promise(r => { waiter = r; });
            if (chunks.length) return { done: false, value: chunks.shift() };
            if (streamErr) throw streamErr;
            return { done: true, value: undefined };
          },
          cancel() { finishStream(null); },
          async return() { this.cancel(); return { done: true, value: undefined }; },
        };

        if (buf.length) processRaw(buf);
        else if (remain === 0 || eof) endFeed();
        buf = Buffer.alloc(0);

        return resolve({ status, statusText, headers: hObj, body: asyncBody, wire, ok: status >= 200 && status < 300 });
      }
    };

    socket.on('data', chunk => {
      bytesRead += chunk.length;
      buf = Buffer.concat([buf, chunk]);
      parseBlocks(false);
    });
    socket.on('end', () => {
      if (!settled) parseBlocks(true);
      if (!settled) fail(Object.assign(new Error('Empty response'), { code: bytesRead ? 'ECONNRESET' : 'EMPTY_RESPONSE' }));
    });
    socket.on('close', () => {
      if (!settled) parseBlocks(true);
      if (!settled) fail(Object.assign(new Error('Empty response'), { code: bytesRead ? 'ECONNRESET' : 'EMPTY_RESPONSE' }));
    });
  });
}
