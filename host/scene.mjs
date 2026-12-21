// Kitesurf wire version 18. One image fill carries the composited page, so
// the recipient can use the scene decoder without the page's fonts or JS.
// The packed strings below hold bytes on both adapters, including NUL.
import { sceneKey } from './encoding.mjs';

const byte = String.fromCharCode;
const u16 = n => byte(n & 255, (n >>> 8) & 255);
const u32 = n => u16(n) + u16(n >>> 16);
const from64 = s => Buffer.from(s, 'base64').toString('latin1');
const to64 = s => Buffer.from(s, 'latin1').toString('base64');
const word = (s, i) => s.charCodeAt(i) + 256*s.charCodeAt(i+1) + 65536*s.charCodeAt(i+2) + 16777216*s.charCodeAt(i+3);
const size = (w,h) => u32(w)+u32(h);
const heartbeatMs = 1000;

function pixelFloat(n) {
  if (!n) return u32(0);
  let exp = 127;
  while (n >= 2) { n /= 2; exp++; }
  return u32(exp * 8388608 + (n - 1) * 8388608);
}

function picture(key,w,h,x,y) {
  const pos = w < 4096 && h < 4096 ? n => u16(n * 8) : pixelFloat;
  const left = pos(0), right = pos(w), bottom = pos(h);
  const path = byte(pos === pixelFloat ? 1 : 0,0) + left + left + byte(1) + right + left +
    byte(1) + right + bottom + byte(1) + left + bottom + byte(4,255);
  const fill = byte(4,0,0,0,2) + key + path;
  // The scene carries an image reference with a decode hint. RBI carries
  // the PNG bytes separately and can resend them after a client eviction.
  const ref = u32(1) + key + size(w,h) + byte(0,2,0,0) + u32(8) + size(w,h);
  return 'KSC0' + u32(18) + size(w,h) + size(x,y) + u32(1) + u32(40+fill.length) + size(y,h) + fill + ref;
}

function batch(image) {
  if (!image) return u32(0);
  const {w,h,key,data} = image;
  const png = from64(data);
  return u32(1) + byte(2) + key + u32(17 + png.length) + size(w,h) + byte(2) + size(w,h) + png;
}

function requested(value, image) {
  const invalid = () => { throw new Error('invalid resource request'); };
  if (typeof value !== 'string' || value.length > 65536) invalid();
  const bytes = from64(value);
  if (bytes.length < 4 || to64(bytes) !== value) invalid();
  const count = word(bytes,0);
  if (count > 4096 || bytes.length !== 4 + 9 * count) invalid();
  for (let i=4; image && i<bytes.length; i+=9) {
    if (bytes.charCodeAt(i) === 2 && bytes.slice(i+1,i+9) === image.key) return image;
  }
}

const envelope = (type,seq,w,h) => byte(type, type === 2 ? 0 : 2, 0) + u32(seq) + u16(w) + u16(h);
const info = t => envelope(2,0,0,0) + JSON.stringify({t});
const within = (n,lo,hi) => Number.isInteger(n) && n >= lo && n <= hi;

export class SceneRecorder {
  #capture;
  #metrics;
  #page;
  #stream;
  #ticket = 0;
  #last;
  #seq = 0;
  #queue = Promise.resolve();

  constructor(page,metrics,capture) {
    this.#page = page;
    this.#metrics = metrics;
    this.#capture = capture;
  }

  stop(owner) {
    const s = this.#stream;
    if (!s || (owner !== undefined && s.owner !== owner)) return;
    this.#stream = undefined;
    clearTimeout(s.timer);
    clearTimeout(s.heartbeat);
    clearTimeout(s.ackTimer);
  }

  navigation() {
    this.#last = undefined;
    const s = this.#stream;
    if (!s) return;
    clearTimeout(s.ackTimer);
    s.recovering = false;
    s.last = undefined;
    s.generation = this.#page.main.base;
    this.#send(s,info('sceneReset'));
    if (s.pending) {
      s.pending = 0;
      this.#schedule(s);
    }
  }

  #image(last) {
    return last?.generation === this.#page.main.base ? last.image : undefined;
  }

  async command(method,p,owner) {
    const s = this.#stream;
    switch (method) {
      case 'Kitesurf.recordScene': {
        try {
          const r = await this.#record(p);
          const {image,scene,...meta} = r;
          return {...meta, sceneB64:to64(scene),
            resourceBatchB64: image && p.inlineResources ? to64(batch(image)) : ''};
        } catch(e) { return {error:e.message}; }
      }
      case 'Kitesurf.getRbiResources': {
        try {
          const image = p.missingB64 ? requested(p.missingB64,this.#image(this.#last)) : undefined;
          return {batchB64:to64(batch(image))};
        } catch(e) { return {error:e.message}; }
      }
      case 'Kitesurf.getSceneResources':
        if (!s) throw new Error('scene stream not running');
        return {batchB64:to64(batch(requested(p.missingB64,this.#image(s.last))))};
      case 'Kitesurf.startSceneStream':
        return this.#start(p,owner);
      case 'Kitesurf.stopSceneStream':
        this.stop();
        return {};
      case 'Kitesurf.sceneFrameAck':
        if (s && s.pending && s.pending === p.seq && (p.painted === undefined || typeof p.painted === 'boolean')) {
          if (s.reliable && s.owner !== owner) return {};
          clearTimeout(s.ackTimer);
          s.pending = 0;
          s.recovering = false;
          if (p.painted === false || (s.reliable && p.painted !== true)) s.last = undefined;
          else s.ack = p.seq;
          this.#schedule(s);
        }
        return {};
    }
  }

  #record(p,s) {
    // A band delta points at one particular capture, even if a different
    // session asks for a full scene while this stream is waiting for credit.
    const task = this.#queue.then(()=>this.#snapshot(p,s));
    this.#queue = task.then(()=>{},()=>{});
    return task;
  }

  async #snapshot(p,s) {
    const generation = this.#page.main.base;
    const prev = s ? s.last : this.#last;
    const {cssVisualViewport:v} = await this.#metrics();
    const scrollX = Math.floor(v.pageX), scrollY = Math.floor(v.pageY);
    const clip = p.clip || {x:v.pageX,y:v.pageY,width:v.clientWidth,height:v.clientHeight,scale:v.scale};
    if (![clip.x,clip.y,clip.width,clip.height,clip.scale ?? 1].every(Number.isFinite) ||
        clip.width<=0 || clip.height<=0 || (clip.scale ?? 1)<=0) throw new Error('invalid scene clip');
    const view = [clip.x,clip.y,clip.width,clip.height,clip.scale ?? 1,scrollX,scrollY,!!p.omitBackground].join(',');
    const same = prev && prev.generation === generation && prev.view === view;
    const since = same && (s || p.sinceSeq === prev.seq);
    const canPatch = same && !p.clip && p.allowPartial && (s || p.baseSeq === prev.seq);
    // The negotiated extension only covers a whole, unscaled viewport.
    // The engine also checks device scale, the capture ticket and every
    // overlapping pixel. An intervening screenshot consumes that ticket.
    const viewport = s?.reliable && clip.scale === 1 && clip.x === scrollX && clip.y === scrollY &&
      clip.width === s.options.width && clip.height === s.options.height;
    const retain = viewport && s.strips;
    const ink = viewport && s.ink && canPatch && s.ack === prev.seq;
    const dy = retain && prev?.retain && prev.generation === generation && s.ack === prev.seq &&
      scrollX === prev.scrollX ? scrollY - prev.scrollY : 0;
    const shift = within(Math.abs(dy),1,96) && Math.abs(dy) < clip.height ? dy : 0;
    const ticket = ++this.#ticket;
    const {data,raster} = await this.#capture({format:'png',clip,omitBackground:p.omitBackground,
      ...(ink ? {sceneInk:true} : {}),
      ...(retain ? {sceneRetain:true,sceneShift:shift} : {}),
      ...(s?.options.profileStages === true ? {profileScene:true} : {}),
      sceneTicket:ticket,sceneBase:shift || (canPatch && since) ? prev.ticket : -1});
    if (generation !== this.#page.main.base || (s && this.#stream !== s)) throw new Error('stale scene generation');
    const [width,full] = raster.size.split('x').map(Number);
    const w = raster.sceneWidth ?? width;
    const x = raster.sceneLeft ?? 0;
    const h = raster.sceneHeight ?? full;
    const y = raster.sceneTop || 0;
    const partial = h > 0 && h !== full;
    if (raster.sceneWidth !== undefined || raster.sceneLeft !== undefined) {
      if (!ink || raster.sceneShifted || width !== clip.width || full !== clip.height ||
          !within(w,1,Math.min(384,width-1)) || !within(h,1,24) ||
          !within(x,0,width-w) || !within(y,0,full-h)) throw new Error('invalid scene ink patch');
    } else if (raster.sceneShifted) {
      if (!shift || w !== clip.width || full !== clip.height || h !== Math.abs(shift) ||
          y !== (shift > 0 ? full - h : 0)) throw new Error('invalid scroll strip');
    } else if ((partial || !h) && !canPatch) throw new Error('missing scene base');
    const identical = same && !partial && prev.image.h === full && prev.image.data === data;
    const unchanged = !h || !!(since && identical);
    const scrollDeltaY = prev && prev.generation === generation && prev.scrollX === scrollX ? scrollY - prev.scrollY : 0;
    const result = {unchanged,partial,clip:partial ? {x:scrollX+x,y:scrollY+y,w,h}:null,
      baseSeq:partial ? prev.seq : -1, scrollX, scrollY, scrollDeltaY, layoutDirty:false,
      damageCount:partial ? 1 : 0,skipReason:canPatch ? '' : 'off'};
    if (unchanged) {
      prev.ticket = ticket;
      return {...result,seq:prev.seq,scene:''};
    }
    const image = identical ? prev.image : {key:sceneKey(data),data,w,h};
    const scene = picture(image.key,w,h,Math.max(0,clip.x+x),Math.max(0,clip.y+y));
    if (!identical) this.#seq = this.#seq % 0xffffffff + 1;
    const current = {generation,view,scrollX,scrollY,seq:identical ? prev.seq : this.#seq,ticket,image};
    if (s) {
      current.retain = retain && width === clip.width && full === clip.height;
      if (raster.sceneShifted) result.shift = shift;
      if (s.options.profileStages === true) result.encodeMs = raster.encodeTicks / 10;
      s.last = current;
    } else this.#last = current;
    return {...result,seq:current.seq,image,scene};
  }

  #start(p,owner) {
    if (!within(p.width,320,2560) || !within(p.height,240,1440) || !within(p.fps ?? 60,1,60) ||
        [p.cellW,p.cellH].some(n=>n!==undefined && !(Number.isFinite(n) && n>=1 && n<=64)) ||
        [p.terminal,p.text,p.allowPartial].some(v=>v!==undefined && typeof v !== 'boolean'))
      throw new Error('invalid scene stream parameters');
    const partial = p.allowPartial === true && !p.terminal && !p.text;
    const strips = partial && p.verticalScrollStrips === 1;
    const ink = partial && p.inkPatches === 1;
    // Full-image clients can opt into the same one-shot reset without
    // accepting any retained-surface operations or changing legacy credit.
    const fullRecovery = !p.allowPartial && !p.terminal && !p.text && p.fullFrameRecovery === 1;
    this.stop();
    const s = {owner,options:p,strips,ink,reliable:strips || ink || fullRecovery,interval:1000/(p.fps ?? 60),next:0,sent:Date.now(),generation:this.#page.main.base};
    this.#stream = s;
    const ping = () => {
      if (s !== this.#stream) return;
      const wait = heartbeatMs - (Date.now() - s.sent);
      if (wait <= 0) this.#send(s,info('sceneAlive'));
      s.heartbeat = setTimeout(ping,wait > 0 ? wait : heartbeatMs);
    };
    ping();
    this.#schedule(s);
    const reply = {heartbeatMs};
    if (strips) reply.verticalScrollStrips = 1;
    if (ink) reply.inkPatches = 1;
    if (fullRecovery) reply.fullFrameRecovery = 1;
    return reply;
  }

  #send(s,bytes,encodeMs) {
    if (s !== this.#stream) return;
    const params = {data:to64(bytes)};
    if (encodeMs !== undefined) params.encodeMs = encodeMs;
    this.#page.browser.send({sessionId:s.owner,method:'Kitesurf.sceneFrame',params});
    s.sent = Date.now();
  }

  #schedule(s) {
    if (s !== this.#stream || s.pending) return;
    s.timer = setTimeout(()=>this.#pump(s),Math.max(0,s.next - Date.now()));
  }

  async #pump(s) {
    if (s !== this.#stream) return;
    s.next = Date.now()+s.interval;
    try {
      const {width:w,height:h} = s.options;
      const generation = s.generation;
      const r = await this.#record({allowPartial:s.options.allowPartial},s);
      if (s !== this.#stream) return;
      if (generation !== s.generation) {
        s.last = undefined;
        this.#schedule(s);
        return;
      }
      if (!r.unchanged) {
        s.idle = 16;
        s.pending = r.seq;
        const width = s.reliable && !r.partial ? r.image.w : w;
        const height = s.reliable && !r.partial ? r.image.h : h;
        this.#send(s,envelope(4,0,width,height)+batch(r.image));
        const c = r.clip;
        // Type 6 adds an acknowledged base and signed vertical displacement.
        // The player derives the exposed edge from the sign of the shift.
        const header = r.shift ? envelope(6,r.seq,c.w,c.h) + u32(r.baseSeq) + u32(r.shift) :
          c ? envelope(5,r.seq,c.w,c.h) + size(c.x-r.scrollX,c.y-r.scrollY) +
            size(c.w,c.h) + u32(r.baseSeq) : envelope(3,r.seq,width,height);
        this.#send(s,header+r.scene,r.encodeMs);
        if (s.reliable && !s.recovering) {
          // One full resync at most. A disconnected receiver cannot create
          // an unbounded sequence of retransmissions without granting credit.
          s.ackTimer = setTimeout(() => {
            if (s !== this.#stream || s.pending !== r.seq) return;
            s.pending = 0;
            s.recovering = true;
            s.last = undefined;
            this.#send(s,info('sceneReset'));
            this.#schedule(s);
          },2 * heartbeatMs);
        }
        return;
      }
      s.next = Math.max(s.next, Date.now()+Math.min(180,s.idle || 16));
      s.idle = Math.min(180,(s.idle || 16)*2);
    } catch (e) {
      // A new document can take the previous engine's place mid-capture.
      if (s.reliable) s.last = undefined;
      s.next = Date.now()+200;
    }
    this.#schedule(s);
  }
}
