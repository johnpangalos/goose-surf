// The origin private file system of the File System standard. The host keeps
// one tree per browser context (host/cache-store.mjs), which every window and
// worker of an origin sees; a document without such a host keeps its own. A
// handle is a path: it finds its entry anew at every use, so it follows what
// is removed and made again.
const fsFail = (name, message) => { throw new DOMException(message, name); };
const FS_ERRORS = {
  NotFoundError: 'A requested file or directory could not be found at the time an operation was processed.',
  TypeMismatchError: 'The path supplied exists, but was not an entry of requested type.',
  InvalidModificationError: 'The object can not be modified in this way.',
  NoModificationAllowedError: 'An attempt was made to modify an object where modifications are not allowed.',
  InvalidStateError: 'An operation that depends on state cached in an interface object was made but the state had changed since it was read from disk.',
  SecurityError: 'Storage directory access is denied.',
};
let fsLocal = null;
const fsAsk = data => {
  const r = K.hostCache ? K.ask('opfs', data) : (fsLocal ||= new OpfsStore()).ask(K, 'local', 'local', data);
  if (r.error) fsFail(r.error, FS_ERRORS[r.error] || 'The file system operation failed.');
  return r.value;
};
const fsName = v => {
  const name = usvOrThrow(v).toWellFormed();
  if (name === '' || name === '.' || name === '..' || name.includes('/')) throw new TypeError('Name is not allowed.');
  return name;
};
const fsDictionary = o => asObject(o, 'Failed to read the options');
const fsPromise = work => { try { return resolvedWith(work()); } catch (e) { return rejectedWith(e); } };
// A method: its receiver is checked and what it throws rejects its promise.
const fsMethod = (o, C, work) => fsPromise(() => work(navOwn(o, C)));
const fsHandle = (path, kind) => navMade(kind === 'file' ? FileSystemFileHandle : FileSystemDirectoryHandle, { path, kind });
const fsOther = v => { const s = v !== null && typeof v === 'object' ? NAV.get(v) : null; if (!s || !(v instanceof FileSystemHandle)) throw new TypeError('The argument is not a FileSystemHandle.'); return s; };
const fsSame = (a, b) => a.path.length === b.path.length && a.path.every((p, i) => p === b.path[i]);

class FileSystemHandle {
  constructor() { illegal(); }
  get kind() { return navOwn(this, FileSystemHandle).kind; }
  get name() { const s = navOwn(this, FileSystemHandle); return s.path.length ? s.path[s.path.length - 1] : ''; }
  isSameEntry(other) {
    need(1, arguments, "'isSameEntry' on 'FileSystemHandle'");
    return fsMethod(this, FileSystemHandle, s => { const o = fsOther(other); return s.kind === o.kind && fsSame(s, o); });
  }
}
tag(FileSystemHandle, 'FileSystemHandle');

const fsChild = (self, name, kind, options) => fsMethod(self, FileSystemDirectoryHandle, s => {
  const n = fsName(name), create = !!fsDictionary(options).create;
  fsAsk({ op: 'child', path: s.path, name: n, kind, create });
  return fsHandle([...s.path, n], kind);
});

const fsIteratorBase = Object.getPrototypeOf(Object.getPrototypeOf((async function* () {}).prototype));
const fsIterators = new WeakMap();
const fsIteratorProto = Object.create(fsIteratorBase, {
  next: { writable: true, enumerable: true, configurable: true, value: function next() {
    const it = fsIterators.get(this);
    if (!it) return rejectedWith(new TypeError('Illegal invocation'));
    return fsPromise(() => {
      if (!it.done) {
        for (const [name, kind] of fsAsk({ op: 'list', path: it.dir.path })) {
          if (it.seen.has(name)) continue;
          it.seen.add(name);
          const handle = () => fsHandle([...it.dir.path, name], kind);
          return { value: it.what === 'keys' ? name : it.what === 'values' ? handle() : [name, handle()], done: false };
        }
        it.done = true;
      }
      return { value: undefined, done: true };
    });
  } },
  return: { writable: true, enumerable: true, configurable: true, value: function (value) {
    const it = fsIterators.get(this);
    if (!it) return rejectedWith(new TypeError('Illegal invocation'));
    it.done = true;
    return resolvedWith({ value, done: true });
  } },
  [Symbol.toStringTag]: { configurable: true, value: 'FileSystemDirectoryHandle AsyncIterator' },
});
const fsIterate = (self, what) => {
  const it = Object.create(fsIteratorProto);
  fsIterators.set(it, { dir: navOwn(self, FileSystemDirectoryHandle), what, seen: new Set(), done: false });
  return it;
};

class FileSystemDirectoryHandle extends FileSystemHandle {
  getFileHandle(name, options = undefined) { need(1, arguments, "'getFileHandle' on 'FileSystemDirectoryHandle'"); return fsChild(this, name, 'file', options); }
  getDirectoryHandle(name, options = undefined) { need(1, arguments, "'getDirectoryHandle' on 'FileSystemDirectoryHandle'"); return fsChild(this, name, 'directory', options); }
  removeEntry(name, options = undefined) {
    need(1, arguments, "'removeEntry' on 'FileSystemDirectoryHandle'");
    return fsMethod(this, FileSystemDirectoryHandle, s => {
      const n = fsName(name), recursive = !!fsDictionary(options).recursive;
      fsAsk({ op: 'remove', path: s.path, name: n, recursive });
    });
  }
  resolve(possibleDescendant) {
    need(1, arguments, "'resolve' on 'FileSystemDirectoryHandle'");
    return fsMethod(this, FileSystemDirectoryHandle, s => {
      const o = fsOther(possibleDescendant);
      return s.path.every((p, i) => p === o.path[i]) ? o.path.slice(s.path.length) : null;
    });
  }
  entries() { return fsIterate(this, 'entries'); }
  keys() { return fsIterate(this, 'keys'); }
  values() { return fsIterate(this, 'values'); }
}
tag(FileSystemDirectoryHandle, 'FileSystemDirectoryHandle');
Object.defineProperty(FileSystemDirectoryHandle.prototype, Symbol.asyncIterator, { value: FileSystemDirectoryHandle.prototype.entries, writable: true, configurable: true });

const FS_TYPES = { txt: 'text/plain', htm: 'text/html', html: 'text/html', css: 'text/css', csv: 'text/csv', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', pdf: 'application/pdf', wasm: 'application/wasm', xml: 'text/xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', mp3: 'audio/mpeg', mp4: 'video/mp4', webm: 'video/webm' };
const fsType = name => { const ext = lc(name.slice(name.lastIndexOf('.') + 1)); return name.includes('.') && hasOwn(FS_TYPES, ext) ? FS_TYPES[ext] : ''; };

class FileSystemFileHandle extends FileSystemHandle {
  getFile() {
    return fsMethod(this, FileSystemFileHandle, s => { const file = fsAsk({ op: 'read', path: s.path }), name = s.path[s.path.length - 1]; return makeFile(file.data, name, fsType(name), file.modified); });
  }
  createWritable(options = undefined) {
    return fsMethod(this, FileSystemFileHandle, s => {
      const keep = !!fsDictionary(options).keepExistingData;
      return fsWritable(fsAsk({ op: 'open', path: s.path, mode: 'writable', keep }));
    });
  }
}
tag(FileSystemFileHandle, 'FileSystemFileHandle');

const FS_LIMIT = 1 << 28;
const fsOffset = v => {
  const n = Math.trunc(Number(v)) || 0;
  if (n < 0) throw new TypeError('The value is outside the range of an unsigned long long.');
  if (n > FS_LIMIT) fsFail('QuotaExceededError', 'The quota has been exceeded.');
  return n;
};
const fsData = v => bytesOf(v) ?? utf8(usvOrThrow(v).toWellFormed());
const fsSyntax = what => fsFail('SyntaxError', `Invalid params passed. ${what}`);
// One chunk written to a stream: data, or a WriteParams that says what to do.
const fsApply = (file, chunk) => {
  let type = 'write', data = chunk, position;
  if (chunk === null || chunk === undefined || (typeof chunk === 'object' && bytesOf(chunk) === null)) {
    const o = chunk || {};
    data = o.data;
    position = o.position;
    const size = o.size;
    if (o.type === undefined) throw new TypeError("Required member 'type' is undefined.");
    type = str(o.type);
    if (type === 'seek') { if (position === undefined || position === null) fsSyntax('seek requires a position argument'); file.at = fsOffset(position); return; }
    if (type === 'truncate') {
      if (size === undefined || size === null) fsSyntax('truncate requires a size argument');
      const n = fsOffset(size);
      file.data = n <= file.data.length ? file.data.slice(0, n) : file.data + '\0'.repeat(n - file.data.length);
      if (file.at > n) file.at = n;
      return;
    }
    if (type !== 'write') throw new TypeError(`The provided value '${type}' is not a valid enum value of type WriteCommandType.`);
    if (data === undefined) fsSyntax('write requires a data argument');
    if (data === null) throw new TypeError('write requires a non-null data');
  }
  const bytes = fsData(data);
  const at = position === undefined || position === null ? file.at : fsOffset(position);
  if (at + bytes.length > FS_LIMIT) fsFail('QuotaExceededError', 'The quota has been exceeded.');
  const head = at <= file.data.length ? file.data.slice(0, at) : file.data + '\0'.repeat(at - file.data.length);
  file.data = head + bytes + file.data.slice(at + bytes.length);
  file.at = at + bytes.length;
};
// The bytes go to a buffer of the stream's own; closing puts them in the file.
const fsWritable = ({ id, data }) => {
  const stream = Object.create(FileSystemWritableFileStream.prototype);
  const file = { data, at: 0 };
  let locked = true;
  const unlock = () => { if (locked) { locked = false; fsAsk({ op: 'unlock', id }); } };
  newWritable(stream);
  setupWritable(stream, () => undefined,
    chunk => fsPromise(() => { try { fsApply(file, chunk); } catch (e) { unlock(); throw e; } }),
    () => fsPromise(() => { locked = false; fsAsk({ op: 'commit', id, data: file.data }); }),
    () => fsPromise(unlock), 1, () => 1);
  return stream;
};
const fsSend = (stream, chunk) => {
  if (!(stream instanceof FileSystemWritableFileStream)) return rejectedWith(new TypeError('Illegal invocation'));
  let writer;
  try { writer = acquireWriter(stream); } catch (e) { return rejectedWith(e); }
  const written = writeTo(writer, chunk);
  releaseWriter(writer);
  return written;
};
class FileSystemWritableFileStream extends WritableStream {
  constructor() { illegal(); }
  write(data) { need(1, arguments, "'write' on 'FileSystemWritableFileStream'"); return fsSend(this, data); }
  seek(position) { need(1, arguments, "'seek' on 'FileSystemWritableFileStream'"); return fsSend(this, { type: 'seek', position }); }
  truncate(size) { need(1, arguments, "'truncate' on 'FileSystemWritableFileStream'"); return fsSend(this, { type: 'truncate', size }); }
}
tag(FileSystemWritableFileStream, 'FileSystemWritableFileStream');

K.privateDirectory = () => fsPromise(() => {
  if (!K.may('same-origin')) fsFail('SecurityError', FS_ERRORS.SecurityError);
  return fsHandle([], 'directory');
});

// -- synchronous access, for dedicated workers only
// [EnforceRange] unsigned long long
const fsRange = v => {
  const n = Math.trunc(+v);
  if (!(n >= 0 && n <= Number.MAX_SAFE_INTEGER)) throw new TypeError('Value is outside the \'unsigned long long\' value range.');
  return n;
};
// AllowSharedBufferSource, seen as bytes.
const fsBytes = v => {
  if (ArrayBuffer.isView(v)) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (v !== null && typeof v === 'object' && $.bufferLength(v) >= 0) return new Uint8Array(v);
  throw new TypeError('The provided value is not of type \'(ArrayBuffer or ArrayBufferView)\'.');
};
K.exposeSyncAccess = () => {
  const made = new WeakMap();
  const own = o => made.get(o) || (() => { throw new TypeError('Illegal invocation'); })();
  const open = o => { const s = own(o); if (s.closed) fsFail('InvalidStateError', 'The access handle was already closed.'); return s; };
  const at = options => { const v = fsDictionary(options).at; return v === undefined ? undefined : fsRange(v); };
  // The file is locked while the handle is open, so it works on a copy of its
  // own and hands the changed bytes over at flush and close.
  const grow = (s, size) => {
    if (size > FS_LIMIT) fsFail('QuotaExceededError', 'The quota has been exceeded.');
    if (size <= s.size) return;
    if (size > s.bytes.length) {
      const bytes = new Uint8Array(Math.min(FS_LIMIT, Math.max(size, s.bytes.length * 2)));
      bytes.set(s.bytes.subarray(0, s.size));
      s.bytes = bytes;
    } else s.bytes.fill(0, s.size, size);
    s.size = size;
  };
  const touch = (s, from, to) => { s.from = Math.min(s.from, from); s.to = Math.max(s.to, to); s.dirty = true; };
  const flush = s => {
    if (!s.dirty) return;
    const from = Math.min(s.from, s.size), to = Math.max(from, Math.min(s.to, s.size));
    fsAsk({ op: 'patch', id: s.id, at: from, data: pack(s.bytes.subarray(from, to)), size: s.size });
    s.from = Infinity; s.to = 0; s.dirty = false;
  };
  class FileSystemSyncAccessHandle {
    constructor() { illegal(); }
    read(buffer, options = undefined) {
      own(this);
      need(1, arguments, "'read' on 'FileSystemSyncAccessHandle'");
      const out = fsBytes(buffer), position = at(options), s = open(this);
      const start = position ?? s.cursor;
      if (start > s.size) { s.cursor = s.size; return 0; }
      const n = Math.min(out.length, s.size - start);
      out.set(s.bytes.subarray(start, start + n));
      s.cursor = start + n;
      return n;
    }
    write(buffer, options = undefined) {
      own(this);
      need(1, arguments, "'write' on 'FileSystemSyncAccessHandle'");
      const from = fsBytes(buffer), position = at(options), s = open(this);
      const start = position ?? s.cursor, end = start + from.length, old = s.size;
      grow(s, end);
      s.bytes.set(from, start);
      touch(s, Math.min(start, old), end);
      s.cursor = end;
      return from.length;
    }
    truncate(newSize) {
      own(this);
      need(1, arguments, "'truncate' on 'FileSystemSyncAccessHandle'");
      const size = fsRange(newSize), s = open(this), old = s.size;
      if (size > old) { grow(s, size); touch(s, old, size); }
      else if (size < old) { s.size = size; s.dirty = true; }
      if (s.cursor > size) s.cursor = size;
    }
    getSize() { return open(this).size; }
    flush() { flush(open(this)); }
    close() {
      const s = own(this);
      if (s.closed) return;
      flush(s);
      fsAsk({ op: 'unlock', id: s.id });
      s.closed = true;
      s.bytes = null;
    }
  }
  tag(FileSystemSyncAccessHandle, 'FileSystemSyncAccessHandle');
  Object.defineProperty(FileSystemFileHandle.prototype, 'createSyncAccessHandle', { writable: true, enumerable: true, configurable: true, value: { createSyncAccessHandle() {
    return fsMethod(this, FileSystemFileHandle, s => {
      const { id, data } = fsAsk({ op: 'open', path: s.path, mode: 'sync', keep: true });
      const handle = Object.create(FileSystemSyncAccessHandle.prototype), bytes = unpack(data);
      made.set(handle, { id, bytes, size: bytes.length, cursor: 0, from: Infinity, to: 0, dirty: false, closed: false });
      return handle;
    });
  } }.createSyncAccessHandle });
};
