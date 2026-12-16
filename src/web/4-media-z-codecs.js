// Each codec owns a FIFO of control messages. Output runs on a later task
// so reset/close can cancel queued frames and reject outstanding flushes.
(() => {
  const {state,integer,snapshot,restore} = mediaTools;
  const slot = $.symbol('codec');
  const Chunk = G.EncodedVideoChunk;
  const avc = /^avc[13]\.(?:42|4[dD]|64)[0-9a-fA-F]{2}(?:0[aAbBcCdD]|1[456eEfF]|20|28|29|2[aA])$/;
  const codecId = name => name === 'vp8' ? 1 :
    /^vp09\.00\.(?:10|11|20|21|30|31|40|41|50|51|52|60|61|62)\.08$/.test(name) ? 2 : avc.test(name) ? 3 :
    /^av01\.0\.(?:0[0-9]|1[0-9]|2[0-3])M\.08$/.test(name) ? 4 : 0;
  const parse = (input,encode) => {
    const codec = input?.codec;
    if (codec === undefined) throw new TypeError('Missing codec');
    const c = {codec:str(codec)};
    if (!c.codec.trim()) throw new TypeError('Empty codec');
    const option = (key,names) => {
      if (input[key] === undefined) return;
      const value = str(input[key]);
      if (!names.includes(value)) throw new TypeError('Invalid '+key);
      c[key] = value;
    };
    option('hardwareAcceleration',['no-preference','prefer-software','prefer-hardware']);
    const dims = (w,h,required) => {
      if (required || input[w] !== undefined || input[h] !== undefined) {
        c[w] = integer(input[w],1);
        c[h] = integer(input[h],1);
      }
    };
    if (encode) {
      dims('width','height',true);
      dims('displayWidth','displayHeight');
      if (input.bitrate !== undefined) c.bitrate = integer(input.bitrate,1,2**64);
      if (input.framerate !== undefined) {
        c.framerate = +input.framerate;
        if (!(c.framerate > 0 && Number.isFinite(c.framerate))) throw new TypeError('Invalid frame rate');
      }
      option('alpha',['keep','discard']);
      option('latencyMode',['realtime','quality']);
      option('bitrateMode',['constant','variable','quantizer']);
      for (const k of ['contentHint','scalabilityMode']) if (input[k] !== undefined) c[k] = str(input[k]);
      if (input.avc !== undefined) {
        const format = str(input.avc?.format ?? 'avc');
        if (format !== 'avc' && format !== 'annexb') throw new TypeError('Invalid AVC format');
        c.avc = {format};
      }
    } else {
      dims('codedWidth','codedHeight');
      dims('displayAspectWidth','displayAspectHeight');
      if (input.description !== undefined) c.description = snapshot(input.description,[]);
      if (input.colorSpace !== undefined) c.colorSpace = new VideoColorSpace(input.colorSpace).toJSON();
      if (input.optimizeForLatency !== undefined) c.optimizeForLatency = !!input.optimizeForLatency;
      if (input.flip !== undefined) c.flip = !!input.flip;
      if (input.rotation !== undefined) c.rotation = integer(input.rotation);
    }
    const id = codecId(c.codec), w = c.width || c.codedWidth, h = c.height || c.codedHeight;
    const supported = !!(id && ($.videoCodec() & (1<<id))) && !(w > 2048 || h > 2048) &&
      !(encode && id === 3 && ((w|h)&1 || w < 16 || h < 16 || c.framerate > 60)) &&
      !(c.bitrate > 1000000000 || c.framerate > 240) && c.alpha !== 'keep' && c.bitrateMode !== 'quantizer' &&
      (!c.scalabilityMode || c.scalabilityMode === 'L1T1' || (id === 1 && c.scalabilityMode === 'L1T2'));
    return {config:c,supported};
  };

  // OpenH264 consumes and produces Annex B. In AVC format the parameter
  // sets belong to the decoder description and each NAL has a length.
  const avcPacket = (bytes,config) => {
    const src = new Uint8Array(bytes), out = new Uint8Array(src.length);
    let at = 0, start = 0, sps, pps;
    for (let i=0; i<=src.length; i++) {
      if (i !== src.length && !(src[i] === 0 && src[i+1] === 0 && src[i+2] === 0 && src[i+3] === 1)) continue;
      if (i > start) {
        const nal = src.subarray(start,i), n = nal.length;
        if ((nal[0]&31) === 7) sps = nal;
        else if ((nal[0]&31) === 8) pps = nal;
        else {
          out.set([n>>>24,n>>>16,n>>>8,n],at);
          out.set(nal,at+4);
          at += 4+n;
        }
      }
      start = i+4;
      i += 3;
    }
    if (sps && pps) {
      config.description = new Uint8Array([1,sps[1],sps[2],sps[3],255,225,
        sps.length>>8,sps.length,...sps,1,pps.length>>8,pps.length,...pps]).buffer;
    }
    return out.slice(0,at).buffer;
  };
  const annexB = (desc,bytes,key) => {
    const cfg = new Uint8Array(desc), src = new Uint8Array(bytes);
    if (cfg.length < 7 || cfg[0] !== 1) throw new TypeError('Invalid AVC description');
    const parts = [];
    let size = 0;
    const read = (a,i,n) => {
      let len = 0;
      for (let j=0;j<n;j++) len = len*256+a[i++];
      if (!len || i+len > a.length || size+4+len > 4194304) throw new TypeError('Invalid NAL length');
      parts.push(a.subarray(i,i+len));
      size += 4+len;
      return i+len;
    };
    if (key) {
      let i = 6;
      for (let j=0;j<(cfg[5]&31);j++) i = read(cfg,i,2);
      const count = cfg[i++];
      for (let j=0;j<count;j++) i = read(cfg,i,2);
    }
    for (let i=0;i<src.length;) i = read(src,i,1+(cfg[4]&3));
    const out = new Uint8Array(size);
    let i = 0;
    for (const part of parts) {
      out[i+3] = 1;
      out.set(part,i+4);
      i += 4+part.length;
    }
    return out.buffer;
  };
  const sd = {matrix:'smpte170m',primaries:'smpte170m',transfer:'bt709',fullRange:false};
  const process = (s,f,key) => {
    const c = s.config, id = s.op;
    const {timestamp,duration} = f;
    if (id > 0) {
      if (f.rect.width > 2048 || f.rect.height > 2048) fail('EncodingError','Frame exceeds size limit');
      const layers = c.scalabilityMode === 'L1T2';
      const profile = id === 3 ? parseInt(c.codec.slice(5,7),16) : 0;
      const [format,input] = videoFrames.encodeInput(f);
      const result = $.videoCodec([id,s.handle,c.width,c.height,format,c.bitrate || 2000000,
        Math.max(1,Math.round(c.framerate || 30)),+key,f.rect.width,f.rect.height,profile,
        (c.bitrateMode === 'constant' ? 1 : 0) | (layers ? 2 : 0)],input,ArrayBuffer.prototype);
      if (!result) fail('EncodingError','Video encoding failed');
      let [bytes,handle,w,h,intra] = result;
      const first = !s.handle;
      s.handle = handle;
      const config = {codec:c.codec,codedWidth:w,codedHeight:h,displayAspectWidth:c.displayWidth || w,
        displayAspectHeight:c.displayHeight || h,rotation:f.rotation,flip:f.flip,colorSpace:{...sd}};
      if (id === 3 && c.avc?.format !== 'annexb') bytes = avcPacket(bytes,config);
      const chunk = restore(Chunk,{name:'EncodedVideoChunk',type:intra?'key':'delta',bytes,timestamp,duration});
      const meta = first || config.description ? {decoderConfig:config} : {};
      if (layers) meta.svc = {temporalLayerId:intra ? 0 : s.frameIndex % 2};
      s.frameIndex++;
      return [chunk,meta];
    }
    const input = id === -3 && c.description ? annexB(c.description,f.bytes,key) : f.bytes;
    const result = $.videoCodec([id,s.handle,0,0,0,0,0,+key],input,ArrayBuffer.prototype);
    if (!result) fail('EncodingError','Video decoding failed');
    const [bytes,handle,w,h] = result;
    s.handle = handle;
    const init = {format:'I420',codedWidth:w,codedHeight:h,timestamp,transfer:[bytes],
      colorSpace:c.colorSpace || sd,rotation:c.rotation,flip:c.flip};
    if (duration !== null) init.duration = duration;
    if (c.displayAspectWidth) {
      const ratio = c.displayAspectWidth/c.displayAspectHeight;
      init.displayWidth = Math.max(w,Math.round(h*ratio));
      init.displayHeight = Math.max(h,Math.round(w/ratio));
    }
    return [new videoFrames.VideoFrame(bytes,init)];
  };
  const release = s => {
    if (s.audio) audioCodecs.release(s);
    else if (s.handle) $.videoCodec([s.op,s.handle,0,0,0,0,0,0],null);
    s.handle = 0;
    s.config = null;
  };
  const cancel = (s,closed,error = new DOMException('Codec reset','AbortError')) => {
    s.epoch++;
    s.state = closed ? 'closed' : 'unconfigured';
    release(s);
    s.count = 0;
    for (const msg of s.queue) if (msg.reject) msg.reject(error);
    s.queue.length = 0;
  };
  const invoke = (fn,...args) => {
    try { fn(...args); } catch (e) { report(e); }
  };
  const schedule = s => {
    if (s.pending || !s.queue.length) return;
    s.pending = true;
    setTimeout(() => {
      s.pending = false;
      const msg = s.queue.shift();
      if (!msg) return;
      const epoch = s.epoch;
      const emit = (...args) => {
        if (s.epoch === epoch) invoke(s.output,...args);
        return s.epoch === epoch;
      };
      try {
        if (s.audio && s.config && (msg.config || msg.resolve)) {
          audioCodecs.flush(s,emit);
          if (s.epoch !== epoch) {
            msg.reject?.(new DOMException('Codec reset','AbortError'));
            return;
          }
        }
        if (msg.config) {
          release(s);
          if (!msg.supported) fail('NotSupportedError','Unsupported codec configuration');
          s.frameIndex = 0;
          if (s.audio) audioCodecs.configure(s,msg.config);
          else s.op = codecId(msg.config.codec)*(s.encode ? 1 : -1);
          s.config = msg.config;
        } else if (msg.resolve) msg.resolve();
        else {
          s.count--;
          if (s.audio) audioCodecs.process(s,msg.frame,emit);
          else emit(...process(s,msg.frame,msg.key));
          if (s.epoch === epoch) fireSimple(s.target,'dequeue');
        }
      } catch (e) {
        const error = e instanceof DOMException ? e : new DOMException('Invalid media data','EncodingError');
        msg.reject?.(error);
        cancel(s,true,error);
        invoke(s.error,error);
      }
      schedule(s);
    },0);
  };
  const enqueue = (s,msg) => { s.queue.push(msg); schedule(s); };
  const install = (name,encode,audio = false) => {
    const parseConfig = audio ? audioCodecs.parse : parse;
    const get = obj => {
      const s = obj?.[slot];
      if (!s || s.target !== obj || s.encode !== encode || s.audio !== audio) throw new TypeError('Illegal invocation');
      return s;
    };
    const active = (obj,configured = false) => {
      const s = get(obj);
      if (s.state === 'closed' || (configured && s.state !== 'configured')) fail('InvalidStateError','Codec is '+s.state);
      return s;
    };
    const C = { [name]: class extends EventTarget {
      constructor(init) {
        super();
        const {output,error} = init;
        if (typeof output !== 'function' || typeof error !== 'function') throw new TypeError('Missing callbacks');
        hide(this,slot,{target:this,output,error,encode,audio,epoch:0,state:'unconfigured',queue:[],count:0,handle:0});
      }
      static async isConfigSupported(config) { return parseConfig(config,encode); }
      get state() { return get(this).state; }
      get [encode ? 'encodeQueueSize' : 'decodeQueueSize']() { return get(this).count; }
      configure(config) {
        const msg = parseConfig(config,encode), s = active(this);
        s.state = 'configured';
        s.orientation = null;
        s.needKey = true;
        enqueue(s,msg);
      }
      [encode ? 'encode' : 'decode'](input,options = {}) {
        const f = state(input,audio ? (encode ? 'AudioData' : 'EncodedAudioChunk') : (encode ? 'VideoFrame' : 'EncodedVideoChunk'));
        if (!f.bytes) throw new TypeError('Closed input');
        const key = encode ? audio || !!options?.keyFrame : f.type === 'key';
        const s = active(this,true);
        if (encode && !audio) {
          if (s.orientation && (s.orientation.rotation !== f.rotation || s.orientation.flip !== f.flip))
            fail('DataError','Frame orientation changed');
          s.orientation = {rotation:f.rotation,flip:f.flip};
        } else if (s.needKey && !key) fail('DataError','Key frame required');
        s.needKey = false;
        s.count++;
        enqueue(s,{frame:{...f,picture:null},key});
      }
      flush() {
        return new Promise((resolve,reject) => {
          const s = active(this,true);
          if (!encode) s.needKey = true;
          enqueue(s,{resolve,reject});
        });
      }
      reset() { cancel(active(this),false); }
      close() { cancel(active(this),true); }
    } }[name];
    Object.defineProperty(C,'isConfigSupported',{enumerable:true});
    tag(C,name);
    onHandlers(C.prototype,['dequeue']);
  };
  install('AudioEncoder',true,true);
  install('AudioDecoder',false,true);
  install('VideoEncoder',true);
  install('VideoDecoder',false);
})();
