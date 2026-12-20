/* The first link has no snapshot. The final one contains only data made
   by this build's engine. The VM never loads an external heap image. */
#include <stdint.h>
#include <string.h>
#include <errno.h>
#include <stdio.h>
#include <unistd.h>
#ifdef __linux__
#include <sys/mman.h>
#endif

typedef struct { uint8_t *data; int64_t len; } Slice;

#ifdef KS_PRELUDE_EMBEDDED
#include "ks-prelude.h"
#else
static const uint8_t ks_blob[] = "";
static const uint8_t ks_keys[64] = {0};
#endif

int64_t ks_prelude_size(void) { return sizeof(ks_blob) - 1; }

void ks_prelude_digest(Slice dst) {
    if (dst.len == 64) memcpy(dst.data, ks_keys, 64);
}

void ks_prelude_slice(int64_t off, Slice dst) {
    if (off >= 0 && dst.len >= 0 && off <= ks_prelude_size() - dst.len)
        memcpy(dst.data, ks_blob + off, (size_t)dst.len);
}

/* One block of stdin for the engine's command reader. Returns the byte
   count, 0 at end of input, -1 on error. The first read goes through stdio
   instead: stdin is ks-sandbox's fopencookie stream, and its first read is
   what starts the page server (sandbox.c read_input). Unbuffered, that read
   takes exactly one byte, so nothing is left in the stdio buffer. */
int64_t ks_stdin_read(Slice dst) {
    static int primed;
    if (dst.len <= 0) return 0;
    if (!primed) {
        primed = 1;
        setvbuf(stdin, NULL, _IONBF, 0);
        for (;;) {
            size_t got = fread(dst.data, 1, 1, stdin);
            if (got == 1) return 1;
            if (!ferror(stdin) || errno != EINTR) return 0;
            clearerr(stdin);
        }
    }
    for (;;) {
        ssize_t n = read(0, dst.data, (size_t)dst.len);
        if (n >= 0) return n;
        if (errno != EINTR) return -1;
    }
}

/* Release whole pages of compressed data after expanding each section. */
void ks_prelude_release(int64_t off, int64_t len) {
#if defined(__linux__) && defined(KS_PRELUDE_EMBEDDED)
    if (off < 0 || len <= 0 || off > ks_prelude_size() - len) return;
    int64_t lo = (off + 4095) & ~4095LL;
    int64_t hi = (off + len) & ~4095LL;
    if (hi > lo) (void)madvise((void *)(ks_blob + lo), (size_t)(hi - lo), MADV_DONTNEED);
#else
    (void)off;
    (void)len;
#endif
}

/* Embedded LZ4 blocks. Source and destination are distinct. A match can
   refer to its own prefix, which is why the copy advances in order. */
static size_t block_length(const uint8_t **at, const uint8_t *end, size_t n) {
    if (n == 15) {
        unsigned b;
        do {
            if (*at == end) return SIZE_MAX;
            b = *(*at)++;
            n += b;
        } while (b == 255);
    }
    return n;
}

int64_t ks_prelude_expand(int64_t off, int64_t size, Slice dst) {
#ifndef KS_PRELUDE_EMBEDDED
    return 0;
#else
    if (off < 0 || size <= 0 || size > ks_prelude_size() - off || dst.len <= 0) return 0;
    const uint8_t *p = ks_blob + off, *end = p + size;
    uint8_t *out = dst.data, *limit = out + dst.len;
    while (p < end) {
        unsigned tag = *p++;
        size_t n = block_length(&p, end, tag >> 4);
        if (n > (size_t)(end - p) || n > (size_t)(limit - out)) return 0;
        if (n <= 8 && end - p >= 8 && limit - out >= 8) memcpy(out, p, 8);
        else if (n) memcpy(out, p, n);
        p += n;
        out += n;
        if (p == end) return out == limit;
        if (end - p < 2) return 0;
        unsigned distance = p[0] | (p[1] << 8);
        if (!distance || distance > (size_t)(out - dst.data)) return 0;
        p += 2;
        n = block_length(&p, end, tag & 15);
        if (n == SIZE_MAX || n + 4 > (size_t)(limit - out)) return 0;
        n += 4;
        const uint8_t *ref = out - distance;
        if (distance >= 8 && n + 7 <= (size_t)(limit - out)) {
            for (size_t i = 0; i < n; i += 8) memcpy(out + i, ref + i, 8);
        } else if (distance == 1) {
            memset(out, *ref, n);
        } else {
            for (size_t i = 0; i < n; i++) out[i] = ref[i];
        }
        out += n;
    }
    return 0;
#endif
}

/* Unpack the built-in program's one-, two- and three-byte code words.
   Return the length consumed, leaving wide operands to the VM. */
typedef struct { uint16_t *data; int64_t len; } Words;
int64_t ks_prelude_words(Slice src, Words dst) {
    if (src.len < dst.len || dst.len <= 0) return -1;
    const uint8_t *p = src.data, *end = p + src.len;
    for (int64_t i = 0; i < dst.len; i++) {
        if (p == end) return -1;
        unsigned b = *p++;
        if (b == 255) {
            if (end - p < 2) return -1;
            b = p[0] | (p[1] << 8);
            p += 2;
        } else if (b >= 224) {
            if (p == end) return -1;
            b = 224 + ((b - 224) << 8) + *p++;
        }
        dst.data[i] = b;
    }
    return p - src.data;
}
