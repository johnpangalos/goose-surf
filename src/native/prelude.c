/* The first link has no snapshot. The final one contains only data made
   by this build's engine. The VM never loads an external heap image. */
#include <stdint.h>
#include <string.h>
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
