// Web Audio: contexts, buffers and the node graph (w3.org/TR/webaudio).
// Nothing is heard. The graph and its schedules are kept for a renderer:
// a node's `out` lists its connections, and a parameter's `events` is its
// automation timeline, which valueAt() evaluates.
(() => {
  const AC = $.symbol('audio context'), AN = $.symbol('audio node'), AP = $.symbol('audio param'), AB = $.symbol('audio buffer');
  const Float32 = G.Float32Array;
  const typedTag = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Float32.prototype), Symbol.toStringTag).get;
  const FLT_MAX = 3.4028234663852886e38, MIN_RATE = 3000, MAX_RATE = 768000, QUANTUM = 128;
  const brand = (o, key) => { const s = o?.[key]; if (!s) throw new TypeError('Illegal invocation'); return s; };
  const finite = (v, what) => { v = +v; if (!Number.isFinite(v)) throw new TypeError(`${what}: The provided value is non-finite.`); return v; };
  const float = (v, what) => { const f = Math.fround(finite(v, what)); if (!Number.isFinite(f)) throw new TypeError(`${what}: The provided float value is non-finite.`); return f; };
  const time = (v, what) => { v = finite(v, what); if (v < 0) throw new RangeError(`${what}: The time provided (${v}) is negative.`); return v; };
  const uint = v => Number(v) >>> 0;
  const dictionary = (v, what) => {
    if (v === undefined || v === null) return {};
    if (typeof v !== 'object' && typeof v !== 'function') throw new TypeError(`Failed to construct '${what}': The provided value is not of type '${what.replace('Node', '')}Options'.`);
    return v;
  };
  const oneOf = (v, values, what) => { v = str(v); if (!values.includes(v)) throw new TypeError(`${what}: '${v}' is not a valid value.`); return v; };
  const checkRate = (rate, what) => {
    if (!(rate >= MIN_RATE && rate <= MAX_RATE)) fail('NotSupportedError', `${what}: The sample rate provided (${rate}) is outside the range [${MIN_RATE}, ${MAX_RATE}].`);
    return rate;
  };

  // -------------------------------------------------------------- buffers
  const bufferShape = (channels, length, rate, what) => {
    if (channels < 1 || channels > 32) fail('NotSupportedError', `${what}: The number of channels provided (${channels}) is outside the range [1, 32].`);
    if (length < 1) fail('NotSupportedError', `${what}: The number of frames provided (${length}) is less than the minimum bound (1).`);
    checkRate(rate, what);
  };
  const float32 = (v, what) => {
    if (v === null || typeof v !== 'object' || typedTag.call(v) !== 'Float32Array') throw new TypeError(`${what}: parameter 1 is not of type 'Float32Array'.`);
    return v;
  };
  const channelOf = (s, n, what) => {
    n = uint(n);
    if (n >= s.channels.length) fail('IndexSizeError', `${what}: channel index (${n}) exceeds number of channels (${s.channels.length}).`);
    return s.channels[n];
  };
  class AudioBuffer {
    constructor(options) {
      const what = "Failed to construct 'AudioBuffer'";
      need(1, arguments, "'AudioBuffer'");
      const o = dictionary(options, 'AudioBuffer');
      if (o.length === undefined || o.sampleRate === undefined) throw new TypeError(`${what}: length and sampleRate are required.`);
      const length = uint(o.length), count = o.numberOfChannels === undefined ? 1 : uint(o.numberOfChannels), rate = float(o.sampleRate, what);
      bufferShape(count, length, rate, what);
      let channels;
      try { channels = Array.from({ length: count }, () => new Float32(length)); }
      catch { fail('NotSupportedError', `${what}: createBuffer(${count}, ${length}, ${rate}) failed.`); }
      hide(this, AB, { channels, length, rate });
    }
    get sampleRate() { return brand(this, AB).rate; }
    get length() { return brand(this, AB).length; }
    get duration() { const s = brand(this, AB); return s.length / s.rate; }
    get numberOfChannels() { return brand(this, AB).channels.length; }
    getChannelData(channel) {
      const s = brand(this, AB);
      need(1, arguments, "'getChannelData' on 'AudioBuffer'");
      return channelOf(s, channel, "Failed to execute 'getChannelData' on 'AudioBuffer'");
    }
    copyFromChannel(destination, channelNumber, bufferOffset = 0) {
      const s = brand(this, AB), what = "Failed to execute 'copyFromChannel' on 'AudioBuffer'";
      need(2, arguments, "'copyFromChannel' on 'AudioBuffer'");
      float32(destination, what);
      const data = channelOf(s, channelNumber, what), at = uint(bufferOffset);
      if (at < data.length) destination.set(data.subarray(at, at + Math.min(data.length - at, destination.length)));
    }
    copyToChannel(source, channelNumber, bufferOffset = 0) {
      const s = brand(this, AB), what = "Failed to execute 'copyToChannel' on 'AudioBuffer'";
      need(2, arguments, "'copyToChannel' on 'AudioBuffer'");
      float32(source, what);
      const data = channelOf(s, channelNumber, what), at = uint(bufferOffset);
      if (at < data.length) data.set(source.subarray(0, Math.min(data.length - at, source.length)), at);
    }
  }

  // ----------------------------------------------------------- parameters
  const clamp = (p, v) => Math.min(p.max, Math.max(p.min, v));
  const curveAt = (e, t) => {
    const n = e.curve.length, x = (n - 1) * (t - e.time) / e.duration, i = Math.max(0, Math.floor(x));
    return i >= n - 1 ? e.curve[n - 1] : e.curve[i] + (e.curve[i + 1] - e.curve[i]) * (x - i);
  };
  // The automation value of a parameter at a time on its context's clock.
  const valueAt = (p, t) => {
    let v = p.value, from = 0;
    for (let i = 0; i < p.events.length; i++) {
      const e = p.events[i];
      if (e.type === 'linear' || e.type === 'exponential') {
        if (e.from) { v = e.from.value; from = e.from.time; }
        if (t < e.time) {
          if (t < from) return clamp(p, v);
          const x = (t - from) / (e.time - from);
          if (e.type === 'linear') return clamp(p, v + (e.value - v) * x);
          return clamp(p, v * e.value > 0 ? v * Math.pow(e.value / v, x) : v);
        }
        v = e.value; from = e.time;
      } else {
        if (t < e.time) break;
        if (e.type === 'set') { v = e.value; from = e.time; }
        else if (e.type === 'curve') {
          const end = e.stop ?? e.time + e.duration;
          if (t < end) return clamp(p, curveAt(e, t));
          v = curveAt(e, end); from = end;
        } else {
          const next = p.events[i + 1];
          from = e.time;
          // A ramp that follows starts where the approach did.
          if (next && (next.type === 'linear' || next.type === 'exponential')) continue;
          const at = next && t >= next.time ? next.time : t;
          v = e.constant ? e.value + (v - e.value) * Math.exp(-(at - e.time) / e.constant) : e.value;
        }
      }
    }
    return clamp(p, v);
  };
  const clock = c => {
    if (c.state === 'running') return c.time + (K.now() - c.since) / 1000;
    return c.time;
  };
  const currentTime = c => Math.floor(clock(c) * c.rate / QUANTUM) * QUANTUM / c.rate;
  const addEvent = (p, e, what) => {
    const now = currentTime(p.context[AC]);
    e.time = Math.max(e.time, now);
    const end = e.type === 'curve' ? e.time + e.duration : e.time;
    for (const o of p.events) {
      const stop = o.type === 'curve' ? o.stop ?? o.time + o.duration : o.time;
      if ((o.type === 'curve' && e.time >= o.time && e.time < stop) || (e.type === 'curve' && o.time > e.time && o.time < end))
        fail('NotSupportedError', `${what}: the event overlaps a setValueCurveAtTime.`);
    }
    let i = p.events.length;
    while (i && p.events[i - 1].time > e.time) i--;
    // A ramp with nothing before it starts from here and now.
    if ((e.type === 'linear' || e.type === 'exponential') && !i) e.from = { time: now, value: p.value };
    p.events.splice(i, 0, e);
    // What a passed setValue has replaced is no longer needed.
    for (let j = p.events.length - 1; j > 0; j--) if (p.events[j].type === 'set' && p.events[j].time <= now) { p.events.splice(0, j); break; }
  };
  const param = (context, value, min = -FLT_MAX, max = FLT_MAX, rate = 'a-rate', fixed = false) => {
    const p = Object.create(AudioParam.prototype);
    hide(p, AP, { context, value: Math.fround(value), defaultValue: Math.fround(value), min, max, rate, fixed, events: [] });
    return p;
  };
  const method = (o, args, n, name) => { const p = brand(o, AP); needCount(n, args.length, `'${name}' on 'AudioParam'`); return [p, `Failed to execute '${name}' on 'AudioParam'`]; };
  class AudioParam {
    constructor() { illegal(); }
    get value() {
      const p = brand(this, AP), now = currentTime(p.context[AC]);
      return Math.fround(now > 0 && p.events.length ? valueAt(p, now) : clamp(p, p.value));
    }
    set value(v) {
      const p = brand(this, AP);
      v = float(v, "Failed to set the 'value' property on 'AudioParam'");
      addEvent(p, { type: 'set', value: v, time: 0 }, "Failed to set the 'value' property on 'AudioParam'");
      p.value = v;
    }
    get defaultValue() { return brand(this, AP).defaultValue; }
    get minValue() { return brand(this, AP).min; }
    get maxValue() { return brand(this, AP).max; }
    get automationRate() { return brand(this, AP).rate; }
    set automationRate(v) {
      const p = brand(this, AP);
      v = str(v);
      if (v !== 'a-rate' && v !== 'k-rate') return;
      if (p.fixed && v !== p.rate) fail('InvalidStateError', "Failed to set the 'automationRate' property on 'AudioParam': this rate cannot be changed.");
      p.rate = v;
    }
    setValueAtTime(value, startTime) {
      const [p, what] = method(this, arguments, 2, 'setValueAtTime');
      const v = float(value, what);
      addEvent(p, { type: 'set', value: v, time: time(startTime, what) }, what);
      return this;
    }
    linearRampToValueAtTime(value, endTime) {
      const [p, what] = method(this, arguments, 2, 'linearRampToValueAtTime');
      const v = float(value, what);
      addEvent(p, { type: 'linear', value: v, time: time(endTime, what) }, what);
      return this;
    }
    exponentialRampToValueAtTime(value, endTime) {
      const [p, what] = method(this, arguments, 2, 'exponentialRampToValueAtTime');
      const v = float(value, what), t = time(endTime, what);
      if (v === 0) throw new RangeError(`${what}: The float target value provided (0) should not be zero.`);
      addEvent(p, { type: 'exponential', value: v, time: t }, what);
      return this;
    }
    setTargetAtTime(target, startTime, timeConstant) {
      const [p, what] = method(this, arguments, 3, 'setTargetAtTime');
      const v = float(target, what), t = time(startTime, what), constant = float(timeConstant, what);
      if (constant < 0) throw new RangeError(`${what}: Time constant must be a finite non-negative number.`);
      addEvent(p, { type: 'target', value: v, time: t, constant }, what);
      return this;
    }
    setValueCurveAtTime(values, startTime, duration) {
      const [p, what] = method(this, arguments, 3, 'setValueCurveAtTime');
      if (values === null || typeof values !== 'object') throw new TypeError(`${what}: The provided value cannot be converted to a sequence.`);
      const curve = Array.from(values, v => float(v, what));
      const t = time(startTime, what), d = finite(duration, what);
      if (curve.length < 2) fail('InvalidStateError', `${what}: The curve length provided (${curve.length}) is less than the minimum bound (2).`);
      if (d <= 0) throw new RangeError(`${what}: The duration provided (${d}) is not positive.`);
      addEvent(p, { type: 'curve', curve, time: t, duration: d }, what);
      return this;
    }
    cancelScheduledValues(cancelTime) {
      const [p, what] = method(this, arguments, 1, 'cancelScheduledValues');
      const t = time(cancelTime, what);
      p.events = p.events.filter(e => e.time < t && !(e.type === 'curve' && t < e.time + e.duration));
      return this;
    }
    cancelAndHoldAtTime(cancelTime) {
      const [p, what] = method(this, arguments, 1, 'cancelAndHoldAtTime');
      const t = Math.max(time(cancelTime, what), currentTime(p.context[AC]));
      const held = Math.fround(valueAt(p, t));
      let i = 0;
      while (i < p.events.length && p.events[i].time <= t) i++;
      const next = p.events[i], last = p.events[i - 1];
      p.events.length = i;
      if (next && (next.type === 'linear' || next.type === 'exponential')) p.events.push({ ...next, value: held, time: t });
      else if (last && (last.type === 'target' || (last.type === 'curve' && t < (last.stop ?? last.time + last.duration)))) {
        if (last.type === 'curve') last.stop = t;
        p.events.push({ type: 'set', value: held, time: t });
      }
      return this;
    }
  }

  // ---------------------------------------------------------------- nodes
  const MODES = ['max', 'clamped-max', 'explicit'], INTERPRETATIONS = ['speakers', 'discrete'];
  const contextArg = (context, args, name) => {
    need(1, args, `'${name}'`);
    if (!context?.[AC]) throw new TypeError(`Failed to construct '${name}': parameter 1 is not of type 'BaseAudioContext'.`);
    return context[AC];
  };
  const initNode = (node, context, inputs, outputs) => hide(node, AN, { context, inputs, outputs, count: 2, mode: 'max', interpretation: 'speakers', out: [] });
  const nodeOptions = (node, o) => {
    if (o.channelCount !== undefined) node.channelCount = o.channelCount;
    if (o.channelCountMode !== undefined) node.channelCountMode = oneOf(o.channelCountMode, MODES, 'channelCountMode');
    if (o.channelInterpretation !== undefined) node.channelInterpretation = oneOf(o.channelInterpretation, INTERPRETATIONS, 'channelInterpretation');
  };
  const index = (v, count, what, kind) => {
    v = uint(v);
    if (v >= count) fail('IndexSizeError', `${what}: ${kind} index (${v}) exceeds number of ${kind}s (${count}).`);
    return v;
  };
  class AudioNode extends EventTarget {
    constructor() { illegal(); super(); }
    get context() { return brand(this, AN).context; }
    get numberOfInputs() { return brand(this, AN).inputs; }
    get numberOfOutputs() { return brand(this, AN).outputs; }
    get channelCount() { return brand(this, AN).count; }
    set channelCount(v) {
      const s = brand(this, AN), what = "Failed to set the 'channelCount' property on 'AudioNode'";
      v = uint(v);
      if (s.maxCount !== undefined && (v < 1 || v > s.maxCount)) fail('IndexSizeError', `${what}: The channel count provided (${v}) is outside the range [1, ${s.maxCount}].`);
      if (v < 1 || v > 32) fail('NotSupportedError', `${what}: The channel count provided (${v}) is outside the range [1, 32].`);
      s.count = v;
    }
    get channelCountMode() { return brand(this, AN).mode; }
    set channelCountMode(v) { const s = brand(this, AN); v = str(v); if (MODES.includes(v)) s.mode = v; }
    get channelInterpretation() { return brand(this, AN).interpretation; }
    set channelInterpretation(v) { const s = brand(this, AN); v = str(v); if (INTERPRETATIONS.includes(v)) s.interpretation = v; }
    connect(destination, output = 0, input = 0) {
      const s = brand(this, AN), what = "Failed to execute 'connect' on 'AudioNode'";
      need(1, arguments, "'connect' on 'AudioNode'");
      const node = destination?.[AN], p = destination?.[AP];
      if (!node && !p) throw new TypeError(`${what}: parameter 1 is not of type 'AudioNode' or 'AudioParam'.`);
      if ((node || p).context !== s.context) fail('InvalidAccessError', `${what}: cannot connect to a destination that belongs to a different audio context.`);
      output = index(output, s.outputs, what, 'output');
      input = node ? index(input, node.inputs, what, 'input') : 0;
      if (!s.out.some(c => c.to === destination && c.output === output && c.input === input)) s.out.push({ to: destination, output, input });
      return node ? destination : undefined;
    }
    disconnect(...args) {
      const [first, output, input] = args;
      const s = brand(this, AN), what = "Failed to execute 'disconnect' on 'AudioNode'";
      if (!args.length) { s.out = []; return; }
      const node = first?.[AN], p = first?.[AP];
      if (!node && !p) {
        const n = index(first, s.outputs, what, 'output');
        s.out = s.out.filter(c => c.output !== n);
        return;
      }
      const o = args.length > 1 ? index(output, s.outputs, what, 'output') : null;
      const i = node && args.length > 2 ? index(input, node.inputs, what, 'input') : null;
      const kept = s.out.filter(c => c.to !== first || (o !== null && c.output !== o) || (i !== null && c.input !== i));
      if (kept.length === s.out.length) fail('InvalidAccessError', `${what}: the given destination is not connected.`);
      s.out = kept;
    }
  }
  class AudioDestinationNode extends AudioNode {
    constructor() { illegal(); super(); }
    get maxChannelCount() { return brand(this, AN).maxCount; }
  }
  class GainNode extends AudioNode {
    constructor(context, options = undefined) {
      const c = contextArg(context, arguments, 'GainNode'), o = dictionary(options, 'GainNode');
      const node = Reflect.construct(EventTarget, [], new.target);
      initNode(node, context, 1, 1);
      nodeOptions(node, o);
      hide(node[AN], 'gain', param(context, o.gain === undefined ? 1 : float(o.gain, "Failed to construct 'GainNode'")));
      return node;
    }
    get gain() { return brand(this, AN).gain ?? illegalReceiver(); }
  }
  const illegalReceiver = () => { throw new TypeError('Illegal invocation'); };
  const kind = (o, name) => { const s = brand(o, AN); if (s.kind !== name) illegalReceiver(); return s; };

  // ---------------------------------------------------- scheduled sources
  // When a started source falls silent, or Infinity.
  const endOf = s => {
    let end = s.stopAt ?? Infinity;
    if (s.kind === 'buffer') {
      const buffer = s.buffer;
      if (!buffer) end = Math.min(end, s.startAt);
      else {
        const rate = Math.abs(s.playbackRate.value * Math.pow(2, s.detune.value / 1200));
        let length = s.duration ?? Infinity;
        if (!s.loop) length = Math.min(length, Math.max(0, buffer.duration - s.offset));
        if (rate) end = Math.min(end, s.startAt + length / rate);
      }
    }
    return Math.max(end, s.startAt);
  };
  // 'ended' is told once the context's clock passes a source's end.
  const watchEnd = s => {
    const c = s.context[AC];
    clearTimeout(s.timer);
    if (s.startAt === null || s.ended || c.offline) return;
    c.playing.add(s);
    if (c.state !== 'running') return;
    const end = endOf(s);
    if (end === Infinity) return;
    s.timer = setTimeout(() => {
      if (c.state !== 'running') return;
      if (currentTime(c) < end) { watchEnd(s); return; }
      s.ended = true;
      c.playing.delete(s);
      fire(s.node, new Event('ended'));
    }, Math.min(2 ** 31 - 1, Math.max(1, Math.ceil((end - clock(c)) * 1000) + 3)));
  };
  class AudioScheduledSourceNode extends AudioNode {
    constructor() { illegal(); super(); }
    start(when = 0) {
      const s = brand(this, AN), what = "Failed to execute 'start' on 'AudioScheduledSourceNode'";
      if (s.startAt === undefined) illegalReceiver();
      if (s.startAt !== null) fail('InvalidStateError', `${what}: cannot call start more than once.`);
      s.startAt = Math.max(time(when, what), currentTime(s.context[AC]));
      watchEnd(s);
    }
    stop(when = 0) {
      const s = brand(this, AN), what = "Failed to execute 'stop' on 'AudioScheduledSourceNode'";
      if (s.startAt === undefined) illegalReceiver();
      if (s.startAt === null) fail('InvalidStateError', `${what}: cannot call stop without calling start first.`);
      s.stopAt = Math.max(time(when, what), currentTime(s.context[AC]));
      watchEnd(s);
    }
  }
  onHandlers(AudioScheduledSourceNode.prototype, ['ended']);
  const initSource = (node, context, type) => {
    initNode(node, context, 0, 1);
    Object.assign(node[AN], { kind: type, node, startAt: null, stopAt: null, ended: false, timer: 0 });
    return node[AN];
  };
  const TYPES = ['sine', 'square', 'sawtooth', 'triangle', 'custom'];
  const noCustom = what => fail('InvalidStateError', `${what}: 'type' cannot be set directly to 'custom'. Use setPeriodicWave() to create a custom Oscillator type.`);
  class OscillatorNode extends AudioScheduledSourceNode {
    constructor(context, options = undefined) {
      const c = contextArg(context, arguments, 'OscillatorNode'), o = dictionary(options, 'OscillatorNode');
      const what = "Failed to construct 'OscillatorNode'";
      const node = Reflect.construct(EventTarget, [], new.target);
      const s = initSource(node, context, 'oscillator');
      nodeOptions(node, o);
      s.type = o.type === undefined ? 'sine' : oneOf(o.type, TYPES, what);
      if (s.type === 'custom') noCustom(what);
      s.frequency = param(context, o.frequency === undefined ? 440 : float(o.frequency, what), -c.rate / 2, c.rate / 2);
      s.detune = param(context, o.detune === undefined ? 0 : float(o.detune, what), -153600, 153600);
      return node;
    }
    get type() { return kind(this, 'oscillator').type; }
    set type(v) {
      const s = kind(this, 'oscillator');
      v = str(v);
      if (v === 'custom') noCustom("Failed to set the 'type' property on 'OscillatorNode'");
      if (TYPES.includes(v)) s.type = v;
    }
    get frequency() { return kind(this, 'oscillator').frequency; }
    get detune() { return kind(this, 'oscillator').detune; }
  }
  const setBuffer = (s, v, what) => {
    v ??= null;
    if (v !== null && !v[AB]) throw new TypeError(`${what}: The provided value is not of type 'AudioBuffer'.`);
    if (v !== null) {
      if (s.hadBuffer) fail('InvalidStateError', `${what}: Cannot set buffer to non-null after it has been already been set to a non-null buffer.`);
      s.hadBuffer = true;
    }
    s.buffer = v;
  };
  class AudioBufferSourceNode extends AudioScheduledSourceNode {
    constructor(context, options = undefined) {
      const c = contextArg(context, arguments, 'AudioBufferSourceNode'), o = dictionary(options, 'AudioBufferSourceNode');
      const what = "Failed to construct 'AudioBufferSourceNode'";
      const node = Reflect.construct(EventTarget, [], new.target);
      const s = initSource(node, context, 'buffer');
      nodeOptions(node, o);
      Object.assign(s, { buffer: null, hadBuffer: false, offset: 0, duration: undefined,
        loop: !!o.loop, loopStart: o.loopStart === undefined ? 0 : finite(o.loopStart, what), loopEnd: o.loopEnd === undefined ? 0 : finite(o.loopEnd, what) });
      s.playbackRate = param(context, o.playbackRate === undefined ? 1 : float(o.playbackRate, what), -FLT_MAX, FLT_MAX, 'k-rate', true);
      s.detune = param(context, o.detune === undefined ? 0 : float(o.detune, what), -FLT_MAX, FLT_MAX, 'k-rate', true);
      setBuffer(s, o.buffer, what);
      return node;
    }
    get buffer() { return kind(this, 'buffer').buffer; }
    set buffer(v) { const s = kind(this, 'buffer'); setBuffer(s, v, "Failed to set the 'buffer' property on 'AudioBufferSourceNode'"); watchEnd(s); }
    get playbackRate() { return kind(this, 'buffer').playbackRate; }
    get detune() { return kind(this, 'buffer').detune; }
    get loop() { return kind(this, 'buffer').loop; }
    set loop(v) { const s = kind(this, 'buffer'); s.loop = !!v; watchEnd(s); }
    get loopStart() { return kind(this, 'buffer').loopStart; }
    set loopStart(v) { kind(this, 'buffer').loopStart = finite(v, "Failed to set the 'loopStart' property on 'AudioBufferSourceNode'"); }
    get loopEnd() { return kind(this, 'buffer').loopEnd; }
    set loopEnd(v) { kind(this, 'buffer').loopEnd = finite(v, "Failed to set the 'loopEnd' property on 'AudioBufferSourceNode'"); }
    start(when = 0, offset = 0, duration = undefined) {
      const s = kind(this, 'buffer'), what = "Failed to execute 'start' on 'AudioBufferSourceNode'";
      if (s.startAt !== null) fail('InvalidStateError', `${what}: cannot call start more than once.`);
      const at = time(when, what), from = finite(offset, what), length = duration === undefined ? undefined : finite(duration, what);
      if (from < 0) throw new RangeError(`${what}: The offset provided (${from}) is negative.`);
      if (length < 0) throw new RangeError(`${what}: The duration provided (${length}) is negative.`);
      s.offset = from; s.duration = length;
      s.startAt = Math.max(at, currentTime(s.context[AC]));
      watchEnd(s);
    }
  }

  // ------------------------------------------------------------- contexts
  const changeState = (context, state) => {
    const c = context[AC];
    if (c.state === state) return;
    c.time = clock(c);
    c.since = K.now();
    c.state = state;
    if (state === 'closed') c.playing.clear();
    for (const s of c.playing) watchEnd(s);
    queueTask(() => fire(context, new Event('statechange')));
  };
  const initContext = (context, rate, offline) => {
    hide(context, AC, { rate, state: 'suspended', time: 0, since: 0, offline, playing: new Set(), allowed: true });
    const destination = Object.create(AudioDestinationNode.prototype);
    initNode(destination, context, 1, 0);
    Object.assign(destination[AN], { mode: 'explicit', maxCount: 2 });
    context[AC].destination = destination;
  };
  class BaseAudioContext extends EventTarget {
    constructor() { illegal(); super(); }
    get destination() { return brand(this, AC).destination; }
    get sampleRate() { return brand(this, AC).rate; }
    get currentTime() { return currentTime(brand(this, AC)); }
    get state() { return brand(this, AC).state; }
    createBuffer(numberOfChannels, length, sampleRate) {
      brand(this, AC);
      need(3, arguments, "'createBuffer' on 'BaseAudioContext'");
      return new AudioBuffer({ numberOfChannels: uint(numberOfChannels), length: uint(length), sampleRate });
    }
    createBufferSource() { brand(this, AC); return new AudioBufferSourceNode(this); }
    createGain() { brand(this, AC); return new GainNode(this); }
    createOscillator() { brand(this, AC); return new OscillatorNode(this); }
  }
  onHandlers(BaseAudioContext.prototype, ['statechange']);
  // close, resume and suspend settle from a task, in the order called.
  const control = (context, name, state) => new Promise((resolve, reject) => {
    const c = brand(context, AC), closed = () => c.state === 'closed' || c.closing;
    const refuse = () => reject(new DOMException(`Failed to execute '${name}' on 'AudioContext': Cannot ${name} a closed AudioContext.`, 'InvalidStateError'));
    if (closed()) { refuse(); return; }
    c.allowed = false;
    if (state === 'closed') c.closing = true;
    queueTask(() => { changeState(context, state); queueTask(resolve); });
  });
  class AudioContext extends BaseAudioContext {
    constructor(contextOptions = undefined) {
      const what = "Failed to construct 'AudioContext'";
      const o = dictionary(contextOptions, 'AudioContext');
      if (o.latencyHint !== undefined) {
        if (typeof o.latencyHint === 'number') finite(o.latencyHint, what);
        else oneOf(o.latencyHint, ['balanced', 'interactive', 'playback'], what);
      }
      const rate = o.sampleRate === undefined ? 44100 : checkRate(float(o.sampleRate, what), what);
      const context = Reflect.construct(EventTarget, [], new.target);
      initContext(context, rate, false);
      queueTask(() => { if (context[AC].allowed) changeState(context, 'running'); });
      return context;
    }
    get baseLatency() { return QUANTUM / brand(this, AC).rate; }
    get outputLatency() { brand(this, AC); return 0; }
    getOutputTimestamp() { const c = brand(this, AC); return { contextTime: currentTime(c), performanceTime: c.state === 'running' ? K.performance.now() : 0 }; }
    resume() { return control(this, 'resume', 'running'); }
    suspend() { return control(this, 'suspend', 'suspended'); }
    close() { return control(this, 'close', 'closed'); }
  }

  for (const [name, cls] of Object.entries({ BaseAudioContext, AudioContext, AudioNode, AudioParam, AudioDestinationNode, AudioScheduledSourceNode, GainNode, OscillatorNode, AudioBufferSourceNode, AudioBuffer })) {
    tag(cls, name);
    expose(name, cls);
  }
  // What a renderer of the graph, such as an offline context, builds on.
  K.audio = { AC, AN, AP, AB, BaseAudioContext, initContext, changeState, valueAt, endOf };
})();
