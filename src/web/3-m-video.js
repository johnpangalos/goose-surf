// Local, non-fragmented MP4 with AVC, VP9 or AV1. Keep one compressed copy and
// index samples by decode time. Reordered pictures are unsupported.
const mediaBoxes = bytes => {
  const view = new DataView(bytes.buffer);
  const u32 = at => view.getUint32(at), u16 = at => view.getUint16(at);
  const check = valid => { if (!valid) throw new TypeError('Invalid or unsupported MP4'); };
  const boxes = (parent, name, skip = 0) => {
    const found = [];
    let i = parent.at + skip;
    for (let count = 0; i < parent.end; count++) {
      check(count < 4096 && i + 8 <= parent.end);
      let size = u32(i), at = i + 8;
      if (size === 1) {
        check(at + 8 <= parent.end && u32(at) === 0);
        size = u32(at+4);
        at += 8;
      } else if (size === 0) size = parent.end-i;
      const end = i + size;
      check(end >= at && end <= parent.end);
      if (String.fromCharCode(bytes[i+4],bytes[i+5],bytes[i+6],bytes[i+7]) === name)
        found.push({at,end});
      i = end;
    }
    return found;
  };
  const box = (parent,name,min = 0,skip = 0) => {
    const b = boxes(parent,name,skip)[0];
    check(b && b.at + min <= b.end);
    return b;
  };
  const file = {at:0,end:bytes.length};
  return {file,boxes,box,u16,u32,check};
};
const videoMP4 = (bytes, picture = false) => {
  const {file,boxes,box,u16,u32,check} = mediaBoxes(bytes);
  const media = boxes(file,'mdat');
  check(media.length && media.length <= 64);
  const tracks = boxes(box(file,'moov'),'trak');
  const mdia = tracks.map(t => box(t,'mdia')).find(m => u32(box(m,'hdlr',12).at+8) === (picture ? 0x70696374 : 0x76696465));
  check(mdia);
  const mdhd = box(mdia,'mdhd',20);
  check(bytes[mdhd.at] === 0);
  const scale = u32(mdhd.at+12);
  const table = box(box(mdia,'minf'),'stbl');
  check(scale && !boxes(table,'ctts').length);
  const desc = box(table,'stsd',8);
  check(u32(desc.at+4) === 1);
  const name = String.fromCharCode(...bytes.subarray(desc.at+12,desc.at+16));
  const codec = name === 'vp09' ? 2 : name === 'av01' ? 4 : 0;
  check(codec ? $.videoCodec() & (1<<codec) : name === 'avc1');
  const sample = box(desc,name,78,8);
  const w = u16(sample.at+24), h = u16(sample.at+26);
  check(w && h && w <= 2048 && h <= 2048);
  const headers = [];
  let prefix = 0;
  if (codec) {
    const config = box(sample,codec === 2 ? 'vpcC' : 'av1C',4,78);
    if (codec === 4) check(bytes[config.at] === 0x81);
  } else {
    const config = box(sample,'avcC',7,78);
    check(bytes[config.at] === 1 && [66,77,100].includes(bytes[config.at+1]));
    prefix = 1 + (bytes[config.at+4] & 3);
    let pos = config.at+5;
    for (const mask of [31,255]) {
      check(pos < config.end);
      const count = bytes[pos++] & mask;
      check(count);
      for (let j = 0; j < count; j++) {
        const n = u16(pos);
        pos += 2;
        check(n && pos+n <= config.end);
        headers.push(bytes.subarray(pos,pos+n));
        pos += n;
      }
    }
  }

  const sz = box(table,'stsz',12);
  const fixed = u32(sz.at+4), count = u32(sz.at+8);
  check(count && count <= 36000 && (fixed || sz.at+12+4*count <= sz.end));
  const rows = (name, stride) => {
    const b = box(table,name,8), n = u32(b.at+4);
    check(n && n <= count && b.at+8+n*stride <= b.end);
    return Array.from({length:n},(_,i) => b.at+8+stride*i);
  };
  const offsets = new Uint32Array(count), sizes = new Uint32Array(count);
  const chunks = rows('stco',4), mapping = rows('stsc',12);
  let frame = 0, row = 0;
  check(u32(mapping[0]) === 1);
  for (let i = 0; i < chunks.length; i++) {
    if (row+1 < mapping.length && i+1 === u32(mapping[row+1])) row++;
    const n = u32(mapping[row]+4);
    check(n && frame+n <= count && u32(mapping[row]+8) === 1);
    let at = u32(chunks[i]);
    const data = media.find(b => b.at <= at && at < b.end);
    check(data);
    for (let j = 0; j < n; j++,frame++) {
      const size = fixed || u32(sz.at+12+4*frame);
      check(size > prefix && size <= 4194304 && at+size <= data.end);
      offsets[frame] = at;
      sizes[frame] = size;
      at += size;
    }
  }
  check(frame === count && row+1 === mapping.length);
  const times = new Float64Array(count);
  frame = 0;
  let ticks = 0;
  for (const at of rows('stts',8)) {
    const n = u32(at), dt = u32(at+4);
    check(n && dt && frame+n <= count);
    for (let i = 0; i < n; i++,ticks+=dt) times[frame++] = ticks/scale;
  }
  check(frame === count);
  const keys = new Uint8Array(count);
  if (!boxes(table,'stss').length) keys.fill(1);
  else for (const at of rows('stss',4)) {
    const n = u32(at);
    check(n && n <= count);
    keys[n-1] = 1;
  }
  check(keys[0]);

  // Convert the selected length-prefixed NAL units to Annex B. Supply
  // parameter sets on every restart, including after a backward seek.
  const packet = (i,restart) => {
    if (codec) return bytes.slice(offsets[i],offsets[i]+sizes[i]).buffer;
    const parts = restart ? headers.slice() : [];
    let at = offsets[i], end = at + sizes[i];
    while (at < end) {
      check(parts.length < 4096 && at+prefix <= end);
      let n = 0;
      for (let j = 0; j < prefix; j++) n = n*256 + bytes[at++];
      check(n && at+n <= end);
      parts.push(bytes.subarray(at,at+n));
      at += n;
    }
    const size = parts.reduce((n,p) => n+p.length+4,0);
    check(size <= 4194304);
    const data = new Uint8Array(size);
    at = 0;
    for (const part of parts) {
      data[at+3] = 1;
      data.set(part,at+4);
      at += 4+part.length;
    }
    return data.buffer;
  };
  return {w,h,times,keys,duration:ticks/scale,packet,codec};
};

// Seekable WebM with one visible picture per block. Keep offsets into
// the response, just as for MP4. Only descend into known containers.
const videoWebM = bytes => {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const check = valid => { if (!valid) throw new TypeError('Invalid or unsupported WebM'); };
  let budget = 100000;
  // EBML IDs retain the leading length bit, sizes and track numbers do not.
  const vint = (at,end,id = false) => {
    check(at < end && bytes[at]);
    let bit = 128, n = 1;
    while (!(bytes[at] & bit)) { bit >>= 1; n++; }
    check((!id || n <= 4) && at+n <= end);
    let value = id ? bytes[at] : bytes[at] & (bit-1);
    for (let i=1;i<n;i++) value = value*256+bytes[at+i];
    check(id || (Number.isSafeInteger(value) && value !== 2**(7*n)-1));
    return [value,at+n];
  };
  const children = parent => {
    const list = [];
    for (let p = parent.at; p < parent.end;) {
      check(--budget >= 0);
      const [id,q] = vint(p,parent.end,true);
      const [size,at] = vint(q,parent.end);
      check(size <= parent.end-at);
      p = at+size;
      list.push({id,at,end:p});
    }
    return list;
  };
  const find = (list,id) => list.find(e => e.id === id);
  const field = (list,id) => { const el = find(list,id); check(el); return el; };
  const uint = el => {
    check(el.end > el.at && el.end-el.at <= 8);
    let n=0;
    for (let i=el.at;i<el.end;i++) n = n*256+bytes[i];
    check(Number.isSafeInteger(n));
    return n;
  };
  const label = el => {
    check(el.end-el.at <= 32);
    return String.fromCharCode(...bytes.subarray(el.at,el.end)).replace(/\0+$/,'');
  };
  const file = children({at:0,end:bytes.length});
  check(label(field(children(field(file,0x1a45dfa3)),0x4282)) === 'webm');
  const segment = children(field(file,0x18538067));
  const info = children(field(segment,0x1549a966));
  const scale = find(info,0x2ad7b1);
  const seconds = (scale ? uint(scale) : 1000000)/1e9;
  const length = field(info,0x4489);
  const n = length.end-length.at;
  check(n === 4 || n === 8);
  const duration = (n === 4 ? view.getFloat32(length.at) : view.getFloat64(length.at))*seconds;
  check(Number.isFinite(duration) && duration > 0);
  let track, codec, w, h;
  for (const entry of children(field(segment,0x1654ae6b))) {
    if (entry.id !== 0xae) continue;
    const fields = children(entry);
    if (uint(field(fields,0x83)) !== 1) continue;
    check(!track && !find(fields,0x6d80));
    track = uint(field(fields,0xd7));
    const name = label(field(fields,0x86));
    codec = name === 'V_VP8' ? 1 : name === 'V_VP9' ? 2 : 0;
    check(codec && ($.videoCodec() & (1<<codec)));
    const video = children(field(fields,0xe0));
    w = uint(field(video,0xb0));
    h = uint(field(video,0xba));
    check(w && h && w <= 2048 && h <= 2048);
  }
  check(track);
  const times = [], keys = [], offsets = [], ends = [];
  for (const cluster of segment) {
    if (cluster.id !== 0x1f43b675) continue;
    const blocks = children(cluster);
    const base = uint(field(blocks,0xe7));
    for (const item of blocks) {
      if (item.id !== 0xa3 && item.id !== 0xa0) continue;
      const group = item.id === 0xa0 ? children(item) : null;
      const block = group ? field(group,0xa1) : item;
      const [number,p] = vint(block.at,block.end);
      if (number !== track) continue;
      const start = p+3;
      check(start < block.end && block.end-start <= 4194304 && times.length < 36000);
      const flags = bytes[p+2];
      check(!(flags & 14)); // no invisible pictures or lacing
      const time = (base+view.getInt16(p))*seconds;
      check(time >= 0 && time < duration && (!times.length || time > times[times.length-1]));
      times.push(time);
      keys.push(group ? !find(group,0xfb) : !!(flags & 128));
      offsets.push(start);
      ends.push(block.end);
    }
  }
  check(keys[0]);
  return {w,h,times,keys,duration,codec,packet:i => bytes.slice(offsets[i],ends[i]).buffer};
};

// RIFF/WAVE holding PCM or 32 bit float samples. Nothing is heard, so only
// the file's soundness and length matter.
const WAV_TYPES = ['audio/wav','audio/x-wav','audio/wave'];
const isWAV = text => text.startsWith('RIFF') && text.slice(8,12) === 'WAVE';
const audioWAV = bytes => {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const check = valid => { if (!valid) throw new TypeError('Invalid or unsupported WAV'); };
  const label = at => String.fromCharCode(bytes[at],bytes[at+1],bytes[at+2],bytes[at+3]);
  check(bytes.length >= 12 && label(0) === 'RIFF' && label(8) === 'WAVE');
  let rate = 0, align = 0;
  for (let at = 12; at+8 <= bytes.length;) {
    const name = label(at), size = view.getUint32(at+4,true), body = at+8;
    check(size <= bytes.length-body);
    if (name === 'fmt ') {
      check(size >= 16);
      let format = view.getUint16(body,true);
      const channels = view.getUint16(body+2,true), bits = view.getUint16(body+14,true);
      if (format === 0xfffe) { check(size >= 40); format = view.getUint16(body+24,true); }
      rate = view.getUint32(body+4,true);
      align = view.getUint16(body+12,true);
      check(format === 1 ? [8,16,24,32].includes(bits) : format === 3 && bits === 32);
      check(channels && rate && align === channels*bits/8);
    } else if (name === 'data') {
      check(rate);
      return {audio:true,w:0,h:0,duration:Math.floor(size/align)/rate};
    }
    at = body+size+(size&1);
  }
  check(false);
};

const MOVIE = $.symbol('media state');
const videoCanPlay = type => {
  const mime = parseMime(type);
  if (!mime || !$.video()) return '';
  const codecs = mime.params.get('codecs');
  if (mime.essence === 'video/webm') {
    const mask = $.videoCodec();
    if (!codecs) return mask & 6 ? 'maybe' : '';
    const name = codecs.trim();
    if ((name === 'vp8' || name === 'vp8.0') && (mask & 2)) return 'probably';
    if ((name === 'vp9' || name === 'vp9.0') && (mask & 4)) return 'probably';
    return '';
  }
  if (mime.essence !== 'video/mp4') return '';
  if (!codecs) return 'maybe';
  const label = codecs.trim();
  if (/^avc1\.(?:42|4[dD]|64)[0-9a-fA-F]{4}$/.test(label)) return 'probably';
  if (/^vp09\.00\.\d{2}\.08$/.test(label) && ($.videoCodec() & 4)) return 'probably';
  if (/^av01\.[01]\.\d{2}M\.08$/.test(label) && ($.videoCodec() & 16)) return 'probably';
  return '';
};
const mediaCanPlay = type => {
  const mime = parseMime(type);
  if (!mime || !WAV_TYPES.includes(mime.essence)) return videoCanPlay(type);
  const codecs = mime.params.get('codecs');
  return !codecs ? 'maybe' : codecs.trim() === '1' ? 'probably' : '';
};
// The element's own settings, which outlast its resources.
const VOLUME = $.symbol('volume'), MUTED = $.symbol('muted'), RATE = $.symbol('playback rate'), PITCH = $.symbol('preserves pitch');
const NETWORK_EMPTY = 0, NETWORK_IDLE = 1, NETWORK_LOADING = 2, NETWORK_NO_SOURCE = 3;
const mediaState = n => n[MOVIE] || hide(n,MOVIE,{time:0, pending:[], index:-1, decoder:0, network:NETWORK_EMPTY, rate:n[RATE] ?? 1});
const mediaTime = s => !s ? 0 : s.clock == null ? s.time :
  Math.min(s.movie.duration, s.time + Math.max(0,K.now()-s.clock)/1000*s.rate);
// Until something sets it, muted is what the element was created with.
const isMuted = n => n[MUTED] ?? $.attr(n,'muted') !== null;
K.mutedAttribute = (n,old) => { if ($.ns(n) === 0 && n[MUTED] === undefined) hide(n,MUTED,old !== null); };
const setMediaSetting = (n,key,value,was,event) => {
  const changed = value !== (n[key] ?? was);
  hide(n,key,value);
  if (changed) queueTask(() => fireSimple(n,event));
};
// TimeRanges is a snapshot: ascending ranges that neither overlap nor touch.
const RANGES = $.symbol('time ranges'), DEFAULT_RATE = $.symbol('default playback rate');
const rangeEdge = (ranges,args,edge,method) => {
  const list = ranges?.[RANGES];
  if (!list) throw new TypeError('Illegal invocation');
  need(1,args,`'${method}' on 'TimeRanges'`);
  const i = toULong(args[0]);
  if (i >= list.length) fail('IndexSizeError',`Failed to execute '${method}' on 'TimeRanges': The index provided (${i}) is not less than the number of ranges (${list.length}).`);
  return list[i][edge];
};
class TimeRanges {
  constructor() { illegal(); }
  get length() { if (!this?.[RANGES]) throw new TypeError('Illegal invocation'); return this[RANGES].length; }
  start(index) { return rangeEdge(this,arguments,0,'start'); }
  end(index) { return rangeEdge(this,arguments,1,'end'); }
}
tag(TimeRanges,'TimeRanges');
const timeRanges = list => {
  const ranges = Object.create(TimeRanges.prototype);
  hide(ranges,RANGES,list);
  return ranges;
};
const addRange = (list,start,end) => {
  if (!(end > start)) return list;
  const out = [];
  for (const [a,b] of list) {
    if (b < start || a > end) out.push([a,b]);
    else { start = Math.min(a,start); end = Math.max(b,end); }
  }
  out.push([start,end]);
  return out.sort((x,y) => x[0]-y[0]);
};
const MEDIA_ERROR = $.symbol('media error');
const errorField = (e,name) => {
  if (!e?.[MEDIA_ERROR]) throw new TypeError('Illegal invocation');
  return e[MEDIA_ERROR][name];
};
class MediaError {
  constructor() { illegal(); }
  get code() { return errorField(this,'code'); }
  get message() { return errorField(this,'message'); }
}
tag(MediaError,'MediaError');
for (const [i,k] of ['MEDIA_ERR_ABORTED','MEDIA_ERR_NETWORK','MEDIA_ERR_DECODE','MEDIA_ERR_SRC_NOT_SUPPORTED'].entries())
  for (const o of [MediaError,MediaError.prototype]) Object.defineProperty(o,k,{value:i+1,enumerable:true});
const mediaElement = (n,name) => {
  if (!$.isNode(n) || $.ns(n) !== 0 || ($.name(n) !== 'video' && $.name(n) !== 'audio')) throw new TypeError(`Failed to access '${name}' on 'HTMLMediaElement': Illegal invocation`);
  return n;
};
const wholeMovie = n => (n[MOVIE]?.ready ? [[0,n[MOVIE].movie.duration]] : []);
// While the clock runs, s.time is where this stretch of playback began.
const playedRanges = s => {
  const list = s?.played || [];
  return s?.clock == null ? list : addRange(list,s.time,mediaTime(s));
};
const notePlayed = s => { if (s.clock != null) s.played = playedRanges(s); };
const mediaCues = (n,tick = false) => {
  if (n[TRACK]) for (const track of n[TRACK][TRACK]) updateActiveCues(track,tick);
};
const releaseDecoder = s => {
  if (s.decoder && s.movie?.codec) $.videoCodec([-s.movie.codec,s.decoder],null);
  else if (s.decoder) $.video(null,s.decoder);
  s.decoder = 0;
};
const stopMovie = s => {
  clearTimeout(s.timer);
  notePlayed(s);
  s.time = mediaTime(s);
  s.clock = null;
  s.playing = false;
  releaseDecoder(s);
};
const rejectPlays = (pending,name) => {
  for (const p of pending.splice(0)) p.reject(new DOMException('Playback interrupted',name));
};
const failMedia = (n,s,code) => {
  stopMovie(s);
  s.error = Object.create(MediaError.prototype);
  hide(s.error,MEDIA_ERROR,{code, message:code === 3 ? 'Video decode failed' : 'Unsupported media source'});
  s.network = code === 4 ? NETWORK_NO_SOURCE : NETWORK_IDLE;
  rejectPlays(s.pending,'NotSupportedError');
  fireSimple(n,'error');
};
// Registrations belong to the element and survive resource selection.
// Present only the most recent decoded picture before animation callbacks.
const VIDEO_CALLBACKS = $.symbol('video callbacks');
let videoCallbackId = 0;
const videoPresentations = new Map();
const presentVideos = () => {
  const batch = [...videoPresentations];
  videoPresentations.clear();
  for (const [n,s] of batch) {
    if (n[MOVIE] !== s || !s.movie || s.ready < 2) continue;
    const callbacks = n[VIDEO_CALLBACKS], now = K.now();
    const meta = {width:s.movie.w,height:s.movie.h,mediaTime:s.movie.times[s.index],
      presentationTime:s.presentedAt,expectedDisplayTime:now,presentedFrames:s.presented,
      processingDuration:s.processing};
    for (const [id,callback] of [...callbacks]) {
      if (!callbacks.delete(id)) continue;
      try { callback(now,{...meta}); } catch (e) { report(e); }
      $.checkpoint();
    }
  }
};
const showVideoFrame = (n,s,time) => {
  if (s.movie.audio) return true;
  const {w,h,times,keys,packet,codec} = s.movie;
  let i = 0, end = times.length;
  while (i+1 < end) {
    const mid = (i+end) >> 1;
    if (times[mid] <= time) i = mid;
    else end = mid;
  }
  if (s.index === i) return true;
  const started = K.now();
  // Seek from a sync sample, decoding intervening pictures without painting.
  // A paused or evicted decoder can be reconstructed from the same index.
  let start = i;
  while (!keys[start] && !(s.decoder && start === s.index+1)) {
    if (i-start >= 600) return false;
    start--;
  }
  if (keys[start]) releaseDecoder(s);
  try {
    for (let j = start; j <= i; j++) {
      const result = $.video(packet(j,!s.decoder),s.decoder,w,h,j === i ? (s.pixels?.[0] ?? -1) : undefined,codec);
      if (result === -1 && s.decoder) { s.decoder = 0; return showVideoFrame(n,s,time); }
      if (!result || result === -1) return false;
      if (j === i) {
        s.pixels = result;
        s.index = i;
        s.decoder = result[1];
        $.showImage(n,result[0]);
        s.presented = (s.presented || 0)+1;
        s.presentedAt = K.now();
        s.processing = (s.presentedAt-started)/1000;
        if (n[VIDEO_CALLBACKS]?.size) {
          videoPresentations.set(n,s);
          scheduleFrame();
        }
      } else s.decoder = result;
    }
  } catch { return false; }
  return true;
};
const nextFrame = (n,s) => {
  if (!s.playing || s.seeking || n[MOVIE] !== s || !s.rate) return;
  const {times,duration} = s.movie;
  // Sound has no pictures to step through: wake for each timeupdate.
  const next = s.movie.audio ? Math.min(duration,mediaTime(s)+0.25*Math.abs(s.rate)) : times[s.index+1] ?? duration;
  s.timer = setTimeout(() => {
    if (n[MOVIE] !== s || !s.playing || s.seeking) return;
    if (s.attached && !$.connected(n)) { K.pauseMedia(n); return; }
    const t = mediaTime(s);
    if (!showVideoFrame(n,s,t)) { failMedia(n,s,3); return; }
    mediaCues(n,true);
    if (t >= duration) {
      if (n.loop && s.playing) { seekMedia(n,0); return; }
      stopMovie(s);
      s.ended = true;
      fireSimple(n,'timeupdate');
      fireSimple(n,'pause');
      fireSimple(n,'ended');
      return;
    }
    if (s.movie.audio || K.now()-s.update >= 250) { s.update = K.now(); fireSimple(n,'timeupdate'); }
    nextFrame(n,s);
  },Math.max(1,Math.ceil((next-mediaTime(s))*1000/s.rate)));
};
const startMovie = (n,s) => {
  if (n[MOVIE] !== s || !s.playing || s.seeking || !s.ready || s.error) return;
  const starting = s.clock == null;
  const pending = s.pending.splice(0);
  if (starting) {
    s.started = true;
    s.attached = $.connected(n);
    s.update = s.clock = K.now();
    mediaCues(n);
    nextFrame(n,s);
    fireSimple(n,'playing');
  }
  for (const p of pending) p.resolve();
};
const setPlaybackRate = (n,rate) => {
  if (rate === (n[RATE] ?? 1)) return;
  const s = n[MOVIE];
  if (s) {
    // Restart the clock here so that time already played keeps its old rate.
    if (s.clock != null) { notePlayed(s); s.time = mediaTime(s); s.clock = K.now(); }
    s.rate = rate;
  }
  hide(n,RATE,rate);
  if (s?.clock != null) { clearTimeout(s.timer); nextFrame(n,s); }
  queueTask(() => fireSimple(n,'ratechange'));
};
const seekMedia = (n,time) => {
  const s = mediaState(n);
  notePlayed(s);
  // A seek before the resource is known has no clock to stop.
  s.time = Math.max(0,time);
  if (!s.movie) return;
  clearTimeout(s.timer);
  s.clock = null;
  s.ended = false;
  s.time = Math.min(s.time,s.movie.duration);
  if (s.seeking) return;
  s.seeking = true;
  queueTask(() => {
    if (n[MOVIE] !== s) return;
    fireSimple(n,'seeking');
    if (n[MOVIE] !== s) return;
    s.seeking = false;
    if (!showVideoFrame(n,s,s.time)) { failMedia(n,s,3); return; }
    if (!s.playing) releaseDecoder(s);
    s.started = true;
    mediaCues(n);
    fireSimple(n,'timeupdate');
    fireSimple(n,'seeked');
    startMovie(n,s);
  });
};
K.playMedia = n => {
  K.media(n);
  const s = mediaState(n);
  if (s.error) return Promise.reject(new DOMException(s.error.message,'NotSupportedError'));
  if (!s.playing) {
    K.syncTextTracks(n);
    if (s.ended) seekMedia(n,0);
    s.playing = true;
    queueTask(() => { if (n[MOVIE] === s) fireSimple(n,'play'); });
    if (!s.ready) queueTask(() => { if (n[MOVIE] === s && !s.ready) fireSimple(n,'waiting'); });
  }
  if (s.ready) queueTask(() => startMovie(n,s));
  return new Promise((resolve,reject) => s.pending.push({resolve,reject}));
};
K.pauseMedia = n => {
  const s = n[MOVIE];
  if (!s?.playing) return;
  stopMovie(s);
  const pending = s.pending.splice(0);
  queueTask(() => {
    if (n[MOVIE] === s) fireSimple(n,'pause');
    rejectPlays(pending,'AbortError');
  });
};

// Selection uses the same range request and cancellation path as other page
// resources. A new selection invalidates callbacks from the prior one.
const settleMedia = s => {
  clearTimeout(s.deadline);
  if (s.blocking) { s.blocking = false; K.settle(); }
};
const sourcesOf = n => $.kids(n,true).filter(c => $.ns(c) === 0 && $.name(c) === 'source');
// The first source not yet tried that follows the last one that was.
const nextSource = (n,s) => {
  const list = sourcesOf(n);
  return list.slice(list.indexOf(s.last)+1).find(c => !s.tried.has(c));
};
const loadMovie = (n,s) => {
  const cross = $.attr(n,'crossorigin');
  const mode = cross === null ? 'no-cors' : 'cors';
  const credentials = cross && lc(cross) === 'use-credentials' ? 'include' : 'same-origin';
  const decode = $.name(n) === 'video' && $.video();
  s.tried = new Set();
  const choose = () => {
    if (n[MOVIE] !== s) return;
    let src, type = null, media = null, source = null;
    if (s.child) {
      source = nextSource(n,s);
      if (!source) {
        // Nothing left to try: wait for another source, with no error.
        s.network = NETWORK_NO_SOURCE;
        s.waiting = true;
        settleMedia(s);
        return;
      }
      s.tried.add(s.last = source);
      src = $.attr(source,'src');
      type = $.attr(source,'type');
      media = $.attr(source,'media');
    } else src = $.attr(n,'src') ?? '';
    let done = false;
    const skip = () => {
      done = true;
      cancelLoad(s.request);
      if (source) {
        fireSimple(source,'error');
        queueTask(choose);
      } else queueTask(() => {
        if (n[MOVIE] !== s) return;
        settleMedia(s);
        failMedia(n,s,4);
      });
    };
    if (!src || (type && !mediaCanPlay(type)) || (media && !$.media(K.mediaText ? K.mediaText(media) : media))) { skip(); return; }
    try { s.url = new URL(src,K.baseURL()).href; } catch { skip(); return; }
    if (!allowed(n,'media',s.url)) { skip(); return; }
    const chunks = [];
    s.clean = mode === 'cors' || s.url.startsWith('data:') || (K.originHere() !== 'null' && new URL(s.url).origin === K.originHere());
    let size = 0;
    s.request = loadURL({kind:'media',url:s.url,method:'GET',headers:[['Range','bytes=0-']],body:null,mode,credentials,stream:true}, r => {
      if (done || n[MOVIE] !== s) return;
      if (r.error || r.status >= 400) { skip(); return; }
      if ((mode !== 'cors' && r.crossed) || r.opaque) s.clean = false;
      const chunk = r.chunk ?? r.body;
      if (chunk !== undefined) {
        size += chunk.length;
        if (size > 16*1024*1024) { skip(); return; }
        chunks.push(chunk);
        if (chunks.length === 1) fireSimple(n,'progress');
        if (n[MOVIE] !== s) return;
        // Without a video decoder only WAV can play: don't read the rest.
        if (!decode && size >= 12 && !isWAV(chunks.join(''))) { skip(); return; }
      }
      if (!r.end && r.body === undefined) return;
      done = true;
      try {
        const text = chunks.join(''), bytes = unpack(text);
        if (isWAV(text)) s.movie = audioWAV(bytes);
        else if (decode) s.movie = bytes[0] === 0x1a ? videoWebM(bytes) : videoMP4(bytes);
        else { skip(); return; }
      } catch { skip(); return; }
      s.time = Math.min(s.time,s.movie.duration);
      if (!showVideoFrame(n,s,s.time)) { releaseDecoder(s); s.movie = null; skip(); return; }
      if (!s.playing) releaseDecoder(s);
      if (!s.movie.audio) $.natural(n,s.movie.w,s.movie.h);
      s.ready = 1;
      s.network = NETWORK_IDLE;
      for (const event of ['durationchange',...(s.movie.audio ? [] : ['resize']),'loadedmetadata','loadeddata','canplay','canplaythrough']) {
        if (n[MOVIE] !== s) return;
        if (event === 'loadeddata') s.ready = 4;
        fireSimple(n,event);
      }
      settleMedia(s);
      if (n[MOVIE] !== s) return;
      if (s.playing) queueTask(() => startMovie(n,s));
      else if (n.autoplay && n.muted) K.playMedia(n).catch(() => {});
    });
  };
  s.resume = () => {
    if (!nextSource(n,s)) return;
    s.waiting = false;
    s.network = NETWORK_LOADING;
    queueTask(choose);
  };
  queueTask(() => {
    if (n[MOVIE] !== s) return;
    s.child = $.attr(n,'src') === null;
    if (s.child && !sourcesOf(n).length) {
      s.network = NETWORK_EMPTY;
      settleMedia(s);
      return;
    }
    s.network = NETWORK_LOADING;
    fireSimple(n,'loadstart');
    choose();
  });
};
// Drops the current resource, as the start of the load algorithm does.
const emptyMedia = (n,s) => {
  const was = s.network, time = mediaTime(s);
  stopMovie(s);
  cancelLoad(s.request);
  settleMedia(s);
  rejectPlays(s.pending,'AbortError');
  if (s.pixels) {
    $.showImage(n,-1);
    $.natural(n,0,0);
    if ($.attr(n,'poster')) K.image(n,true);
  }
  n[MOVIE] = null;
  mediaCues(n);
  if (was === NETWORK_IDLE || was === NETWORK_LOADING) queueTask(() => fireSimple(n,'abort'));
  queueTask(() => fireSimple(n,'emptied'));
  if (time) queueTask(() => fireSimple(n,'timeupdate'));
  return mediaState(n);
};
// load is for load() and a newly set src. Otherwise a resource is only
// selected by an element that has none yet.
K.media = (n,load = false) => {
  if (docOf(n) !== document) return;
  let s = mediaState(n);
  if (load) {
    if (s.network !== NETWORK_EMPTY) s = emptyMedia(n,s);
    setPlaybackRate(n,n[DEFAULT_RATE] ?? 1);
  }
  if ($.connected(n)) s.attached = true;
  if (s.network !== NETWORK_EMPTY) {
    if (s.waiting) s.resume();
    return;
  }
  if ($.attr(n,'src') === null && !sourcesOf(n).length) return;
  s.network = NETWORK_NO_SOURCE;
  if (!K.loaded && ($.name(n) === 'audio' || $.video())) {
    s.blocking = true;
    K.pending++;
    // A server can keep a range open indefinitely. Stop delaying window.load.
    s.deadline = setTimeout(() => settleMedia(s),5000);
  }
  loadMovie(n,s);
};
