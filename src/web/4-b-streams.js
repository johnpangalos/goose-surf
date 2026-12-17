// ------------------------------------------------------------- streams
const ST = $.symbol('stream');
// The state of a stream object, checked against its kind.
const slot = (o, kind) => { const s = o !== null && (typeof o === 'object' || typeof o === 'function') ? o[ST] : undefined; if (!s || s.kind !== kind) throw new TypeError('Illegal invocation'); return s; };
const isA = (o, kind) => o !== null && (typeof o === 'object' || typeof o === 'function') && !!o[ST] && o[ST].kind === kind;
const pledge = () => { const d = {}; d.promise = new Promise((a, b) => { d.resolve = v => { d.state = d.state || 'resolved'; a(v); }; d.reject = e => { d.state = d.state || 'rejected'; b(e); }; }); return d; };
const quietly = p => { then(p, undefined, () => {}); return p; };
const promiseThen = Promise.prototype.then;
const stApply = Reflect.apply;
const then = (p, f, g) => stApply(promiseThen, p, [f, g]);
const resolvedWith = v => new Promise(r => r(v));
const rejectedWith = e => new Promise((r, j) => j(e));
const refused = e => { const d = pledge(); quietly(d.promise); d.reject(e); return d; };
const settled = v => { const d = pledge(); d.resolve(v); return d; };
// Calls a method of a source, sink or transformer, for a promise.
const invokeP = (f, self, ...args) => { try { return resolvedWith(stApply(f, self, args)); } catch (e) { return rejectedWith(e); } };
const method = (o, k, what) => { const f = o[k]; if (f === undefined) return undefined; if (typeof f !== 'function') throw new TypeError(`${what}: '${k}' is not a function.`); return f; };
const asObject = (v, what) => { if (v === undefined || v === null) return {}; if (typeof v !== 'object' && typeof v !== 'function') throw new TypeError(`${what}: The provided value is not of type 'object'.`); return v; };
const highWater = (st, d) => { const h = st.highWaterMark; if (h === undefined) return d; const n = Number(h); if (Number.isNaN(n) || n < 0) throw new RangeError('A queuing strategy\'s highWaterMark property must be a nonnegative, non-NaN number'); return n; };
const sizeOf = st => { const f = st.size; if (f === undefined) return () => 1; if (typeof f !== 'function') throw new TypeError("The queuing strategy's size property must be a function"); return c => stApply(f, undefined, [c]); };
const strategy = (o, what) => { o = asObject(o, what); const h = o.highWaterMark, s = o.size; if (s !== undefined && typeof s !== 'function') throw new TypeError("The queuing strategy's size property must be a function"); return { highWaterMark: h === undefined ? undefined : Number(h), size: s }; };
// Queues with sizes.
const enqueueSized = (s, value, size) => { size = Number(size); if (Number.isNaN(size) || size < 0 || size === Infinity) throw new RangeError('Size must be a finite, non-NaN, non-negative number.'); s.queue.push({ value, size }); s.total += size; };
const dequeueSized = s => { const e = s.queue.shift(); s.total -= e.size; if (s.total < 0) s.total = 0; return e.value; };

// ----------------------------------------------------- readable streams
const newReadable = () => { const r = Object.create(ReadableStream.prototype); hide(r, ST, { kind: 'readable', state: 'readable', reader: null, error: undefined, disturbed: false, ctl: null }); return r; };
// A readable stream run by functions of the prelude.
const makeReadable = (start, pull, cancel, hwm = 1, size = () => 1) => { const r = newReadable(); setupDefault(r, start, pull, cancel, hwm, size); return r; };
const makeByteReadable = (start, pull, cancel, hwm = 0) => { const r = newReadable(); setupBytes(r, start, pull, cancel, hwm, undefined); return r; };
const readableLocked = r => r[ST].reader !== null;
const isByob = reader => reader[ST].kind === 'byob reader';
const closeReadable = r => {
  const s = r[ST];
  s.state = 'closed';
  if (!s.reader) return;
  const rd = s.reader[ST];
  rd.closed.resolve();
  if (rd.kind === 'reader') { const l = rd.requests; rd.requests = []; for (const q of l) q.close(); }
};
const errorReadable = (r, e) => {
  const s = r[ST];
  s.state = 'errored'; s.error = e;
  if (!s.reader) return;
  const rd = s.reader[ST];
  rd.closed.reject(e);
  quietly(rd.closed.promise);
  const l = rd.requests; rd.requests = [];
  for (const q of l) q.error(e);
};
const cancelReadable = (r, why) => {
  const s = r[ST];
  s.disturbed = true;
  if (s.state === 'closed') return resolvedWith(undefined);
  if (s.state === 'errored') return rejectedWith(s.error);
  closeReadable(r);
  if (s.reader && isByob(s.reader)) { const rd = s.reader[ST], l = rd.requests; rd.requests = []; for (const q of l) q.close(undefined); }
  return then(s.ctl[ST].cancelSteps(why), () => undefined);
};
// A borrowed read() still resolves with a record from the reader's realm.
const readResult = (value, done) => ({ value, done });
const attachReader = (reader, r, kind) => {
  const s = r[ST];
  const rd = { kind, stream: r, requests: [], closed: null, result: readResult };
  hide(reader, ST, rd);
  s.reader = reader;
  rd.closed = s.state === 'readable' ? pledge() : s.state === 'closed' ? settled() : refused(s.error);
};
const releaseReader = reader => {
  const rd = reader[ST], s = rd.stream[ST];
  const e = new TypeError('Releasing Default reader');
  if (s.state === 'readable') { rd.closed.reject(e); } else rd.closed = refused(e);
  quietly(rd.closed.promise);
  s.ctl[ST].release();
  s.reader = null;
  rd.stream = null;
  const l = rd.requests; rd.requests = [];
  for (const q of l) q.error(e);
};
const acquireReader = r => { if (readableLocked(r)) throw new TypeError("Failed to construct 'ReadableStreamDefaultReader': This stream has already been locked for exclusive reading by another reader"); const rd = Object.create(ReadableStreamDefaultReader.prototype); attachReader(rd, r, 'reader'); return rd; };
const acquireByob = r => { const s = r[ST]; if (readableLocked(r)) throw new TypeError("Failed to construct 'ReadableStreamBYOBReader': This stream has already been locked for exclusive reading by another reader"); if (s.ctl[ST].kind !== 'byte controller') throw new TypeError("Failed to construct 'ReadableStreamBYOBReader': Cannot use a BYOB reader with a non-byte stream"); const rd = Object.create(ReadableStreamBYOBReader.prototype); attachReader(rd, r, 'byob reader'); return rd; };
const readDefault = (reader, q) => {
  const s = reader[ST].stream[ST];
  s.disturbed = true;
  if (s.state === 'closed') q.close(); else if (s.state === 'errored') q.error(s.error); else s.ctl[ST].pullSteps(q);
};
const readP = reader => {
  const d = pledge(), result = reader[ST].result;
  readDefault(reader, { chunk: value => d.resolve(result(value, false)),
    close: () => d.resolve(result(undefined, true)), error: e => d.reject(e) });
  return d.promise;
};
const fulfillRead = (r, chunk, done) => { const q = r[ST].reader[ST].requests.shift(); if (done) q.close(chunk); else q.chunk(chunk); };
const readCount = r => { const rd = r[ST].reader; return rd ? rd[ST].requests.length : 0; };

// The default controller.
const setupDefault = (r, start, pull, cancel, hwm, size) => {
  const c = Object.create(ReadableStreamDefaultController.prototype);
  const s = { kind: 'default controller', stream: r, queue: [], total: 0, started: false, closing: false, again: false, pulling: false, hwm, size, pull, cancel };
  hide(c, ST, s);
  s.cancelSteps = why => { s.queue = []; s.total = 0; const f = s.cancel; clearDefault(s); return f(why); };
  s.pullSteps = q => {
    if (s.queue.length) { const v = dequeueSized(s); if (s.closing && !s.queue.length) { clearDefault(s); closeReadable(r); } else pullIfNeeded(c); q.chunk(v); }
    else { r[ST].reader[ST].requests.push(q); pullIfNeeded(c); }
  };
  s.release = () => {};
  r[ST].ctl = c;
  let p;
  try { p = resolvedWith(start(c)); } catch (e) { throw e; }
  then(p, () => { s.started = true; pullIfNeeded(c); }, e => errorDefault(c, e));
  return c;
};
const clearDefault = s => { s.pull = s.cancel = s.size = undefined; };
const canEnqueue = s => !s.closing && s.stream[ST].state === 'readable';
const desired = s => { const t = s.stream[ST].state; return t === 'errored' ? null : t === 'closed' ? 0 : s.hwm - s.total; };
const pullIfNeeded = c => {
  const s = c[ST];
  if (!canEnqueue(s) || !s.started) return;
  if (!(readableLocked(s.stream) && readCount(s.stream) > 0) && !(desired(s) > 0)) return;
  if (s.pulling) { s.again = true; return; }
  s.pulling = true;
  then(s.pull(c), () => { s.pulling = false; if (s.again) { s.again = false; pullIfNeeded(c); } }, e => errorDefault(c, e));
};
const errorDefault = (c, e) => { const s = c[ST]; if (s.stream[ST].state !== 'readable') return; s.queue = []; s.total = 0; clearDefault(s); errorReadable(s.stream, e); };
const closeDefault = c => { const s = c[ST]; if (!canEnqueue(s)) return; s.closing = true; if (!s.queue.length) { clearDefault(s); closeReadable(s.stream); } };
const enqueueDefault = (c, chunk) => {
  const s = c[ST];
  if (!canEnqueue(s)) return;
  if (readableLocked(s.stream) && readCount(s.stream) > 0) fulfillRead(s.stream, chunk, false);
  else {
    let n;
    try { n = s.size(chunk); } catch (e) { errorDefault(c, e); throw e; }
    try { enqueueSized(s, chunk, n); } catch (e) { errorDefault(c, e); throw e; }
  }
  pullIfNeeded(c);
};
class ReadableStreamDefaultController {
  constructor() { illegal(); }
  get desiredSize() { return desired(slot(this, 'default controller')); }
  close() { if (!canEnqueue(slot(this, 'default controller'))) throw new TypeError("Failed to execute 'close' on 'ReadableStreamDefaultController': The stream is not in a state that permits close"); closeDefault(this); }
  enqueue(chunk = undefined) { if (!canEnqueue(slot(this, 'default controller'))) throw new TypeError("Failed to execute 'enqueue' on 'ReadableStreamDefaultController': The stream is not in a state that permits enqueue"); enqueueDefault(this, chunk); }
  error(e = undefined) { slot(this, 'default controller'); errorDefault(this, e); }
}
tag(ReadableStreamDefaultController, 'ReadableStreamDefaultController');

// The byte controller. Chunks are kept as {buffer, offset, length}; a
// pull-into is a buffer waiting to be filled.
const takeBuffer = b => $.transfer(b);
const viewCtor = v => (v instanceof DataView ? DataView : G[Object.prototype.toString.call(v).slice(8, -1)] || Uint8Array);
const setupBytes = (r, start, pull, cancel, hwm, auto) => {
  const c = Object.create(ReadableByteStreamController.prototype);
  const s = { kind: 'byte controller', stream: r, queue: [], total: 0, started: false, closing: false, again: false, pulling: false, hwm, pull, cancel, auto, byob: null, into: [] };
  hide(c, ST, s);
  s.cancelSteps = why => { clearInto(s); s.into = []; s.queue = []; s.total = 0; const f = s.cancel; s.pull = s.cancel = undefined; return f(why); };
  s.pullSteps = q => {
    if (s.total > 0) { byteFromQueue(c, q); return; }
    if (s.auto !== undefined) {
      let buffer;
      try { buffer = new ArrayBuffer(s.auto); } catch (e) { q.error(e); return; }
      s.into.push({ buffer, size: s.auto, offset: 0, length: s.auto, filled: 0, min: 1, element: 1, ctor: Uint8Array, type: 'default' });
    }
    r[ST].reader[ST].requests.push(q);
    pullBytes(c);
  };
  s.release = () => { if (s.into.length) { s.into = [s.into[0]]; s.into[0].type = 'none'; } };
  r[ST].ctl = c;
  const p = resolvedWith(start(c));
  then(p, () => { s.started = true; pullBytes(c); }, e => errorBytes(c, e));
  return c;
};
const byteFromQueue = (c, q) => { const s = c[ST], e = s.queue.shift(); s.total -= e.length; afterDrain(c); q.chunk(new Uint8Array(e.buffer, e.offset, e.length)); };
const afterDrain = c => { const s = c[ST]; if (s.total === 0 && s.closing) { s.pull = s.cancel = undefined; closeReadable(s.stream); } else pullBytes(c); };
const clearInto = s => { if (s.byob) { s.byob[ST].ctl = undefined; s.byob[ST].view = null; s.byob = null; } };
const byteShouldPull = s => s.stream[ST].state === 'readable' && !s.closing && s.started && ((readableLocked(s.stream) && readCount(s.stream) > 0) || desired(s) > 0);
const pullBytes = c => {
  const s = c[ST];
  if (!byteShouldPull(s)) return;
  if (s.pulling) { s.again = true; return; }
  s.pulling = true;
  then(s.pull(c), () => { s.pulling = false; if (s.again) { s.again = false; pullBytes(c); } }, e => errorBytes(c, e));
};
const errorBytes = (c, e) => { const s = c[ST]; if (s.stream[ST].state !== 'readable') return; clearInto(s); s.into = []; s.queue = []; s.total = 0; s.pull = s.cancel = undefined; errorReadable(s.stream, e); };
const closeBytes = c => {
  const s = c[ST];
  if (s.closing || s.stream[ST].state !== 'readable') return;
  if (s.total > 0) { s.closing = true; return; }
  if (s.into.length && s.into[0].filled % s.into[0].element !== 0) { const e = new TypeError('Insufficient bytes to fill elements in the given buffer'); errorBytes(c, e); throw e; }
  s.pull = s.cancel = undefined;
  closeReadable(s.stream);
};
const convertInto = p => new p.ctor(p.ctor === DataView || p.filled >= 0 ? p.buffer : p.buffer, p.offset, p.filled / p.element);
const commitInto = (stream, p) => {
  const done = stream[ST].state === 'closed';
  const view = convertInto({ ...p, buffer: takeBuffer(p.buffer) });
  if (p.type === 'default') fulfillRead(stream, view, done); else fulfillRead(stream, view, done);
};
const fillInto = (s, p) => {
  const n = Math.min(s.total, p.length - p.filled), max = p.filled + n;
  let left = n, ready = false;
  const aligned = max - (max % p.element);
  if (max >= p.min && aligned >= p.min) { left = aligned - p.filled; ready = true; }
  while (left > 0) {
    const h = s.queue[0], m = Math.min(left, h.length);
    new Uint8Array(p.buffer).set(new Uint8Array(h.buffer, h.offset, m), p.offset + p.filled);
    if (h.length === m) s.queue.shift(); else { h.offset += m; h.length -= m; }
    s.total -= m;
    p.filled += m;
    left -= m;
  }
  return ready;
};
const processInto = c => { const s = c[ST], done = []; while (s.into.length && s.total > 0) { const p = s.into[0]; if (!fillInto(s, p)) break; s.into.shift(); done.push(p); } return done; };
const pushBytes = (s, buffer, offset, length) => { s.queue.push({ buffer, offset, length }); s.total += length; };
const enqueueDetached = (c, p) => { const s = c[ST]; if (p.filled > 0) { let copy; try { copy = p.buffer.slice(p.offset, p.offset + p.filled); } catch (e) { errorBytes(c, e); throw e; } pushBytes(s, copy, 0, p.filled); } s.into.shift(); };
const enqueueBytes = (c, view) => {
  const s = c[ST], stream = s.stream;
  if (s.closing || stream[ST].state !== 'readable') return;
  const offset = view.byteOffset, length = view.byteLength;
  if ($.detached(view.buffer)) throw new TypeError("Failed to execute 'enqueue' on 'ReadableByteStreamController': chunk's buffer has been detached.");
  const buffer = takeBuffer(view.buffer);
  if (s.into.length) {
    const p = s.into[0];
    if ($.detached(p.buffer)) throw new TypeError('The BYOB request buffer has been detached.');
    clearInto(s);
    p.buffer = takeBuffer(p.buffer);
    if (p.type === 'none') enqueueDetached(c, p);
  }
  if (readableLocked(stream) && !isByob(stream[ST].reader)) {
    const rd = stream[ST].reader[ST];
    while (rd.requests.length && s.total > 0) byteFromQueue(c, rd.requests.shift());
    if (!rd.requests.length) pushBytes(s, buffer, offset, length);
    else { if (s.into.length) s.into.shift(); fulfillRead(stream, new Uint8Array(buffer, offset, length), false); }
  } else if (readableLocked(stream) && isByob(stream[ST].reader)) {
    pushBytes(s, buffer, offset, length);
    for (const p of processInto(c)) commitInto(stream, p);
  } else pushBytes(s, buffer, offset, length);
  pullBytes(c);
};
const respondWith = (c, n) => {
  const s = c[ST], p = s.into[0], state = s.stream[ST].state;
  if (state === 'closed') { if (n !== 0) throw new TypeError('bytesWritten must be 0 when calling respond() on a closed stream'); }
  else { if (n === 0) throw new TypeError('bytesWritten must be greater than 0 when calling respond() on a readable stream'); if (p.filled + n > p.length) throw new RangeError('bytesWritten out of range'); }
  p.buffer = takeBuffer(p.buffer);
  respondInner(c, n);
};
const respondInner = (c, n) => {
  const s = c[ST], p = s.into[0], stream = s.stream;
  clearInto(s);
  if (stream[ST].state === 'closed') {
    if (p.type === 'none') s.into.shift();
    if (readableLocked(stream) && isByob(stream[ST].reader)) { const done = []; while (readCount(stream) > done.length && s.into.length) done.push(s.into.shift()); for (const q of done) commitInto(stream, q); }
  } else {
    p.filled += n;
    if (p.type === 'none') { enqueueDetached(c, p); for (const q of processInto(c)) commitInto(stream, q); }
    else if (p.filled >= p.min) {
      s.into.shift();
      const rest = p.filled % p.element;
      if (rest > 0) { const end = p.offset + p.filled; pushBytes(s, p.buffer.slice(end - rest, end), 0, rest); }
      p.filled -= rest;
      const done = processInto(c);
      commitInto(stream, p);
      for (const q of done) commitInto(stream, q);
    }
  }
  pullBytes(c);
};
const readInto = (reader, view, min, q) => {
  const stream = reader[ST].stream, s0 = stream[ST];
  s0.disturbed = true;
  if (s0.state === 'errored') { q.error(s0.error); return; }
  const c = s0.ctl, s = c[ST], ctor = viewCtor(view), element = ctor === DataView ? 1 : ctor.BYTES_PER_ELEMENT;
  let buffer;
  const offset = view.byteOffset, length = view.byteLength;
  try { buffer = takeBuffer(view.buffer); } catch (e) { q.error(e); return; }
  const p = { buffer, size: buffer.byteLength, offset, length, filled: 0, min: min * element, element, ctor, type: 'byob' };
  if (s.into.length) { s.into.push(p); reader[ST].requests.push(q); return; }
  if (s0.state === 'closed') { q.close(new ctor(p.buffer, p.offset, 0)); return; }
  if (s.total > 0) {
    if (fillInto(s, p)) { const v = convertInto({ ...p, buffer: takeBuffer(p.buffer) }); afterDrain(c); q.chunk(v); return; }
    if (s.closing) { const e = new TypeError('Insufficient bytes to fill elements in the given buffer'); errorBytes(c, e); q.error(e); return; }
  }
  s.into.push(p);
  reader[ST].requests.push(q);
  pullBytes(c);
};
class ReadableByteStreamController {
  constructor() { illegal(); }
  get byobRequest() {
    const s = slot(this, 'byte controller');
    if (!s.byob && s.into.length) { const p = s.into[0], b = Object.create(ReadableStreamBYOBRequest.prototype); hide(b, ST, { kind: 'byob request', ctl: this, view: new Uint8Array(p.buffer, p.offset + p.filled, p.length - p.filled) }); s.byob = b; }
    return s.byob;
  }
  get desiredSize() { return desired(slot(this, 'byte controller')); }
  close() { const s = slot(this, 'byte controller'); if (s.closing) throw new TypeError("Failed to execute 'close' on 'ReadableByteStreamController': The stream has already been closed; do not close it again!"); if (s.stream[ST].state !== 'readable') throw new TypeError("Failed to execute 'close' on 'ReadableByteStreamController': The stream is not in the readable state and cannot be closed"); closeBytes(this); }
  enqueue(chunk) {
    const s = slot(this, 'byte controller');
    need(1, arguments, "'enqueue' on 'ReadableByteStreamController'");
    if (!ArrayBuffer.isView(chunk)) throw new TypeError("Failed to execute 'enqueue' on 'ReadableByteStreamController': parameter 1 is not of type 'ArrayBufferView'.");
    if (chunk.byteLength === 0 || chunk.buffer.byteLength === 0) throw new TypeError("Failed to execute 'enqueue' on 'ReadableByteStreamController': chunk has no bytes");
    if (s.closing) throw new TypeError('stream is closed or draining');
    if (s.stream[ST].state !== 'readable') throw new TypeError('The stream is not in the readable state and cannot be enqueued to');
    enqueueBytes(this, chunk);
  }
  error(e = undefined) { slot(this, 'byte controller'); errorBytes(this, e); }
}
tag(ReadableByteStreamController, 'ReadableByteStreamController');
class ReadableStreamBYOBRequest {
  constructor() { illegal(); }
  get view() { return slot(this, 'byob request').view; }
  respond(bytesWritten) {
    const s = slot(this, 'byob request');
    need(1, arguments, "'respond' on 'ReadableStreamBYOBRequest'");
    const n = Number(bytesWritten);
    if (!Number.isFinite(n) || n < 0 || n > Number.MAX_SAFE_INTEGER) throw new TypeError("Failed to execute 'respond' on 'ReadableStreamBYOBRequest': Value is outside the 'unsigned long long' value range.");
    if (!s.ctl) throw new TypeError('This BYOB request has been invalidated');
    if ($.detached(s.view.buffer)) throw new TypeError("The BYOB request's buffer has been detached and so cannot be used as a response");
    respondWith(s.ctl, Math.trunc(n));
  }
  respondWithNewView(view) {
    const s = slot(this, 'byob request');
    need(1, arguments, "'respondWithNewView' on 'ReadableStreamBYOBRequest'");
    if (!ArrayBuffer.isView(view)) throw new TypeError("Failed to execute 'respondWithNewView' on 'ReadableStreamBYOBRequest': parameter 1 is not of type 'ArrayBufferView'.");
    if (!s.ctl) throw new TypeError('This BYOB request has been invalidated');
    if ($.detached(view.buffer)) throw new TypeError('The given view\'s buffer has been detached and so cannot be used as a response');
    const c = s.ctl[ST], p = c.into[0], state = c.stream[ST].state;
    if (state === 'closed') { if (view.byteLength !== 0) throw new TypeError('The view\'s length must be 0 when calling respondWithNewView() on a closed stream'); } else if (view.byteLength === 0) throw new TypeError('The view\'s length must be greater than 0 when calling respondWithNewView() on a readable stream');
    if (p.offset + p.filled !== view.byteOffset) throw new RangeError('The region specified by view does not match byobRequest');
    if (p.size !== view.buffer.byteLength) throw new RangeError('The buffer of view has different capacity than byobRequest');
    if (p.filled + view.byteLength > p.length) throw new RangeError('The region specified by view is larger than byobRequest');
    const n = view.byteLength;
    p.buffer = takeBuffer(view.buffer);
    respondInner(s.ctl, n);
  }
}
tag(ReadableStreamBYOBRequest, 'ReadableStreamBYOBRequest');
class GenericReader {
  get closed() { const s = this && this[ST]; if (!s || s.kind !== this.constructor_) return rejectedWith(new TypeError('Illegal invocation')); return s.closed.promise; }
}
const readerOf = (o, kind) => (isA(o, kind) ? o[ST] : null);
const readerMembers = (cls, kind) => {
  Object.defineProperty(cls.prototype, 'closed', { get() { const s = readerOf(this, kind); return s ? s.closed.promise : rejectedWith(new TypeError('Illegal invocation')); }, configurable: true, enumerable: true });
  Object.defineProperty(cls.prototype, 'cancel', { value: { cancel(reason = undefined) { const s = readerOf(this, kind); if (!s) return rejectedWith(new TypeError('Illegal invocation')); if (!s.stream) return rejectedWith(new TypeError("Failed to execute 'cancel': This reader has been released")); return cancelReadable(s.stream, reason); } }.cancel, writable: true, configurable: true, enumerable: true });
  Object.defineProperty(cls.prototype, 'releaseLock', { value: { releaseLock() { const s = slot(this, kind); if (s.stream) releaseReader(this); } }.releaseLock, writable: true, configurable: true, enumerable: true });
};
class ReadableStreamDefaultReader {
  constructor(stream) {
    need(1, arguments, "'ReadableStreamDefaultReader'");
    if (!isA(stream, 'readable')) throw new TypeError("Failed to construct 'ReadableStreamDefaultReader': parameter 1 is not of type 'ReadableStream'.");
    if (readableLocked(stream)) throw new TypeError("Failed to construct 'ReadableStreamDefaultReader': This stream has already been locked for exclusive reading by another reader");
    attachReader(this, stream, 'reader');
  }
  read() { const s = readerOf(this, 'reader'); if (!s) return rejectedWith(new TypeError('Illegal invocation')); if (!s.stream) return rejectedWith(new TypeError('This readable stream reader has been released and cannot be used to read from its previous owner stream')); return readP(this); }
}
readerMembers(ReadableStreamDefaultReader, 'reader');
tag(ReadableStreamDefaultReader, 'ReadableStreamDefaultReader');
class ReadableStreamBYOBReader {
  constructor(stream) {
    need(1, arguments, "'ReadableStreamBYOBReader'");
    if (!isA(stream, 'readable')) throw new TypeError("Failed to construct 'ReadableStreamBYOBReader': parameter 1 is not of type 'ReadableStream'.");
    if (readableLocked(stream)) throw new TypeError("Failed to construct 'ReadableStreamBYOBReader': This stream has already been locked for exclusive reading by another reader");
    if (stream[ST].ctl[ST].kind !== 'byte controller') throw new TypeError("Failed to construct 'ReadableStreamBYOBReader': Cannot use a BYOB reader with a non-byte stream");
    attachReader(this, stream, 'byob reader');
  }
  read(view, options = {}) {
    const s = readerOf(this, 'byob reader');
    const no = e => rejectedWith(typeof e === 'string' ? new TypeError(e) : e);
    if (!s) return no('Illegal invocation');
    if (!ArrayBuffer.isView(view)) return no("Failed to execute 'read' on 'ReadableStreamBYOBReader': parameter 1 is not of type 'ArrayBufferView'.");
    let min;
    try { options = asObject(options, "Failed to execute 'read' on 'ReadableStreamBYOBReader'"); min = options.min === undefined ? 1 : Number(options.min); } catch (e) { return no(e); }
    if (!Number.isFinite(min) || min < 0 || min > Number.MAX_SAFE_INTEGER) return no("Value is outside the 'unsigned long long' value range.");
    min = Math.trunc(min);
    if ($.detached(view.buffer)) return no("The view's buffer has been detached");
    if (view.byteLength === 0 || view.buffer.byteLength === 0) return no('This readable byte stream reader cannot be used with a zero-length view');
    if (min === 0) return no('options.min must be greater than 0');
    if (view instanceof DataView ? min > view.byteLength : min > view.length) return rejectedWith(new RangeError("options.min must be less than or equal to view's length"));
    if (!s.stream) return no('This readable stream reader has been released and cannot be used to read from its previous owner stream');
    const d = pledge();
    const result = this[ST].result;
    readInto(this, view, min, { chunk: value => d.resolve(result(value, false)),
      close: value => d.resolve(result(value, true)), error: e => d.reject(e) });
    return d.promise;
  }
}
readerMembers(ReadableStreamBYOBReader, 'byob reader');
tag(ReadableStreamBYOBReader, 'ReadableStreamBYOBReader');

class ReadableStream {
  constructor(source = undefined, strat = {}) {
    hide(this, ST, { kind: 'readable', state: 'readable', reader: null, error: undefined, disturbed: false, ctl: null });
    if (source === null || (source !== undefined && typeof source !== 'object' && typeof source !== 'function')) throw new TypeError("Failed to construct 'ReadableStream': parameter 1 is not of type 'object'.");
    const st = strategy(strat, "Failed to construct 'ReadableStream'");
    const src = source === undefined ? {} : source, what = "Failed to construct 'ReadableStream'";
    let auto = src.autoAllocateChunkSize;
    const cancel = method(src, 'cancel', what), pull = method(src, 'pull', what), start = method(src, 'start', what);
    let type = src.type;
    if (type !== undefined) { type = str(type); if (type !== 'bytes') throw new TypeError(`${what}: The provided value '${type}' is not a valid enum value of type ReadableStreamType.`); }
    if (auto !== undefined) { auto = Number(auto); if (!Number.isFinite(auto) || auto < 0) throw new TypeError(`${what}: autoAllocateChunkSize is out of range`); auto = Math.trunc(auto); }
    const run = c => (start ? stApply(start, src, [c]) : undefined), more = pull ? c => invokeP(pull, src, c) : () => resolvedWith(undefined), end = cancel ? w => invokeP(cancel, src, w) : () => resolvedWith(undefined);
    if (type === 'bytes') {
      if (st.size !== undefined) throw new RangeError(`${what}: The strategy for a byte stream cannot have a size function`);
      const h = highWater(st, 0);
      if (auto === 0) throw new TypeError(`${what}: autoAllocateChunkSize must be greater than 0`);
      setupBytes(this, run, more, end, h, auto);
    } else { const size = sizeOf(st); setupDefault(this, run, more, end, highWater(st, 1), size); }
  }
  static from(asyncIterable) { need(1, arguments, "'from' on 'ReadableStream'"); return readableFrom(asyncIterable); }
  get locked() { slot(this, 'readable'); return readableLocked(this); }
  cancel(reason = undefined) { if (!isA(this, 'readable')) return rejectedWith(new TypeError('Illegal invocation')); if (readableLocked(this)) return rejectedWith(new TypeError("Failed to execute 'cancel' on 'ReadableStream': Cannot cancel a locked stream")); return cancelReadable(this, reason); }
  getReader(options = {}) {
    slot(this, 'readable');
    const mode = asObject(options, "Failed to execute 'getReader' on 'ReadableStream'").mode;
    if (mode === undefined) return acquireReader(this);
    if (str(mode) !== 'byob') throw new TypeError(`Failed to execute 'getReader' on 'ReadableStream': The provided value '${mode}' is not a valid enum value of type ReadableStreamReaderMode.`);
    return acquireByob(this);
  }
  pipeThrough(transform, options = {}) {
    slot(this, 'readable');
    need(1, arguments, "'pipeThrough' on 'ReadableStream'");
    const what = "Failed to execute 'pipeThrough' on 'ReadableStream'";
    if (transform === null || typeof transform !== 'object') throw new TypeError(`${what}: parameter 1 is not of type 'ReadableWritablePair'.`);
    const { readable } = transform;
    if (!isA(readable, 'readable')) throw new TypeError(`${what}: Failed to read the 'readable' property from 'ReadableWritablePair': Failed to convert value to 'ReadableStream'.`);
    const { writable } = transform;
    if (!isA(writable, 'writable')) throw new TypeError(`${what}: Failed to read the 'writable' property from 'ReadableWritablePair': Failed to convert value to 'WritableStream'.`);
    const o = pipeOptions(options, what);
    if (readableLocked(this)) throw new TypeError(`${what}: Cannot pipe a locked stream`);
    if (writableLocked(writable)) throw new TypeError(`${what}: parameter 1's 'writable' is locked`);
    quietly(pipe(this, writable, o));
    return readable;
  }
  pipeTo(destination, options = {}) {
    if (!isA(this, 'readable')) return rejectedWith(new TypeError('Illegal invocation'));
    const what = "Failed to execute 'pipeTo' on 'ReadableStream'";
    if (!isA(destination, 'writable')) return rejectedWith(new TypeError(`${what}: parameter 1 is not of type 'WritableStream'.`));
    let o;
    try { o = pipeOptions(options, what); } catch (e) { return rejectedWith(e); }
    if (readableLocked(this)) return rejectedWith(new TypeError(`${what}: Cannot pipe a locked stream`));
    if (writableLocked(destination)) return rejectedWith(new TypeError(`${what}: Cannot pipe to a locked stream`));
    return pipe(this, destination, o);
  }
  tee() { slot(this, 'readable'); return teeStream(this, false); }
  values(options = {}) {
    slot(this, 'readable');
    const prevent = !!asObject(options, "Failed to execute 'values' on 'ReadableStream'").preventCancel;
    const it = Object.create(streamIterator);
    hide(it, ST, { kind: 'iterator', reader: acquireReader(this), prevent, going: null, done: false });
    return it;
  }
}
Object.defineProperty(ReadableStream, 'from', { enumerable: true });
tag(ReadableStream, 'ReadableStream');
Object.defineProperty(ReadableStream.prototype, Symbol.asyncIterator, { value: ReadableStream.prototype.values, writable: true, configurable: true, enumerable: false });
const asyncIteratorProto = Object.getPrototypeOf(Object.getPrototypeOf((async function* () {}).prototype));
const runIteratorStep = (s, fn) => {
  let p;
  const clear = () => { if (s.going === p) s.going = null; };
  p = then(s.going ? then(s.going, fn, fn) : fn(), v => { clear(); return v; }, e => { clear(); throw e; });
  s.going = p;
  return p;
};
const streamIterator = Object.create(asyncIteratorProto, {
  next: { value: function next() {
    if (!isA(this, 'iterator')) return rejectedWith(new TypeError('Illegal invocation'));
    const s = this[ST];
    const go = () => {
      if (s.done) return resolvedWith({ value: undefined, done: true });
      const d = pledge();
      readDefault(s.reader, {
        chunk: value => d.resolve({ value, done: false }),
        close: () => { s.done = true; releaseReader(s.reader); d.resolve({ value: undefined, done: true }); },
        error: e => { s.done = true; releaseReader(s.reader); d.reject(e); },
      });
      return d.promise;
    };
    return runIteratorStep(s, go);
  }, writable: true, configurable: true, enumerable: true },
  return: { value: { return(value) {
    if (!isA(this, 'iterator')) return rejectedWith(new TypeError('Illegal invocation'));
    const s = this[ST];
    const end = () => {
      if (s.done) return resolvedWith({ value, done: true });
      s.done = true;
      if (!s.prevent) { const p = cancelReadable(s.reader[ST].stream, value); releaseReader(s.reader); return then(p, () => ({ value, done: true })); }
      releaseReader(s.reader);
      return resolvedWith({ value, done: true });
    };
    return runIteratorStep(s, end);
  } }.return, writable: true, configurable: true, enumerable: true },
});
const readableFrom = iterable => {
  // Web IDL async_sequence requires an object before looking up either iterator.
  if (iterable === null || (typeof iterable !== 'object' && typeof iterable !== 'function')) throw new TypeError('ReadableStream.from: expected an object');
  let f = iterable[Symbol.asyncIterator], sync = false;
  if (f === undefined || f === null) { f = iterable[Symbol.iterator]; sync = true; }
  if (typeof f !== 'function') throw new TypeError('ReadableStream.from: the value is not iterable');
  const it = stApply(f, iterable, []);
  if (it === null || (typeof it !== 'object' && typeof it !== 'function')) throw new TypeError('ReadableStream.from: the iterator is not an object');
  const { next } = it;
  return makeReadable(() => {}, c => {
    let p;
    try { p = resolvedWith(stApply(next, it, [])); } catch (e) { return rejectedWith(e); }
    return then(p, r => {
      if (r === null || (typeof r !== 'object' && typeof r !== 'function')) throw new TypeError('The iterator did not return an object');
      if (r.done) { closeDefault(c); return; }
      const v = r.value;
      if (sync) return then(resolvedWith(v), x => enqueueDefault(c, x));
      enqueueDefault(c, v);
    });
  }, why => {
    let g;
    try { g = it.return; } catch (e) { return rejectedWith(e); }
    if (g === undefined || g === null) return resolvedWith(undefined);
    let p;
    try { if (typeof g !== 'function') throw new TypeError("the iterator's return is not a function"); p = resolvedWith(stApply(g, it, [why])); } catch (e) { return rejectedWith(e); }
    return then(p, r => { if (r === null || (typeof r !== 'object' && typeof r !== 'function')) throw new TypeError('The iterator did not return an object'); });
  }, 0);
};
const pipeOptions = (o, what) => {
  o = asObject(o, what);
  const preventAbort = !!o.preventAbort, preventCancel = !!o.preventCancel, preventClose = !!o.preventClose, { signal } = o;
  if (signal !== undefined && !isAbortSignal(signal)) throw new TypeError(`${what}: member signal is not of type 'AbortSignal'.`);
  return { preventAbort, preventCancel, preventClose, signal };
};
const pipe = (source, dest, { preventAbort, preventCancel, preventClose, signal }) => {
  const reader = acquireReader(source), writer = acquireWriter(dest), d = pledge(), s = source[ST], t = dest[ST];
  s.disturbed = true;
  let closing = false, current = resolvedWith(undefined), abortAlgo = null;
  const finish = (bad, e) => { releaseWriter(writer); releaseReader(reader); if (signal && abortAlgo) signal[ALGOS].delete(abortAlgo); if (bad) d.reject(e); else d.resolve(undefined); };
  const written = () => { const was = current; return then(current, () => (was !== current ? written() : undefined)); };
  const shutdown = (action, bad, e) => {
    if (closing) return;
    closing = true;
    const go = () => { if (!action) { finish(bad, e); return; } then(action(), () => finish(bad, e), f => finish(true, f)); };
    if (t.state === 'writable' && !closeQueued(dest)) then(written(), go); else go();
  };
  if (signal) {
    abortAlgo = () => {
      const e = signal.reason, acts = [];
      if (!preventAbort) acts.push(() => (t.state === 'writable' ? abortWritable(dest, e) : resolvedWith(undefined)));
      if (!preventCancel) acts.push(() => (s.state === 'readable' ? cancelReadable(source, e) : resolvedWith(undefined)));
      shutdown(() => Promise.all(acts.map(f => f())), true, e);
    };
    if (signal.aborted) { abortAlgo(); return d.promise; }
    signal[ALGOS].add(abortAlgo);
  }
  const sourceErrored = e => { if (!preventAbort) shutdown(() => abortWritable(dest, e), true, e); else shutdown(null, true, e); };
  const destErrored = e => { if (!preventCancel) shutdown(() => cancelReadable(source, e), true, e); else shutdown(null, true, e); };
  const sourceClosed = () => { if (!preventClose) shutdown(() => closeWithPropagation(writer)); else shutdown(null); };
  const watch = (state, p, f, g) => { quietly(then(p, f, g)); };
  if (s.state === 'errored') sourceErrored(s.error); else watch(s, reader[ST].closed.promise, undefined, sourceErrored);
  if (t.state === 'errored') destErrored(t.error); else watch(t, writer[ST].closed.promise, undefined, destErrored);
  if (s.state === 'closed') sourceClosed(); else watch(s, reader[ST].closed.promise, sourceClosed, undefined);
  if (closeQueued(dest) || t.state === 'closed') { const e = new TypeError('the destination writable stream closed before all data could be piped to it'); if (!preventCancel) shutdown(() => cancelReadable(source, e), true, e); else shutdown(null, true, e); }
  const step = () => {
    if (closing) return resolvedWith(true);
    return then(writer[ST].ready.promise, () => {
      if (closing) return true;
      const q = pledge();
      readDefault(reader, { chunk: c => { current = then(resolvedWith(undefined), () => then(writeTo(writer, c), undefined, () => {})); quietly(current); q.resolve(false); }, close: () => q.resolve(true), error: () => q.resolve(true) });
      return q.promise;
    });
  };
  const loop = () => { then(step(), end => { if (!end) loop(); }, () => {}); };
  loop();
  return d.promise;
};
const teeStream = (r, clone) => {
  const ctlKind = r[ST].ctl[ST].kind;
  if (ctlKind === 'byte controller') return teeBytes(r);
  const reader = acquireReader(r), d = pledge();
  let reading = false, again = false, c1 = false, c2 = false, why1, why2, b1, b2;
  const pull = () => {
    if (reading) { again = true; return resolvedWith(undefined); }
    reading = true;
    readDefault(reader, {
      chunk: chunk => queueMicrotask(() => {
        again = false;
        let second = chunk;
        if (clone && !c2) { try { second = structuredClone(chunk); } catch (e) { errorDefault(b1[ST].ctl, e); errorDefault(b2[ST].ctl, e); d.resolve(cancelReadable(r, e)); return; } }
        if (!c1) enqueueDefault(b1[ST].ctl, chunk);
        if (!c2) enqueueDefault(b2[ST].ctl, second);
        reading = false;
        if (again) pull();
      }),
      close: () => { reading = false; if (!c1) closeDefault(b1[ST].ctl); if (!c2) closeDefault(b2[ST].ctl); if (!c1 || !c2) d.resolve(undefined); },
      error: () => { reading = false; },
    });
    return resolvedWith(undefined);
  };
  const cancel = n => why => { if (n === 1) { c1 = true; why1 = why; } else { c2 = true; why2 = why; } if (c1 && c2) d.resolve(cancelReadable(r, [why1, why2])); return d.promise; };
  b1 = makeReadable(() => {}, pull, cancel(1));
  b2 = makeReadable(() => {}, pull, cancel(2));
  then(reader[ST].closed.promise, undefined, e => { errorDefault(b1[ST].ctl, e); errorDefault(b2[ST].ctl, e); if (!c1 || !c2) d.resolve(undefined); });
  return [b1, b2];
};
const teeBytes = r => {
  let reader = acquireReader(r);
  const d = pledge();
  let reading = false, again1 = false, again2 = false, c1 = false, c2 = false, why1, why2, b1, b2;
  const watch = rd => then(rd[ST].closed.promise, undefined, e => { if (rd !== reader) return; errorBytes(b1[ST].ctl, e); errorBytes(b2[ST].ctl, e); if (!c1 || !c2) d.resolve(undefined); });
  const copyView = v => new Uint8Array(v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength));
  const more = () => { reading = false; if (again1) pull1(); else if (again2) pull2(); };
  const broken = e => { errorBytes(b1[ST].ctl, e); errorBytes(b2[ST].ctl, e); d.resolve(cancelReadable(r, e)); };
  const pullDefault = () => {
    if (isByob(reader)) { releaseReader(reader); reader = acquireReader(r); watch(reader); }
    readDefault(reader, {
      chunk: chunk => queueMicrotask(() => {
        again1 = again2 = false;
        let one = chunk, two = chunk;
        if (!c1 && !c2) { try { two = copyView(chunk); } catch (e) { broken(e); return; } }
        if (!c1) enqueueBytes(b1[ST].ctl, one);
        if (!c2) enqueueBytes(b2[ST].ctl, two);
        more();
      }),
      close: () => {
        reading = false;
        if (!c1) closeBytes(b1[ST].ctl);
        if (!c2) closeBytes(b2[ST].ctl);
        if (!c1 && b1[ST].state === 'closed' && b1[ST].ctl[ST].into.length) respondWith(b1[ST].ctl, 0);
        if (!c2 && b2[ST].state === 'closed' && b2[ST].ctl[ST].into.length) respondWith(b2[ST].ctl, 0);
        if (!c1 || !c2) d.resolve(undefined);
      },
      error: () => { reading = false; },
    });
  };
  const pullInto = (view, second) => {
    if (!isByob(reader)) { releaseReader(reader); reader = acquireByob(r); watch(reader); }
    const mine = second ? b2 : b1, other = second ? b1 : b2;
    readInto(reader, view, 1, {
      chunk: chunk => queueMicrotask(() => {
        again1 = again2 = false;
        const mineOff = second ? c2 : c1, otherOff = second ? c1 : c2;
        if (!otherOff) {
          let copy;
          try { copy = copyView(chunk); } catch (e) { broken(e); return; }
          if (!mineOff) newView(mine[ST].ctl, chunk);
          enqueueBytes(other[ST].ctl, copy);
        } else if (!mineOff) newView(mine[ST].ctl, chunk);
        more();
      }),
      close: chunk => {
        reading = false;
        const mineOff = second ? c2 : c1, otherOff = second ? c1 : c2;
        if (!mineOff) closeBytes(mine[ST].ctl);
        if (!otherOff) closeBytes(other[ST].ctl);
        if (chunk !== undefined) { if (!mineOff) newView(mine[ST].ctl, chunk); if (!otherOff && other[ST].state === 'closed' && other[ST].ctl[ST].into.length) respondWith(other[ST].ctl, 0); }
        if (!mineOff || !otherOff) d.resolve(undefined);
      },
      error: () => { reading = false; },
    });
  };
  const newView = (c, view) => { const s = c[ST], p = s.into[0], n = view.byteLength; p.buffer = takeBuffer(view.buffer); respondInner(c, n); };
  const pull1 = () => { if (reading) { again1 = true; return resolvedWith(undefined); } reading = true; const q = b1[ST].ctl.byobRequest; if (!q) pullDefault(); else pullInto(q[ST].view, false); return resolvedWith(undefined); };
  const pull2 = () => { if (reading) { again2 = true; return resolvedWith(undefined); } reading = true; const q = b2[ST].ctl.byobRequest; if (!q) pullDefault(); else pullInto(q[ST].view, true); return resolvedWith(undefined); };
  b1 = makeByteReadable(() => {}, pull1, why => { c1 = true; why1 = why; if (c2) d.resolve(cancelReadable(r, [why1, why2])); return d.promise; });
  b2 = makeByteReadable(() => {}, pull2, why => { c2 = true; why2 = why; if (c1) d.resolve(cancelReadable(r, [why1, why2])); return d.promise; });
  watch(reader);
  return [b1, b2];
};

// ----------------------------------------------------- writable streams
const writableLocked = w => w[ST].writer !== null;
const newWritable = (w = Object.create(WritableStream.prototype)) => { hide(w, ST, { kind: 'writable', state: 'writable', error: undefined, writer: null, ctl: null, requests: [], inflight: null, closeRequest: null, closing: null, pendingAbort: null, pressure: false }); return w; };
const closeQueued = w => w[ST].closeRequest !== null || w[ST].closing !== null;
const acquireWriter = w => { if (writableLocked(w)) throw new TypeError("Failed to construct 'WritableStreamDefaultWriter': Cannot create writer when stream is locked"); const wr = Object.create(WritableStreamDefaultWriter.prototype); attachWriter(wr, w); return wr; };
const attachWriter = (wr, w) => {
  const s = w[ST], x = { kind: 'writer', stream: w, ready: null, closed: null };
  hide(wr, ST, x);
  s.writer = wr;
  if (s.state === 'writable') { x.ready = !closeQueued(w) && s.pressure ? pledge() : settled(); x.closed = pledge(); }
  else if (s.state === 'erroring') { x.ready = refused(s.error); x.closed = pledge(); }
  else if (s.state === 'closed') { x.ready = settled(); x.closed = settled(); }
  else { x.ready = refused(s.error); x.closed = refused(s.error); }
};
const readyError = (wr, e) => { const x = wr[ST]; if (x.ready.state === undefined) x.ready.reject(e); else x.ready = refused(e); quietly(x.ready.promise); };
const closedError = (wr, e) => { const x = wr[ST]; if (x.closed.state === undefined) x.closed.reject(e); else x.closed = refused(e); quietly(x.closed.promise); };
const releaseWriter = wr => { const x = wr[ST], w = x.stream; if (!w) return; const e = new TypeError('This writable stream writer has been released and cannot be used to monitor the stream\'s state'); readyError(wr, e); closedError(wr, e); w[ST].writer = null; x.stream = null; };
const abortWritable = (w, why) => {
  const s = w[ST];
  if (s.state === 'closed' || s.state === 'errored') return resolvedWith(undefined);
  s.ctl[ST].abort(why);
  if (s.state === 'closed' || s.state === 'errored') return resolvedWith(undefined);
  if (s.pendingAbort) return s.pendingAbort.d.promise;
  const was = s.state === 'erroring';
  if (was) why = undefined;
  const d = pledge();
  s.pendingAbort = { d, why, was };
  if (!was) startErroring(w, why);
  return d.promise;
};
const closeWritable = w => {
  const s = w[ST];
  if (s.state === 'closed' || s.state === 'errored') return rejectedWith(new TypeError(`The stream (in ${s.state} state) is not in the writable state and cannot be closed`));
  const d = pledge();
  s.closeRequest = d;
  if (s.writer && s.pressure && s.state === 'writable') s.writer[ST].ready.resolve(undefined);
  const c = s.ctl[ST];
  enqueueSized(c, CLOSE, 0);
  advance(s.ctl);
  return d.promise;
};
const CLOSE = $.symbol('close');
const startErroring = (w, e) => {
  const s = w[ST];
  s.state = 'erroring'; s.error = e;
  if (s.writer) readyError(s.writer, e);
  if (!s.inflight && !s.closing && s.ctl[ST].started) finishErroring(w);
};
const finishErroring = w => {
  const s = w[ST], c = s.ctl[ST];
  s.state = 'errored';
  c.queue = []; c.total = 0;
  const e = s.error;
  for (const q of s.requests) q.reject(e);
  s.requests = [];
  if (!s.pendingAbort) { rejectClose(w); return; }
  const a = s.pendingAbort;
  s.pendingAbort = null;
  if (a.was) { a.d.reject(e); rejectClose(w); return; }
  const f = c.abortAlgo; clearWritable(c);
  then(f(a.why), () => { a.d.resolve(undefined); rejectClose(w); }, x => { a.d.reject(x); rejectClose(w); });
};
const rejectClose = w => { const s = w[ST]; if (s.closeRequest) { s.closeRequest.reject(s.error); s.closeRequest = null; } if (s.writer) closedError(s.writer, s.error); };
const dealWith = (w, e) => { if (w[ST].state === 'writable') startErroring(w, e); else finishErroring(w); };
const clearWritable = c => { c.write = c.close = c.abortAlgo = c.size = undefined; };
const setupWritable = (w, start, write, close, abort, hwm, size) => {
  const c = Object.create(WritableStreamDefaultController.prototype), s = { kind: 'writable controller', stream: w, queue: [], total: 0, started: false, hwm, size, write, close, abortAlgo: abort, controller: new AbortController(), abort: why => s.controller.abort(why) };
  hide(c, ST, s);
  w[ST].ctl = c;
  updatePressure(w, hwm - s.total <= 0);
  const p = resolvedWith(start(c));
  then(p, () => { s.started = true; advance(c); }, e => { s.started = true; dealWith(w, e); });
  return c;
};
const updatePressure = (w, on) => { const s = w[ST]; if (s.writer && on !== s.pressure) { const x = s.writer[ST]; if (on) x.ready = pledge(); else x.ready.resolve(undefined); } s.pressure = on; };
const advance = ctl => {
  const c = ctl[ST], w = c.stream, s = w[ST];
  if (!c.started || s.inflight) return;
  if (s.state === 'erroring') { finishErroring(w); return; }
  if (!c.queue.length) return;
  const v = c.queue[0].value;
  if (v === CLOSE) {
    s.closing = s.closeRequest; s.closeRequest = null;
    dequeueSized(c);
    const f = c.close; clearWritable(c);
    then(f(), () => {
      s.closing.resolve(undefined); s.closing = null;
      if (s.state === 'erroring') { s.error = undefined; if (s.pendingAbort) { s.pendingAbort.d.resolve(undefined); s.pendingAbort = null; } }
      s.state = 'closed';
      if (s.writer) s.writer[ST].closed.resolve(undefined);
    }, e => { s.closing.reject(e); s.closing = null; if (s.pendingAbort) { s.pendingAbort.d.reject(e); s.pendingAbort = null; } dealWith(w, e); });
    return;
  }
  s.inflight = s.requests.shift();
  then(c.write(v, ctl), () => {
    s.inflight.resolve(undefined); s.inflight = null;
    dequeueSized(c);
    if (!closeQueued(w) && s.state === 'writable') updatePressure(w, c.hwm - c.total <= 0);
    advance(ctl);
  }, e => { if (s.state === 'writable') clearWritable(c); s.inflight.reject(e); s.inflight = null; dealWith(w, e); });
};
const writableError = (ctl, e) => { const c = ctl[ST]; if (c.stream[ST].state === 'writable') { clearWritable(c); startErroring(c.stream, e); } };
const writeTo = (wr, chunk) => {
  const w = wr[ST].stream, s = w[ST], ctl = s.ctl, c = ctl[ST];
  let n;
  if (c.size === undefined) n = 1; else try { n = c.size(chunk); } catch (e) { writableError(ctl, e); n = 1; }
  if (wr[ST].stream !== w) return rejectedWith(new TypeError('Cannot write to a stream using a released writer'));
  if (s.state === 'errored') return rejectedWith(s.error);
  if (closeQueued(w) || s.state === 'closed') return rejectedWith(new TypeError('The stream is closing or closed and cannot be written to'));
  if (s.state === 'erroring') return rejectedWith(s.error);
  const d = pledge();
  s.requests.push(d);
  try { enqueueSized(c, chunk, n); } catch (e) { writableError(ctl, e); return d.promise; }
  if (!closeQueued(w) && s.state === 'writable') updatePressure(w, c.hwm - c.total <= 0);
  advance(ctl);
  return d.promise;
};
const closeWithPropagation = wr => { const w = wr[ST].stream, s = w[ST]; if (closeQueued(w) || s.state === 'closed') return resolvedWith(undefined); if (s.state === 'errored') return rejectedWith(s.error); return closeWritable(w); };
class WritableStreamDefaultController {
  constructor() { illegal(); }
  get signal() { return slot(this, 'writable controller').controller.signal; }
  error(e = undefined) { const s = slot(this, 'writable controller'); if (s.stream[ST].state === 'writable') writableError(this, e); }
}
tag(WritableStreamDefaultController, 'WritableStreamDefaultController');
class WritableStream {
  constructor(sink = undefined, strat = {}) {
    newWritable(this);
    const what = "Failed to construct 'WritableStream'";
    if (sink === null || (sink !== undefined && typeof sink !== 'object' && typeof sink !== 'function')) throw new TypeError(`${what}: parameter 1 is not of type 'object'.`);
    const st = strategy(strat, what), k = sink === undefined ? {} : sink;
    const abort = method(k, 'abort', what), close = method(k, 'close', what), start = method(k, 'start', what), type = k.type, write = method(k, 'write', what);
    if (type !== undefined) throw new RangeError(`${what}: Invalid type is specified`);
    const size = sizeOf(st);
    setupWritable(this, c => (start ? stApply(start, k, [c]) : undefined), write ? (v, c) => invokeP(write, k, v, c) : () => resolvedWith(undefined), close ? () => invokeP(close, k) : () => resolvedWith(undefined), abort ? w => invokeP(abort, k, w) : () => resolvedWith(undefined), highWater(st, 1), size);
  }
  get locked() { slot(this, 'writable'); return writableLocked(this); }
  abort(reason = undefined) { if (!isA(this, 'writable')) return rejectedWith(new TypeError('Illegal invocation')); if (writableLocked(this)) return rejectedWith(new TypeError("Failed to execute 'abort' on 'WritableStream': Cannot abort a stream that already has a writer")); return abortWritable(this, reason); }
  close() { if (!isA(this, 'writable')) return rejectedWith(new TypeError('Illegal invocation')); if (writableLocked(this)) return rejectedWith(new TypeError("Failed to execute 'close' on 'WritableStream': Cannot close a stream that already has a writer")); if (closeQueued(this)) return rejectedWith(new TypeError("Failed to execute 'close' on 'WritableStream': Cannot close an already-closing stream")); return closeWritable(this); }
  getWriter() { slot(this, 'writable'); return acquireWriter(this); }
}
tag(WritableStream, 'WritableStream');
class WritableStreamDefaultWriter {
  constructor(stream) {
    need(1, arguments, "'WritableStreamDefaultWriter'");
    if (!isA(stream, 'writable')) throw new TypeError("Failed to construct 'WritableStreamDefaultWriter': parameter 1 is not of type 'WritableStream'.");
    if (writableLocked(stream)) throw new TypeError("Failed to construct 'WritableStreamDefaultWriter': Cannot create writer when stream is locked");
    attachWriter(this, stream);
  }
  get closed() { return isA(this, 'writer') ? this[ST].closed.promise : rejectedWith(new TypeError('Illegal invocation')); }
  get desiredSize() { const x = slot(this, 'writer'); if (!x.stream) throw new TypeError('This writable stream writer has been released'); const s = x.stream[ST]; return s.state === 'errored' || s.state === 'erroring' ? null : s.state === 'closed' ? 0 : s.ctl[ST].hwm - s.ctl[ST].total; }
  get ready() { return isA(this, 'writer') ? this[ST].ready.promise : rejectedWith(new TypeError('Illegal invocation')); }
  abort(reason = undefined) { if (!isA(this, 'writer')) return rejectedWith(new TypeError('Illegal invocation')); if (!this[ST].stream) return rejectedWith(new TypeError('This writable stream writer has been released')); return abortWritable(this[ST].stream, reason); }
  close() { if (!isA(this, 'writer')) return rejectedWith(new TypeError('Illegal invocation')); const w = this[ST].stream; if (!w) return rejectedWith(new TypeError('This writable stream writer has been released')); if (closeQueued(w)) return rejectedWith(new TypeError('Cannot close an already-closing stream')); return closeWritable(w); }
  releaseLock() { slot(this, 'writer'); if (this[ST].stream) releaseWriter(this); }
  write(chunk = undefined) { if (!isA(this, 'writer')) return rejectedWith(new TypeError('Illegal invocation')); if (!this[ST].stream) return rejectedWith(new TypeError('This writable stream writer has been released')); return writeTo(this, chunk); }
}
tag(WritableStreamDefaultWriter, 'WritableStreamDefaultWriter');

// ---------------------------------------------------- transform streams
const setupTransform = (t, start, transform, flush, cancel, writeHwm, writeSize, readHwm, readSize) => {
  const s = { kind: 'transform', readable: null, writable: null, pressure: undefined, change: null, ctl: null };
  hide(t, ST, s);
  const started = pledge();
  const setPressure = on => { if (s.change) s.change.resolve(undefined); s.change = pledge(); s.pressure = on; };
  const c = Object.create(TransformStreamDefaultController.prototype), cs = { kind: 'transform controller', stream: t, transform, flush, cancel, finish: null };
  hide(c, ST, cs);
  s.ctl = c;
  const clear = () => { cs.transform = cs.flush = cs.cancel = undefined; };
  const unblock = () => { if (s.pressure) setPressure(false); };
  s.errorWritable = e => { clear(); writableError(s.writable[ST].ctl, e); unblock(); };
  s.error = e => { errorDefault(s.readable[ST].ctl, e); s.errorWritable(e); };
  s.setPressure = setPressure;
  const perform = chunk => then(cs.transform(chunk, c), undefined, e => { s.error(e); throw e; });
  s.writable = newWritable();
  s.readable = newReadable();
  const rctl = () => s.readable[ST].ctl;
  const write = chunk => {
    if (!s.pressure) return perform(chunk);
    return then(s.change.promise, () => { if (s.writable[ST].state === 'erroring') throw s.writable[ST].error; return perform(chunk); });
  };
  const abort = why => {
    if (cs.finish) return cs.finish.promise;
    cs.finish = pledge();
    const p = cs.cancel(why); clear();
    then(p, () => { if (s.readable[ST].state === 'errored') cs.finish.reject(s.readable[ST].error); else { errorDefault(rctl(), why); cs.finish.resolve(undefined); } }, e => { errorDefault(rctl(), e); cs.finish.reject(e); });
    return cs.finish.promise;
  };
  const close = () => {
    if (cs.finish) return cs.finish.promise;
    cs.finish = pledge();
    const p = cs.flush(c); clear();
    then(p, () => { if (s.readable[ST].state === 'errored') cs.finish.reject(s.readable[ST].error); else { closeDefault(rctl()); cs.finish.resolve(undefined); } }, e => { errorDefault(rctl(), e); cs.finish.reject(e); });
    return cs.finish.promise;
  };
  const sourceCancel = why => {
    if (cs.finish) return cs.finish.promise;
    cs.finish = pledge();
    const p = cs.cancel(why); clear();
    then(p, () => { if (s.writable[ST].state === 'errored') cs.finish.reject(s.writable[ST].error); else { writableError(s.writable[ST].ctl, why); unblock(); cs.finish.resolve(undefined); } }, e => { writableError(s.writable[ST].ctl, e); unblock(); cs.finish.reject(e); });
    return cs.finish.promise;
  };
  setupWritable(s.writable, () => started.promise, write, close, abort, writeHwm, writeSize);
  setupDefault(s.readable, () => started.promise, () => { setPressure(false); return s.change.promise; }, sourceCancel, readHwm, readSize);
  setPressure(true);
  started.resolve(start(c));
  return c;
};
const transformEnqueue = (c, chunk) => {
  const t = c[ST].stream[ST], r = t.readable[ST].ctl;
  if (!canEnqueue(r[ST])) throw new TypeError("Failed to execute 'enqueue' on 'TransformStreamDefaultController': Readable side is not in a state that permits enqueue");
  try { enqueueDefault(r, chunk); } catch (e) { t.errorWritable(e); throw t.readable[ST].error; }
  const s = r[ST], on = !((readableLocked(s.stream) && readCount(s.stream) > 0) || desired(s) > 0);
  if (on !== t.pressure) t.setPressure(on);
};
class TransformStreamDefaultController {
  constructor() { illegal(); }
  get desiredSize() { return desired(slot(this, 'transform controller').stream[ST].readable[ST].ctl[ST]); }
  enqueue(chunk = undefined) { slot(this, 'transform controller'); transformEnqueue(this, chunk); }
  error(reason = undefined) { slot(this, 'transform controller').stream[ST].error(reason); }
  terminate() { const t = slot(this, 'transform controller').stream[ST]; closeDefault(t.readable[ST].ctl); t.errorWritable(new TypeError('The transform stream has been terminated')); }
}
tag(TransformStreamDefaultController, 'TransformStreamDefaultController');
class TransformStream {
  constructor(transformer = undefined, writableStrategy = {}, readableStrategy = {}) {
    const what = "Failed to construct 'TransformStream'";
    if (transformer === null || (transformer !== undefined && typeof transformer !== 'object' && typeof transformer !== 'function')) throw new TypeError(`${what}: parameter 1 is not of type 'object'.`);
    const ws = strategy(writableStrategy, what), rs = strategy(readableStrategy, what), o = transformer === undefined ? {} : transformer;
    const cancel = method(o, 'cancel', what), flush = method(o, 'flush', what), readableType = o.readableType, start = method(o, 'start', what), transform = method(o, 'transform', what), writableType = o.writableType;
    if (readableType !== undefined) throw new RangeError(`${what}: Invalid readableType specified`);
    if (writableType !== undefined) throw new RangeError(`${what}: Invalid writableType specified`);
    const rh = highWater(rs, 0), rz = sizeOf(rs), wh = highWater(ws, 1), wz = sizeOf(ws);
    setupTransform(this, c => (start ? stApply(start, o, [c]) : undefined), transform ? (v, c) => invokeP(transform, o, v, c) : (v, c) => { try { transformEnqueue(c, v); return resolvedWith(undefined); } catch (e) { return rejectedWith(e); } }, flush ? c => invokeP(flush, o, c) : () => resolvedWith(undefined), cancel ? w => invokeP(cancel, o, w) : () => resolvedWith(undefined), wh, wz, rh, rz);
  }
  get readable() { return slot(this, 'transform').readable; }
  get writable() { return slot(this, 'transform').writable; }
}
tag(TransformStream, 'TransformStream');
// A pair of streams the prelude transforms between.
const makeTransform = (transform, flush, cancel) => { const t = {}; setupTransform(t, () => {}, (v, c) => { try { return resolvedWith(transform(v, x => transformEnqueue(c, x))); } catch (e) { return rejectedWith(e); } }, c => { try { return resolvedWith(flush(x => transformEnqueue(c, x))); } catch (e) { return rejectedWith(e); } }, cancel ? w => { try { return resolvedWith(cancel(w)); } catch (e) { return rejectedWith(e); } } : () => resolvedWith(undefined), 1, () => 1, 0, () => 1); return t[ST]; };
const sizeFunctions = { count: { size() { return 1; } }.size, bytes: { size(chunk) { return chunk.byteLength; } }.size };
for (const f of Object.values(sizeFunctions)) Object.defineProperty(f, 'name', { value: 'size', configurable: true });
for (const [name, size] of [['CountQueuingStrategy', sizeFunctions.count], ['ByteLengthQueuingStrategy', sizeFunctions.bytes]]) {
  const cls = ({ [name]: class {
    constructor(init) {
      need(1, arguments, `'${name}'`);
      if (init === null || init === undefined || (typeof init !== 'object' && typeof init !== 'function')) throw new TypeError(`Failed to construct '${name}': The provided value is not of type 'QueuingStrategyInit'.`);
      if (init.highWaterMark === undefined) throw new TypeError(`Failed to construct '${name}': required member highWaterMark is undefined.`);
      hide(this, ST, { kind: name, hwm: Number(init.highWaterMark) });
    }
    get highWaterMark() { return slot(this, name).hwm; }
    get size() { slot(this, name); return size; }
  } })[name];
  tag(cls, name);
}
