// Web Audio: the graph, parameter automation and offline rendering. There is
// no audio device, so a realtime context keeps only a clock; an offline
// context computes every sample, one render quantum at a time.
(() => {
  const AUDIO = $.symbol('web audio'), TOKEN = {};
  const F32 = Float32Array, DV = DataView, U8 = Uint8Array, dateNow = G.Date.now;
  const Q = 128, MAXF = 3.4028234663852886e38;
  const slot = (o, kind) => {
    const s = o === null || typeof o !== 'object' || !hasOwn(o, AUDIO) ? undefined : o[AUDIO];
    if (!s || (kind && !s.kinds.includes(kind))) throw new TypeError('Illegal invocation');
    return s;
  };
  const mark = (o, s, ...kinds) => { s.kinds = kinds; s.owner = o; hide(o, AUDIO, s); return s; };
  const float = v => {
    const n = Math.fround(+v);
    if (!Number.isFinite(n)) throw new TypeError('The provided float value is non-finite.');
    return n;
  };
  const double = v => {
    const n = +v;
    if (!Number.isFinite(n)) throw new TypeError('The provided double value is non-finite.');
    return n;
  };
  const time = v => {
    const n = double(v);
    if (n < 0) throw new RangeError('The time provided is negative.');
    return n;
  };
  const dict = v => {
    if (v === undefined || v === null) return {};
    if (typeof v !== 'object' && typeof v !== 'function') throw new TypeError('The options provided are not an object.');
    return v;
  };
  const oneOf = (v, values, what) => {
    const s = str(v);
    if (!values.includes(s)) throw new TypeError(`The provided value '${s}' is not a valid enum value of type ${what}.`);
    return s;
  };
  const getter = (C, map) => getters(C.prototype, map);
  const task = f => queueTask(f);
  const emit = (target, type) => task(() => fire(target, new Event(type)));

  // ------------------------------------------------------------- AudioBuffer
  const checkShape = (channels, length, rate) => {
    if (!(channels >= 1 && channels <= 32)) fail('NotSupportedError', `The number of channels provided (${channels}) is outside the range [1, 32].`);
    if (!(length >= 1)) fail('NotSupportedError', `The number of frames provided (${length}) is less than the minimum bound (1).`);
    if (!(rate >= 3000 && rate <= 768000)) fail('NotSupportedError', `The sample rate provided (${rate}) is outside the range [3000, 768000].`);
  };
  class AudioBuffer {
    constructor(options) {
      need(1, arguments, "'AudioBuffer'");
      const o = dict(options);
      if (o.length === undefined || o.sampleRate === undefined) throw new TypeError("Failed to construct 'AudioBuffer': length and sampleRate are required.");
      const length = toULong(o.length), channels = o.numberOfChannels === undefined ? 1 : toULong(o.numberOfChannels), rate = float(o.sampleRate);
      checkShape(channels, length, rate);
      const data = [];
      for (let i = 0; i < channels; i++) data[i] = new F32(length);
      mark(this, { data, length, rate }, 'buffer');
    }
    getChannelData(channel) {
      const s = slot(this, 'buffer');
      need(1, arguments, "'getChannelData' on 'AudioBuffer'");
      const c = toULong(channel);
      if (c >= s.data.length) fail('IndexSizeError', 'channel index is out of range.');
      return s.data[c];
    }
    copyFromChannel(destination, channelNumber, bufferOffset = 0) {
      const s = slot(this, 'buffer');
      need(2, arguments, "'copyFromChannel' on 'AudioBuffer'");
      copyChannel(s, destination, channelNumber, bufferOffset, false);
    }
    copyToChannel(source, channelNumber, bufferOffset = 0) {
      const s = slot(this, 'buffer');
      need(2, arguments, "'copyToChannel' on 'AudioBuffer'");
      copyChannel(s, source, channelNumber, bufferOffset, true);
    }
  }
  const copyChannel = (s, view, channelNumber, bufferOffset, into) => {
    if ($.typedInfo(view, 0) < 0 || view[Symbol.toStringTag] !== 'Float32Array') throw new TypeError('The array is not a Float32Array.');
    const c = toULong(channelNumber), at = toULong(bufferOffset);
    if (c >= s.data.length) fail('IndexSizeError', 'The channelNumber provided is out of range.');
    const data = s.data[c], n = Math.max(0, Math.min(view.length, data.length - at));
    if (into) for (let i = 0; i < n; i++) data[at + i] = view[i];
    else for (let i = 0; i < n; i++) view[i] = data[at + i];
  };
  getter(AudioBuffer, {
    sampleRate() { return slot(this, 'buffer').rate; },
    length() { return slot(this, 'buffer').length; },
    duration() { const s = slot(this, 'buffer'); return s.length / s.rate; },
    numberOfChannels() { return slot(this, 'buffer').data.length; },
  });
  Object.defineProperty(AudioBuffer, 'length', { value: 1, configurable: true });
  tag(AudioBuffer, 'AudioBuffer');
  const makeBuffer = (channels, length, sampleRate) => new AudioBuffer({ numberOfChannels: channels, length, sampleRate });

  // -------------------------------------------------------------- AudioParam
  // Events are kept in time order. `from` is the value in force when an event
  // begins, which ramps interpolate from and target curves decay from.
  const endOf = e => (e.type === 'curve' ? [e.time + e.duration, e.curve[e.curve.length - 1]] : [e.time, e.type === 'target' ? e.from : e.value]);
  const during = (e, t) => {
    if (e.type === 'target') return e.tau === 0 ? e.value : e.value + (e.from - e.value) * Math.exp(-(t - e.time) / e.tau);
    if (e.type === 'curve') {
      const n = e.curve.length;
      if (t >= e.time + e.duration) return e.curve[n - 1];
      const x = (t - e.time) * (n - 1) / e.duration, k = Math.floor(x);
      return e.curve[k] + (e.curve[k + 1] - e.curve[k]) * (x - k);
    }
    return e.value;
  };
  const isRamp = e => e.type === 'linear' || e.type === 'exponential';
  const settle = p => {
    let prev = null;
    for (const e of p.events) {
      if (!prev) e.from = e.base;
      else if (prev.type === 'target') e.from = during(prev, e.time);
      else e.from = endOf(prev)[1];
      prev = e;
    }
  };
  const valueAt = (p, t) => {
    const ev = p.events;
    let lo = 0, hi = ev.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (ev[m].time <= t + 1e-9) lo = m + 1; else hi = m; }
    const prev = ev[lo - 1], next = ev[lo];
    if (next && isRamp(next)) {
      const [t0, v0] = !prev ? [next.baseTime, next.base] : prev.type === 'target' ? [prev.time, prev.from] : endOf(prev);
      if (!(prev && prev.type === 'curve' && t < t0)) {
        const span = next.time - t0, x = span > 0 ? Math.max(0, (t - t0) / span) : 1;
        if (next.type === 'linear') return v0 + (next.value - v0) * x;
        return v0 * next.value > 0 ? v0 * Math.pow(next.value / v0, x) : v0;
      }
    }
    return prev ? during(prev, t) : p.value;
  };
  const clamp = (p, v) => (v < p.min ? p.min : v > p.max ? p.max : v);
  const insert = (p, e) => {
    const ev = p.events;
    for (const o of ev) {
      const inCurve = o.type === 'curve' && e.time > o.time && e.time < o.time + o.duration;
      const overlaps = e.type === 'curve' && o.time > e.time && o.time < e.time + e.duration;
      if (inCurve || overlaps) fail('NotSupportedError', 'The automation event overlaps a value curve.');
    }
    e.base = p.current;
    e.baseTime = p.context.frame / p.context.rate;
    let i = ev.length;
    while (i > 0 && ev[i - 1].time > e.time) i--;
    if (i > 0 && ev[i - 1].time === e.time && ev[i - 1].type === e.type) ev[i - 1] = e;
    else ev.splice(i, 0, e);
    settle(p);
  };
  class AudioParam {
    constructor(token) { if (token !== TOKEN) illegal(); }
    get value() {
      const p = slot(this, 'param'), c = p.context;
      if (p.events.length && c.frame > 0 && p.setAt !== c.frame) return Math.fround(clamp(p, valueAt(p, (c.frame - Q) / c.rate)));
      return p.current;
    }
    set value(v) {
      const p = slot(this, 'param'), n = float(v);
      insert(p, { type: 'set', time: p.context.frame / p.context.rate, value: n });
      p.current = clamp(p, n);
      p.value = n;
      p.setAt = p.context.frame;
    }
    get automationRate() { return slot(this, 'param').automationRate; }
    set automationRate(v) {
      const p = slot(this, 'param'), s = str(v);
      if (s !== 'a-rate' && s !== 'k-rate') return;
      if (p.fixedRate) fail('InvalidStateError', 'The automation rate of this AudioParam cannot be changed.');
      p.automationRate = s;
    }
    get defaultValue() { return slot(this, 'param').defaultValue; }
    get minValue() { return slot(this, 'param').min; }
    get maxValue() { return slot(this, 'param').max; }
    setValueAtTime(value, startTime) {
      const p = slot(this, 'param');
      need(2, arguments, "'setValueAtTime' on 'AudioParam'");
      insert(p, { type: 'set', value: float(value), time: time(startTime) });
      return this;
    }
    linearRampToValueAtTime(value, endTime) {
      const p = slot(this, 'param');
      need(2, arguments, "'linearRampToValueAtTime' on 'AudioParam'");
      insert(p, { type: 'linear', value: float(value), time: time(endTime) });
      return this;
    }
    exponentialRampToValueAtTime(value, endTime) {
      const p = slot(this, 'param');
      need(2, arguments, "'exponentialRampToValueAtTime' on 'AudioParam'");
      const v = float(value), t = time(endTime);
      if (v === 0) throw new RangeError('The target value of an exponential ramp cannot be zero.');
      insert(p, { type: 'exponential', value: v, time: t });
      return this;
    }
    setTargetAtTime(target, startTime, timeConstant) {
      const p = slot(this, 'param');
      need(3, arguments, "'setTargetAtTime' on 'AudioParam'");
      const v = float(target), t = time(startTime), tau = float(timeConstant);
      if (tau < 0) throw new RangeError('The time constant cannot be negative.');
      insert(p, { type: 'target', value: v, time: t, tau });
      return this;
    }
    setValueCurveAtTime(values, startTime, duration) {
      const p = slot(this, 'param');
      need(3, arguments, "'setValueCurveAtTime' on 'AudioParam'");
      const curve = Array.from(values, float), t = time(startTime), d = double(duration);
      if (d <= 0) throw new RangeError('The duration must be positive.');
      if (curve.length < 2) fail('InvalidStateError', 'The curve needs at least two values.');
      insert(p, { type: 'curve', curve, time: t, duration: d });
      return this;
    }
    cancelScheduledValues(cancelTime) {
      const p = slot(this, 'param');
      need(1, arguments, "'cancelScheduledValues' on 'AudioParam'");
      const t = time(cancelTime);
      p.events = p.events.filter(e => e.time < t && !(e.type === 'curve' && e.time + e.duration > t));
      return this;
    }
    cancelAndHoldAtTime(cancelTime) {
      const p = slot(this, 'param');
      need(1, arguments, "'cancelAndHoldAtTime' on 'AudioParam'");
      const t = time(cancelTime);
      if (!p.events.length) return this;
      const held = valueAt(p, t), next = p.events.find(e => e.time > t);
      p.events = p.events.filter(e => e.time <= t && !(e.type === 'curve' && e.time + e.duration > t));
      insert(p, { type: next && isRamp(next) ? next.type : 'set', value: held, time: t });
      return this;
    }
  }
  tag(AudioParam, 'AudioParam');
  const makeParam = (node, defaultValue, min = -MAXF, max = MAXF, automationRate = 'a-rate', fixedRate = false) => {
    const o = new AudioParam(TOKEN);
    return mark(o, { context: node.context, defaultValue: Math.fround(defaultValue), value: Math.fround(defaultValue),
      current: Math.fround(defaultValue), min, max, automationRate, fixedRate, events: [], inputs: [], setAt: -1 }, 'param');
  };
  const initParam = (p, v) => { if (v !== undefined) { p.value = float(v); p.current = clamp(p, p.value); } };

  // ------------------------------------------------------------------ mixing
  // Adds one signal into another, up- or down-mixing by speaker layout.
  const add = (out, at, src, from, k, n) => {
    const a = out[at], b = src[from];
    for (let i = 0; i < n; i++) a[i] += b[i] * k;
  };
  const mixInto = (out, src, interpretation, n) => {
    const from = src.length, to = out.length, h = Math.sqrt(0.5);
    const speakers = interpretation === 'speakers' && [1, 2, 4, 6].includes(from) && [1, 2, 4, 6].includes(to) && from !== to;
    if (!speakers) { for (let c = 0; c < Math.min(from, to); c++) add(out, c, src, c, 1, n); return; }
    const put = (at, ...terms) => { for (let i = 0; i < terms.length; i += 2) add(out, at, src, terms[i], terms[i + 1], n); };
    if (from === 1) {
      if (to === 6) put(2, 0, 1);
      else { put(0, 0, 1); put(1, 0, 1); }
    } else if (to === 1) {
      if (from === 2) put(0, 0, .5, 1, .5);
      else if (from === 4) put(0, 0, .25, 1, .25, 2, .25, 3, .25);
      else put(0, 0, h, 1, h, 2, 1, 4, .5, 5, .5);
    } else if (from === 2) { put(0, 0, 1); put(1, 1, 1); }
    else if (to === 2) {
      if (from === 4) { put(0, 0, .5, 2, .5); put(1, 1, .5, 3, .5); }
      else { put(0, 0, 1, 2, h, 4, h); put(1, 1, 1, 2, h, 5, h); }
    } else if (from === 4) { put(0, 0, 1); put(1, 1, 1); put(4, 2, 1); put(5, 3, 1); }
    else { put(0, 0, 1, 2, h); put(1, 1, 1, 2, h); put(2, 4, 1); put(3, 5, 1); }
  };
  const silence = count => { const out = []; for (let i = 0; i < count; i++) out[i] = new F32(Q); return out; };
  // The summed input of a node, or null when everything feeding it is silent.
  const inputOf = (node, frame, n) => {
    const signals = [];
    for (const from of node.inputs) { const s = pull(from, frame, n); if (s) signals.push(s); }
    const mode = node.channelCountMode;
    if (!signals.length) return null;
    let count = node.channelCount;
    if (mode !== 'explicit') {
      let widest = 1;
      for (const s of signals) widest = Math.max(widest, s.length);
      count = mode === 'max' ? widest : Math.min(widest, count);
    }
    const out = silence(count);
    for (const s of signals) mixInto(out, s, node.channelInterpretation, n);
    return out;
  };
  // A node's output for the quantum at `frame`. A cycle (nothing here delays
  // the signal) is muted, as the standard requires.
  const pull = (node, frame, n) => {
    if (node.stamp === frame) return node.output;
    if (node.busy) return null;
    node.busy = true;
    const out = node.process(node, frame, n);
    node.busy = false;
    node.stamp = frame;
    node.output = out;
    return out;
  };
  const paramValues = (p, frame, n) => {
    const out = new F32(Q), rate = p.context.rate;
    if (p.events.length) {
      if (p.automationRate === 'k-rate') out.fill(valueAt(p, frame / rate));
      else for (let i = 0; i < n; i++) out[i] = valueAt(p, (frame + i) / rate);
    } else out.fill(p.value);
    const signals = [];
    for (const from of p.inputs) { const s = pull(from, frame, n); if (s) signals.push(s); }
    if (signals.length) {
      const mono = silence(1);
      for (const s of signals) mixInto(mono, s, 'speakers', n);
      for (let i = 0; i < n; i++) out[i] += mono[0][i];
      if (p.automationRate === 'k-rate') out.fill(out[0]);
    }
    for (let i = 0; i < n; i++) { const v = out[i]; if (v !== v) out[i] = p.defaultValue; else if (v < p.min || v > p.max) out[i] = clamp(p, v); }
    return out;
  };

  // --------------------------------------------------------------- AudioNode
  const MODES = ['max', 'clamped-max', 'explicit'], INTERPRETATIONS = ['speakers', 'discrete'];
  const setChannelCount = (s, v) => {
    const n = toULong(v);
    if (!(n >= 1 && n <= 32)) fail('NotSupportedError', `The channel count provided (${n}) is outside the range [1, 32].`);
    if (s.destination) {
      if (s.context.offline) { if (n !== s.channelCount) fail('InvalidStateError', 'The channel count of an offline destination cannot be changed.'); }
      else if (n > s.maxChannelCount) fail('IndexSizeError', 'The channel count exceeds maxChannelCount.');
    }
    s.channelCount = n;
  };
  const setMode = (s, v) => {
    const mode = str(v);
    if (!MODES.includes(mode)) return;
    if (s.destination && s.context.offline && mode !== s.channelCountMode) fail('InvalidStateError', 'The channel count mode of an offline destination cannot be changed.');
    s.channelCountMode = mode;
  };
  class AudioNode extends EventTarget {
    constructor(token) { if (token !== TOKEN) illegal(); super(); }
    get context() { return slot(this, 'node').context.owner; }
    get numberOfInputs() { return slot(this, 'node').numberOfInputs; }
    get numberOfOutputs() { return slot(this, 'node').numberOfOutputs; }
    get channelCount() { return slot(this, 'node').channelCount; }
    set channelCount(v) { setChannelCount(slot(this, 'node'), v); }
    get channelCountMode() { return slot(this, 'node').channelCountMode; }
    set channelCountMode(v) { setMode(slot(this, 'node'), v); }
    get channelInterpretation() { return slot(this, 'node').channelInterpretation; }
    set channelInterpretation(v) { const s = slot(this, 'node'), i = str(v); if (INTERPRETATIONS.includes(i)) s.channelInterpretation = i; }
    connect(destination, output = 0, input = 0) {
      const s = slot(this, 'node');
      need(1, arguments, "'connect' on 'AudioNode'");
      const d = slot(destination);
      if (!d.kinds.includes('node') && !d.kinds.includes('param')) throw new TypeError("Failed to execute 'connect' on 'AudioNode': parameter 1 is not of type 'AudioNode'.");
      const param = d.kinds.includes('param');
      if (d.context !== s.context) fail('InvalidAccessError', 'cannot connect to a destination belonging to a different audio context.');
      if (toULong(output) >= s.numberOfOutputs) fail('IndexSizeError', 'output index exceeds number of outputs.');
      if (!param && toULong(input) >= d.numberOfInputs) fail('IndexSizeError', 'input index exceeds number of inputs.');
      if (!d.inputs.includes(s)) { d.inputs.push(s); s.outputs.push(d); }
      return param ? undefined : destination;
    }
    disconnect(destinationOrOutput) {
      const s = slot(this, 'node');
      const unlink = d => { d.inputs.splice(d.inputs.indexOf(s), 1); s.outputs.splice(s.outputs.indexOf(d), 1); };
      const checkOutput = v => { if (toULong(v) >= s.numberOfOutputs) fail('IndexSizeError', 'The output index provided is out of range.'); };
      if (arguments.length === 0 || (typeof destinationOrOutput !== 'object' && typeof destinationOrOutput !== 'function')) {
        if (arguments.length) checkOutput(destinationOrOutput);
        for (const d of s.outputs.slice()) unlink(d);
        return;
      }
      const d = slot(destinationOrOutput);
      if (!d.kinds.includes('node') && !d.kinds.includes('param')) throw new TypeError("Failed to execute 'disconnect' on 'AudioNode': parameter 1 is not of type 'AudioNode'.");
      if (arguments.length > 1) checkOutput(arguments[1]);
      if (arguments.length > 2 && toULong(arguments[2]) >= d.numberOfInputs) fail('IndexSizeError', 'The input index provided is out of range.');
      if (!s.outputs.includes(d)) fail('InvalidAccessError', 'the given destination is not connected.');
      unlink(d);
    }
  }
  tag(AudioNode, 'AudioNode');
  const initNode = (node, context, options, fields, ...kinds) => {
    const s = mark(node, { context, inputs: [], outputs: [], numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2,
      channelCountMode: 'max', channelInterpretation: 'speakers', stamp: -1, output: null, busy: false, ...fields }, 'node', ...kinds);
    if (options.channelCount !== undefined) setChannelCount(s, options.channelCount);
    if (options.channelCountMode !== undefined) setMode(s, oneOf(options.channelCountMode, MODES, 'ChannelCountMode'));
    if (options.channelInterpretation !== undefined) s.channelInterpretation = oneOf(options.channelInterpretation, INTERPRETATIONS, 'ChannelInterpretation');
    return s;
  };
  const contextArg = (args, context, name) => {
    need(1, args, `'${name}'`);
    return slot(context, 'context');
  };
  class AudioDestinationNode extends AudioNode {
    constructor(token) { if (token !== TOKEN) illegal(); super(TOKEN); }
    get maxChannelCount() { return slot(this, 'destination').maxChannelCount; }
  }
  tag(AudioDestinationNode, 'AudioDestinationNode');

  class GainNode extends AudioNode {
    constructor(context, options) {
      const c = contextArg(arguments, context, 'GainNode'), o = dict(options);
      super(TOKEN);
      const s = initNode(this, c, o, { process: (node, frame, n) => {
        const input = inputOf(node, frame, n), gain = paramValues(node.gain, frame, n);
        if (!input) return null;
        for (const channel of input) for (let i = 0; i < n; i++) channel[i] *= gain[i];
        return input;
      } }, 'gain');
      s.gain = makeParam(s, 1);
      initParam(s.gain, o.gain);
    }
    get gain() { return slot(this, 'gain').gain.owner; }
  }
  Object.defineProperty(GainNode, 'length', { value: 1, configurable: true });
  tag(GainNode, 'GainNode');

  // ----------------------------------------------------------------- sources
  const endSource = s => {
    if (s.ended) return;
    s.ended = true;
    s.context.live.delete(s);
    emit(s.owner, 'ended');
  };
  // With no device to drain it, a realtime source ends by the context clock.
  const watch = s => {
    const c = s.context;
    if (c.offline) return;
    clearTimeout(s.timer);
    if (s.ended || s.startTime === null) return;
    let end = s.stopTime;
    if (s.kinds.includes('bufferSource') && s.data && !s.loop) {
      const rate = Math.abs(s.playbackRate.current * Math.pow(2, s.detune.current / 1200));
      const span = Math.min(s.duration, Math.max(0, s.data[0].length / s.bufferRate - s.offset));
      if (rate > 0) end = Math.min(end, s.startTime + span / rate);
    }
    if (end === Infinity) return;
    s.timer = setTimeout(() => {
      clockTo(c);
      if (c.state === 'closed') return;
      if (c.frame / c.rate >= end) endSource(s);
      else if (c.state === 'running') watch(s);
    }, Math.max(4, (end - c.frame / c.rate) * 1000 + 4));
  };
  class AudioScheduledSourceNode extends AudioNode {
    constructor(token) { if (token !== TOKEN) illegal(); super(TOKEN); }
    start(when = 0) {
      const s = slot(this, 'source');
      startSource(s, when, 0, undefined);
    }
    stop(when = 0) {
      const s = slot(this, 'source'), t = time(when);
      if (s.startTime === null) fail('InvalidStateError', "Failed to execute 'stop' on 'AudioScheduledSourceNode': cannot call stop without calling start first.");
      s.stopTime = t;
      clockTo(s.context);
      watch(s);
    }
  }
  const startSource = (s, when, offset, duration) => {
    if (s.startTime !== null) fail('InvalidStateError', "Failed to execute 'start' on 'AudioScheduledSourceNode': cannot call start more than once.");
    const t = time(when), o = time(offset), d = duration === undefined ? Infinity : time(duration);
    s.startTime = t;
    s.offset = o;
    s.duration = d;
    acquire(s);
    clockTo(s.context);
    if (s.context.state !== 'closed') s.context.live.add(s);
    watch(s);
  };
  onHandlers(AudioScheduledSourceNode.prototype, ['ended']);
  tag(AudioScheduledSourceNode, 'AudioScheduledSourceNode');
  const sourceFields = { numberOfInputs: 0, startTime: null, stopTime: Infinity, offset: 0, duration: Infinity, ended: false, timer: 0 };
  // The frames of this quantum during which a source is scheduled to play.
  const schedule = (s, frame, n) => {
    if (s.ended || s.startTime === null) return null;
    const rate = s.context.rate;
    const first = Math.max(0, Math.ceil(s.startTime * rate - 1e-7) - frame);
    const stop = s.stopTime === Infinity ? Infinity : Math.ceil(s.stopTime * rate - 1e-7) - frame;
    return { first, last: Math.min(n, stop), stopped: stop <= n };
  };

  const acquire = s => {
    if (s.startTime === null || !s.buffer) return;
    const b = slot(s.buffer, 'buffer');
    s.data = b.data.map(c => { const copy = new F32(b.length); for (let i = 0; i < c.length; i++) copy[i] = c[i]; return copy; });
    s.bufferRate = b.rate;
  };
  const playBuffer = (s, frame, n) => {
    const w = schedule(s, frame, n);
    if (!w) return null;
    const rateP = paramValues(s.playbackRate, frame, n)[0], detune = paramValues(s.detune, frame, n)[0];
    if (w.first >= w.last || !s.data) { if (w.stopped) endSource(s); return null; }
    const data = s.data, length = data[0].length, sr = s.bufferRate;
    const step = rateP * Math.pow(2, detune / 1200) * sr / s.context.rate;
    let from = 0, to = length;
    if (s.loop && s.loopStart >= 0 && s.loopEnd > 0 && s.loopStart < s.loopEnd) {
      from = Math.min(s.loopStart * sr, length);
      to = Math.min(s.loopEnd * sr, length);
    }
    const out = silence(data.length), limit = s.duration === Infinity ? Infinity : s.duration * sr;
    if (s.position === undefined) {
      // The first frame may fall after the requested start time.
      const late = Math.max(0, (frame + w.first) / s.context.rate - s.startTime) * sr * (step < 0 ? -1 : 1);
      let p = Math.min(s.offset * sr, length);
      if (s.loop && step >= 0 && p >= to) p = from;
      if (s.loop && step < 0 && p < from) p = to;
      s.position = p + (Math.abs(late) < 1e-6 ? 0 : late);
      s.played = 0;
    }
    let done = false;
    for (let i = w.first; i < w.last; i++) {
      let p = s.position;
      if (s.loop && to > from) {
        if (step >= 0 && p >= to) p = from + (p - from) % (to - from);
        else if (step < 0 && p < from) p = to - (from - p) % (to - from);
        s.position = p;
      }
      if (p >= length || p < 0 || s.played >= limit - 1e-7) {
        if (!(p === length && step < 0)) { done = true; break; }
      }
      let k = Math.floor(p + 1e-7), x = p - k;
      if (x < 1e-7) x = 0;
      if (k >= length) { k = length - 1; x = 0; }
      let next = k + 1;
      if (s.loop && next >= to) next = Math.floor(from);
      else if (next >= length) next = k;
      for (let c = 0; c < data.length; c++) out[c][i] = x ? data[c][k] + (data[c][next] - data[c][k]) * x : data[c][k];
      s.position = p + step;
      s.played += Math.abs(step);
    }
    const past = !s.loop && (step > 0 ? s.position >= length - 1e-7 : step < 0 && s.position < 0);
    if (done || past || s.played >= limit - 1e-7 || w.stopped) endSource(s);
    return out;
  };
  class AudioBufferSourceNode extends AudioScheduledSourceNode {
    constructor(context, options) {
      const c = contextArg(arguments, context, 'AudioBufferSourceNode'), o = dict(options);
      super(TOKEN);
      const s = initNode(this, c, o, { ...sourceFields, buffer: null, bufferSet: false, data: null, bufferRate: 0,
        loop: false, loopStart: 0, loopEnd: 0, position: undefined, played: 0, process: playBuffer }, 'source', 'bufferSource');
      s.playbackRate = makeParam(s, 1, -MAXF, MAXF, 'k-rate', true);
      s.detune = makeParam(s, 0, -MAXF, MAXF, 'k-rate', true);
      initParam(s.playbackRate, o.playbackRate);
      initParam(s.detune, o.detune);
      if (o.loop !== undefined) s.loop = !!o.loop;
      if (o.loopStart !== undefined) s.loopStart = double(o.loopStart);
      if (o.loopEnd !== undefined) s.loopEnd = double(o.loopEnd);
      if (o.buffer !== undefined) this.buffer = o.buffer;
    }
    get buffer() { return slot(this, 'bufferSource').buffer; }
    set buffer(v) {
      const s = slot(this, 'bufferSource'), b = v ?? null;
      if (b !== null) {
        slot(b, 'buffer');
        if (s.bufferSet) fail('InvalidStateError', "Failed to set the 'buffer' property on 'AudioBufferSourceNode': Cannot set buffer to non-null after it has been already been set to a non-null buffer");
        s.bufferSet = true;
      }
      s.buffer = b;
      if (b === null) s.data = null;
      else acquire(s);
      watch(s);
    }
    get playbackRate() { return slot(this, 'bufferSource').playbackRate.owner; }
    get detune() { return slot(this, 'bufferSource').detune.owner; }
    get loop() { return slot(this, 'bufferSource').loop; }
    set loop(v) { const s = slot(this, 'bufferSource'); s.loop = !!v; watch(s); }
    get loopStart() { return slot(this, 'bufferSource').loopStart; }
    set loopStart(v) { slot(this, 'bufferSource').loopStart = double(v); }
    get loopEnd() { return slot(this, 'bufferSource').loopEnd; }
    set loopEnd(v) { slot(this, 'bufferSource').loopEnd = double(v); }
    start(when = 0, offset = 0, duration) {
      startSource(slot(this, 'bufferSource'), when, offset, duration);
    }
  }
  Object.defineProperty(AudioBufferSourceNode, 'length', { value: 1, configurable: true });
  tag(AudioBufferSourceNode, 'AudioBufferSourceNode');

  class PeriodicWave {
    constructor(context, options) {
      contextArg(arguments, context, 'PeriodicWave');
      const o = dict(options);
      const read = v => (v === undefined ? undefined : Array.from(v, float));
      let real = read(o.real), imag = read(o.imag);
      if (real && imag && real.length !== imag.length) fail('IndexSizeError', 'The real and imaginary arrays differ in length.');
      const length = real ? real.length : imag ? imag.length : 2;
      if (length < 2) fail('IndexSizeError', 'A periodic wave needs at least two coefficients.');
      real = real || new Array(length).fill(0);
      imag = imag || new Array(length).fill(0);
      if (o.real === undefined && o.imag === undefined) imag[1] = 1;
      let scale = 1;
      if (!o.disableNormalization) {
        let peak = 0;
        for (let i = 0; i < 2048; i++) peak = Math.max(peak, Math.abs(harmonics(real, imag, i / 2048)));
        if (peak > 0) scale = 1 / peak;
      }
      mark(this, { real, imag, scale }, 'wave');
    }
  }
  const harmonics = (real, imag, phase) => {
    let v = 0;
    for (let k = 1; k < real.length; k++) { const a = 2 * Math.PI * k * phase; v += real[k] * Math.cos(a) + imag[k] * Math.sin(a); }
    return v;
  };
  Object.defineProperty(PeriodicWave, 'length', { value: 1, configurable: true });
  tag(PeriodicWave, 'PeriodicWave');

  const WAVES = {
    sine: p => Math.sin(2 * Math.PI * p),
    square: p => (p < 0.5 ? 1 : -1),
    sawtooth: p => (p < 0.5 ? 2 * p : 2 * p - 2),
    triangle: p => (p < 0.25 ? 4 * p : p < 0.75 ? 2 - 4 * p : 4 * p - 4),
  };
  const playOscillator = (s, frame, n) => {
    const w = schedule(s, frame, n);
    if (!w) return null;
    const frequency = paramValues(s.frequency, frame, n), detune = paramValues(s.detune, frame, n);
    if (w.first >= w.last) { if (w.stopped) endSource(s); return null; }
    const out = silence(1), rate = s.context.rate, wave = s.wave;
    const shape = s.type === 'custom' ? p => harmonics(wave.real, wave.imag, p) * wave.scale : WAVES[s.type];
    for (let i = w.first; i < w.last; i++) {
      out[0][i] = shape(s.phase);
      let p = s.phase + frequency[i] * (detune[i] ? Math.pow(2, detune[i] / 1200) : 1) / rate;
      p -= Math.floor(p);
      s.phase = p > 1 - 1e-9 ? 0 : p;
    }
    if (w.stopped) endSource(s);
    return out;
  };
  const TYPES = ['sine', 'square', 'sawtooth', 'triangle', 'custom'];
  class OscillatorNode extends AudioScheduledSourceNode {
    constructor(context, options) {
      const c = contextArg(arguments, context, 'OscillatorNode'), o = dict(options);
      super(TOKEN);
      const s = initNode(this, c, o, { ...sourceFields, type: 'sine', wave: null, phase: 0, process: playOscillator }, 'source', 'oscillator');
      s.frequency = makeParam(s, 440, -c.rate / 2, c.rate / 2);
      s.detune = makeParam(s, 0, -153600, 153600);
      initParam(s.frequency, o.frequency);
      initParam(s.detune, o.detune);
      if (o.periodicWave !== undefined) this.setPeriodicWave(o.periodicWave);
      else if (o.type !== undefined) {
        if (oneOf(o.type, TYPES, 'OscillatorType') === 'custom') fail('InvalidStateError', 'A custom oscillator needs a PeriodicWave.');
        this.type = o.type;
      }
    }
    get type() { return slot(this, 'oscillator').type; }
    set type(v) {
      const s = slot(this, 'oscillator'), type = str(v);
      if (!TYPES.includes(type)) return;
      if (type === 'custom') fail('InvalidStateError', "'type' cannot be set directly to 'custom'. Use setPeriodicWave() to create a custom Oscillator type.");
      s.type = type;
    }
    get frequency() { return slot(this, 'oscillator').frequency.owner; }
    get detune() { return slot(this, 'oscillator').detune.owner; }
    setPeriodicWave(periodicWave) {
      const s = slot(this, 'oscillator');
      need(1, arguments, "'setPeriodicWave' on 'OscillatorNode'");
      s.wave = slot(periodicWave, 'wave');
      s.type = 'custom';
    }
  }
  Object.defineProperty(OscillatorNode, 'length', { value: 1, configurable: true });
  tag(OscillatorNode, 'OscillatorNode');

  // ---------------------------------------------------------------- decoding
  const decodeWav = (buffer, rate) => {
    const view = new DV(buffer), size = $.bufferLength(buffer);
    const id = at => String.fromCharCode(view.getUint8(at), view.getUint8(at + 1), view.getUint8(at + 2), view.getUint8(at + 3));
    if (size < 12 || id(0) !== 'RIFF' || id(8) !== 'WAVE') return null;
    let format = null, data = null;
    for (let at = 12; at + 8 <= size;) {
      const name = id(at), length = view.getUint32(at + 4, true), body = at + 8;
      if (name === 'fmt ' && length >= 16 && body + 16 <= size) {
        let tagNo = view.getUint16(body, true);
        if (tagNo === 0xfffe && length >= 40 && body + 26 <= size) tagNo = view.getUint16(body + 24, true);
        format = { tag: tagNo, channels: view.getUint16(body + 2, true), rate: view.getUint32(body + 4, true),
          align: view.getUint16(body + 12, true), bits: view.getUint16(body + 14, true) };
      } else if (name === 'data') data = { at: body, length: Math.min(length, size - body) };
      at = body + length + (length & 1);
    }
    if (!format || !data) return null;
    const { tag: kind, channels, bits, align } = format, width = bits / 8;
    if (!((kind === 1 && [8, 16, 24, 32].includes(bits)) || (kind === 3 && (bits === 32 || bits === 64)))) return null;
    if (!(channels >= 1 && channels <= 32) || align < channels * width || !format.rate) return null;
    const frames = Math.floor(data.length / align);
    if (!frames) return null;
    const read = kind === 3 ? (bits === 32 ? p => view.getFloat32(p, true) : p => view.getFloat64(p, true))
      : bits === 8 ? p => (view.getUint8(p) - 128) / 128
      : bits === 16 ? p => view.getInt16(p, true) / 32768
      : bits === 24 ? p => (view.getUint16(p, true) | (view.getInt8(p + 2) << 16)) / 8388608
      : p => view.getInt32(p, true) / 2147483648;
    const length = Math.max(1, Math.round(frames * rate / format.rate));
    const out = makeBuffer(channels, length, rate), ratio = format.rate / rate;
    for (let c = 0; c < channels; c++) {
      const to = out.getChannelData(c), sample = i => read(data.at + i * align + c * width);
      for (let i = 0; i < length; i++) {
        const p = i * ratio, k = Math.min(frames - 1, Math.floor(p)), x = p - k;
        const a = sample(k);
        to[i] = x && k + 1 < frames ? a + (sample(k + 1) - a) * x : a;
      }
    }
    return out;
  };

  // ---------------------------------------------------------------- contexts
  const clockTo = c => {
    if (c.offline || c.state !== 'running') return;
    const now = dateNow();
    c.elapsed += Math.max(0, now - c.since);
    c.since = now;
    c.frame = Math.floor(c.elapsed * c.rate / 1000 / Q) * Q;
  };
  const changeState = (c, state) => {
    if (c.state === state) return;
    c.state = state;
    emit(c.owner, 'statechange');
  };
  // A method that returns a promise reports a bad receiver through it.
  const promised = f => { try { return f(); } catch (e) { return Promise.reject(e); } };
  const rejected = (name, message) => Promise.reject(new DOMException(message, name));
  class BaseAudioContext extends EventTarget {
    constructor(token) { if (token !== TOKEN) illegal(); super(); }
    get destination() { return slot(this, 'context').destination.owner; }
    get sampleRate() { return slot(this, 'context').rate; }
    get currentTime() { const c = slot(this, 'context'); clockTo(c); return c.frame / c.rate; }
    get state() { return slot(this, 'context').state; }
    createBuffer(numberOfChannels, length, sampleRate) {
      slot(this, 'context');
      need(3, arguments, "'createBuffer' on 'BaseAudioContext'");
      return makeBuffer(numberOfChannels, length, sampleRate);
    }
    createBufferSource() { slot(this, 'context'); return new AudioBufferSourceNode(this); }
    createGain() { slot(this, 'context'); return new GainNode(this); }
    createOscillator() { slot(this, 'context'); return new OscillatorNode(this); }
    createPeriodicWave(real, imag, constraints) {
      slot(this, 'context');
      need(2, arguments, "'createPeriodicWave' on 'BaseAudioContext'");
      return new PeriodicWave(this, { real, imag, disableNormalization: !!constraints?.disableNormalization });
    }
    decodeAudioData(audioData, successCallback, errorCallback) {
      return promised(() => {
        const c = slot(this, 'context');
        need(1, arguments, "'decodeAudioData' on 'BaseAudioContext'");
        if (!isBuffer(audioData, false)) throw new TypeError("Failed to execute 'decodeAudioData' on 'BaseAudioContext': parameter 1 is not of type 'ArrayBuffer'.");
        for (const f of [successCallback, errorCallback])
          if (f !== undefined && f !== null && typeof f !== 'function') throw new TypeError("Failed to execute 'decodeAudioData' on 'BaseAudioContext': The callback provided is not a function.");
        const report = (f, value) => { if (f) { try { Reflect.apply(f, undefined, [value]); } catch (e) { task(() => { throw e; }); } } };
        if ($.bufferInfo(audioData, 0)) {
          const e = new DOMException('Cannot decode detached ArrayBuffer', 'DataCloneError');
          task(() => report(errorCallback, e));
          return Promise.reject(e);
        }
        const bytes = $.transfer(audioData);
        return new Promise((resolve, reject) => task(() => {
          let out = null;
          try { out = decodeWav(bytes, c.rate); } catch { out = null; }
          if (out) { resolve(out); report(successCallback, out); return; }
          const e = new DOMException('Unable to decode audio data', 'EncodingError');
          reject(e);
          report(errorCallback, e);
        }));
      });
    }
  }
  onHandlers(BaseAudioContext.prototype, ['statechange']);
  tag(BaseAudioContext, 'BaseAudioContext');
  const initContext = (context, rate, offline, channels) => {
    const c = mark(context, { rate, offline, state: 'suspended', frame: 0, live: new Set(), elapsed: 0, since: 0 }, 'context');
    const d = new AudioDestinationNode(TOKEN);
    c.destination = initNode(d, c, {}, { numberOfOutputs: 0, channelCount: channels, channelCountMode: 'explicit',
      maxChannelCount: offline ? channels : 2, process: inputOf }, 'destination');
    c.destination.destination = true;
    return c;
  };

  class AudioContext extends BaseAudioContext {
    constructor(options = undefined) {
      const o = dict(options);
      let rate = 48000;
      if (o.sampleRate !== undefined) { rate = float(o.sampleRate); checkShape(1, 1, rate); }
      if (o.latencyHint !== undefined && typeof o.latencyHint !== 'number') oneOf(o.latencyHint, ['balanced', 'interactive', 'playback'], 'AudioContextLatencyCategory');
      super(TOKEN);
      const c = initContext(this, rate, false, 2);
      c.kinds.push('realtime');
      // It starts on its own shortly, unless the page has suspended it.
      c.pending = true;
      task(() => { if (c.pending && c.state === 'suspended') { c.since = dateNow(); changeState(c, 'running'); for (const s of c.live) watch(s); } });
    }
    get baseLatency() { const c = slot(this, 'realtime'); return Q / c.rate; }
    get outputLatency() { slot(this, 'realtime'); return 0; }
    getOutputTimestamp() {
      const c = slot(this, 'realtime');
      clockTo(c);
      return { contextTime: c.frame / c.rate, performanceTime: c.frame ? K.performance.now() : 0 };
    }
    resume() {
      return promised(() => {
        const c = slot(this, 'realtime');
        if (c.state === 'closed') return rejected('InvalidStateError', 'Cannot resume a closed AudioContext.');
        c.pending = false;
        if (c.state !== 'running') { c.since = dateNow(); changeState(c, 'running'); for (const s of c.live) watch(s); }
        return new Promise(resolve => task(() => resolve()));
      });
    }
    suspend() {
      return promised(() => {
        const c = slot(this, 'realtime');
        if (c.state === 'closed') return rejected('InvalidStateError', 'Cannot suspend a closed AudioContext.');
        c.pending = false;
        clockTo(c);
        changeState(c, 'suspended');
        return new Promise(resolve => task(() => resolve()));
      });
    }
    close() {
      return promised(() => {
        const c = slot(this, 'realtime');
        if (c.state === 'closed') return rejected('InvalidStateError', 'Cannot close a closed AudioContext.');
        clockTo(c);
        for (const s of c.live) clearTimeout(s.timer);
        c.live.clear();
        changeState(c, 'closed');
        return new Promise(resolve => task(() => resolve()));
      });
    }
  }
  Object.defineProperty(AudioContext, 'length', { value: 0, configurable: true });
  tag(AudioContext, 'AudioContext');

  class OfflineAudioCompletionEvent extends Event {
    constructor(type, eventInitDict) {
      need(2, arguments, "'OfflineAudioCompletionEvent'");
      const o = dict(eventInitDict), buffer = o.renderedBuffer;
      slot(buffer, 'buffer');
      super(type, o);
      mark(this, { buffer }, 'completion');
    }
    get renderedBuffer() { return slot(this, 'completion').buffer; }
  }
  tag(OfflineAudioCompletionEvent, 'OfflineAudioCompletionEvent');

  const render = c => {
    if (c.state !== 'running') return;
    const d = c.destination, out = c.rendered;
    while (c.frame < c.length) {
      const stop = c.suspends.get(c.frame);
      if (stop) {
        c.suspends.delete(c.frame);
        changeState(c, 'suspended');
        stop();
        return;
      }
      const frame = c.frame, n = Math.min(Q, c.length - frame);
      const signal = pull(d, frame, n);
      // Sources play, and end, whether or not they reach the destination.
      for (const s of [...c.live]) pull(s, frame, n);
      if (signal) for (let ch = 0; ch < out.length; ch++) { const to = out[ch], from = signal[ch]; for (let i = 0; i < n; i++) to[frame + i] = from[i]; }
      c.frame += Q;
    }
    c.live.clear();
    c.state = 'closed';
    // Queued behind any ended events of the last quantum.
    task(() => {
      fire(c.owner, new Event('statechange'));
      c.resolve(c.buffer);
      task(() => fire(c.owner, new OfflineAudioCompletionEvent('complete', { renderedBuffer: c.buffer })));
    });
  };
  class OfflineAudioContext extends BaseAudioContext {
    constructor(contextOptions) {
      need(1, arguments, "'OfflineAudioContext'");
      let channels, length, rate;
      if (arguments.length === 1) {
        const o = dict(contextOptions);
        if (o.length === undefined || o.sampleRate === undefined) throw new TypeError("Failed to construct 'OfflineAudioContext': length and sampleRate are required.");
        channels = o.numberOfChannels === undefined ? 1 : toULong(o.numberOfChannels);
        length = toULong(o.length);
        rate = float(o.sampleRate);
      } else {
        need(3, arguments, "'OfflineAudioContext'");
        channels = toULong(arguments[0]);
        length = toULong(arguments[1]);
        rate = float(arguments[2]);
      }
      checkShape(channels, length, rate);
      super(TOKEN);
      const c = initContext(this, rate, true, channels);
      c.length = length;
      c.started = false;
      c.suspends = new Map();
    }
    get length() { return slot(this, 'context').length; }
    startRendering() {
      return promised(() => {
        const c = slot(this, 'context');
        if (!c.offline) throw new TypeError('Illegal invocation');
        if (c.started) return rejected('InvalidStateError', "Failed to execute 'startRendering' on 'OfflineAudioContext': cannot call startRendering more than once.");
        c.started = true;
        c.buffer = makeBuffer(c.destination.channelCount, c.length, c.rate);
        c.rendered = slot(c.buffer, 'buffer').data;
        return new Promise(resolve => {
          c.resolve = resolve;
          task(() => { changeState(c, 'running'); render(c); });
        });
      });
    }
    suspend(suspendTime) {
      return promised(() => {
        const c = slot(this, 'context');
        if (!c.offline) throw new TypeError('Illegal invocation');
        need(1, arguments, "'suspend' on 'OfflineAudioContext'");
        const t = double(suspendTime), frame = Math.ceil(t * c.rate / Q - 1e-7) * Q;
        if (t < 0 || frame >= c.length || frame < c.frame || (c.state === 'running' && frame === c.frame) || c.state === 'closed' || c.suspends.has(frame))
          return rejected('InvalidStateError', "Failed to execute 'suspend' on 'OfflineAudioContext': cannot schedule a suspend at that time.");
        return new Promise(resolve => c.suspends.set(frame, resolve));
      });
    }
    resume() {
      return promised(() => {
        const c = slot(this, 'context');
        if (!c.offline) throw new TypeError('Illegal invocation');
        if (!c.started || c.state === 'closed') return rejected('InvalidStateError', 'Cannot resume an offline context that is not rendering.');
        if (c.state === 'suspended') {
          changeState(c, 'running');
          task(() => render(c));
        }
        return new Promise(resolve => task(() => resolve()));
      });
    }
  }
  Object.defineProperty(OfflineAudioContext, 'length', { value: 1, configurable: true });
  onHandlers(OfflineAudioContext.prototype, ['complete']);
  tag(OfflineAudioContext, 'OfflineAudioContext');
  K.audioInterfaces = ['AudioBuffer', 'AudioParam', 'AudioNode', 'AudioDestinationNode', 'GainNode', 'AudioScheduledSourceNode',
    'AudioBufferSourceNode', 'PeriodicWave', 'OscillatorNode', 'BaseAudioContext', 'AudioContext', 'OfflineAudioCompletionEvent', 'OfflineAudioContext'];
})();
