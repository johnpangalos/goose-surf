// WebCodecs data objects own immutable bytes. Handles can close independently,
// including when a sample is cloned or transferred to another realm.
const closeAudioData = s => {
  s.bytes = s.from = null;
  s.channels = s.frames = s.sampleRate = 0;
};
const mediaTools = (() => {
  const state = (obj, name) => {
    const s = obj?.[MEDIA_DATA];
    if (!s || s.name !== name || !hasOwn(obj, MEDIA_DATA)) throw new TypeError('Illegal invocation');
    return s;
  };
  const integer = (v, min = 0, end = 2 ** 32) => {
    const n = Math.trunc(+v);
    if (!(n >= min && n < end)) throw new TypeError('Integer out of range');
    return n || 0;
  };
  const timestamp = v => integer(v, -(2 ** 63), 2 ** 63);
  // Read internal slots rather than public, overridable view properties.
  const span = v => {
    const kind = $.typedInfo(v, 0);
    if (kind >= 0) {
      usable(v);
      return [$.typedInfo(v, 1), $.typedInfo(v, 2), $.typedInfo(v, 3) * KINDS[kind][1]];
    }
    if (isDataView(v)) {
      const view = viewOf(v), n = viewLength(view);
      if (n >= 0) return [view[0], view[1], n];
    }
    if (isBuffer(v)) return [living(v, 'copy'), 0, $.bufferLength(v)];
    throw new TypeError('Expected a buffer or view');
  };
  const snapshot = (data, transfer, size, repack) => {
    const seen = new Set();
    for (const b of transfer) {
      if (!isBuffer(b, false)) throw new TypeError('Expected an ArrayBuffer');
      if (seen.has(b) || $.bufferInfo(b, 0) || $.bufferInfo(b, 3)) fail('DataCloneError', 'Invalid buffer transfer');
      seen.add(b);
    }
    const [buffer, offset, length] = span(data);
    if (size === undefined) size = length;
    if (length < size) throw new TypeError('Insufficient media data');
    // Move the entire backing store when possible. A subview must never
    // expose bytes outside its range, including padding after PCM samples.
    const move = seen.has(buffer) && size === $.bufferLength(buffer);
    let bytes;
    if (move) bytes = $.transfer(buffer);
    else if (repack && !seen.has(buffer)) bytes = repack(buffer, offset);
    else {
      bytes = $.buffer(size, ArrayBuffer.prototype);
      $.bytesCopy(buffer, offset, bytes, 0, size);
    }
    for (const b of seen) if (!move || b !== buffer) $.transfer(b);
    return bytes;
  };
  const restore = (C, s) => {
    const obj = Object.create(C.prototype);
    hide(obj, MEDIA_DATA, s);
    return obj;
  };
  const mediaClone = (encode, decode) => [
    obj => [...encode(obj), K.mediaCluster],
    fields => {
      if (fields[fields.length - 1] !== K.mediaCluster) notCloned('Media data belongs to another agent cluster.');
      return decode(fields);
    }
  ];
  const chunk = name => {
    const get = obj => state(obj, name);
    const C = { [name]: class {
      constructor(init) {
        const data = init.data, d = init.duration;
        const duration = d === undefined ? null : integer(d, 0, 2 ** 64);
        const time = timestamp(init.timestamp), transfer = transferList(init.transfer), type = str(init.type);
        if (type !== 'key' && type !== 'delta') throw new TypeError('Invalid chunk type');
        const bytes = snapshot(data, transfer);
        hide(this, MEDIA_DATA, {name, bytes, type, timestamp:time, duration});
      }
      get type() { return get(this).type; }
      get timestamp() { return get(this).timestamp; }
      get duration() { return get(this).duration; }
      get byteLength() { return $.bufferLength(get(this).bytes); }
      copyTo(destination) {
        const bytes = get(this).bytes, n = $.bufferLength(bytes);
        const [buffer, offset, length] = span(destination);
        if (length < n) throw new TypeError('Destination is too small');
        $.bytesCopy(bytes, 0, buffer, offset, n);
      }
    } }[name];
    tag(C, name);
    CLONES[name] = mediaClone(
      obj => {
        const s = get(obj);
        return [pack(s.bytes), s.type, s.timestamp, s.duration];
      },
      ([data, type, timestamp, duration]) => restore(C, {name, bytes:unpack(data).buffer, type, timestamp, duration})
    );
  };
  chunk('EncodedAudioChunk');
  chunk('EncodedVideoChunk');

  const formats = new Map();
  for (const [type, C, scale, bias] of [
    ['u8', Uint8Array, 128, 128], ['s16', Int16Array, 32768, 0],
    ['s32', Int32Array, 2147483648, 0], ['f32', Float32Array, 1, 0]
  ]) {
    for (const planar of [false, true]) {
      const format = type + (planar ? '-planar' : '');
      formats.set(format, {format, C, planar, scale, bias, width:C.BYTES_PER_ELEMENT});
    }
  }
  const formatOf = v => {
    const f = formats.get(str(v));
    if (!f) throw new TypeError('Unknown audio sample format');
    return f;
  };
  const audio = obj => state(obj, 'AudioData');
  const open = obj => {
    const s = audio(obj);
    if (!s.bytes) fail('InvalidStateError', 'AudioData is closed');
    return s;
  };
  const range = (obj, options) => {
    const {format, frameCount, frameOffset = 0, planeIndex} = options;
    const dest = format === undefined ? null : formatOf(format);
    const requested = frameCount === undefined ? undefined : integer(frameCount);
    const start = integer(frameOffset), plane = integer(planeIndex);
    const s = open(obj), to = dest || s.from;
    const count = requested ?? s.frames - start;
    if (plane >= (to.planar ? s.channels : 1)) throw new RangeError('Invalid plane index');
    if (start >= s.frames || count > s.frames - start) throw new RangeError('Invalid frame range');
    const samples = count * (to.planar ? 1 : s.channels);
    return {s, to, start, plane, samples, size:samples * to.width};
  };
  class AudioData {
    constructor(init) {
      const data = init.data, from = formatOf(init.format);
      const channels = integer(init.numberOfChannels), frames = integer(init.numberOfFrames);
      const rate = Math.fround(+init.sampleRate), time = timestamp(init.timestamp);
      const transfer = transferList(init.transfer);
      if (!frames || !channels || !Number.isFinite(rate) || rate <= 0) throw new TypeError('Invalid audio dimensions');
      if (channels > 32 || rate < 3000 || rate > 768000) fail('NotSupportedError', 'Unsupported channel count or sample rate');
      const sampleRate = Math.trunc(rate);
      const bytes = snapshot(data, transfer, frames * channels * from.width);
      hide(this, MEDIA_DATA, {name:'AudioData', bytes, from, sampleRate, frames, channels, timestamp:time});
    }
    get format() { return audio(this).from?.format ?? null; }
    get sampleRate() { return audio(this).sampleRate; }
    get numberOfFrames() { return audio(this).frames; }
    get numberOfChannels() { return audio(this).channels; }
    get timestamp() { return audio(this).timestamp; }
    get duration() {
      const s = audio(this);
      return s.frames ? Math.floor(s.frames * 1000000 / s.sampleRate) : 0;
    }
    allocationSize(options) { return range(this, options).size; }
    copyTo(destination, options) {
      const {s, to, start, plane, samples, size} = range(this, options);
      const [buffer, offset, length] = span(destination);
      if (length < size) throw new RangeError('Destination is too small');
      const {bytes, from, frames, channels} = s;
      if (from === to) {
        const at = from.planar ? plane * frames + start : start * channels;
        $.bytesCopy(bytes, at * from.width, buffer, offset, size);
        return;
      }
      const src = new from.C(bytes);
      const aligned = offset % to.width === 0;
      const out = aligned ? new to.C(buffer, offset, samples) : new to.C(samples);
      for (let i = 0; i < samples; i++) {
        const frame = start + (to.planar ? i : Math.floor(i / channels));
        const channel = to.planar ? plane : i % channels;
        const v = src[from.planar ? channel * frames + frame : frame * channels + channel];
        if (from.C === to.C) { out[i] = v; continue; }
        // PCM has one more negative step than positive. Map both endpoints
        // exactly through normalized float samples, preserving silence.
        const signed = v - from.bias;
        const sample = from.scale === 1 ? v : Math.fround(signed / (signed < 0 ? from.scale : from.scale - 1));
        if (to.scale === 1) out[i] = sample;
        else {
          const scaled = Math.fround(sample * (sample < 0 ? to.scale : to.scale - 1));
          out[i] = to.bias + Math.max(-to.scale, Math.min(to.scale - 1, scaled || 0));
        }
      }
      if (!aligned) $.bytesCopy(out.buffer, 0, buffer, offset, size);
    }
    clone() { return restore(AudioData, {...open(this)}); }
    close() { closeAudioData(audio(this)); }
  }
  tag(AudioData, 'AudioData');
  CLONES.AudioData = mediaClone(
    obj => {
      const s = audio(obj);
      if (!s.bytes) notCloned('AudioData is closed.');
      return [pack(s.bytes), s.from.format, s.sampleRate, s.frames, s.channels, s.timestamp];
    },
    ([data, format, sampleRate, frames, channels, timestamp]) =>
      restore(AudioData, {name:'AudioData', bytes:unpack(data).buffer, from:formatOf(format), sampleRate, frames, channels, timestamp})
  );
  return {state, integer, timestamp, span, snapshot, restore, mediaClone};
})();
