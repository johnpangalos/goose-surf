/* Offscreen GLES for the optional WebGL 2 backend. The factory gives each
   page its own process. The renderer has its own syscall policy for
   software shaders. It has no filesystem or network access during use. */
#define _GNU_SOURCE
#include "graphics.h"
#include <dirent.h>
#include <limits.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <GLES3/gl3.h>
#include <GLES2/gl2ext.h>

enum { LIMIT = 16, MAX_DIM = 8192 };
static EGLDisplay display;
static EGLConfig configs[8];
static PFNGLCLEARTEXIMAGEEXTPROC clear_texture;
typedef struct {
  EGLConfig config;
  EGLContext context;
  EGLSurface surface;
  int width, height, alpha, premultiplied;
  GLenum error;
} Context;
static Context contexts[LIMIT];
static Context *current;

static int attach(Context *c, int w, int h) {
  if (w < 1 || h < 1 || w > MAX_DIM || h > MAX_DIM || (uint64_t)w * h * 4 > GL_DATA_LIMIT) return 0;
  EGLint opts[] = {EGL_WIDTH, w, EGL_HEIGHT, h, EGL_NONE};
  EGLSurface s = eglCreatePbufferSurface(display, c->config, opts);
  if (!s) return 0;
  if (!eglMakeCurrent(display, s, s, c->context)) {
    eglDestroySurface(display, s);
    return 0;
  }
  if (c->surface) eglDestroySurface(display, c->surface);
  c->surface = s;
  c->width = w;
  c->height = h;
  current = c;
  return 1;
}
static void release(Context *c) {
  if (c == current) {
    eglMakeCurrent(display, EGL_NO_SURFACE, EGL_NO_SURFACE, EGL_NO_CONTEXT);
    current = NULL;
  }
  if (c->context) eglDestroyContext(display, c->context);
  if (c->surface) eglDestroySurface(display, c->surface);
  *c = (Context){0};
}
static int create(int w, int h, int flags, int premultiplied) {
  for (int i = 0; i < LIMIT; i++) {
    Context *c = &contexts[i];
    if (c->context) continue;
    EGLint opts[] = {EGL_CONTEXT_CLIENT_VERSION, 3, EGL_CONTEXT_OPENGL_ROBUST_ACCESS_EXT, EGL_TRUE, EGL_NONE};
    c->config = configs[flags & 7];
    if (!c->config) return 0;
    c->context = eglCreateContext(display, c->config, EGL_NO_CONTEXT, opts);
    if (!c->context || !attach(c, w, h)) {
      release(c);
      return 0;
    }
    c->alpha = flags & 1;
    c->premultiplied = premultiplied;
    glClearColor(0, 0, 0, c->alpha ? 0 : 1);
    glClear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT | GL_STENCIL_BUFFER_BIT);
    glClearColor(0, 0, 0, 0);
    return i + 1;
  }
  return 0;
}

int ks_graphics_prepare(void) {
  /* Keep the display independent of the desktop and require the software
     renderer. Disable worker threads and the on-disk shader cache. */
  setenv("__EGL_VENDOR_LIBRARY_FILENAMES", "/usr/share/glvnd/egl_vendor.d/50_mesa.json", 1);
  setenv("LIBGL_ALWAYS_SOFTWARE", "1", 1);
  setenv("GALLIUM_DRIVER", "llvmpipe", 1);
  setenv("LP_NUM_THREADS", "0", 1);
  setenv("MESA_SHADER_CACHE_DISABLE", "true", 1);
  display = eglGetPlatformDisplay(EGL_PLATFORM_SURFACELESS_MESA, EGL_DEFAULT_DISPLAY, NULL);
  if (display == EGL_NO_DISPLAY || !eglInitialize(display, NULL, NULL) || !eglBindAPI(EGL_OPENGL_ES_API))
    return 0;
  /* Choose formats before accepting commands. The software drawing buffer
     is single-sampled. Report that even if the caller requested antialiasing. */
  for (int flags = 0; flags < 8; flags++) {
    const EGLint attr[] = {EGL_RENDERABLE_TYPE,
                           EGL_OPENGL_ES3_BIT,
                           EGL_SURFACE_TYPE,
                           EGL_PBUFFER_BIT,
                           EGL_RED_SIZE,
                           8,
                           EGL_GREEN_SIZE,
                           8,
                           EGL_BLUE_SIZE,
                           8,
                           EGL_ALPHA_SIZE,
                           (flags & 1) ? 8 : 0,
                           EGL_DEPTH_SIZE,
                           (flags & 2) ? 24 : 0,
                           EGL_STENCIL_SIZE,
                           (flags & 4) ? 8 : 0,
                           EGL_SAMPLES,
                           0,
                           EGL_NONE};
    EGLint n = 0;
    if (!eglChooseConfig(display, attr, configs + flags, 1, &n) || !n) {
      configs[flags] = NULL;
    }
  }
  if (!create(1, 1, 3, 1)) return 0;
  const char *name = (const char *)glGetString(GL_RENDERER);
  int ok = name && !strncmp(name, "llvmpipe", 8);
  const char *extensions = (const char *)glGetString(GL_EXTENSIONS);
  clear_texture = (PFNGLCLEARTEXIMAGEEXTPROC)eglGetProcAddress("glClearTexImageEXT");
  ok = ok && clear_texture && extensions && strstr(extensions, "GL_EXT_clear_texture") &&
       strstr(extensions, "GL_KHR_robust_buffer_access_behavior");
  release(current);
  DIR *dir = opendir("/proc/self/task");
  if (!dir) return 0;
  int threads = 0;
  struct dirent *entry;
  while ((entry = readdir(dir)))
    if (entry->d_name[0] != '.') threads++;
  closedir(dir);
  return ok && threads == 1;
}

static int scalar(double v) {
  if (!isfinite(v) || v < INT32_MIN || v > UINT32_MAX) return 0;
  return (int32_t)(uint32_t)(int64_t)v;
}
static int64_t invalid(GLenum code) {
  if (!current->error) current->error = code;
  return -1;
}
static int pixel_size(GLenum format, GLenum type) {
  int n;
  switch (format) {
  case GL_RED:
  case GL_RED_INTEGER:
  case GL_ALPHA:
  case GL_LUMINANCE:
  case GL_DEPTH_COMPONENT:
    n = 1;
    break;
  case GL_RG:
  case GL_RG_INTEGER:
  case GL_LUMINANCE_ALPHA:
    n = 2;
    break;
  case GL_RGB:
  case GL_RGB_INTEGER:
    n = 3;
    break;
  case GL_RGBA:
  case GL_RGBA_INTEGER:
  case GL_DEPTH_STENCIL:
    n = 4;
    break;
  default:
    return 0;
  }
  switch (type) {
  case GL_BYTE:
  case GL_UNSIGNED_BYTE:
    return n;
  case GL_SHORT:
  case GL_UNSIGNED_SHORT:
  case GL_HALF_FLOAT:
    return 2 * n;
  case GL_INT:
  case GL_UNSIGNED_INT:
  case GL_FLOAT:
    return 4 * n;
  case GL_UNSIGNED_SHORT_4_4_4_4:
  case GL_UNSIGNED_SHORT_5_5_5_1:
  case GL_UNSIGNED_SHORT_5_6_5:
    return 2;
  case GL_UNSIGNED_INT_2_10_10_10_REV:
  case GL_UNSIGNED_INT_10F_11F_11F_REV:
  case GL_UNSIGNED_INT_5_9_9_9_REV:
  case GL_UNSIGNED_INT_24_8:
    return 4;
  case GL_FLOAT_32_UNSIGNED_INT_24_8_REV:
    return 8;
  default:
    return 0;
  }
}
static int extent(int w, int h, int depth) {
  return w >= 0 && h >= 0 && depth >= 0 && w <= MAX_DIM && h <= MAX_DIM && depth <= MAX_DIM &&
         (uint64_t)w * h * depth <= GL_DATA_LIMIT / 4;
}
/* This backend only admits tightly described client transfers. Pixel store
   state that introduces additional skips cannot change a buffer's extent. */
static size_t image_bytes(int w, int h, int d, GLenum format, GLenum type, int readback) {
  int bpp = pixel_size(format, type);
  if (!extent(w, h, d) || !bpp) return SIZE_MAX;
  if (!w || !h || !d) return 0;
  GLint a = 4;
  glGetIntegerv(readback ? GL_PACK_ALIGNMENT : GL_UNPACK_ALIGNMENT, &a);
  size_t row = (size_t)bpp * w, stride = (row + a - 1) & ~(size_t)(a - 1);
  return (h * (size_t)d - 1) * stride + row;
}
static int64_t present(Context *c, uint8_t *out, size_t cap, uint64_t *size) {
  size_t row = c->width * 4, bytes = row * c->height;
  if (bytes != cap) return invalid(GL_INVALID_VALUE);
  GLint old, align;
  glGetIntegerv(GL_READ_FRAMEBUFFER_BINDING, &old);
  glGetIntegerv(GL_PACK_ALIGNMENT, &align);
  glBindFramebuffer(GL_READ_FRAMEBUFFER, 0);
  glPixelStorei(GL_PACK_ALIGNMENT, 1);
  glReadPixels(0, 0, c->width, c->height, GL_RGBA, GL_UNSIGNED_BYTE, out);
  glPixelStorei(GL_PACK_ALIGNMENT, align);
  glBindFramebuffer(GL_READ_FRAMEBUFFER, old);
  uint8_t swap[MAX_DIM * 4];
  for (int y = 0; y < c->height / 2; y++) {
    uint8_t *a = out + y * row, *b = out + (c->height - 1 - y) * row;
    memcpy(swap, a, row);
    memcpy(a, b, row);
    memcpy(b, swap, row);
  }
  if (!c->alpha) {
    for (size_t i = 3; i < bytes; i += 4) out[i] = 255;
  } else if (c->premultiplied) {
    for (size_t i = 0; i < bytes; i += 4) {
      unsigned a = out[i + 3];
      if (a == 255) continue;
      for (int j = 0; j < 3; j++) {
        unsigned v = a ? (out[i + j] * 255 + a / 2) / a : 0;
        out[i + j] = v > 255 ? 255 : v;
      }
    }
  }
  *size = bytes;
  return 0;
}
static int64_t answer(void *dst, size_t cap, uint64_t *size, const void *src, size_t len) {
  if (len > cap) return invalid(GL_INVALID_VALUE);
  if (len) memcpy(dst, src, len);
  *size = len;
  return len;
}
#define IS(name) (!strcmp(m->op, #name))
#define I(i) scalar(m->args[i])
#define F(i) ((float)m->args[i])
static int64_t command(const struct graphics_message *m, uint8_t *data, uint8_t *out, uint64_t *size) {
  const size_t len = m->size, cap = m->capacity;
  if (IS(create)) return create(I(0), I(1), I(2), I(3));
  if (!m->context || m->context > LIMIT) return -1;
  Context *c = &contexts[m->context - 1];
  if (!c->context) return -1;
  if (c != current) {
    if (!eglMakeCurrent(display, c->surface, c->surface, c->context)) return -1;
    current = c;
  }
  if (IS(resize)) {
    if (!attach(c, I(0), I(1))) return 0;
    GLint fb = 0, front = 0, back = 0, draw = 0;
    GLboolean color[4], depth, scissor = glIsEnabled(GL_SCISSOR_TEST);
    glGetIntegerv(GL_DRAW_FRAMEBUFFER_BINDING, &fb);
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, 0);
    glGetIntegerv(GL_DRAW_BUFFER0, &draw);
    GLenum output = GL_BACK, previous = draw;
    glDrawBuffers(1, &output);
    glGetBooleanv(GL_COLOR_WRITEMASK, color);
    glGetBooleanv(GL_DEPTH_WRITEMASK, &depth);
    glGetIntegerv(GL_STENCIL_WRITEMASK, &front);
    glGetIntegerv(GL_STENCIL_BACK_WRITEMASK, &back);
    glDisable(GL_SCISSOR_TEST);
    glColorMask(1, 1, 1, 1);
    glDepthMask(1);
    glStencilMask(~0u);
    GLfloat blank[4] = {0, 0, 0, c->alpha ? 0 : 1};
    glClearBufferfv(GL_COLOR, 0, blank);
    glClearBufferfi(GL_DEPTH_STENCIL, 0, 1.0f, 0);
    glColorMask(color[0], color[1], color[2], color[3]);
    glDepthMask(depth);
    glStencilMaskSeparate(GL_FRONT, front);
    glStencilMaskSeparate(GL_BACK, back);
    if (scissor) glEnable(GL_SCISSOR_TEST);
    glDrawBuffers(1, &previous);
    glBindFramebuffer(GL_DRAW_FRAMEBUFFER, fb);
    return 1;
  }
  if (IS(release)) {
    release(c);
    return 0;
  }
  if (IS(present)) return present(c, out, cap, size);
  if (IS(getError)) {
    if (c->error) {
      int err = c->error;
      c->error = 0;
      return err;
    }
    return glGetError();
  }
  if (IS(getString)) {
    const char *str = (const char *)glGetString(I(0));
    return str ? answer(out, cap, size, str, strlen(str)) : -1;
  }
  if (IS(getInteger)) {
    /* Variable-length lists have separate APIs. */
    if (I(0) == GL_COMPRESSED_TEXTURE_FORMATS || I(0) == GL_SHADER_BINARY_FORMATS ||
        I(0) == GL_PROGRAM_BINARY_FORMATS)
      return invalid(GL_INVALID_ENUM);
    GLint v[16] = {};
    glGetIntegerv(I(0), v);
    if (I(0) == GL_MAX_TEXTURE_SIZE || I(0) == GL_MAX_CUBE_MAP_TEXTURE_SIZE ||
        I(0) == GL_MAX_RENDERBUFFER_SIZE) {
      if (v[0] > MAX_DIM) v[0] = MAX_DIM;
    }
    if (!cap) return v[0];
    return cap <= sizeof v ? answer(out, cap, size, v, cap) : invalid(GL_INVALID_VALUE);
  }
  if (IS(getFloat)) {
    if (I(0) == GL_COMPRESSED_TEXTURE_FORMATS || I(0) == GL_SHADER_BINARY_FORMATS ||
        I(0) == GL_PROGRAM_BINARY_FORMATS)
      return invalid(GL_INVALID_ENUM);
    GLfloat v[16] = {};
    glGetFloatv(I(0), v);
    return cap <= sizeof v ? answer(out, cap, size, v, cap) : invalid(GL_INVALID_VALUE);
  }
  if (IS(getShaderPrecisionFormat)) {
    GLint v[3] = {};
    glGetShaderPrecisionFormat(I(0), I(1), v, v + 2);
    return answer(out, cap, size, v, sizeof v);
  }
  if (IS(createShader)) return glCreateShader(I(0));
  if (IS(createProgram)) return glCreateProgram();
  if (IS(shaderSource)) {
    const char *source = (const char *)data;
    glShaderSource(I(0), 1, &source, NULL);
    return 0;
  }
  if (IS(getProgramParameter) || IS(getShaderParameter)) {
    GLint v[4] = {};
    if (IS(getProgramParameter)) {
      switch (I(1)) {
      case GL_DELETE_STATUS:
      case GL_LINK_STATUS:
      case GL_VALIDATE_STATUS:
      case GL_ATTACHED_SHADERS:
      case GL_ACTIVE_ATTRIBUTES:
      case GL_ACTIVE_UNIFORMS:
      case GL_ACTIVE_UNIFORM_BLOCKS:
      case GL_TRANSFORM_FEEDBACK_BUFFER_MODE:
      case GL_TRANSFORM_FEEDBACK_VARYINGS:
        break;
      default:
        return invalid(GL_INVALID_ENUM);
      }
      glGetProgramiv(I(0), I(1), v);
    } else {
      if (I(1) != GL_DELETE_STATUS && I(1) != GL_COMPILE_STATUS && I(1) != GL_SHADER_TYPE)
        return invalid(GL_INVALID_ENUM);
      glGetShaderiv(I(0), I(1), v);
    }
    return v[0];
  }
  if (IS(getProgramInfoLog) || IS(getShaderInfoLog)) {
    GLsizei n = 0;
    if (!cap) return -1;
    if (IS(getProgramInfoLog))
      glGetProgramInfoLog(I(0), cap, &n, (char *)out);
    else
      glGetShaderInfoLog(I(0), cap, &n, (char *)out);
    *size = n;
    return n;
  }
  if (IS(getActiveUniform) || IS(getActiveAttrib)) {
    if (cap < 64) return -1;
    GLsizei n = 0;
    GLint count = 0;
    GLenum type = 0;
    char *name = (char *)out + 48;
    if (IS(getActiveUniform))
      glGetActiveUniform(I(0), I(1), cap - 48, &n, &count, &type, name);
    else
      glGetActiveAttrib(I(0), I(1), cap - 48, &n, &count, &type, name);
    if (!n) return -1;
    int header = snprintf((char *)out, 48, "%d %u ", count, type);
    memmove(out + header, name, n);
    *size = header + n;
    return header + n;
  }
  if (IS(getAttribLocation)) return glGetAttribLocation(I(0), (char *)data);
  if (IS(getUniformLocation)) return glGetUniformLocation(I(0), (char *)data);
  if (IS(getFragDataLocation)) return glGetFragDataLocation(I(0), (char *)data);
  if (IS(bindAttribLocation))
    glBindAttribLocation(I(0), I(1), (char *)data);
  else if (IS(attachShader))
    glAttachShader(I(0), I(1));
  else if (IS(detachShader))
    glDetachShader(I(0), I(1));
  else if (IS(compileShader))
    glCompileShader(I(0));
  else if (IS(linkProgram))
    glLinkProgram(I(0));
  else if (IS(useProgram))
    glUseProgram(I(0));
  else if (IS(validateProgram))
    glValidateProgram(I(0));
  else if (IS(deleteProgram))
    glDeleteProgram(I(0));
  else if (IS(deleteShader))
    glDeleteShader(I(0));
#define OBJECT(type)                                                                                         \
  else if (IS(create##type)) {                                                                               \
    GLuint id = 0;                                                                                           \
    glGen##type##s(1, &id);                                                                                  \
    return id;                                                                                               \
  }                                                                                                          \
  else if (IS(delete##type)) {                                                                               \
    GLuint id = I(0);                                                                                        \
    glDelete##type##s(1, &id);                                                                               \
  }                                                                                                          \
  else if (IS(is##type)) return glIs##type(I(0));
  OBJECT(Buffer)
  OBJECT(Texture)
  OBJECT(Renderbuffer)
  OBJECT(Framebuffer)
  OBJECT(VertexArray)
  OBJECT(Sampler)
#undef OBJECT
  else if (IS(isProgram)) return glIsProgram(I(0));
  else if (IS(isShader)) return glIsShader(I(0));
  else if (IS(bindBuffer)) {
    if (I(0) == GL_PIXEL_PACK_BUFFER || I(0) == GL_PIXEL_UNPACK_BUFFER) return invalid(GL_INVALID_ENUM);
    glBindBuffer(I(0), I(1));
  }
  else if (IS(bufferData)) {
    if (I(1) < 0 || (uint32_t)I(1) > GL_DATA_LIMIT || (len && len != (uint32_t)I(1)))
      return invalid(GL_INVALID_VALUE);
    if (!len && I(1)) {
      void *zero = calloc(I(1), 1);
      if (!zero) return invalid(GL_OUT_OF_MEMORY);
      glBufferData(I(0), I(1), zero, I(2));
      free(zero);
    } else
      glBufferData(I(0), I(1), data, I(2));
  }
  else if (IS(bufferSubData)) glBufferSubData(I(0), I(1), len, data);
  else if (IS(copyBufferSubData)) glCopyBufferSubData(I(0), I(1), I(2), I(3), I(4));
  else if (IS(getBufferParameter)) {
    GLint n = 0;
    glGetBufferParameteriv(I(0), I(1), &n);
    return n;
  }
  else if (IS(getBufferSubData)) {
    if (cap) {
      void *p = glMapBufferRange(I(0), I(1), cap, GL_MAP_READ_BIT);
      if (!p) return -1;
      memcpy(out, p, cap);
      glUnmapBuffer(I(0));
      *size = cap;
    }
  }
  else if (IS(bindVertexArray)) glBindVertexArray(I(0));
  else if (IS(vertexAttribPointer) || IS(vertexAttribIPointer)) {
    GLint bound = 0;
    glGetIntegerv(GL_ARRAY_BUFFER_BINDING, &bound);
    if (!bound || I(5) < 0 || I(4) < 0 || I(4) > 255) return invalid(GL_INVALID_OPERATION);
    const void *offset = (const void *)(uintptr_t)I(5);
    if (IS(vertexAttribPointer))
      glVertexAttribPointer(I(0), I(1), I(2), I(3), I(4), offset);
    else
      glVertexAttribIPointer(I(0), I(1), I(2), I(4), offset);
  }
  else if (IS(vertexAttribDivisor)) glVertexAttribDivisor(I(0), I(1));
  else if (IS(enableVertexAttribArray)) glEnableVertexAttribArray(I(0));
  else if (IS(disableVertexAttribArray)) glDisableVertexAttribArray(I(0));
  else if (IS(vertexAttrib4f)) glVertexAttrib4f(I(0), F(1), F(2), F(3), F(4));
  else if (IS(drawElements) || IS(drawElementsInstanced)) {
    GLint bound = 0, bytes = 0;
    glGetIntegerv(GL_ELEMENT_ARRAY_BUFFER_BINDING, &bound);
    if (!bound) return invalid(GL_INVALID_OPERATION);
    glGetBufferParameteriv(GL_ELEMENT_ARRAY_BUFFER, GL_BUFFER_SIZE, &bytes);
    int s = I(2) == GL_UNSIGNED_BYTE ? 1 : I(2) == GL_UNSIGNED_SHORT ? 2 : I(2) == GL_UNSIGNED_INT ? 4 : 0;
    if (!s || I(1) < 0 || I(3) < 0 || I(3) % s || I(3) + (int64_t)s * I(1) > bytes)
      return invalid(GL_INVALID_OPERATION);
    const void *offset = (const void *)(uintptr_t)I(3);
    if (IS(drawElements))
      glDrawElements(I(0), I(1), I(2), offset);
    else
      glDrawElementsInstanced(I(0), I(1), I(2), offset, I(4));
  }
  else if (IS(drawArrays)) glDrawArrays(I(0), I(1), I(2));
  else if (IS(drawArraysInstanced)) glDrawArraysInstanced(I(0), I(1), I(2), I(3));
  else if (IS(drawBuffers)) {
    if (len > 32 * sizeof(GLenum) || len % sizeof(GLenum)) return invalid(GL_INVALID_VALUE);
    glDrawBuffers(len / sizeof(GLenum), (GLenum *)data);
  }
  else if (IS(uniform)) {
    int width = I(2), type = I(1);
    if (width < 1 || width > 4 || len % (width * 4)) return invalid(GL_INVALID_VALUE);
    int count = len / (width * 4), loc = I(0);
#define UPLOAD(n)                                                                                            \
  if (width == n) {                                                                                          \
    if (type == GL_INT)                                                                                      \
      glUniform##n##iv(loc, count, (GLint *)data);                                                           \
    else if (type == GL_UNSIGNED_INT)                                                                        \
      glUniform##n##uiv(loc, count, (GLuint *)data);                                                         \
    else                                                                                                     \
      glUniform##n##fv(loc, count, (GLfloat *)data);                                                         \
  }
    UPLOAD(1)
    UPLOAD(2)
    UPLOAD(3)
    UPLOAD(4)
#undef UPLOAD
  }
  else if (IS(uniformMatrix)) {
    int w = I(1), h = I(2);
    if (w < 2 || w > 4 || h < 2 || h > 4 || len % (w * h * 4)) return invalid(GL_INVALID_VALUE);
    int count = len / (w * h * 4), loc = I(0);
#define MATRIX(x, y, suffix)                                                                                 \
  if (w == x && h == y) glUniformMatrix##suffix##fv(loc, count, GL_FALSE, (GLfloat *)data);
    MATRIX(2, 2, 2)
    MATRIX(3, 3, 3) MATRIX(4, 4, 4) MATRIX(2, 3, 2x3) MATRIX(3, 2, 3x2) MATRIX(3, 4, 3x4) MATRIX(4, 3, 4x3)
        MATRIX(2, 4, 2x4) MATRIX(4, 2, 4x2)
#undef MATRIX
  }
  else if (IS(activeTexture)) glActiveTexture(I(0));
  else if (IS(bindTexture)) glBindTexture(I(0), I(1));
  else if (IS(texParameteri)) glTexParameteri(I(0), I(1), I(2));
  else if (IS(texParameterf)) glTexParameterf(I(0), I(1), F(2));
  else if (IS(generateMipmap)) glGenerateMipmap(I(0));
  else if (IS(bindSampler)) glBindSampler(I(0), I(1));
  else if (IS(samplerParameteri)) glSamplerParameteri(I(0), I(1), I(2));
  else if (IS(samplerParameterf)) glSamplerParameterf(I(0), I(1), F(2));
  else if (IS(pixelStorei)) {
    if (I(0) == GL_PACK_ALIGNMENT || I(0) == GL_UNPACK_ALIGNMENT)
      glPixelStorei(I(0), I(1));
    else if (I(1))
      return invalid(GL_INVALID_VALUE);
  }
  else if (IS(texStorage2D) || IS(texStorage3D)) {
    int d = IS(texStorage2D) ? 1 : I(5);
    if (!extent(I(3), I(4), d)) return invalid(GL_INVALID_VALUE);
    int target = I(0), levels = I(1), internal = I(2);
    GLenum binding = 0;
    if (IS(texStorage2D)) {
      if (target == GL_TEXTURE_2D) binding = GL_TEXTURE_BINDING_2D;
      if (target == GL_TEXTURE_CUBE_MAP) binding = GL_TEXTURE_BINDING_CUBE_MAP;
    } else {
      if (target == GL_TEXTURE_3D) binding = GL_TEXTURE_BINDING_3D;
      if (target == GL_TEXTURE_2D_ARRAY) binding = GL_TEXTURE_BINDING_2D_ARRAY;
    }
    if (!binding) return invalid(GL_INVALID_ENUM);
    GLint name = 0;
    glGetIntegerv(binding, &name);
    if (!name) return invalid(GL_INVALID_OPERATION);
    GLenum prior = glGetError();
    if (prior) invalid(prior);
    if (IS(texStorage2D))
      glTexStorage2D(target, levels, internal, I(3), I(4));
    else
      glTexStorage3D(target, levels, internal, I(3), I(4), d);
    GLenum status = glGetError();
    if (status) return invalid(status);
    GLenum format = GL_RGBA, type = GL_UNSIGNED_BYTE;
    switch (internal) {
    case GL_R8I:
    case GL_R16I:
    case GL_R32I:
    case GL_RG8I:
    case GL_RG16I:
    case GL_RG32I:
    case GL_RGB8I:
    case GL_RGB16I:
    case GL_RGB32I:
    case GL_RGBA8I:
    case GL_RGBA16I:
    case GL_RGBA32I:
      format = GL_RGBA_INTEGER;
      type = GL_INT;
      break;
    case GL_R8UI:
    case GL_R16UI:
    case GL_R32UI:
    case GL_RG8UI:
    case GL_RG16UI:
    case GL_RG32UI:
    case GL_RGB8UI:
    case GL_RGB16UI:
    case GL_RGB32UI:
    case GL_RGBA8UI:
    case GL_RGBA16UI:
    case GL_RGBA32UI:
    case GL_RGB10_A2UI:
      format = GL_RGBA_INTEGER;
      type = GL_UNSIGNED_INT;
      break;
    case GL_DEPTH_COMPONENT16:
    case GL_DEPTH_COMPONENT24:
    case GL_DEPTH_COMPONENT32F:
      format = GL_DEPTH_COMPONENT;
      type = GL_FLOAT;
      break;
    case GL_DEPTH24_STENCIL8:
    case GL_DEPTH32F_STENCIL8:
      format = GL_DEPTH_STENCIL;
      type = GL_UNSIGNED_INT_24_8;
      break;
    }
    for (int level = 0; level < levels; level++) clear_texture(name, level, format, type, NULL);
  }
  else if (IS(texImage2D) || IS(texImage3D) || IS(texSubImage2D) || IS(texSubImage3D)) {
    int three = IS(texImage3D) || IS(texSubImage3D), sub = IS(texSubImage2D) || IS(texSubImage3D);
    int first = sub ? (three ? 5 : 4) : 3, w = I(first), h = I(first + 1), d = three ? I(first + 2) : 1;
    int fp = first + 2 + three + !sub;
    size_t need = image_bytes(w, h, d, I(fp), I(fp + 1), 0);
    if (need > GL_DATA_LIMIT || (len < need && (sub || len))) return invalid(GL_INVALID_VALUE);
    void *zero = NULL;
    if (!len && need && !(zero = calloc(1, need))) return invalid(GL_OUT_OF_MEMORY);
    if (IS(texImage2D))
      glTexImage2D(I(0), I(1), I(2), w, h, I(5), I(6), I(7), len ? data : zero);
    else if (IS(texImage3D))
      glTexImage3D(I(0), I(1), I(2), w, h, d, I(6), I(7), I(8), len ? data : zero);
    else if (IS(texSubImage2D))
      glTexSubImage2D(I(0), I(1), I(2), I(3), w, h, I(6), I(7), data);
    else
      glTexSubImage3D(I(0), I(1), I(2), I(3), I(4), w, h, d, I(8), I(9), data);
    free(zero);
  }
  else if (IS(readPixels)) {
    size_t need = image_bytes(I(2), I(3), 1, I(4), I(5), 1);
    if (need > cap) return invalid(GL_INVALID_OPERATION);
    glReadPixels(I(0), I(1), I(2), I(3), I(4), I(5), out);
    *size = need;
  }
  else if (IS(bindFramebuffer)) glBindFramebuffer(I(0), I(1));
  else if (IS(bindRenderbuffer)) glBindRenderbuffer(I(0), I(1));
  else if (IS(framebufferRenderbuffer)) glFramebufferRenderbuffer(I(0), I(1), I(2), I(3));
  else if (IS(framebufferTexture2D)) glFramebufferTexture2D(I(0), I(1), I(2), I(3), I(4));
  else if (IS(framebufferTextureLayer)) glFramebufferTextureLayer(I(0), I(1), I(2), I(3), I(4));
  else if (IS(renderbufferStorage) || IS(renderbufferStorageMultisample)) {
    int multi = IS(renderbufferStorageMultisample), samples = multi ? I(1) : 1, w = I(2 + multi),
        h = I(3 + multi);
    if (samples < 0 || samples > 16 || !extent(w, h, samples ? samples : 1)) return invalid(GL_INVALID_VALUE);
    if (multi)
      glRenderbufferStorageMultisample(I(0), samples, I(2), w, h);
    else
      glRenderbufferStorage(I(0), I(1), w, h);
  }
  else if (IS(blitFramebuffer)) glBlitFramebuffer(I(0), I(1), I(2), I(3), I(4), I(5), I(6), I(7), I(8), I(9));
  else if (IS(readBuffer)) glReadBuffer(I(0));
  else if (IS(clear)) glClear(I(0));
  else if (IS(clearColor)) glClearColor(F(0), F(1), F(2), F(3));
  else if (IS(clearDepthf)) glClearDepthf(F(0));
  else if (IS(clearStencil)) glClearStencil(I(0));
  else if (IS(colorMask)) glColorMask(I(0), I(1), I(2), I(3));
  else if (IS(depthMask)) glDepthMask(I(0));
  else if (IS(depthFunc)) glDepthFunc(I(0));
  else if (IS(depthRangef)) glDepthRangef(F(0), F(1));
  else if (IS(stencilMask)) glStencilMask(I(0));
  else if (IS(stencilMaskSeparate)) glStencilMaskSeparate(I(0), I(1));
  else if (IS(stencilFunc)) glStencilFunc(I(0), I(1), I(2));
  else if (IS(stencilFuncSeparate)) glStencilFuncSeparate(I(0), I(1), I(2), I(3));
  else if (IS(stencilOp)) glStencilOp(I(0), I(1), I(2));
  else if (IS(stencilOpSeparate)) glStencilOpSeparate(I(0), I(1), I(2), I(3));
  else if (IS(blendColor)) glBlendColor(F(0), F(1), F(2), F(3));
  else if (IS(blendEquation)) glBlendEquation(I(0));
  else if (IS(blendEquationSeparate)) glBlendEquationSeparate(I(0), I(1));
  else if (IS(blendFunc)) glBlendFunc(I(0), I(1));
  else if (IS(blendFuncSeparate)) glBlendFuncSeparate(I(0), I(1), I(2), I(3));
  else if (IS(enable)) glEnable(I(0));
  else if (IS(disable)) glDisable(I(0));
  else if (IS(viewport)) glViewport(I(0), I(1), I(2), I(3));
  else if (IS(scissor)) glScissor(I(0), I(1), I(2), I(3));
  else if (IS(cullFace)) glCullFace(I(0));
  else if (IS(frontFace)) glFrontFace(I(0));
  else if (IS(polygonOffset)) glPolygonOffset(F(0), F(1));
  else if (IS(lineWidth)) glLineWidth(F(0));
  else if (IS(sampleCoverage)) glSampleCoverage(F(0), I(1));
  else if (IS(hint)) glHint(I(0), I(1));
  else if (IS(finish)) glFinish();
  else if (IS(flush)) glFlush();
  else if (IS(isEnabled)) return glIsEnabled(I(0));
  else if (IS(checkFramebufferStatus)) return glCheckFramebufferStatus(I(0));
  else return invalid(GL_INVALID_OPERATION);
  return 0;
}

void ks_graphics_run(int fd) {
  uint8_t *input = NULL, *output = NULL;
  uint32_t used = 0, space = 0;
  struct graphics_message msg;
  while (transfer(fd, &msg, sizeof msg, 0)) {
    if (msg.op[sizeof msg.op - 1] || msg.size > GL_DATA_LIMIT || msg.capacity > GL_DATA_LIMIT) break;
    if (msg.size >= used) {
      uint8_t *p = realloc(input, msg.size + 1);
      if (!p) break;
      input = p;
      used = msg.size + 1;
    }
    if (msg.capacity > space) {
      uint8_t *p = realloc(output, msg.capacity);
      if (!p) break;
      output = p;
      space = msg.capacity;
    }
    if (!transfer(fd, input, msg.size, 0)) break;
    input[msg.size] = 0;
    if (msg.capacity) memset(output, 0, msg.capacity);
    struct graphics_reply r = {0};
    r.value = command(&msg, input, output, &r.size);
    if (msg.sync &&
        (r.size > msg.capacity || !transfer(fd, &r, sizeof r, 1) || !transfer(fd, output, r.size, 1)))
      break;
  }
  free(input);
  free(output);
}
