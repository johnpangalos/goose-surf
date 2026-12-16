// Planes use coded (unrotated) pixel coordinates. Only display consumers
// apply orientation and pixel aspect ratio. Clones share an immutable buffer.
const videoFrames = (() => {
  const {state, integer, timestamp, span, snapshot, restore, mediaClone} = mediaTools;
  const colorSlot = $.symbol('video color space');
  const choice = (value, names) => {
    if (value == null) return null;
    const v = str(value);
    if (!names.includes(v)) throw new TypeError('Invalid video color space');
    return v;
  };
  const color = init => ({
    primaries:choice(init?.primaries, ['bt709','bt470bg','smpte170m','bt2020','smpte432']),
    transfer:choice(init?.transfer, ['bt709','smpte170m','iec61966-2-1','linear','pq','hlg']),
    matrix:choice(init?.matrix, ['rgb','bt709','bt470bg','smpte170m','bt2020-ncl']),
    fullRange:init?.fullRange == null ? null : !!init.fullRange
  });
  const colorOf = obj => {
    if (!hasOwn(obj, colorSlot)) throw new TypeError('Illegal invocation');
    return obj[colorSlot];
  };
  class VideoColorSpace {
    constructor(init = {}) { hide(this, colorSlot, color(init)); }
    get primaries() { return colorOf(this).primaries; }
    get transfer() { return colorOf(this).transfer; }
    get matrix() { return colorOf(this).matrix; }
    get fullRange() { return colorOf(this).fullRange; }
    toJSON() { return {...colorOf(this)}; }
  }
  tag(VideoColorSpace, 'VideoColorSpace');
  const srgb = {primaries:'bt709', transfer:'iec61966-2-1', matrix:'rgb', fullRange:true};
  const rec709 = {primaries:'bt709', transfer:'bt709', matrix:'bt709', fullRange:false};
  const formats = new Map();
  // Each plane specifies horizontal and vertical subsampling, and bytes
  // per sample (or per interleaved group for NV12 and RGB).
  for (const fmt of ['RGBA','BGRA','RGBX','BGRX']) {
    formats.set(fmt, {rgb:true, blue:fmt[0] === 'B', alpha:fmt[3] === 'A', planes:[[1,1,4]]});
  }
  formats.set('NV12', {depth:8, planes:[[1,1,1],[2,2,2]]});
  for (const sampling of ['I420','I422','I444']) {
    for (const depth of [8,10,12]) for (const alpha of [false,true]) {
      const width = depth === 8 ? 1 : 2;
      const full = [1,1,width], chroma = [sampling === 'I444' ? 1 : 2, sampling === 'I420' ? 2 : 1,width];
      const name = sampling + (alpha ? 'A' : '') + (depth === 8 ? '' : 'P' + depth);
      formats.set(name, {depth, alpha, planes:alpha ? [full,chroma,chroma,full] : [full,chroma,chroma]});
    }
  }
  const info = fmt => {
    const f = formats.get(fmt);
    if (!f) throw new TypeError('Invalid pixel format');
    return f;
  };
  const dimensions = (w,h) => {
    if (!w || !h || w > 32767 || h > 32767 || w*h > 268435456) throw new TypeError('Invalid video dimensions');
  };
  const crop = (s, r) => {
    const x = integer(r?.x ?? 0), y = integer(r?.y ?? 0);
    const width = integer(r?.width, 1), height = integer(r?.height, 1);
    const c = info(s.format).planes[1];
    if (x + width > s.w || y + height > s.h || (c && (x % c[0] || y % c[1])))
      throw new TypeError('Invalid or unaligned video rectangle');
    return {x,y,width,height};
  };
  const layout = (format, w, h, supplied) => {
    const planes = info(format).planes;
    const given = supplied === undefined ? null : [...supplied];
    if (given && given.length !== planes.length) throw new TypeError('Invalid plane count');
    const slots = [], ends = [];
    let size = 0;
    for (const [dx,dy,bytes] of planes) {
      const row = Math.ceil(w / dx) * bytes, rows = Math.ceil(h / dy);
      const entry = given?.[slots.length];
      const offset = given ? integer(entry.offset) : size;
      const stride = given ? integer(entry.stride) : row;
      const end = offset + stride * rows;
      if (stride < row || end > 0xffffffff || stride * rows > 0x7fffffff)
        throw new TypeError('Invalid plane dimensions');
      for (let i=0; i<slots.length; i++) {
        if (offset < ends[i] && slots[i].offset < end) throw new TypeError('Video planes overlap');
      }
      size = Math.max(size, end);
      ends.push(end);
      slots.push({offset,stride});
    }
    return {slots,size};
  };
  const frame = obj => state(obj, 'VideoFrame');
  const open = obj => {
    const s = frame(obj);
    if (!s.bytes) fail('InvalidStateError', 'VideoFrame is closed');
    return s;
  };
  const close = s => {
    s.bytes = s.rect = s.format = s.picture = null;
    s.w = s.h = s.dw = s.dh = s.rotation = 0;
    s.flip = false;
    s.color = color(null);
  };
  const describe = (s, init, image) => {
    const original = s.rect || {x:0,y:0,width:s.w,height:s.h};
    const r = init.visibleRect === undefined ? original : crop(s, init.visibleRect);
    const angle = +(init.rotation ?? 0);
    if (!Number.isFinite(angle)) throw new TypeError('Invalid rotation');
    const delta = Math.round((angle % 360 + 360) / 90) * 90;
    s.rotation = ((s.rotation || 0) + (s.flip ? -delta : delta) + 720) % 360;
    s.flip = !!s.flip !== !!init.flip;
    if (init.displayWidth !== undefined || init.displayHeight !== undefined) {
      s.dw = integer(init.displayWidth, 1);
      s.dh = integer(init.displayHeight, 1);
      if (s.rotation % 180) [s.dw,s.dh] = [s.dh,s.dw];
    } else {
      s.dw = Math.round((s.dw || original.width) * r.width / original.width);
      s.dh = Math.round((s.dh || original.height) * r.height / original.height);
    }
    dimensions(s.dw,s.dh);
    s.rect = r;
    if (init.timestamp !== undefined) s.timestamp = timestamp(init.timestamp);
    if (s.timestamp === undefined) throw new TypeError('Timestamp required');
    if (init.duration !== undefined) s.duration = integer(init.duration, 0, 2 ** 64);
    if (image && init.alpha !== undefined) {
      const option = str(init.alpha);
      if (option === 'discard') s.format = info(s.format).rgb ? s.format.slice(0,3)+'X' : s.format.replace('A','');
      else if (option !== 'keep') throw new TypeError('Invalid alpha option');
    }
    return s;
  };
  const fromBuffer = (data, init) => {
    const w = integer(init.codedWidth), h = integer(init.codedHeight);
    dimensions(w,h);
    const format = str(init.format);
    const specified = init.layout;
    const {size,slots} = layout(format,w,h,specified);
    const c = init.colorSpace === undefined ? (info(format).rgb ? srgb : rec709) : color(init.colorSpace);
    const s = describe({name:'VideoFrame',format,w,h,slots,color:c,duration:null},init,false);
    // A transfer preserves the coded extent. When a copy is needed,
    // retain only visible rows, rounding storage up to whole chroma cells.
    const [dx,dy] = info(format).planes[1] || [1,1];
    const width = Math.ceil(s.rect.width/dx)*dx, height = Math.ceil(s.rect.height/dy)*dy;
    const repack = w !== width || h !== height || s.rect.x || s.rect.y || specified !== undefined;
    s.bytes = snapshot(data, transferList(init.transfer), size, repack ? (buffer,offset) => {
      const packed = layout(format,width,height);
      const bytes = $.buffer(packed.size,ArrayBuffer.prototype);
      copyPlanes(s,buffer,offset,s.rect,packed.slots,bytes,0);
      s.w = width; s.h = height; s.slots = packed.slots;
      s.rect.x = s.rect.y = 0;
      return bytes;
    } : null);
    return s;
  };
  const fromImage = (image, init) => {
    if (G.CSSImageValue && image instanceof G.CSSImageValue) fail('SecurityError','CSS images are not origin-clean');
    if (image?.[MEDIA_DATA]?.name === 'VideoFrame') return describe({...open(image),picture:null},init,true);
    const src = sourceOf(image,'VideoFrame');
    if (!src || src.id < 0) fail('InvalidStateError', 'Image source is unavailable');
    if (!src.clean) fail('SecurityError', 'Image is not origin-clean');
    const {w,h} = src;
    dimensions(w,h);
    const s = describe({name:'VideoFrame',format:'RGBA',w,h,color:srgb,duration:null,
      timestamp:src.timestamp,slots:[{offset:0,stride:w*4}]},init,true);
    s.bytes = $.buffer(w*h*4, ArrayBuffer.prototype);
    $.getPixels(src.id,s.bytes,w,[0,0,0,0,w,h]);
    return s;
  };
  const plan = (s, options) => {
    const r = options?.rect === undefined ? s.rect : crop(s,options.rect);
    const fmt = options?.format === undefined ? s.format : str(options.format);
    if (!info(fmt).rgb && fmt !== s.format) fail('NotSupportedError','Conversion to YUV is unsupported');
    const space = options?.colorSpace === undefined ? 'srgb' : str(options.colorSpace);
    if (space !== 'srgb' && space !== 'display-p3') throw new TypeError('Invalid output color space');
    return {...layout(fmt,r.width,r.height,options?.layout),fmt,r,space};
  };
  // Byte-for-byte plane copies leave offsets, row padding and other
  // planes in the destination untouched.
  const copyPlanes = (s,bufferIn,baseIn,r,slots,buffer,base) => {
    const src = info(s.format);
    for (let i=0; i<src.planes.length; i++) {
      const [dx,dy,b] = src.planes[i], a = s.slots[i], t = slots[i];
      const start = baseIn + a.offset + r.y/dy*a.stride + r.x/dx*b;
      const row = Math.ceil(r.width/dx)*b, rows = Math.ceil(r.height/dy);
      if (row === a.stride && row === t.stride) {
        $.bytesCopy(bufferIn,start,buffer,base+t.offset,row*rows);
      } else for (let y=0; y<rows; y++) {
        $.bytesCopy(bufferIn,start+y*a.stride,buffer,base+t.offset+y*t.stride,row);
      }
    }
  };
  const copy = (s,p,buffer,base) => {
    const {r,slots,fmt} = p;
    const src = info(s.format), dst = info(fmt);
    if (fmt === s.format && (!src.rgb || (src.alpha && p.space === 'srgb'))) {
      copyPlanes(s,s.bytes,0,r,slots,buffer,base);
      return;
    }
    const input = new Uint8Array(s.bytes), out = new Uint8ClampedArray(buffer);
    const [luma,u,v,alpha] = s.slots, {offset,stride} = slots[0];
    const [dx,dy,group] = src.planes[1] || [1,1,1];
    const wide = src.depth > 8, unit = wide ? 2 : 1;
    const sample = i => wide ? input[i] + input[i+1]*256 : input[i];
    const scale = src.rgb ? 1 : 2 ** (src.depth - 8), max = 256*scale-1;
    const {matrix,fullRange} = s.color;
    const [kr,kb] = matrix === 'bt2020-ncl' ? [0.2627,0.0593] :
      matrix === 'bt470bg' || matrix === 'smpte170m' ? [0.299,0.114] : [0.2126,0.0722];
    const black = fullRange ? 0 : 16*scale, mid = 128*scale;
    const outputColor = p.space === 'srgb' ? null : canvasColorBytes(p.space);
    const ys = 255/(fullRange ? max : 219*scale), cs = 255/(fullRange ? max : 224*scale);
    for (let j=0; j<r.height; j++) {
      const y = r.y+j, row = luma.offset + y*luma.stride;
      let at = base+offset+j*stride;
      for (let x=r.x; x<r.x+r.width; x++,at+=4) {
        let red,green,blue,a = 255;
        if (src.rgb) {
          const i = row + x*4;
          red = input[i+(src.blue ? 2 : 0)];
          green = input[i+1];
          blue = input[i+(src.blue ? 0 : 2)];
          if (src.alpha) a = input[i+3];
        } else {
          const cx = Math.floor(x/dx)*group, cy = Math.floor(y/dy);
          const ui = u.offset + cy*u.stride + cx;
          const vi = v ? v.offset + cy*v.stride + cx : ui+1;
          if (s.identity) {
            red = sample(vi)*ys;
            green = sample(row+x*unit)*ys;
            blue = sample(ui)*ys;
          } else {
            const yy = (sample(row+x*unit)-black)*ys;
            red = yy + 2*(1-kr)*(sample(vi)-mid)*cs;
            blue = yy + 2*(1-kb)*(sample(ui)-mid)*cs;
            green = (yy - kr*red - kb*blue)/(1-kr-kb);
          }
          if (src.alpha) a = sample(alpha.offset+y*alpha.stride+x*unit)*255/max;
        }
        if (outputColor) [red,green,blue] = outputColor(red,green,blue);
        out[at] = dst.blue ? blue : red;
        out[at+1] = green;
        out[at+2] = dst.blue ? red : blue;
        out[at+3] = dst.alpha ? a : 255;
      }
    }
  };
  const displayW = s => s.rotation % 180 ? s.dh : s.dw;
  const displayH = s => s.rotation % 180 ? s.dw : s.dh;
  const source = (image,ignoreOrientation = false) => {
    const original = open(image);
    const s = ignoreOrientation && (original.rotation || original.flip) ?
      {...original,rotation:0,flip:false,picture:null} : original;
    if (s.picture) return s.picture;
    const {width,height} = s.rect;
    const w = displayW(s), h = displayH(s);
    if (width*height > ROOM || w*h > ROOM) fail('InvalidStateError','Frame exceeds canvas limits');
    const pixels = {}, id = $.bitmap(w,h,undefined,pixels);
    // Packed frames can go straight to the display bitmap. Crops,
    // rescaling, alpha planes and NV12 still use the general copy path.
    const fmt = info(s.format);
    if (width === s.w && height === s.h && width === s.dw && height === s.dh &&
        (fmt.rgb || (!fmt.alpha && s.format !== 'NV12'))) {
      const packed = layout(s.format,width,height);
      const kind = fmt.rgb ? (fmt.blue ? 2 : 1) + (fmt.alpha ? 0 : 2) : 0;
      const [dx,dy] = fmt.planes[1] || [1,1];
      const m = s.color.matrix;
      const matrix = s.identity ? 0 : m === 'bt2020-ncl' ? 9 : m === 'bt470bg' || m === 'smpte170m' ? 6 : 1;
      if (s.slots.every((slot,i) => slot.offset === packed.slots[i].offset && slot.stride === packed.slots[i].stride) &&
          $.frameDisplay(id,s.bytes,[width,height,s.rotation/90,+s.flip,kind,fmt.depth || 8,dx,dy,matrix,+s.color.fullRange]))
        return s.picture = {id,w,h,pixels,clean:true,space:'srgb'};
    }
    const rgba = new Uint32Array(width*height);
    copy(s,plan(s,{format:'RGBA'}),rgba.buffer,0);
    let shown = rgba;
    if (s.rotation || s.flip || width !== w || height !== h) {
      shown = new Uint32Array(w*h);
      for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
        const u = ((s.flip ? w-1-x : x)+0.5)/w, v = (y+0.5)/h;
        const sx = s.rotation === 90 ? v : s.rotation === 180 ? 1-u : s.rotation === 270 ? 1-v : u;
        const sy = s.rotation === 90 ? 1-u : s.rotation === 180 ? 1-v : s.rotation === 270 ? u : v;
        shown[y*w+x] = rgba[Math.floor(sy*height)*width+Math.floor(sx*width)];
      }
    }
    $.putPixels(id,shown.buffer,w,[0,0,0,0,w,h]);
    return s.picture = {id,w,h,pixels,clean:true,space:'srgb'};
  };
  class VideoFrame {
    constructor(data, init = {}) {
      const raw = isBuffer(data) || isDataView(data) || $.typedInfo(data,0) >= 0;
      hide(this,MEDIA_DATA,raw ? fromBuffer(data,init) : fromImage(data,init ?? {}));
    }
    get format() { return frame(this).format; }
    get codedWidth() { return frame(this).w; }
    get codedHeight() { return frame(this).h; }
    get codedRect() { const s = frame(this); return s.bytes ? new DOMRectReadOnly(0,0,s.w,s.h) : null; }
    get visibleRect() { const r = frame(this).rect; return r && new DOMRectReadOnly(r.x,r.y,r.width,r.height); }
    get rotation() { return frame(this).rotation; }
    get flip() { return frame(this).flip; }
    get displayWidth() { return displayW(frame(this)); }
    get displayHeight() { return displayH(frame(this)); }
    get duration() { return frame(this).duration; }
    get timestamp() { return frame(this).timestamp; }
    get colorSpace() { return new VideoColorSpace(frame(this).color); }
    metadata() { open(this); return {}; }
    allocationSize(options = {}) { return plan(open(this),options).size; }
    async copyTo(destination, options = {}) {
      const s = open(this), p = plan(s,options);
      const [buffer,offset,length] = span(destination);
      if (length < p.size) throw new TypeError('Destination is too small');
      copy(open(this),p,buffer,offset);
      return p.slots;
    }
    clone() { return restore(VideoFrame,{...open(this)}); }
    close() { close(frame(this)); }
  }
  tag(VideoFrame,'VideoFrame');
  CLONES.VideoFrame = mediaClone(obj => {
    const s = frame(obj);
    if (!s.bytes) notCloned('VideoFrame is closed.');
    const {bytes,picture,...fields} = s;
    return [pack(bytes),fields];
  }, ([data,fields]) => restore(VideoFrame,{...fields,bytes:unpack(data).buffer}));
  const encodeInput = s => {
    const {width,height} = s.rect;
    const fmt = ['I420','NV12','RGBA','BGRA','RGBX','BGRX'].includes(s.format) ? s.format : 'RGBA';
    const kind = {I420:1,NV12:2,RGBA:3,BGRA:4,RGBX:3,BGRX:4}[fmt];
    const packed = layout(fmt,width,height);
    if (fmt === s.format && !s.rect.x && !s.rect.y && width === s.w && height === s.h &&
        $.bufferLength(s.bytes) === packed.size && s.slots.every((slot,i) =>
          slot.offset === packed.slots[i].offset && slot.stride === packed.slots[i].stride)) return [kind,s.bytes];
    const bytes = $.buffer(packed.size,ArrayBuffer.prototype);
    if (fmt === s.format) copyPlanes(s,s.bytes,0,s.rect,packed.slots,bytes,0);
    else copy(s,plan(s,{format:fmt}),bytes,0);
    return [kind,bytes];
  };
  return {source,close,encodeInput,VideoFrame};
})();
