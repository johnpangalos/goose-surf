// Complete WebGL1/WebGL2 WebIDL inheritance, constants and method signatures.
(() => {
  K.initWebGL2();
  const LABEL = $.symbol('webgl label');
  const checkGLObj = o => {
    if (!o || typeof o !== 'object' || !(o instanceof WebGLObject) || (!o[K.GL1_STATE] && !o[K.GL2_STATE]))
      throw new TypeError('Illegal invocation');
    return o;
  };
  class WebGLObject {
    constructor() { illegal(); }
    get label() { return checkGLObj(this)[LABEL] ?? ''; }
    set label(v) { hide(checkGLObj(this), LABEL, str(v)); }
  }
  tag(WebGLObject, 'WebGLObject');
  for (const n of ['WebGLQuery', 'WebGLSync', 'WebGLTransformFeedback']) {
    const cls = ({ [n]: class extends WebGLObject { constructor() { illegal(); } } })[n];
    tag(cls, n);
  }
  for (const n of ['WebGLBuffer', 'WebGLFramebuffer', 'WebGLProgram', 'WebGLRenderbuffer', 'WebGLShader', 'WebGLTexture', 'WebGLSampler', 'WebGLVertexArrayObject']) {
    const cls = G[n];
    if (cls) {
      Object.setPrototypeOf(cls, WebGLObject);
      Object.setPrototypeOf(cls.prototype, WebGLObject.prototype);
    }
  }
  subEvent('WebGLContextEvent', Event, { statusMessage: '' });

  // Copy all WebGL1 constants onto WebGLRenderingContext and its prototype.
  const C = K.GL_C;
  const gl1 = G.WebGLRenderingContext, gl2 = G.WebGL2RenderingContext;
  for (const name of Object.keys(C)) {
    const value = C[name];
    for (const o of [gl1, gl1.prototype]) {
      if (!(name in o)) Object.defineProperty(o, name, { value, enumerable: true });
    }
    if (name === 'BROWSER_DEFAULT_WEBGL') break;
  }
  for (const o of [gl1, gl1.prototype]) {
    if (!('RGBA8' in o)) Object.defineProperty(o, 'RGBA8', { value: C.RGBA8, enumerable: true });
  }

  const GL1_METHODS = 'activeTexture:1 attachShader:2 bindAttribLocation:3 bindBuffer:2 bindFramebuffer:2 bindRenderbuffer:2 bindTexture:2 blendColor:4 blendEquation:1 blendEquationSeparate:2 blendFunc:2 blendFuncSeparate:4 bufferData:3 bufferSubData:3 checkFramebufferStatus:1 clear:1 clearColor:4 clearDepth:1 clearStencil:1 colorMask:4 compileShader:1 compressedTexImage2D:7 compressedTexSubImage2D:8 copyTexImage2D:8 copyTexSubImage2D:8 createBuffer:0 createFramebuffer:0 createProgram:0 createRenderbuffer:0 createShader:1 createTexture:0 cullFace:1 deleteBuffer:1 deleteFramebuffer:1 deleteProgram:1 deleteRenderbuffer:1 deleteShader:1 deleteTexture:1 depthFunc:1 depthMask:1 depthRange:2 detachShader:2 disable:1 disableVertexAttribArray:1 drawArrays:3 drawElements:4 drawingBufferStorage:3 enable:1 enableVertexAttribArray:1 finish:0 flush:0 framebufferRenderbuffer:4 framebufferTexture2D:5 frontFace:1 generateMipmap:1 getActiveAttrib:2 getActiveUniform:2 getAttachedShaders:1 getAttribLocation:2 getBufferParameter:2 getContextAttributes:0 getError:0 getExtension:1 getFramebufferAttachmentParameter:3 getParameter:1 getProgramInfoLog:1 getProgramParameter:2 getRenderbufferParameter:2 getShaderInfoLog:1 getShaderParameter:2 getShaderPrecisionFormat:2 getShaderSource:1 getSupportedExtensions:0 getTexParameter:2 getUniform:2 getUniformLocation:2 getVertexAttrib:2 getVertexAttribOffset:2 hint:2 isBuffer:1 isContextLost:0 isEnabled:1 isFramebuffer:1 isProgram:1 isRenderbuffer:1 isShader:1 isTexture:1 lineWidth:1 linkProgram:1 pixelStorei:2 polygonOffset:2 readPixels:7 renderbufferStorage:4 sampleCoverage:2 scissor:4 shaderSource:2 stencilFunc:3 stencilFuncSeparate:4 stencilMask:1 stencilMaskSeparate:2 stencilOp:3 stencilOpSeparate:4 texImage2D:6 texParameterf:3 texParameteri:3 texSubImage2D:7 uniform1f:2 uniform1fv:2 uniform1i:2 uniform1iv:2 uniform2f:3 uniform2fv:2 uniform2i:3 uniform2iv:2 uniform3f:4 uniform3fv:2 uniform3i:4 uniform3iv:2 uniform4f:5 uniform4fv:2 uniform4i:5 uniform4iv:2 uniformMatrix2fv:3 uniformMatrix3fv:3 uniformMatrix4fv:3 useProgram:1 validateProgram:1 vertexAttrib1f:2 vertexAttrib1fv:2 vertexAttrib2f:3 vertexAttrib2fv:2 vertexAttrib3f:4 vertexAttrib3fv:2 vertexAttrib4f:5 vertexAttrib4fv:2 vertexAttribPointer:6 viewport:4';
  const GL2_EXTRA = 'beginQuery:2 beginTransformFeedback:1 bindBufferBase:3 bindBufferRange:5 bindSampler:2 bindTransformFeedback:2 bindVertexArray:1 blitFramebuffer:10 clearBufferfi:4 clearBufferfv:3 clearBufferiv:3 clearBufferuiv:3 clientWaitSync:3 compressedTexImage3D:8 compressedTexSubImage3D:10 copyBufferSubData:5 copyTexSubImage3D:9 createQuery:0 createSampler:0 createTransformFeedback:0 createVertexArray:0 deleteQuery:1 deleteSampler:1 deleteSync:1 deleteTransformFeedback:1 deleteVertexArray:1 drawArraysInstanced:4 drawBuffers:1 drawElementsInstanced:5 drawRangeElements:6 endQuery:1 endTransformFeedback:0 fenceSync:2 framebufferTextureLayer:5 getActiveUniformBlockName:2 getActiveUniformBlockParameter:3 getActiveUniforms:3 getBufferSubData:3 getFragDataLocation:2 getIndexedParameter:2 getInternalformatParameter:3 getQuery:2 getQueryParameter:2 getSamplerParameter:2 getSyncParameter:2 getTransformFeedbackVarying:2 getUniformBlockIndex:2 getUniformIndices:2 invalidateFramebuffer:2 invalidateSubFramebuffer:6 isQuery:1 isSampler:1 isSync:1 isTransformFeedback:1 isVertexArray:1 pauseTransformFeedback:0 readBuffer:1 renderbufferStorageMultisample:5 resumeTransformFeedback:0 samplerParameterf:3 samplerParameteri:3 texImage3D:10 texStorage2D:5 texStorage3D:6 texSubImage3D:11 transformFeedbackVaryings:3 uniform1ui:2 uniform1uiv:2 uniform2ui:3 uniform2uiv:2 uniform3ui:4 uniform3uiv:2 uniform4ui:5 uniform4uiv:2 uniformBlockBinding:3 uniformMatrix2x3fv:3 uniformMatrix2x4fv:3 uniformMatrix3x2fv:3 uniformMatrix3x4fv:3 uniformMatrix4x2fv:3 uniformMatrix4x3fv:3 vertexAttribDivisor:2 vertexAttribI4i:5 vertexAttribI4iv:2 vertexAttribI4ui:5 vertexAttribI4uiv:2 vertexAttribIPointer:5 waitSync:3';
  const finalizeGL = (proto, sym, entries) => {
    const check = t => { if (!t || !t[sym]) throw new TypeError('Illegal invocation'); return t[sym]; };
    Object.defineProperties(proto, Object.getOwnPropertyDescriptors({
      get drawingBufferFormat() { check(this); return C.RGBA8; },
      get drawingBufferColorSpace() { return check(this).colorSpace || 'srgb'; },
      set drawingBufferColorSpace(v) { const s = check(this); v = str(v); if (v === 'srgb' || v === 'display-p3') s.colorSpace = v; },
      get unpackColorSpace() { return check(this).unpackColorSpace || 'srgb'; },
      set unpackColorSpace(v) { const s = check(this); v = str(v); if (v === 'srgb' || v === 'display-p3') s.unpackColorSpace = v; },
    }));
    for (const item of entries.split(' ')) {
      const [name, lenStr] = item.split(':'), req = +lenStr;
      const orig = proto[name];
      const native = sym === K.GL1_STATE && gl2.prototype[name];
      const wrapped = { [name](...args) {
        check(this);
        if (args.length < req) throw new TypeError(`Failed to execute '${name}': ${req} arguments required, but only ${args.length} present.`);
        if (native && this[K.GL1_DRIVER]) return native.apply(this[K.GL1_DRIVER], args);
        return orig ? orig.apply(this, args) : (name.startsWith('is') ? false : name.startsWith('get') || name.startsWith('create') || name === 'fenceSync' ? null : undefined);
      } }[name];
      Object.defineProperty(wrapped, 'length', { value: req, configurable: true });
      Object.defineProperty(proto, name, { value: wrapped, writable: true, enumerable: true, configurable: true });
    }
  };
  finalizeGL(gl1.prototype, K.GL1_STATE, GL1_METHODS);
  finalizeGL(gl2.prototype, K.GL2_STATE, GL1_METHODS + ' ' + GL2_EXTRA);
})();

// Stamp realm window onto prototypes whose factory methods return realm-scoped objects.
for (const cls of [G.Node, G.DOMImplementation, G.Range, G.CanvasRenderingContext2D, G.Response, G.Request, G.Blob]) {
  if (cls) hide(cls.prototype, REALM_WIN, G);
}

// View Transitions level 1: the ViewTransition interface. Scripts cannot
// construct one; Document.startViewTransition() makes them through K.startViewTransition.
(() => {
  const STATE = $.symbol('view transition');
  const of = t => { if (!t || !t[STATE]) throw new TypeError('Illegal invocation'); return t[STATE]; };
  class ViewTransition {
    constructor() { illegal(); }
    get updateCallbackDone() { return of(this).updateCallbackDone; }
    get ready() { return of(this).ready; }
    get finished() { return of(this).finished; }
    skipTransition() { of(this); }
  }
  tag(ViewTransition, 'ViewTransition');
  K.startViewTransition = cb => {
    // The engine paints no transition effects, so the update callback is the whole transition.
    // `run` runs the callback and is handled by the three derived promises below. updateCallbackDone
    // gets no handler of its own, so a callback that throws reports unhandledrejection as it did before.
    const run = Promise.resolve().then(cb);
    const done = run.then(() => {});
    const ready = run.then(() => {}), finished = run.then(() => {});
    // Per spec, ready and finished are marked handled.
    ready.catch(() => {}); finished.catch(() => {});
    const t = Object.create(ViewTransition.prototype);
    hide(t, STATE, { updateCallbackDone: done, ready, finished });
    return t;
  };
})();

// Some interface members are installed after the class is exposed.
for (const proto of PLATFORM) $.interfaceNames(proto);
