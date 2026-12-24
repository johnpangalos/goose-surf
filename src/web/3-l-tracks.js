// Text tracks of media elements, and their cues.
const TRACK = $.symbol('text track');
const indexed = (cls, list) => {
  const o = cls === TextTrackList ? Reflect.construct(EventTarget, [], cls) : Object.create(cls.prototype);
  hide(o, TRACK, list);
  // The indexed proxy reads hidden slots from its target. Install the
  // listener map there before EventTarget methods run on the public proxy.
  if (cls === TextTrackList) hide(o, LIST, new Map());
  return new Proxy(o, {
    get: (t, k) => (typeof k === 'string' && /^\d+$/.test(k) ? t[TRACK][k] : Reflect.get(t, k, o)),
    has: (t, k) => (typeof k === 'string' && /^\d+$/.test(k) ? k in t[TRACK] : k in t),
    set: (t, k, v) => (typeof k === 'string' && /^\d+$/.test(k) ? false : Reflect.set(t, k, v, t)),
  });
};
class TextTrackList extends EventTarget {
  constructor() { illegal(); }
  get length() { return this[TRACK].length; }
  getTrackById(id) { id = str(id); return this[TRACK].find(x => x.id === id) || null; }
}
TextTrackList.prototype[Symbol.iterator] = Array.prototype.values;
tag(TextTrackList, 'TextTrackList');
onHandlers(TextTrackList.prototype, ['addtrack', 'change', 'removetrack']);
class TextTrackCueList {
  constructor() { illegal(); }
  get length() { return this[TRACK].length; }
  getCueById(id) { id = str(id); return (id && this[TRACK].find(x => x.id === id)) || null; }
}
TextTrackCueList.prototype[Symbol.iterator] = Array.prototype.values;
tag(TextTrackCueList, 'TextTrackCueList');
class TextTrackCue extends EventTarget {
  constructor() { if (new.target === TextTrackCue) illegal(); super(); }
  get track() { return this[TRACK].track; }
  get id() { return this[TRACK].id; } set id(v) { this[TRACK].id = str(v); }
  get startTime() { return this[TRACK].start; } set startTime(v) { this[TRACK].start = asDouble(v, 'TextTrackCue'); if (this.track) cuesSorted(this.track); }
  get endTime() { return this[TRACK].end; } set endTime(v) { v = Number(v); if (Number.isNaN(v) || v === -Infinity) throw new TypeError("Failed to set the 'endTime' property on 'TextTrackCue': The provided double value is non-finite."); this[TRACK].end = v; if (this.track) cuesSorted(this.track); }
  get pauseOnExit() { return this[TRACK].pause; } set pauseOnExit(v) { this[TRACK].pause = !!v; }
}
onHandlers(TextTrackCue.prototype, ['enter', 'exit']);
tag(TextTrackCue, 'TextTrackCue');
// WebVTT cue text parsing and DOM construction rules.
const cueRefs = s => (s.includes('&') ? htmlDocument(`<body><textarea>x${s.replace(/</g, '&lt;')}</textarea>`, 'about:blank').body.firstChild.textContent.slice(1) : s);
const CUE_TAGS = { c: 'span', i: 'i', b: 'b', u: 'u', ruby: 'ruby', rt: 'rt', v: 'span', lang: 'span' };
const vttStamp = t => {
  const two = (n, w = 2) => String(n).padStart(w, '0');
  const ms = Math.round(t * 1000);
  return `${two(Math.floor(ms / 3600000))}:${two(Math.floor(ms / 60000) % 60)}:${two(Math.floor(ms / 1000) % 60)}.${two(ms % 1000, 3)}`;
};
const cueFragment = text => {
  const fragment = document.createDocumentFragment(), open = [];
  const current = () => (open.length ? open[open.length - 1].node : fragment);
  for (const [token] of text.matchAll(/<[^>]*>?|[^<]+/g)) {
    if (token[0] !== '<') { current().appendChild(document.createTextNode(cueRefs(token))); continue; }
    const tag = token.slice(1, token.endsWith('>') ? -1 : undefined);
    if (tag[0] === '/') {
      const name = tag.slice(1), top = open[open.length - 1]?.name;
      if (name === top) open.pop();
      else if (name === 'ruby' && top === 'rt') open.length -= 2;
    } else if (/^[0-9]/.test(tag)) {
      const time = /[\t\n\f\r ]/.test(tag) ? NaN : parseVttTime(tag);
      if (Number.isFinite(time)) current().appendChild(document.createProcessingInstruction('timestamp', vttStamp(time)));
    } else {
      const [, name, classes, rest] = /^([^\t\n\f .]*)((?:\.[^\t\n\f .]*)*)([\s\S]*)$/.exec(tag);
      if (!Object.hasOwn(CUE_TAGS, name) || (name === 'rt' && open[open.length - 1]?.name !== 'ruby')) continue;
      const node = document.createElement(CUE_TAGS[name]);
      const names = classes.split('.').filter(Boolean).join(' ');
      if (names) node.setAttribute('class', names);
      if (name === 'v' || name === 'lang') node.setAttribute(name === 'v' ? 'title' : 'lang', cueRefs(rest).replace(/[\t\n\f\r ]+/g, ' ').replace(/^ | $/g, ''));
      current().appendChild(node);
      open.push({ name, node });
    }
  }
  return fragment;
};
const REGION = $.symbol('vtt region');
const regionOf = t => { if (!t || !t[REGION]) throw new TypeError('Illegal invocation'); return t[REGION]; };
const pct0100 = (v, m) => { v = asDouble(v, m); if (v < 0 || v > 100) fail('IndexSizeError', `The value provided (${v}) is outside the range [0, 100].`); return v; };
class VTTRegion {
  constructor() {
    hide(this, REGION, { id: '', width: 100, lines: 3, regionAnchorX: 0, regionAnchorY: 100, viewportAnchorX: 0, viewportAnchorY: 100, scroll: '' });
  }
  get id() { return regionOf(this).id; } set id(v) { regionOf(this).id = str(v); }
  get width() { return regionOf(this).width; } set width(v) { regionOf(this).width = pct0100(v, 'VTTRegion'); }
  get lines() { return regionOf(this).lines; } set lines(v) { regionOf(this).lines = toULong(v); }
  get regionAnchorX() { return regionOf(this).regionAnchorX; } set regionAnchorX(v) { regionOf(this).regionAnchorX = pct0100(v, 'VTTRegion'); }
  get regionAnchorY() { return regionOf(this).regionAnchorY; } set regionAnchorY(v) { regionOf(this).regionAnchorY = pct0100(v, 'VTTRegion'); }
  get viewportAnchorX() { return regionOf(this).viewportAnchorX; } set viewportAnchorX(v) { regionOf(this).viewportAnchorX = pct0100(v, 'VTTRegion'); }
  get viewportAnchorY() { return regionOf(this).viewportAnchorY; } set viewportAnchorY(v) { regionOf(this).viewportAnchorY = pct0100(v, 'VTTRegion'); }
  get scroll() { return regionOf(this).scroll; } set scroll(v) { const r = regionOf(this); v = str(v); if (v === '' || v === 'up') r.scroll = v; }
}
tag(VTTRegion, 'VTTRegion');
const CUE_WORDS = { vertical: ['', 'rl', 'lr'], lineAlign: ['start', 'center', 'end'], positionAlign: ['line-left', 'center', 'line-right', 'auto'], align: ['start', 'center', 'end', 'left', 'right'] };
const cueOf = t => { if (!t || !t[TRACK] || !('align' in t[TRACK])) throw new TypeError('Illegal invocation'); return t[TRACK]; };
class VTTCue extends TextTrackCue {
  constructor(startTime, endTime, text) {
    need(3, arguments, "'VTTCue'");
    super();
    const start = asDouble(startTime, "Failed to construct 'VTTCue'"), end = Number(endTime);
    if (Number.isNaN(end) || end === -Infinity) throw new TypeError("Failed to construct 'VTTCue': The provided double value is non-finite.");
    hide(this, TRACK, { track: null, id: '', start, end, pause: false, text: str(text), region: null, vertical: '', snapToLines: true, line: 'auto', lineAlign: 'start', position: 'auto', positionAlign: 'auto', size: 100, align: 'center' });
  }
  get text() { return cueOf(this).text; } set text(v) { cueOf(this).text = str(v); }
  get region() { return cueOf(this).region; } set region(v) { const c = cueOf(this); if (v !== null && !(v instanceof VTTRegion)) throw new TypeError("Failed to set the 'region' property on 'VTTCue': parameter is not of type 'VTTRegion'."); c.region = v; }
  get snapToLines() { return cueOf(this).snapToLines; } set snapToLines(v) { cueOf(this).snapToLines = !!v; }
  get line() { return cueOf(this).line; } set line(v) { cueOf(this).line = v === 'auto' ? v : asDouble(v, 'VTTCue'); }
  get position() { return cueOf(this).position; } set position(v) { const c = cueOf(this); if (v !== 'auto') { v = asDouble(v, 'VTTCue'); if (v < 0 || v > 100) fail('IndexSizeError', 'The value provided is outside the range [0, 100].'); } c.position = v; }
  get size() { return cueOf(this).size; } set size(v) { const c = cueOf(this); v = asDouble(v, 'VTTCue'); if (v < 0 || v > 100) fail('IndexSizeError', 'The value provided is outside the range [0, 100].'); c.size = v; }
  getCueAsHTML() { return cueFragment(cueOf(this).text); }
}
for (const k of Object.keys(CUE_WORDS)) Object.defineProperty(VTTCue.prototype, k, { get() { return cueOf(this)[k]; }, set(v) { const c = cueOf(this); v = str(v); if (CUE_WORDS[k].includes(v)) c[k] = v; }, enumerable: true, configurable: true });
tag(VTTCue, 'VTTCue');
// Keep the list object live, including synchronous cue edits between frames.
const updateActiveCues = (track, tick = false) => {
  const t = track[TRACK], s = t.media?.[MOVIE];
  const active = t.active[TRACK];
  if (!s?.started && !active.length) return;
  const time = mediaTime(s);
  const next = s?.started && t.mode !== 'disabled' ? t.all.filter(c => c.startTime <= time && time < c.endTime) : [];
  if (active.length === next.length && active.every((c,i) => next[i] === c)) return;
  const exited = active.filter(c => !next.includes(c)), entered = next.filter(c => !active.includes(c));
  active.length = 0;
  for (const cue of next) active.push(cue);
  if (tick && exited.some(c => c.pauseOnExit)) K.pauseMedia(t.media);
  queueTask(() => {
    for (const cue of exited) fireSimple(cue,'exit');
    for (const cue of entered) fireSimple(cue,'enter');
    fireSimple(track,'cuechange');
    if (t.of) fireSimple(t.of,'cuechange');
  });
};
const cuesSorted = t => {
  t[TRACK].all.sort((a,b) => a.startTime - b.startTime || b.endTime - a.endTime);
  updateActiveCues(t);
};
const parseVttTime = s => {
  const m = /^(?:(\d+):)?([0-5]\d):([0-5]\d)\.(\d{3})$/.exec(s.trim());
  if (!m) return NaN;
  return (m[1] ? Number(m[1]) * 3600 : 0) + Number(m[2]) * 60 + Number(m[3]) + Number(m[4]) / 1000;
};
// A value a setting does not allow leaves the cue's default. Regions are not supported.
const vttPercent = s => { const n = /^\d+(?:\.\d+)?%$/.test(s) ? parseFloat(s) : NaN; return n <= 100 ? n : NaN; };
const applyCueSettings = (cue, settings) => {
  const c = cue[TRACK];
  for (const setting of settings.split(/[\t\n\f\r ]+/)) {
    const colon = setting.indexOf(':');
    if (colon < 1 || colon === setting.length - 1) continue;
    const name = setting.slice(0, colon), value = setting.slice(colon + 1);
    const comma = value.indexOf(','), first = comma < 0 ? value : value.slice(0, comma), second = comma < 0 ? null : value.slice(comma + 1);
    if (name === 'vertical') {
      if (value === 'rl' || value === 'lr') c.vertical = value;
    } else if (name === 'line') {
      const percent = first.endsWith('%');
      const n = percent ? vttPercent(first) : /^-?\d+(?:\.\d+)?$/.test(first) ? Number(first) : NaN;
      if (!Number.isFinite(n) || (second !== null && !CUE_WORDS.lineAlign.includes(second))) continue;
      c.line = n; c.snapToLines = !percent;
      if (second !== null) c.lineAlign = second;
    } else if (name === 'position') {
      const n = vttPercent(first);
      if (Number.isNaN(n) || (second !== null && !['line-left', 'center', 'line-right'].includes(second))) continue;
      c.position = n;
      if (second !== null) c.positionAlign = second;
    } else if (name === 'size') {
      const n = vttPercent(value);
      if (!Number.isNaN(n)) c.size = n;
    } else if (name === 'align') {
      if (CUE_WORDS.align.includes(value)) c.align = value;
    }
  }
};
const parseWebVTT = (text, track) => {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  if (!/^WEBVTT(?:[ \t]|$)/.test(lines[0] || '')) return false;
  let i = 1;
  while (i < lines.length && lines[i].trim() !== '') i++;
  while (i < lines.length) {
    while (i < lines.length && lines[i].trim() === '') i++;
    if (i >= lines.length) break;
    if (/^(NOTE|STYLE|REGION)(?:[ \t]|$)/.test(lines[i])) {
      while (i < lines.length && lines[i].trim() !== '') i++;
      continue;
    }
    let id = '';
    if (!lines[i].includes('-->')) {
      id = lines[i++];
      if (i >= lines.length || !lines[i].includes('-->')) {
        while (i < lines.length && lines[i].trim() !== '') i++;
        continue;
      }
    }
    const timing = lines[i++].split('-->');
    const start = parseVttTime(timing[0]);
    const [, until = '', settings = ''] = /^[ \t\f]*([0-9:.]*)([\s\S]*)$/.exec(timing[1] || '');
    const end = parseVttTime(until);
    const body = [];
    while (i < lines.length && lines[i].trim() !== '' && !lines[i].includes('-->')) body.push(lines[i++]);
    if (Number.isFinite(start) && Number.isFinite(end)) {
      const cue = new VTTCue(start, end, body.join('\n'));
      cue.id = id;
      applyCueSettings(cue, settings);
      track.addCue(cue);
    }
  }
  return true;
};
// The track processing model. A load starts in a later task, and only for a
// track of a media element whose mode is not disabled.
const TRACK_STATE = $.symbol('track state');
const trackState = el => el[TRACK_STATE] || hide(el, TRACK_STATE, { readyState: 0, loadedSrc: undefined, generation: 0, queued: false });
const scheduleTrack = el => {
  const st = trackState(el);
  if (st.queued) return;
  st.queued = true;
  queueTask(() => { st.queued = false; loadTrackElement(el); });
};
const dropCues = track => {
  const cues = track[TRACK].all;
  for (const cue of cues) cue[TRACK].track = null;
  cues.length = 0;
  updateActiveCues(track);
};
// A new URL discards what the old one gave, even while the track is disabled.
const trackSrcChanged = el => {
  const st = trackState(el);
  if (st.loadedSrc !== undefined) dropCues(el.track);
  st.generation++;
  st.loadedSrc = undefined;
  st.readyState = 0;
  scheduleTrack(el);
};
const loadTrackElement = el => {
  const media = $.parent(el);
  if (!media || docOf(el) !== document || !(media instanceof G.HTMLMediaElement) || el.track.mode === 'disabled') return;
  const src = $.attr(el, 'src'), st = trackState(el);
  if (st.loadedSrc === src) return;
  const generation = ++st.generation;
  st.loadedSrc = src;
  st.readyState = 1;
  const done = ok => {
    if (st.generation !== generation) return;
    st.readyState = ok ? 2 : 3;
    fireSimple(el, ok ? 'load' : 'error');
  };
  const url = src && resolved(src);
  if (!url) { queueTask(() => done(false)); return; }
  const cors = $.attr(media, 'crossorigin');
  const options = { mode: cors === null ? 'same-origin' : 'cors', credentials: lc(cors || '') === 'use-credentials' ? 'include' : 'same-origin' };
  G.fetch(url, options).then(r => r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))).then(text => {
    if (st.generation === generation) done(parseWebVTT(text, el.track));
  }).catch(() => done(false));
};
class TextTrack extends EventTarget {
  constructor() { illegal(); }
  get cues() { const t = this[TRACK]; return t.mode === 'disabled' ? null : t.cues; }
  get activeCues() { const t = this[TRACK]; return t.mode === 'disabled' ? null : t.active; }
  get mode() { return this[TRACK].mode; }
  set mode(v) {
    v = str(v);
    const t = this[TRACK];
    if (!['disabled', 'hidden', 'showing'].includes(v) || v === t.mode) return;
    t.mode = v;
    updateActiveCues(this);
    if (t.of && v !== 'disabled') scheduleTrack(t.of);
    const l = t.media && t.media[TRACK];
    if (l) setTimeout(() => fireSimple(l, 'change'), 0);
  }
  addCue(cue) { need(1, arguments, "'addCue' on 'TextTrack'"); if (!(cue instanceof TextTrackCue)) throw new TypeError("Failed to execute 'addCue' on 'TextTrack': parameter 1 is not of type 'TextTrackCue'."); const was = cue.track; if (was) { if (was === this) return; was.removeCue(cue); } cue[TRACK].track = this; this[TRACK].all.push(cue); cuesSorted(this); }
  removeCue(cue) { need(1, arguments, "'removeCue' on 'TextTrack'"); if (!(cue instanceof TextTrackCue)) throw new TypeError("Failed to execute 'removeCue' on 'TextTrack': parameter 1 is not of type 'TextTrackCue'."); if (cue.track !== this) fail('NotFoundError', "Failed to execute 'removeCue' on 'TextTrack': The specified cue is not listed in the TextTrack's list of cues."); const l = this[TRACK].all; l.splice(l.indexOf(cue), 1); cue[TRACK].track = null; updateActiveCues(this); }
}
for (const k of ['kind', 'label', 'language', 'id']) Object.defineProperty(TextTrack.prototype, k, { get() { const t = this[TRACK]; return t.of ? (k === 'id' ? t.of.id : k === 'kind' ? t.of.kind : k === 'label' ? t.of.label : t.of.srclang) : t[k]; }, enumerable: true, configurable: true });
onHandlers(TextTrack.prototype, ['cuechange']);
tag(TextTrack, 'TextTrack');
const madeTrack = o => { const t = Reflect.construct(EventTarget, [], TextTrack), all = []; hide(t, TRACK, { all, cues: indexed(TextTrackCueList, all), active: indexed(TextTrackCueList, []), ...o }); return t; };
// Register listeners and dispatch events on the same indexed object the
// page sees. Binding methods to its backing object loses target identity.
const textTracksOf = media => media[TRACK] || hide(media, TRACK, indexed(TextTrackList, []));
subEvent('TrackEvent', Event, { track: null });
// Element tracks precede script-added ones. Update the existing list so a
// previously saved reference reflects DOM edits before addtrack is delivered.
K.syncTextTracks = media => {
  const view = textTracksOf(media), target = media[TRACK], list = target[TRACK];
  const elements = $.kids(media,true).filter(c => $.name(c) === 'track' && $.ns(c) === 0).map(c => c.track);
  const added = elements.filter(t => !list.includes(t));
  if (elements.length) K.hasTracks = true;
  const emit = (type, track) => queueTask(() => fire(target, new G.TrackEvent(type, {track})));
  for (const t of list) if (t[TRACK].of && !elements.includes(t)) {
    t[TRACK].media = null;
    updateActiveCues(t);
    emit('removetrack',t);
  }
  const scripted = list.filter(t => !t[TRACK].of);
  list.length = 0;
  list.push(...elements, ...scripted);
  for (const t of added) {
    t[TRACK].media = media;
    emit('addtrack',t);
    if (t.mode !== 'disabled') scheduleTrack(t[TRACK].of);
    if (t[TRACK].of.default) queueTask(() => {
      if (t[TRACK].media !== media || !t[TRACK].of.default || t.mode !== 'disabled') return;
      const group = k => k === 'captions' ? 'subtitles' : k;
      if (!list.some(other => other.mode === 'showing' && group(other.kind) === group(t.kind)))
        t.mode = t.kind === 'metadata' ? 'hidden' : 'showing';
    });
  }
  return view;
};
// Media elements that arrived whole, with their track children already in them.
K.syncTracksIn = root => {
  if ($.kind(root) === 1 && ($.name(root) === 'video' || $.name(root) === 'audio')) K.syncTextTracks(root);
  for (const media of $.query(root, 'video,audio', true)) if (media instanceof G.HTMLMediaElement) K.syncTextTracks(media);
};
Object.defineProperties(G.HTMLMediaElement.prototype, {
  textTracks: { get() { return K.syncTextTracks(this); }, enumerable: true, configurable: true },
  addTextTrack: { value: function addTextTrack(kind, label = '', language = '') {
    need(1, arguments, "'addTextTrack' on 'HTMLMediaElement'");
    kind = str(kind);
    if (!['subtitles', 'captions', 'descriptions', 'chapters', 'metadata'].includes(kind)) throw new TypeError(`Failed to execute 'addTextTrack' on 'HTMLMediaElement': The provided value '${kind}' is not a valid enum value of type TextTrackKind.`);
    textTracksOf(this);
    const t = madeTrack({ kind, label: str(label), language: str(language), id: '', mode: 'hidden', media: this });
    this[TRACK][TRACK].push(t);
    queueTask(() => fire(this[TRACK], new G.TrackEvent('addtrack', { track: t })));
    return t;
  }, enumerable: true, configurable: true, writable: true },
});
Object.defineProperties(G.HTMLTrackElement.prototype, {
  track: { get() {
    return cached(this, 'track', () => madeTrack({ of: this, mode: 'disabled', media: null }));
  }, enumerable: true, configurable: true },
  readyState: { get() { return this[TRACK_STATE]?.readyState || 0; }, enumerable: true, configurable: true },
});
for (const [k, v] of [['NONE', 0], ['LOADING', 1], ['LOADED', 2], ['ERROR', 3]]) for (const o of [G.HTMLTrackElement, G.HTMLTrackElement.prototype]) Object.defineProperty(o, k, { value: v, enumerable: true });
