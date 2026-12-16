// ImageDecoder shares the raster decoders and the compressed AV1 packet
// path with images and video. Its input, tracks and pending requests have
// independent lifetimes, including while a stream is still producing data.
(() => {
  const {integer,span,snapshot,state} = mediaTools;
  const Frame = videoFrames.VideoFrame;
  const decoder = $.symbol('image decoder'), list = $.symbol('image track list'), track = $.symbol('image track');
  const get = (o,k) => {
    if (!o || !hasOwn(o,k)) throw new TypeError('Illegal invocation');
    return o[k];
  };
  const supported = type => ['image/png','image/jpeg','image/gif','image/webp'].includes(type) ||
    (type === 'image/avif' && !!($.videoCodec() & 16));
  const invalid = () => new DOMException('Image decoding failed','EncodingError');
  const abort = s => {
    for (const q of s.queue) q.reject(new DOMException('Image decoding aborted','AbortError'));
    s.queue.length = 0;
  };
  class ImageTrack {
    constructor() { illegal(); }
    get animated() { return get(this,track).animated; }
    get frameCount() { return get(this,track).count; }
    get repetitionCount() { return get(this,track).repeat; }
    get selected() { return get(this,track).owner.selected === this; }
    set selected(v) {
      const s = get(this,track).owner;
      if (s.closed || !!v === (s.selected === this)) return;
      abort(s);
      s.selected = v ? this : null;
    }
  }
  class ImageTrackList {
    constructor() { illegal(); }
    get ready() {
      try { return get(this,list).ready.promise; } catch (e) { return rejectedWith(e); }
    }
    get length() { return get(this,list).tracks.length; }
    get selectedIndex() { const s = get(this,list); return s.tracks.indexOf(s.selected); }
    get selectedTrack() { return get(this,list).selected; }
  }
  const addTrack = (s,count,repeat,animated) => {
    const t = Object.create(ImageTrack.prototype);
    hide(t,track,{owner:s,count,repeat,animated});
    Object.defineProperty(s.list,s.tracks.length,{value:t,enumerable:true,configurable:true});
    s.tracks.push(t);
    if (!s.selected || animated === s.prefer) s.selected = t;
  };
  const textAt = (b,at,text) => {
    for (let i=0;i<text.length;i++) if (b[at+i] !== text.charCodeAt(i)) return false;
    return true;
  };

  // Count complete GIF image blocks, even when the first delay is zero.
  // Leave the cursor at the start of an incomplete extension or image.
  const scanGif = (s,b) => {
    if (!s.at) {
      if (b.length < 13) return;
      if (!textAt(b,0,'GIF8')) throw invalid();
      s.at = 13 + (b[10]&128 ? 6 << (b[10]&7) : 0);
      s.time = s.delay = s.repeat = 0;
    }
    while (s.at < b.length) {
      const start = s.at, kind = b[start];
      if (kind === 59) break;
      if (kind !== 33 && kind !== 44) throw invalid();
      let i = start+2;
      if (kind === 44) {
        if (start+11 > b.length) break;
        const f = b[start+9];
        i = start+11+(f&128 ? 6 << (f&7) : 0);
      }
      while (i < b.length && b[i]) i += b[i]+1;
      if (i >= b.length) break;
      s.at = i+1;
      if (kind === 44) {
        const duration = s.delay < 2 ? 100000 : s.delay*10000;
        s.frames.push({timestamp:s.time,duration});
        s.time += duration;
        s.delay = 0;
      } else if (b[start+1] === 249 && b[start+2] === 4) {
        s.delay = b[start+4] + 256*b[start+5];
      } else if (b[start+1] === 255 && i >= start+18 &&
                 (textAt(b,start+3,'NETSCAPE2.0') || textAt(b,start+3,'ANIMEXTS1.0'))) {
        s.repeat = b[start+16] + 256*b[start+17] || Infinity;
      }
    }
    const count = s.frames.length;
    if (count && !s.tracks.length) addTrack(s,count,s.repeat,count>1 || !!s.repeat);
    if (count) Object.assign(s.tracks[0][track],{count,repeat:s.repeat,animated:count>1 || !!s.repeat});
  };

  const exifOrientation = b => {
    const v = new DataView(b.buffer,b.byteOffset,b.byteLength);
    for (let i=2; i+4<=b.length && b[i]===255;) {
      const marker = b[i+1], size = v.getUint16(i+2), end = i+2+size;
      if (marker === 218 || size < 2 || end > b.length) break;
      if (marker === 225 && size >= 18 && textAt(b,i+4,'Exif\0\0')) {
        const base = i+10, le = b[base]===73;
        const u16 = at => v.getUint16(at,le);
        const dir = base + v.getUint32(base+4,le);
        if (u16(base+2) !== 42 || dir+2 > end) break;
        const n = u16(dir);
        for (let j=0, p=dir+2; j<n && p+12<=end; j++,p+=12) {
          if (u16(p) === 274 && u16(p+2) === 3 && v.getUint32(p+4,le) === 1) return u16(p+8);
        }
      }
      i = end;
    }
    return 1;
  };

  // AVIF has a primary item and optionally a timed sequence of pictures.
  // Resolve the primary item's extents and its associated spatial extent.
  const scanAvif = (s,b) => {
    const {file,box,boxes,check,u16,u32} = mediaBoxes(b);
    const meta = box(file,'meta',4), primary = box(meta,'pitm',6,4);
    const id = b[primary.at] ? u32(primary.at+4) : u16(primary.at+4);
    const loc = box(meta,'iloc',8,4), version = b[loc.at];
    const sizes = b[loc.at+4], bases = b[loc.at+5];
    let pos = loc.at+6;
    const read = n => {
      check(n <= 8 && pos+n <= loc.end);
      let value = 0;
      while (n--) value = value*256+b[pos++];
      check(Number.isSafeInteger(value));
      return value;
    };
    const pieces = [];
    let total = 0;
    const count = read(version < 2 ? 2 : 4);
    check(count <= 4096 && version <= 2);
    for (let i=0;i<count;i++) {
      const item = read(version < 2 ? 2 : 4);
      const method = version ? read(2)&15 : 0, ref = read(2);
      const base = read(bases>>4), n = read(2);
      for (let j=0;j<n;j++) {
        if (version) read(bases&15);
        const offset = base+read(sizes>>4), length = read(sizes&15);
        if (item !== id) continue;
        check(!method && !ref && length && offset+length <= b.length);
        total += length;
        check(total <= 4194304);
        pieces.push(b.subarray(offset,offset+length));
      }
    }
    check(total > 0);
    const data = new Uint8Array(total);
    pos = 0;
    for (const piece of pieces) { data.set(piece,pos); pos += piece.length; }
    const props = box(meta,'iprp',0,4);
    const ipco = box(props,'ipco'), map = box(props,'ipma',8);
    let at = map.at+8, w, h, color;
    const wide = b[map.at+3]&1;
    for (let i=0; i<u32(map.at+4); i++) {
      const item = b[map.at] ? u32(at) : u16(at);
      at += b[map.at] ? 4 : 2;
      check(at < map.end);
      const n = b[at++];
      for (let j=0;j<n;j++) {
        const index = wide ? u16(at)&32767 : b[at]&127;
        at += wide ? 2 : 1;
        check(at <= map.end);
        if (item !== id || !index) continue;
        let p = ipco.at;
        for (let k=1; k<index; k++) { check(p+8<=ipco.end && u32(p)>=8); p+=u32(p); }
        check(p+8<=ipco.end);
        if (textAt(b,p+4,'ispe')) {
          check(u32(p)>=20 && p+20<=ipco.end);
          w = u32(p+12);
          h = u32(p+16);
        } else if (textAt(b,p+4,'colr') && u32(p)>=19 && p+19<=ipco.end && textAt(b,p+8,'nclx')) {
          // The item's color information overrides the AV1 sequence header.
          color = {cp:u16(p+12),tc:u16(p+14),mc:u16(p+16),fullRange:!!(b[p+18]&128)};
        }
      }
    }
    check(w && h && w<=2048 && h<=2048);
    s.primary = {w,h,data:data.buffer,color};
    addTrack(s,1,0,false);
    if (boxes(file,'moov').length) {
      const m = videoMP4(b,true);
      check(m.codec === 4);
      s.movie = m;
      addTrack(s,m.times.length,Infinity,true);
    }
  };
  const avif = (s,index) => {
    const m = s.selected.animated ? s.movie : null;
    const {w,h} = m || s.primary;
    let handle = 0, result;
    try {
      let start = index;
      if (m) while (start && !m.keys[start]) start--;
      for (let j=start;j<=index;j++) {
        result = $.videoCodec([-4,handle,w,h,0,0,0,0,0,0,m ? 1 : 0,3],
          m ? m.packet(j,j===start) : s.primary.data,ArrayBuffer.prototype);
        if (!result) throw invalid();
        handle = result[1];
      }
    } finally { if (handle) $.videoCodec([-4,handle],null); }
    const [bytes,,,,flags] = result, init = {codedWidth:w,codedHeight:h,timestamp:0,format:'BGRX',transfer:[bytes]};
    if (flags) {
      const depth = flags&15;
      init.format = (flags&32 ? 'I420' : flags&16 ? 'I422' : 'I444')+(depth>8 ? 'P'+depth : '');
      // CICP value 2 leaves that field unspecified. Keep any more
      // precise information from the AV1 bitstream in that case.
      const color = m ? null : s.primary.color;
      const cp = color && color.cp !== 2 ? color.cp : flags>>8&255;
      const tc = color && color.tc !== 2 ? color.tc : flags>>16&255;
      const mc = color && color.mc !== 2 ? color.mc : flags>>>24;
      const fullRange = color?.fullRange ?? !!(flags&64);
      init.colorSpace = {primaries:cp===9 ? 'bt2020' : 'bt709',
        transfer:tc===18 ? 'hlg' : tc===16 ? 'pq' : tc===13 || tc===2 ? 'iec61966-2-1' : 'bt709',
        matrix:mc===9 ? 'bt2020-ncl' : mc===6 ? 'smpte170m' : mc===5 ? 'bt470bg' : mc===0 ? null : 'bt709',fullRange};
    }
    if (m) {
      init.timestamp = Math.round(m.times[index]*1e6);
      init.duration = Math.round((m.times[index+1] ?? m.duration)*1e6)-init.timestamp;
    }
    const frame = new Frame(bytes,init);
    if (init.colorSpace?.matrix === null) state(frame,'VideoFrame').identity = true;
    return frame;
  };
  const raster = (s,index) => {
    if (s.type === 'image/avif') return avif(s,index);
    const result = $.imageFrame(s.data.buffer,index,ArrayBuffer.prototype,s.width,s.height);
    if (!result) throw invalid();
    const [data,w,h,kind] = result;
    const init = {codedWidth:w,codedHeight:h,format:['I420','BGRX','BGRA'][kind],timestamp:0,transfer:[data]};
    if (!kind) init.colorSpace = {matrix:'smpte170m',primaries:'bt709',transfer:'iec61966-2-1',
      fullRange:s.type === 'image/jpeg'};
    if (s.type === 'image/jpeg') {
      const o = exifOrientation(s.data);
      init.rotation = [0,0,0,180,180,90,90,270,270][o] || 0;
      init.flip = o===2 || o===4 || o===5 || o===7;
    }
    if (s.selected.animated) Object.assign(init,s.frames[index]);
    return new Frame(data,init);
  };
  const failed = (s,e) => {
    s.error = e;
    s.ready.reject(e);
    for (const q of s.queue) q.reject(e);
    s.queue.length = 0;
  };
  const process = s => {
    if (s.scheduled || s.closed || !s.queue.length) return;
    s.scheduled = true;
    queueMicrotask(() => {
      s.scheduled = false;
      while (!s.closed && s.queue.length) {
        const q = s.queue[0];
        if (s.error) { failed(s,s.error); return; }
        if (!s.tracks.length) return;
        if (!s.selected) q.reject(new DOMException('No selected track','InvalidStateError'));
        else if (q.index >= s.selected.frameCount) {
          if (!s.complete) return;
          q.reject(new RangeError('Image frame index out of range'));
        } else {
          try {
            const image = raster(s,q.index);
            q.resolve({image,complete:true});
          } catch { failed(s,invalid()); return; }
        }
        s.queue.shift();
      }
    });
  };
  const update = s => {
    const b = s.data;
    if (s.type === 'image/gif') scanGif(s,b);
    else if (!s.complete) return;
    else if (s.type === 'image/avif') scanAvif(s,b);
    else {
      const valid = s.type === 'image/png' ? b.length >= 24 && textAt(b,0,'\x89PNG\r\n\x1a\n') :
        s.type === 'image/jpeg' ? b[0]===255 && b[1]===216 : textAt(b,0,'RIFF') && textAt(b,8,'WEBP');
      if (!valid) throw invalid();
      addTrack(s,1,0,false);
    }
    if (!s.tracks.length) {
      if (s.complete) throw invalid();
      return;
    }
    s.ready.resolve();
    process(s);
  };
  const read = async s => {
    try {
      let data = s.data, size = 0;
      while (!s.closed) {
        const {value,done} = await s.reader.read();
        if (s.closed) return;
        if (!done) {
          if (!(value instanceof Uint8Array)) throw invalid();
          if (!value.byteLength) continue;
          const end = size+value.byteLength;
          if (end > 67108864) throw invalid();
          // Grow geometrically, rather than recopying all earlier frames
          // whenever an animated stream supplies another chunk.
          if (end > data.length) {
            const next = new Uint8Array(Math.min(67108864,Math.max(end,data.length*2,4096)));
            next.set(data);
            data = next;
          }
          data.set(value,size);
          size = end;
          if (s.type !== 'image/gif') continue;
        }
        s.data = done && size !== data.length ? data.slice(0,size) : data.subarray(0,size);
        if (done) { s.complete = true; s.completed.resolve(); }
        update(s);
        if (done) return;
      }
    } catch {
      if (s.closed) return;
      const error = invalid();
      s.completed.reject(error);
      failed(s,error);
      quietly(s.reader.cancel());
    }
  };
  class ImageDecoder {
    constructor(init) {
      const data = init?.data, type = init?.type;
      if (type === undefined || data === undefined) throw new TypeError('Missing type or data');
      const mime = lc(str(type));
      const stream = isA(data,'readable');
      if (stream ? readableLocked(data) || data[ST].disturbed : !span(data)[2])
        throw new TypeError('Invalid image source');
      const conversion = init.colorSpaceConversion === undefined ? 'default' : str(init.colorSpaceConversion);
      if (!['default','none'].includes(conversion)) throw new TypeError('Unknown color conversion');
      const width = init.desiredWidth === undefined ? 0 : integer(init.desiredWidth);
      const height = init.desiredHeight === undefined ? 0 : integer(init.desiredHeight);
      const prefer = init.preferAnimation === undefined || !!init.preferAnimation;
      const transfer = transferList(init.transfer);
      const bytes = snapshot(stream ? new ArrayBuffer(0) : data,transfer);
      const s = {type:mime,prefer,width,height,complete:!stream,closed:false,queue:[],
        frames:[],tracks:[],selected:null,list:Object.create(ImageTrackList.prototype),
        ready:pledge(),completed:pledge(),data:new Uint8Array(bytes)};
      hide(this,decoder,s);
      hide(s.list,list,s);
      quietly(s.ready.promise);
      quietly(s.completed.promise);
      if (s.complete) s.completed.resolve();
      if (!supported(mime)) {
        const e = new DOMException('Unsupported image type','NotSupportedError');
        failed(s,e);
        s.completed.reject(e);
      } else if (stream) {
        s.reader = data.getReader();
        read(s);
      } else queueMicrotask(() => {
        if (!s.closed) {
          try { update(s); } catch { failed(s,invalid()); }
        }
      });
    }
    static async isTypeSupported(type) {
      if (!arguments.length) throw new TypeError('Missing type');
      return supported(lc(str(type)));
    }
    get type() { return get(this,decoder).type; }
    get complete() { return get(this,decoder).complete; }
    get completed() {
      try { return get(this,decoder).completed.promise; } catch (e) { return rejectedWith(e); }
    }
    get tracks() { return get(this,decoder).list; }
    decode(options = {}) {
      return new Promise((resolve,reject) => {
        const s = get(this,decoder), index = integer(options?.frameIndex ?? 0);
        if (s.closed) fail('InvalidStateError','Decoder is closed');
        s.queue.push({index,resolve,reject});
        process(s);
      });
    }
    reset() { abort(get(this,decoder)); }
    close() {
      const s = get(this,decoder);
      if (s.closed) return;
      abort(s);
      s.closed = true;
      s.type = '';
      if (s.reader) quietly(s.reader.cancel());
      const e = new DOMException('Decoder closed','AbortError');
      s.ready.reject(e);
      s.completed.reject(e);
      for (let i=0;i<s.tracks.length;i++) delete s.list[i];
      s.tracks.length = s.frames.length = 0;
      s.data = s.primary = s.movie = s.reader = s.selected = null;
    }
  }
  Object.defineProperty(ImageDecoder,'isTypeSupported',{enumerable:true});
  tag(ImageDecoder,'ImageDecoder');
  tag(ImageTrackList,'ImageTrackList');
  tag(ImageTrack,'ImageTrack');
})();
