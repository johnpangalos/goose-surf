// The origin private file system of the File System standard, kept in memory
// for the life of the document. A handle is a path: it finds its entry anew at
// every use, so it follows what is removed and made again.
const fsNode = kind => (kind === 'file' ? { kind, data: '', modified: Date.now(), writers: 0 } : { kind, children: new Map() });
let fsRoot = null;
K.fsRoot = () => fsRoot ||= (embedder?.fsRoot && K.may('same-origin') && embedder.originHere() === K.originHere() ? embedder.fsRoot() : fsNode('directory'));
const fsFail = (name, message) => { throw new DOMException(message, name); };
const fsMissing = () => fsFail('NotFoundError', 'A requested file or directory could not be found at the time an operation was processed.');
const fsFind = h => {
  let node = h.root;
  for (const part of h.path) node = node.kind === 'directory' ? node.children.get(part) || fsMissing() : fsMissing();
  return node.kind === h.kind ? node : fsMissing();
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
const fsHandle = (root, path, kind) => navMade(kind === 'file' ? FileSystemFileHandle : FileSystemDirectoryHandle, { root, path, kind });
const fsOther = v => { const s = v !== null && typeof v === 'object' ? NAV.get(v) : null; if (!s || !(v instanceof FileSystemHandle)) throw new TypeError('The argument is not a FileSystemHandle.'); return s; };
const fsSame = (a, b) => a.root === b.root && a.path.length === b.path.length && a.path.every((p, i) => p === b.path[i]);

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
  const dir = fsFind(s);
  let node = dir.children.get(n);
  if (!node) { if (!create) fsMissing(); dir.children.set(n, node = fsNode(kind)); }
  if (node.kind !== kind) fsFail('TypeMismatchError', 'The path supplied exists, but was not an entry of requested type.');
  return fsHandle(s.root, [...s.path, n], kind);
});
const fsBusy = node => (node.kind === 'file' ? node.writers > 0 : [...node.children.values()].some(fsBusy));

const fsIteratorBase = Object.getPrototypeOf(Object.getPrototypeOf((async function* () {}).prototype));
const fsIterators = new WeakMap();
const fsIteratorProto = Object.create(fsIteratorBase, {
  next: { writable: true, enumerable: true, configurable: true, value: function next() {
    const it = fsIterators.get(this);
    if (!it) return rejectedWith(new TypeError('Illegal invocation'));
    return fsPromise(() => {
      if (!it.done) {
        for (const [name, node] of fsFind(it.dir).children) {
          if (it.seen.has(name)) continue;
          it.seen.add(name);
          const handle = () => fsHandle(it.dir.root, [...it.dir.path, name], node.kind);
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
      const dir = fsFind(s), node = dir.children.get(n) || fsMissing();
      if (node.kind === 'directory' && node.children.size && !recursive) fsFail('InvalidModificationError', 'The object can not be modified in this way.');
      if (fsBusy(node)) fsFail('NoModificationAllowedError', 'An attempt was made to modify an object where modifications are not allowed.');
      dir.children.delete(n);
    });
  }
  resolve(possibleDescendant) {
    need(1, arguments, "'resolve' on 'FileSystemDirectoryHandle'");
    return fsMethod(this, FileSystemDirectoryHandle, s => {
      const o = fsOther(possibleDescendant);
      return o.root === s.root && s.path.every((p, i) => p === o.path[i]) ? o.path.slice(s.path.length) : null;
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
    return fsMethod(this, FileSystemFileHandle, s => { const node = fsFind(s), name = s.path[s.path.length - 1]; return makeFile(node.data, name, fsType(name), node.modified); });
  }
  createWritable(options = undefined) {
    return fsMethod(this, FileSystemFileHandle, s => {
      const keep = !!fsDictionary(options).keepExistingData;
      return fsWritable(s, fsFind(s), keep);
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
const fsWritable = (s, node, keep) => {
  const stream = Object.create(FileSystemWritableFileStream.prototype);
  const file = { data: keep ? node.data : '', at: 0 };
  let locked = true;
  const unlock = () => { if (locked) { locked = false; node.writers--; } };
  node.writers++;
  newWritable(stream);
  setupWritable(stream, () => undefined,
    chunk => fsPromise(() => { try { fsApply(file, chunk); } catch (e) { unlock(); throw e; } }),
    () => fsPromise(() => { unlock(); const target = fsFind(s); target.data = file.data; target.modified = Date.now(); }),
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
  if (!K.may('same-origin')) fsFail('SecurityError', 'Storage directory access is denied.');
  return fsHandle(K.fsRoot(), [], 'directory');
});
