// Text tracks of media elements, and their cues.
const TRACK = $.symbol('text track');
const indexed = (cls, list) => { const o = Object.create(cls.prototype); hide(o, TRACK, list); return new Proxy(o, { get: (t, k) => (typeof k === 'string' && /^\d+$/.test(k) ? t[TRACK][k] : Reflect.get(t, k, o)), has: (t, k) => (typeof k === 'string' && /^\d+$/.test(k) ? k in t[TRACK] : k in t) }); };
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
const CUE_WORDS = { vertical: ['', 'rl', 'lr'], lineAlign: ['start', 'center', 'end'], positionAlign: ['line-left', 'center', 'line-right', 'auto'], align: ['start', 'center', 'end', 'left', 'right'] };
class VTTCue extends TextTrackCue {
  constructor(startTime, endTime, text) {
    need(3, arguments, "'VTTCue'");
    super();
    const start = asDouble(startTime, "Failed to construct 'VTTCue'"), end = Number(endTime);
    if (Number.isNaN(end) || end === -Infinity) throw new TypeError("Failed to construct 'VTTCue': The provided double value is non-finite.");
    hide(this, TRACK, { track: null, id: '', start, end, pause: false, text: str(text), region: null, vertical: '', snapToLines: true, line: 'auto', lineAlign: 'start', position: 'auto', positionAlign: 'auto', size: 100, align: 'center' });
  }
  get text() { return this[TRACK].text; } set text(v) { this[TRACK].text = str(v); }
  get region() { return this[TRACK].region; } set region(v) { this[TRACK].region = v; }
  get snapToLines() { return this[TRACK].snapToLines; } set snapToLines(v) { this[TRACK].snapToLines = !!v; }
  get line() { return this[TRACK].line; } set line(v) { this[TRACK].line = v === 'auto' ? v : asDouble(v, 'VTTCue'); }
  get position() { return this[TRACK].position; } set position(v) { if (v !== 'auto') { v = asDouble(v, 'VTTCue'); if (v < 0 || v > 100) fail('IndexSizeError', 'The value provided is outside the range [0, 100].'); } this[TRACK].position = v; }
  get size() { return this[TRACK].size; } set size(v) { v = asDouble(v, 'VTTCue'); if (v < 0 || v > 100) fail('IndexSizeError', 'The value provided is outside the range [0, 100].'); this[TRACK].size = v; }
  getCueAsHTML() { const f = document.createDocumentFragment(); f.append(this.text.replace(/<[^>]*>/g, '')); return f; }
}
for (const k of Object.keys(CUE_WORDS)) Object.defineProperty(VTTCue.prototype, k, { get() { return this[TRACK][k]; }, set(v) { v = str(v); if (CUE_WORDS[k].includes(v)) this[TRACK][k] = v; }, enumerable: true, configurable: true });
tag(VTTCue, 'VTTCue');
const cuesSorted = t => t[TRACK].all.sort((a, b) => a.startTime - b.startTime || b.endTime - a.endTime);
class TextTrack extends EventTarget {
  constructor() { illegal(); }
  get cues() { const t = this[TRACK]; return t.mode === 'disabled' ? null : t.cues; }
  get activeCues() { const t = this[TRACK]; return t.mode === 'disabled' ? null : t.active; }
  get mode() { return this[TRACK].mode; }
  set mode(v) { v = str(v); const t = this[TRACK]; if (!['disabled', 'hidden', 'showing'].includes(v) || v === t.mode) return; t.mode = v; const l = t.media && t.media[TRACK]; if (l) setTimeout(() => fireSimple(l, 'change'), 0); }
  addCue(cue) { need(1, arguments, "'addCue' on 'TextTrack'"); if (!(cue instanceof TextTrackCue)) throw new TypeError("Failed to execute 'addCue' on 'TextTrack': parameter 1 is not of type 'TextTrackCue'."); const was = cue.track; if (was) { if (was === this) return; was.removeCue(cue); } cue[TRACK].track = this; this[TRACK].all.push(cue); cuesSorted(this); }
  removeCue(cue) { need(1, arguments, "'removeCue' on 'TextTrack'"); if (!(cue instanceof TextTrackCue)) throw new TypeError("Failed to execute 'removeCue' on 'TextTrack': parameter 1 is not of type 'TextTrackCue'."); if (cue.track !== this) fail('NotFoundError', "Failed to execute 'removeCue' on 'TextTrack': The specified cue is not listed in the TextTrack's list of cues."); const l = this[TRACK].all; l.splice(l.indexOf(cue), 1); cue[TRACK].track = null; }
}
for (const k of ['kind', 'label', 'language', 'id']) Object.defineProperty(TextTrack.prototype, k, { get() { const t = this[TRACK]; return t.of ? (k === 'id' ? t.of.id : k === 'kind' ? t.of.kind : k === 'label' ? t.of.label : t.of.srclang) : t[k]; }, enumerable: true, configurable: true });
onHandlers(TextTrack.prototype, ['cuechange']);
tag(TextTrack, 'TextTrack');
const madeTrack = o => { const t = Reflect.construct(EventTarget, [], TextTrack), all = []; hide(t, TRACK, { all, cues: indexed(TextTrackCueList, all), active: indexed(TextTrackCueList, []), ...o }); return t; };
const textTracksOf = media => { if (!media[TRACK]) { const o = Reflect.construct(EventTarget, [], TextTrackList); hide(o, TRACK, []); hide(media, TRACK, o); hide(media, TRACKS, new Proxy(o, { get: (t, k) => (typeof k === 'string' && /^\d+$/.test(k) ? t[TRACK][k] : typeof t[k] === 'function' ? t[k].bind(t) : Reflect.get(t, k, t)), has: (t, k) => (typeof k === 'string' && /^\d+$/.test(k) ? k in t[TRACK] : k in t), set: (t, k, v) => Reflect.set(t, k, v, t) })); } return media[TRACKS]; };
const TRACKS = $.symbol('text tracks');
subEvent('TrackEvent', Event, { track: null });
Object.defineProperties(G.HTMLMediaElement.prototype, {
  textTracks: { get() { const l = textTracksOf(this); for (const c of $.kids(this, true)) if ($.name(c) === 'track' && !this[TRACK][TRACK].includes(c.track)) this[TRACK][TRACK].push(c.track); return l; }, enumerable: true, configurable: true },
  addTextTrack: { value: function addTextTrack(kind, label = '', language = '') {
    need(1, arguments, "'addTextTrack' on 'HTMLMediaElement'");
    kind = str(kind);
    if (!['subtitles', 'captions', 'descriptions', 'chapters', 'metadata'].includes(kind)) throw new TypeError(`Failed to execute 'addTextTrack' on 'HTMLMediaElement': The provided value '${kind}' is not a valid enum value of type TextTrackKind.`);
    textTracksOf(this);
    const t = madeTrack({ kind, label: str(label), language: str(language), id: '', mode: 'hidden', media: this });
    this[TRACK][TRACK].push(t);
    setTimeout(() => fire(this[TRACK], new G.TrackEvent('addtrack', { track: t })), 0);
    return t;
  }, enumerable: true, configurable: true, writable: true },
});
Object.defineProperties(G.HTMLTrackElement.prototype, {
  track: { get() { return cached(this, 'track', () => madeTrack({ of: this, mode: 'disabled', media: null })); }, enumerable: true, configurable: true },
  readyState: { get() { return 0; }, enumerable: true, configurable: true },
});
for (const [k, v] of [['NONE', 0], ['LOADING', 1], ['LOADED', 2], ['ERROR', 3]]) for (const o of [G.HTMLTrackElement, G.HTMLTrackElement.prototype]) Object.defineProperty(o, k, { value: v, enumerable: true });
