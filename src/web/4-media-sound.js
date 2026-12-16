// Audio shares the WebCodecs control queue with video. Linear PCM and
// G.711 need no external library. Compressed formats use packet sessions.
const audioCodecs = (() => {
  const {integer, snapshot, restore} = mediaTools;
  const Data = G.AudioData, Chunk = G.EncodedAudioChunk;
  const codecs = ['', 'opus', 'mp4a.40.2', 'mp3', 'flac', 'vorbis'];
  const widths = new Map([['alaw',1],['ulaw',1],['pcm-u8',1],['pcm-s16',2],
    ['pcm-s24',3],['pcm-s32',4],['pcm-f32',4]]);
  const rates = [96000,88200,64000,48000,44100,32000,24000,22050,16000,12000,11025,8000];
  const choice = (v, values) => {
    if (v === undefined) return values[0];
    const value = str(v);
    if (!values.includes(value)) throw new TypeError('Invalid codec option');
    return value;
  };
  const parse = (input, encode) => {
    if (input?.codec === undefined) throw new TypeError('Missing codec');
    const codec = str(input.codec);
    if (!codec.trim()) throw new TypeError('Empty codec');
    const sampleRate = integer(input.sampleRate,1), numberOfChannels = integer(input.numberOfChannels,1);
    const config = {codec,sampleRate,numberOfChannels};
    if (encode) {
      if (input.bitrate !== undefined) config.bitrate = integer(input.bitrate,codec === 'opus' ? 6000 : 1,2**31);
      config.bitrateMode = choice(input.bitrateMode,['variable','constant']);
      if (input.opus !== undefined) {
        const o = input.opus || {};
        const frameDuration = integer(o.frameDuration ?? 20000,2500,120001);
        if (frameDuration % 2500) throw new TypeError('Invalid Opus duration');
        config.opus = {format:choice(o.format,['opus','ogg']),frameDuration,
          signal:choice(o.signal,['auto','music','voice']),application:choice(o.application,['audio','voip','lowdelay']),
          complexity:integer(o.complexity ?? 9,0,11),packetlossperc:integer(o.packetlossperc ?? 0,0,101),
          useinbandfec:!!o.useinbandfec,usedtx:!!o.usedtx};
      }
      if (input.aac !== undefined) config.aac = {format:choice(input.aac?.format,['aac','adts'])};
    } else if (input.description !== undefined) config.description = snapshot(input.description,[]);
    const id = codecs.indexOf(codec);
    let supported = !encode && widths.has(codec) && numberOfChannels <= 32;
    if (id > 0 && ($.audioCodec() & (1 << id))) {
      supported = numberOfChannels <= 2 || (!encode && id === 1 && numberOfChannels <= 8);
      if (encode) supported = supported && ((id === 1 && config.opus?.format !== 'ogg' && sampleRate <= 192000) ||
        (id === 2 && rates.includes(sampleRate)));
    }
    return {config,supported:supported && sampleRate >= 3000 && sampleRate <= 768000};
  };
  const configure = (s,c) => {
    if (!s.encode && ((['vorbis','flac'].includes(c.codec) && !c.description?.byteLength) ||
        (c.codec === 'opus' && c.numberOfChannels > 2 && !(c.description?.byteLength >= 21+c.numberOfChannels))))
      fail('NotSupportedError','Missing audio codec description');
    s.op = widths.has(c.codec) ? 0 : codecs.indexOf(c.codec)*(s.encode ? 1 : -1);
    s.first = true;
    s.skip = 0;
    if (s.op === -1 && c.description?.byteLength >= 19) {
      const header = new DataView(c.description);
      if (header.getUint32(0) === 0x4f707573 && header.getUint32(4) === 0x48656164)
        s.skip = header.getUint16(10,true);
    }
  };
  const release = s => {
    if (s.handle) $.audioCodec([s.op,s.handle],null);
    s.handle = 0;
    s.partial = null;
    s.start = undefined;
    s.position = 0;
    s.delay = 0;
    s.phase = 0;
  };
  const pcm = (codec,bytes) => {
    if (codec === 'pcm-s24') {
      const src = new Uint8Array(bytes), out = new Int32Array(src.length/3);
      // Left-align in s32 to maintain the same normalized amplitude.
      for (let i=0,j=0; i<out.length; i++,j+=3) out[i] = src[j]<<8 | src[j+1]<<16 | src[j+2]<<24;
      return ['s32',out.buffer];
    }
    if (codec.startsWith('pcm-')) return [codec.slice(4),bytes];
    const a = codec === 'alaw', src = new Uint8Array(bytes), out = new Int16Array(src.length);
    for (let i=0; i<src.length; i++) {
      const b = src[i] ^ (a ? 0x55 : 0xff), exp = (b >> 4) & 7, mant = b & 15;
      if (a) {
        const value = exp ? (mant*16+264) << (exp-1) : mant*16+8;
        out[i] = b & 128 ? value : -value;
      } else {
        const value = ((mant*8+132) << exp)-132;
        out[i] = b & 128 ? -value : value;
      }
    }
    return ['s16',out.buffer];
  };
  const decode = (s,f,emit) => {
    let {codec,sampleRate,numberOfChannels} = s.config, {timestamp,bytes} = f;
    let format = 'f32', numberOfFrames;
    if (!s.op) {
      numberOfFrames = bytes.byteLength/(widths.get(codec)*numberOfChannels);
      if (!Number.isInteger(numberOfFrames) || !numberOfFrames) fail('EncodingError','Incomplete PCM frame');
      [format,bytes] = pcm(codec,bytes);
    } else {
      const result = $.audioCodec([s.op,s.handle,sampleRate,numberOfChannels],bytes,ArrayBuffer.prototype,
        s.handle ? undefined : s.config.description);
      if (!result) fail('EncodingError','Audio decoding failed');
      [bytes,s.handle,sampleRate,numberOfChannels] = result;
      if (!bytes.byteLength) { s.start ??= timestamp; return; }
      numberOfFrames = bytes.byteLength/(4*numberOfChannels);
      if (s.start !== undefined) {
        timestamp = s.start < 0 ? timestamp : s.start;
        s.start = undefined;
      }
      if (s.skip) {
        const skip = Math.min(s.skip,numberOfFrames);
        s.skip -= skip;
        numberOfFrames -= skip;
        if (!numberOfFrames) return;
        bytes = bytes.slice(skip*4*numberOfChannels);
        if (timestamp < 0) timestamp += Math.round(skip*1e6/sampleRate);
      }
    }
    emit(new Data({format,sampleRate,numberOfChannels,numberOfFrames,timestamp,data:bytes}));
  };
  const packet = (s,data,emit) => {
    const c = s.config, ch = c.numberOfChannels, rate = c.sampleRate, o = c.opus || {};
    const flags = (c.bitrateMode === 'constant' ? 1 : 0) | (o.useinbandfec ? 2 : 0) |
      (o.usedtx ? 4 : 0) | (c.aac?.format === 'adts' ? 8 : 0);
    const result = $.audioCodec([s.op,s.handle,rate,ch,c.bitrate || 0,o.complexity ?? 9,
      o.packetlossperc || 0,flags,o.signal === 'voice' ? 1 : o.signal === 'music' ? 2 : 0,
      o.application === 'voip' ? 1 : o.application === 'lowdelay' ? 2 : 0],data,ArrayBuffer.prototype);
    if (!result) fail('EncodingError','Audio encoding failed');
    const [bytes,handle,,,delay] = result;
    s.handle = handle;
    s.delay = delay;
    if (!bytes.byteLength) return true;
    const hz = s.op === 1 ? 48000 : rate;
    const timestamp = s.start + Math.round(s.position*1e6/hz);
    s.position += data.byteLength/(4*ch);
    const duration = s.start + Math.round(s.position*1e6/hz) - timestamp;
    if (o.usedtx && bytes.byteLength <= 2) return true;
    const metadata = {};
    if (s.first) {
      s.first = false;
      const cfg = {codec:c.codec,sampleRate:rate,numberOfChannels:ch};
      if (s.op === 1) {
        cfg.description = new Uint8Array([79,112,117,115,72,101,97,100,1,ch,delay,delay>>8,
          rate,rate>>8,rate>>16,rate>>24,0,0,0]).buffer;
      } else if (!(flags & 8)) {
        const index = rates.indexOf(rate);
        cfg.description = new Uint8Array([16 | index>>1,index<<7 | ch<<3]).buffer;
      }
      metadata.decoderConfig = cfg;
    }
    return emit(new Chunk({type:'key',data:bytes,timestamp,duration,transfer:[bytes]}),metadata);
  };
  const blockSize = s => s.op === 1 ? (s.config.opus?.frameDuration ?? 20000)*48/1000 : 1024;
  const encode = (s,f,emit) => {
    const c = s.config, ch = c.numberOfChannels;
    if (f.sampleRate !== c.sampleRate || f.channels !== ch) fail('EncodingError','Audio format changed');
    s.start ??= f.timestamp;
    const input = f.from.format === 'f32' ? new Float32Array(f.bytes) : new Float32Array(f.frames*ch);
    if (f.from.format !== 'f32') Data.prototype.copyTo.call(restore(Data,f),input,{planeIndex:0,format:'f32'});
    const hz = s.op === 1 ? 48000 : c.sampleRate;
    const prefix = s.partial?.length || 0;
    // Carry the fractional resampling position in integer ticks so the
    // duration is independent of how callers split the input into blocks.
    const phase = s.phase;
    const frames = Math.ceil((f.frames*hz-phase)/c.sampleRate);
    s.phase = phase + frames*c.sampleRate-f.frames*hz;
    const buffer = !prefix && hz === c.sampleRate ? input : new Float32Array(prefix+frames*ch);
    if (prefix) buffer.set(s.partial);
    if (hz === c.sampleRate) {
      if (prefix) buffer.set(input,prefix);
    } else for (let i=0; i<frames; i++) {
      const t = (phase+i*c.sampleRate)/hz, at = Math.floor(t), next = Math.min(f.frames-1,at+1);
      for (let j=0; j<ch; j++) {
        const a = input[at*ch+j];
        buffer[prefix+i*ch+j] = a + (input[next*ch+j]-a)*(t-at);
      }
    }
    const size = blockSize(s)*ch;
    let offset = 0;
    while (offset+size <= buffer.length) {
      if (!packet(s,buffer.slice(offset,offset+size).buffer,emit)) return;
      offset += size;
    }
    s.partial = buffer.slice(offset);
  };
  const flush = (s,emit) => {
    if (s.encode && s.partial) {
      // Supply silence through the encoder's lookahead so a round trip
      // does not lose the end of the last frame.
      const frames = blockSize(s), ch = s.config.numberOfChannels;
      const block = new Float32Array(frames*ch);
      block.set(s.partial);
      let sent = 0;
      while (sent < s.partial.length/ch+s.delay) {
        if (!packet(s,block.buffer,emit)) return;
        sent += frames;
        block.fill(0);
      }
    }
    release(s);
    s.first = true;
  };
  return {parse,configure,release,flush,process:(s,f,emit) => (s.encode ? encode : decode)(s,f,emit)};
})();
