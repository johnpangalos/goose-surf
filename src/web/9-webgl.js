// Software WebGL 1. Compile straight-line vector expressions to operations
// on the page VM. Goose rasterizes clipped triangles into the canvas bitmap.
(() => {
  const STATE = $.symbol('WebGL');
  const C = {
    COLOR_BUFFER_BIT:0x4000, DEPTH_BUFFER_BIT:0x100, STENCIL_BUFFER_BIT:0x400,
    TRIANGLES:4, TRIANGLE_STRIP:5, TRIANGLE_FAN:6,
    NO_ERROR:0, INVALID_ENUM:1280, INVALID_VALUE:1281, INVALID_OPERATION:1282,
    ARRAY_BUFFER:34962, ELEMENT_ARRAY_BUFFER:34963, STATIC_DRAW:35044, DYNAMIC_DRAW:35048, STREAM_DRAW:35040,
    VERTEX_SHADER:35633, FRAGMENT_SHADER:35632, COMPILE_STATUS:35713, LINK_STATUS:35714,
    FLOAT:5126, UNSIGNED_BYTE:5121, UNSIGNED_SHORT:5123, RGBA:6408,
    VIEWPORT:2978, COLOR_CLEAR_VALUE:3106, CURRENT_PROGRAM:35725, MAX_VERTEX_ATTRIBS:34921
  };
  const error = (s, n) => { if (!s.error) s.error = n; };
  const syntax = () => { throw new Error('Unsupported or invalid shader expression'); };
  const width = type => type === 'float' ? 1 : /^vec[234]$/.test(type) ? +type[3] : 0;
  // A fragment expression must be affine in the varyings so that evaluating
  // at vertices then interpolating is equivalent to per-fragment evaluation.
  const compile = (source, vertex) => {
    const tokens = source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,' ').match(/[A-Za-z_]\w*|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|\S/g) || [];
    let i = 0;
    const take = what => { if (tokens[i++] !== what) syntax(); };
    const types = new Map(), attr = new Map(), uniforms = new Map(), vary = new Map();
    const vars = new Map(), code = [];
    const output = vertex ? 'gl_Position' : 'gl_FragColor';
    types.set(output, 4);
    while (i < tokens.length && tokens[i] !== 'void') {
      const storage = tokens[i++];
      if (storage === 'precision') {
        if (!['lowp','mediump','highp'].includes(tokens[i++])) syntax();
        take('float'); take(';'); continue;
      }
      const table = storage === 'attribute' && vertex ? attr : storage === 'uniform' ? uniforms : storage === 'varying' ? vary : null;
      if (['lowp','mediump','highp'].includes(tokens[i])) i++;
      const n = width(tokens[i++] || ''), name = tokens[i++];
      if (!table || !n || !/^[a-zA-Z_]\w*$/.test(name) || types.has(name)) syntax();
      table.set(name,n); types.set(name,n);
      vars.set(name,!vertex && storage === 'varying');
      take(';');
    }
    take('void'); take('main'); take('(');
    if (tokens[i] === 'void') i++;
    take(')'); take('{');
    const expr = (min = 0, depth = 0) => {
      if (depth > 48 || i >= tokens.length) syntax();
      const t = tokens[i++];
      let x;
      if (t === '(') { x = expr(0,depth+1); take(')'); }
      else if (t === '-') {
        const a = expr(3, depth+1);
        x = {n:a.n, varying:a.varying, get:e => a.get(e).map(v => -v)};
      } else if (width(t)) {
        const args = [], n = width(t);
        take('(');
        do { args.push(expr(0,depth+1)); if (tokens[i] !== ',') break; i++; } while (true);
        take(')');
        const size = args.reduce((v,a) => v+a.n,0);
        if (size !== n && size !== 1) syntax();
        x = {n, varying:args.some(a => a.varying), get:e => {
          const values = [];
          for (const a of args) values.push(...a.get(e));
          return size === 1 ? Array(n).fill(values[0]) : values;
        }};
      } else if (Number.isFinite(+t)) x = {n:1,get:() => [+t]};
      else if (vars.has(t)) x = {n:types.get(t),varying:vars.get(t),get:e => e.get(t)};
      else syntax();
      if (tokens[i] === '.') {
        i++;
        const a = x, keys = tokens[i++];
        if (!/^(?:[xyzw]{1,4}|[rgba]{1,4})$/.test(keys)) syntax();
        const indexes = Array.from(keys,k => 'xyzwrgba'.indexOf(k)%4);
        if (indexes.some(j => j >= a.n)) syntax();
        x = {n:keys.length,varying:a.varying,get:e => {const v = a.get(e); return indexes.map(j => v[j]);}};
      }
      while (i < tokens.length) {
        const op = tokens[i], prec = op === '+' || op === '-' ? 1 : op === '*' || op === '/' ? 2 : 0;
        if (prec <= min) break;
        i++;
        const a = x, b = expr(prec,depth+1), n = Math.max(a.n,b.n);
        if ((a.n !== b.n && Math.min(a.n,b.n) !== 1) ||
            (op === '*' && a.varying && b.varying) || (op === '/' && b.varying)) syntax();
        x = {n, varying:a.varying || b.varying, get:e => {
          const u = a.get(e), v = b.get(e), r = [];
          for (let j = 0; j < n; j++) {
            const l = u[j%u.length], h = v[j%v.length];
            r.push(op === '+' ? l+h : op === '-' ? l-h : op === '*' ? l*h : l/h);
          }
          return r;
        }};
      }
      return x;
    };
    while (tokens[i] !== '}') {
      const n = width(tokens[i] || '');
      if (n) i++;
      const name = tokens[i++];
      if (n) { if (types.has(name)) syntax(); types.set(name,n); }
      if (!types.has(name) || attr.has(name) || uniforms.has(name) || (!vertex && vary.has(name))) syntax();
      take('=');
      const value = expr();
      if (types.get(name) !== value.n) syntax();
      take(';'); vars.set(name,value.varying); code.push([name,value]);
    }
    take('}');
    if (i !== tokens.length || !vars.has(output)) syntax();
    return {attr,uniforms,vary,run(e) {
      for (const [k,v] of code) e.set(k,v.get(e));
      return e.get(output);
    }};
  };
  // Sutherland-Hodgman in homogeneous coordinates before perspective divide.
  const clip = (a,b,c,viewport,out) => {
    let poly = [a,b,c];
    for (let side = 0; side < 6; side++) {
      const axis = side >> 1, sign = (side%2) ? -1 : 1, next = [];
      let prev = poly[poly.length-1], d = prev[3]+sign*prev[axis];
      for (const v of poly) {
        const t = v[3]+sign*v[axis];
        if ((t < 0) !== (d < 0)) next.push(prev.map((x,j) => x + (v[j]-x)*d/(d-t)));
        if (t >= 0) next.push(v);
        prev = v; d = t;
      }
      if (next.length < 3) return;
      poly = next;
    }
    if (poly.some(v => !(v[3] > 0))) return;
    const [x,y,w,h] = viewport;
    const points = poly.map(v => [x+(1+v[0]/v[3])*w/2,y+(1+v[1]/v[3])*h/2,1/v[3],...v.slice(4)]);
    for (let j=2; j<points.length; j++) out.push(...points[0],...points[j-1],...points[j]);
  };
  class WebGLShader { constructor(){ illegal(); } }
  class WebGLBuffer { constructor(){ illegal(); } }
  class WebGLProgram { constructor(){ illegal(); } }
  class WebGLUniformLocation { constructor(){ illegal(); } }
  const object = (s, cls, props) => {
    const o = Object.create(cls.prototype);
    hide(o,STATE,{owner:s,...props});
    return o;
  };
  const state = (s,o,cls) => {
    if (o instanceof cls && o[STATE]?.owner === s && !o[STATE].deleted) return o[STATE];
    error(s,C.INVALID_OPERATION);
    return null;
  };
  const boundBuffer = (s,target) => {
    if (target !== C.ARRAY_BUFFER && target !== C.ELEMENT_ARRAY_BUFFER) return error(s,C.INVALID_ENUM);
    return state(s,s.bound.get(target),WebGLBuffer);
  };
  const upload = (s,loc,values) => {
    if (!loc) return;
    const l = state(s,loc,WebGLUniformLocation);
    if (!l || l.program !== s.program || l.n !== values.length) return error(s,C.INVALID_OPERATION);
    l.program[STATE].values.set(l.name,values.map(Number));
  };
  const draw = (s,mode,count,index) => {
    const p = s.program?.[STATE];
    if (!p?.linked) return error(s,C.INVALID_OPERATION);
    if (![4,5,6].includes(mode)) return error(s,C.INVALID_ENUM);
    if (count < 0 || !Number.isInteger(count)) return error(s,C.INVALID_VALUE);
    if (s.canvas.id < 0 || count < 3) return;
    const points = [], data = [];
    for (let i=0; i<count; i++) {
      const row = index(i), e = new Map(p.values);
      for (let j=0; j<p.names.length; j++) {
        const name = p.names[j], a = s.pointers.get(j), v = [0,0,0,1];
        if (s.enabled.has(j)) {
          if (!a || a.buffer.deleted) return error(s,C.INVALID_OPERATION);
          const offset = a.offset + row*a.stride, view = a.buffer.data;
          if (!view || offset+a.size*a.bytes > view.byteLength) return error(s,C.INVALID_OPERATION);
          for (let k=0; k<a.size; k++) v[k] = a.bytes === 4 ? view.getFloat32(offset+4*k,true) :
            view.getUint8(offset+k)/(a.normalized ? 255 : 1);
        }
        e.set(name,v.slice(0,p.vs.attr.get(name)));
      }
      const pos = p.vs.run(e), rgba = p.fs.run(e);
      if (!s.alpha) rgba[3] = 1;
      const v = [...pos,...rgba];
      if (!finite(v)) return error(s,C.INVALID_VALUE);
      points.push(v);
      if (i>=2 && (mode !== C.TRIANGLES || i%3 === 2))
        clip(points[mode === C.TRIANGLE_FAN ? 0 : i-2],points[i-1],v,s.viewport,data);
    }
    $.triangles(s.canvas.id,data);
    if (s.canvas.el) $.showImage(s.canvas.el,s.canvas.id);
  };
  class WebGLRenderingContext {
    constructor(){ illegal(); }
    get canvas(){ return this[STATE].owner; }
    get drawingBufferWidth(){ return this[STATE].canvas.w; }
    get drawingBufferHeight(){ return this[STATE].canvas.h; }
    getContextAttributes(){
      const s = this[STATE];
      return {alpha:s.alpha,antialias:false,depth:false,stencil:false,preserveDrawingBuffer:true,premultipliedAlpha:false};
    }
    getSupportedExtensions(){ return []; }
    getExtension(){ return null; }
    isContextLost(){ return false; }
    getError(){ const s=this[STATE], code=s.error; s.error=0; return code; }
    getParameter(k){
      const s = this[STATE];
      if (k === K.GL_C.SAMPLES || k === K.GL_C.SAMPLE_BUFFERS) return 0;
      if (k === K.GL_C.PACK_ALIGNMENT) return s.pack;
      if (k === K.GL_C.UNPACK_ALIGNMENT) return s.unpack;
      if (k === K.GL_C.UNPACK_FLIP_Y_WEBGL) return s.flip;
      if (k === K.GL_C.UNPACK_PREMULTIPLY_ALPHA_WEBGL) return s.premultiply;
      if (k === K.GL_C.UNPACK_COLORSPACE_CONVERSION_WEBGL) return s.colorspace;
      if (k === C.VIEWPORT) return new G.Int32Array(s.viewport);
      if (k === K.GL_C.ARRAY_BUFFER_BINDING) return s.bound.get(C.ARRAY_BUFFER) || null;
      if (k === K.GL_C.ELEMENT_ARRAY_BUFFER_BINDING) return s.bound.get(C.ELEMENT_ARRAY_BUFFER) || null;
      if (k === C.CURRENT_PROGRAM) return s.program;
      if (k === C.COLOR_CLEAR_VALUE) return new G.Float32Array(s.clear);
      if (k === C.MAX_VERTEX_ATTRIBS) return 16;
      error(s,C.INVALID_ENUM); return null;
    }
    viewport(x,y,w,h){
      const s = this[STATE];
      if (w < 0 || h < 0) return error(s,C.INVALID_VALUE);
      s.viewport = [x|0,y|0,w|0,h|0];
    }
    clearColor(...v){ this[STATE].clear = v.slice(0,4).map(n=>Math.max(0,Math.min(1,+n))); }
    clear(mask){
      const s = this[STATE], c = s.canvas;
      if (mask & ~(C.COLOR_BUFFER_BIT|C.DEPTH_BUFFER_BIT|C.STENCIL_BUFFER_BIT)) return error(s,C.INVALID_VALUE);
      if (c.id < 0 || !(mask & C.COLOR_BUFFER_BIT)) return;
      const v = s.clear.slice();
      if (!s.alpha) v[3] = 1;
      $.triangles(c.id,v);
      if (c.el) $.showImage(c.el,c.id);
    }
    createShader(type){
      const s=this[STATE];
      if (type !== C.VERTEX_SHADER && type !== C.FRAGMENT_SHADER) { error(s,C.INVALID_ENUM); return null; }
      return object(s,WebGLShader,{type,source:'',log:'',shader:null});
    }
    shaderSource(o,source){ const a=state(this[STATE],o,WebGLShader); if (a) a.source=str(source); }
    compileShader(o){
      const a=state(this[STATE],o,WebGLShader);
      if (!a) return;
      try { a.shader=compile(a.source,a.type===C.VERTEX_SHADER); a.log=''; }
      catch(e){ a.log=e.message; a.shader=null; }
    }
    getShaderParameter(o,k){
      const s=this[STATE], a=state(s,o,WebGLShader);
      if (a && k===C.COMPILE_STATUS) return !!a.shader;
      error(s,C.INVALID_ENUM); return null;
    }
    getShaderInfoLog(o){ return state(this[STATE],o,WebGLShader)?.log ?? null; }
    deleteShader(o){ if (o && state(this[STATE],o,WebGLShader)) o[STATE].deleted=true; }
    createProgram(){ return object(this[STATE],WebGLProgram,{attached:new Map(),linked:false,log:''}); }
    attachShader(o,shader){
      const s=this[STATE], p=state(s,o,WebGLProgram), a=state(s,shader,WebGLShader);
      if (p && a) {
        if (p.attached.has(a.type)) return error(s,C.INVALID_OPERATION);
        p.attached.set(a.type,a);
      }
    }
    linkProgram(o){
      const p=state(this[STATE],o,WebGLProgram);
      if (!p) return;
      p.linked=false;
      p.vs=p.attached.get(C.VERTEX_SHADER)?.shader;
      p.fs=p.attached.get(C.FRAGMENT_SHADER)?.shader;
      if (!p.vs || !p.fs) { p.log='Both shader stages must compile'; return; }
      for (const [k,n] of p.fs.vary) if (p.vs.vary.get(k)!==n) { p.log='Mismatched varying '+k; return; }
      p.values=new Map();
      for (const [k,n] of [...p.vs.uniforms,...p.fs.uniforms]) {
        if (p.values.has(k) && p.values.get(k).length !== n) { p.log='Mismatched uniform '+k; return; }
        p.values.set(k,Array(n).fill(0));
      }
      p.names=[...p.vs.attr.keys()];
      p.linked=true; p.log='';
    }
    getProgramParameter(o,k){
      const s=this[STATE], p=state(s,o,WebGLProgram);
      if (p && k===C.LINK_STATUS) return p.linked;
      error(s,C.INVALID_ENUM); return null;
    }
    getProgramInfoLog(o){ return state(this[STATE],o,WebGLProgram)?.log ?? null; }
    useProgram(o){
      const s=this[STATE];
      if (o && !state(s,o,WebGLProgram)?.linked) return error(s,C.INVALID_OPERATION);
      s.program=o;
    }
    deleteProgram(o){ if (o && state(this[STATE],o,WebGLProgram)) o[STATE].deleted=true; }
    getAttribLocation(o,name){ return state(this[STATE],o,WebGLProgram)?.names?.indexOf(str(name)) ?? -1; }
    getUniformLocation(o,name){
      const s=this[STATE], p=state(s,o,WebGLProgram);
      const n=p?.values?.get(name)?.length;
      return n ? object(s,WebGLUniformLocation,{name,n,program:o}) : null;
    }
    createBuffer(){ return object(this[STATE], WebGLBuffer, {data:null, usage:C.STATIC_DRAW, target:0}); }
    isBuffer(o){
      if (o == null) return false;
      if (!(o instanceof WebGLBuffer)) throw new TypeError('Expected WebGLBuffer');
      const b = o[STATE];
      return !!(b && b.owner === this[STATE] && !b.deleted && b.target);
    }
    deleteBuffer(o){
      if (o == null) return;
      if (!(o instanceof WebGLBuffer)) throw new TypeError('Expected WebGLBuffer');
      const s = this[STATE];
      if (o[STATE]?.owner === s && o[STATE].deleted) return;
      const b = state(s,o,WebGLBuffer);
      if (!b) return;
      if (s.bound.get(b.target) === o) s.bound.delete(b.target);
      for (const [i,p] of s.pointers) if (p.buffer === b) s.pointers.delete(i);
      b.deleted = true;
      b.data = null;
    }
    bindBuffer(target,o){
      if (o != null && !(o instanceof WebGLBuffer)) throw new TypeError('Expected WebGLBuffer');
      const s = this[STATE];
      if (target !== C.ARRAY_BUFFER && target !== C.ELEMENT_ARRAY_BUFFER) return error(s,C.INVALID_ENUM);
      if (o != null) {
        const b = state(s,o,WebGLBuffer);
        if (!b) return;
        if (b.target && b.target !== target) return error(s,C.INVALID_OPERATION);
        b.target = target;
      }
      s.bound.set(target,o);
    }
    bufferData(target,data,usage){
      const s = this[STATE], b = boundBuffer(s,target);
      if (!b) return;
      if (![C.STREAM_DRAW,C.STATIC_DRAW,C.DYNAMIC_DRAW].includes(usage)) return error(s,C.INVALID_ENUM);
      if (data == null) return error(s,C.INVALID_VALUE);
      const size = typeof data === 'number' ? data : data.byteLength;
      if (!Number.isFinite(size) || size < 0 || size > 64*1024*1024) return error(s,C.INVALID_VALUE);
      const bytes = typeof data === 'number' ? new G.ArrayBuffer(size) : G.ArrayBuffer.isView(data) ?
        data.buffer.slice(data.byteOffset,data.byteOffset+size) : data.slice(0);
      b.data = new G.DataView(bytes);
      b.usage = usage;
    }
    bufferSubData(target,offset,data){
      const s = this[STATE], b = boundBuffer(s,target);
      if (!b) return;
      if (data instanceof G.ArrayBuffer) data = new G.Uint8Array(data);
      if (!G.ArrayBuffer.isView(data)) throw new TypeError('Expected an ArrayBuffer or view');
      const at = Math.trunc(+offset), size = b.data?.byteLength || 0;
      if (!Number.isFinite(at) || at < 0 || at > size - data.byteLength) return error(s,C.INVALID_VALUE);
      if (data.byteLength) new G.Uint8Array(b.data.buffer).set(
        new G.Uint8Array(data.buffer,data.byteOffset,data.byteLength), at);
    }
    getBufferParameter(target,name){
      const s = this[STATE];
      if (target !== C.ARRAY_BUFFER && target !== C.ELEMENT_ARRAY_BUFFER) {
        error(s,C.INVALID_ENUM);
        return null;
      }
      const b = boundBuffer(s,target);
      if (name === K.GL_C.BUFFER_SIZE) return b?.data?.byteLength || 0;
      if (name === K.GL_C.BUFFER_USAGE) return b?.usage || 0;
      error(s,C.INVALID_ENUM);
      return null;
    }
    enableVertexAttribArray(i){ if (i>=16 || i<0) return error(this[STATE],C.INVALID_VALUE); this[STATE].enabled.add(i); }
    disableVertexAttribArray(i){ this[STATE].enabled.delete(i); }
    vertexAttribPointer(i,size,type,normalized,stride,offset){
      const s=this[STATE], b=state(s,s.bound.get(C.ARRAY_BUFFER),WebGLBuffer);
      if (!b) return;
      if (type!==C.FLOAT && type!==C.UNSIGNED_BYTE) return error(s,C.INVALID_ENUM);
      const bytes=type===C.FLOAT ? 4 : 1;
      if (i<0 || i>=16 || size<1 || size>4 || offset<0 || stride<0 || stride>255) return error(s,C.INVALID_VALUE);
      if (stride%bytes || offset%bytes) return error(s,C.INVALID_OPERATION);
      s.pointers.set(i,{buffer:b,size,bytes,normalized,stride:stride||size*bytes,offset});
    }
    drawArrays(mode,first,count){
      if (first < 0) return error(this[STATE],C.INVALID_VALUE);
      draw(this[STATE],mode,count,i=>i+first);
    }
    drawElements(mode,count,type,offset){
      const s=this[STATE], b=state(s,s.bound.get(C.ELEMENT_ARRAY_BUFFER),WebGLBuffer);
      if (!b) return;
      if (type!==C.UNSIGNED_BYTE && type!==C.UNSIGNED_SHORT) return error(s,C.INVALID_ENUM);
      const bytes=type===C.UNSIGNED_SHORT ? 2 : 1;
      if (!b.data || offset < 0 || offset%bytes || offset+count*bytes > b.data.byteLength) return error(s,C.INVALID_OPERATION);
      draw(s,mode,count,i=>bytes===2 ? b.data.getUint16(offset+2*i,true) : b.data.getUint8(offset+i));
    }
    pixelStorei(name,value){
      const s=this[STATE], gl=K.GL_C;
      name = +name;
      value = +value | 0;
      if (name === gl.PACK_ALIGNMENT || name === gl.UNPACK_ALIGNMENT) {
        if (![1,2,4,8].includes(value)) return error(s,C.INVALID_VALUE);
        if (name === gl.PACK_ALIGNMENT) s.pack = value;
        else s.unpack = value;
      } else if (name === gl.UNPACK_FLIP_Y_WEBGL) s.flip = !!value;
      else if (name === gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL) s.premultiply = !!value;
      else if (name === gl.UNPACK_COLORSPACE_CONVERSION_WEBGL) {
        if (value !== gl.NONE && value !== gl.BROWSER_DEFAULT_WEBGL) return error(s,C.INVALID_VALUE);
        s.colorspace = value;
      } else error(s,C.INVALID_ENUM);
    }
    readPixels(x,y,w,h,format,type,dest){
      const s=this[STATE], c=s.canvas;
      if (format!==C.RGBA || type!==C.UNSIGNED_BYTE) return error(s,C.INVALID_ENUM);
      if (w<0 || h<0) return error(s,C.INVALID_VALUE);
      // Pack each row at the requested alignment, without trailing padding
      // after the last pixel or writes to the gaps between rows.
      const row=w*4, stride=Math.ceil(row/s.pack)*s.pack;
      const required=row*h+Math.max(0,h-1)*(stride-row);
      if (!(dest instanceof G.Uint8Array) || dest.length<required) return error(s,C.INVALID_OPERATION);
      if (c.id<0 || !w || !h) return;
      const pixels=new G.Uint8Array(w*h*4);
      $.getPixels(c.id,pixels.buffer,w,[x,c.h-y-h,0,0,w,h]);
      for (let i=0; i<h; i++) dest.set(pixels.subarray((h-i-1)*row,(h-i)*row),i*stride);
    }
  }
  for (let i=1;i<=4;i++) {
    WebGLRenderingContext.prototype['uniform'+i+'f']=function(loc,...v){ upload(this[STATE],loc,v.slice(0,i)); };
    WebGLRenderingContext.prototype['uniform'+i+'fv']=function(loc,v){ upload(this[STATE],loc,Array.from(v).slice(0,i)); };
  }
  for (const [name,value] of Object.entries(C)) {
    for (const o of [WebGLRenderingContext,WebGLRenderingContext.prototype]) Object.defineProperty(o,name,{value,enumerable:true});
  }
  for (const cls of [WebGLRenderingContext,WebGLBuffer,WebGLProgram,WebGLShader,WebGLUniformLocation]) tag(cls,cls.name);
  K.GL1_STATE = STATE;
  K.GL1_DRIVER = $.symbol('WebGL 1 driver');
  K.createGL=(owner,canvas,options)=>{
    const x=Object.create(WebGLRenderingContext.prototype);
    // Use the same GLES service for texture uploads, shader compilation
    // and drawing. Keep the in-process triangle renderer for lean builds.
    const driver = K.createGL2(owner,canvas,options);
    if (driver) {
      canvas.gl = canvas.gl2;
      canvas.gl.webgl1 = true;
      hide(x,STATE,canvas.gl);
      hide(x,K.GL1_DRIVER,driver);
      return x;
    }
    canvas.gl=hide(x,STATE,{owner,canvas,alpha:options?.alpha!==false,enabled:new Set(),pointers:new Map(),bound:new Map(),
      pack:4,unpack:4,flip:false,premultiply:false,colorspace:K.GL_C.BROWSER_DEFAULT_WEBGL,
      error:0,program:null,viewport:[0,0,canvas.w,canvas.h],clear:[0,0,0,0],colorSpace:'srgb',unpackColorSpace:'srgb'});
    return x;
  };
  K.resetGL=c=>{ if (!c.gl.alpha && c.id>=0) $.triangles(c.id,[0,0,0,1]); };
})();
