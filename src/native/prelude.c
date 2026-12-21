/* The first link has no snapshot. The final one contains only data made
   by this build's engine. The VM never loads an external heap image. */
#ifdef __linux__
#define _GNU_SOURCE
#include <fcntl.h>
#include <link.h>
#include <sys/mman.h>
#include <unistd.h>
#endif
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef struct { uint8_t *data; int64_t len; } Slice;

#ifdef KS_PRELUDE_EMBEDDED
#include "ks-prelude.h"
#else
static const uint8_t ks_blob[] = "";
static const uint8_t ks_keys[64] = {0};
#endif

#if defined(__linux__)
__attribute__((weak)) long ks_rt_region_count(void);
__attribute__((weak)) int ks_rt_region_span(long i, void **base, size_t *used);
#ifdef KS_PAGES_EMBEDDED
extern const uint8_t ks_ro_pages[];
extern const uint8_t ks_ro_pages_end[];
#endif

static int self_exe_fd = -1;

void ks_prelude_open_self(void) {
    if (self_exe_fd < 0) self_exe_fd = open("/proc/self/exe", O_RDONLY | O_CLOEXEC);
}

static void close_self_exe(void) {
    if (self_exe_fd >= 0) {
        close(self_exe_fd);
        self_exe_fd = -1;
    }
}

static uint64_t fnv64(uint64_t h, const uint8_t *p, size_t n) {
    for (size_t i = 0; i < n; i++) {
        h ^= p[i];
        h *= 1099511628211ULL;
    }
    return h;
}

/* Fingerprint 192 bytes across the region's complete 4 KiB pages (head,
   middle, and tail) without touching or reading ks_ro_pages payload. */
static uint64_t region_probe_hash(const uint8_t *base, size_t full_bytes) {
    uint64_t h = 14695981039346656037ULL ^ (uint64_t)full_bytes;
    h = fnv64(h, base, 64);
    h = fnv64(h, base + (full_bytes / 2), 64);
    h = fnv64(h, base + full_bytes - 64, 64);
    return h;
}

static int write_all_stdout(const void *buf, size_t n) {
    const uint8_t *p = (const uint8_t *)buf;
    while (n > 0) {
        ssize_t w = write(1, p, n);
        if (w <= 0) return 0;
        p += (size_t)w;
        n -= (size_t)w;
    }
    return 1;
}

static void record_ro_pages(void) {
    if (!ks_rt_region_count || !ks_rt_region_span) return;
    long nreg = ks_rt_region_count();
    uint32_t hdr[2] = { 0x4750534Bu, (uint32_t)nreg }; /* "KSPG" */
    if (!write_all_stdout(hdr, sizeof hdr)) return;
    for (long i = 0; i < nreg; i++) {
        void *base = NULL;
        size_t used = 0;
        if (!ks_rt_region_span(i, &base, &used)) continue;
        size_t npages = used / 4096;
        if (npages < 2) continue;
        size_t full_bytes = npages * 4096;
        struct {
            uint32_t idx;
            uint32_t npages;
            uint64_t used;
            uint64_t probe_hash;
        } rec = {
            (uint32_t)i, (uint32_t)npages, (uint64_t)used,
            region_probe_hash((const uint8_t *)base, full_bytes)
        };
        if (!write_all_stdout(&rec, sizeof rec)) return;
        if (!write_all_stdout(base, full_bytes)) return;
    }
}

#ifdef KS_PAGES_EMBEDDED
struct ro_locate { uintptr_t addr; off_t file_off; int found; };
static int locate_ro_phdr(struct dl_phdr_info *info, size_t size, void *data) {
    (void)size;
    if (info->dlpi_name && info->dlpi_name[0]) return 0;
    struct ro_locate *loc = (struct ro_locate *)data;
    for (int i = 0; i < info->dlpi_phnum; i++) {
        const ElfW(Phdr) *ph = &info->dlpi_phdr[i];
        if (ph->p_type != PT_LOAD) continue;
        uintptr_t v_lo = info->dlpi_addr + ph->p_vaddr;
        uintptr_t v_hi = v_lo + ph->p_filesz;
        if (loc->addr >= v_lo && loc->addr < v_hi) {
            loc->file_off = (off_t)(ph->p_offset + (loc->addr - v_lo));
            loc->found = 1;
            return 1;
        }
    }
    return 1;
}

typedef struct {
    uint32_t idx;
    uint32_t start_page;
    uint32_t num_pages;
    uint32_t kind; /* 0 = zero pages (MADV_DONTNEED), 1 = file-backed MAP_PRIVATE */
    uint64_t expected_used;
    uint64_t probe_hash;
    uint64_t ro_off;
} PageRun;

static void map_ro_pages(void) {
    if (self_exe_fd < 0 || !ks_rt_region_count || !ks_rt_region_span) {
        close_self_exe();
        return;
    }
    size_t blob_len = (size_t)(ks_ro_pages_end - ks_ro_pages);
    if (blob_len < 4096) { close_self_exe(); return; }
    uint32_t magic = 0, nruns = 0, hdr_bytes = 0;
    memcpy(&magic, ks_ro_pages, 4);
    memcpy(&nruns, ks_ro_pages + 4, 4);
    memcpy(&hdr_bytes, ks_ro_pages + 8, 4);
    if (magic != 0x3152534Bu || hdr_bytes < 16 || hdr_bytes > blob_len ||
        16u + (size_t)nruns * sizeof(PageRun) > hdr_bytes) {
        close_self_exe();
        return;
    }
    struct ro_locate loc = { (uintptr_t)ks_ro_pages, 0, 0 };
    dl_iterate_phdr(locate_ro_phdr, &loc);
    if (!loc.found || (loc.file_off & 4095) != 0) {
        close_self_exe();
        return;
    }
    long nreg = ks_rt_region_count();
    const PageRun *runs = (const PageRun *)(ks_ro_pages + 16);
    for (uint32_t k = 0; k < nruns; k++) {
        PageRun run = runs[k];
        if (run.num_pages == 0) continue;
        void *base = NULL;
        size_t used = 0;
        int matched = 0;
        if ((long)run.idx < nreg && ks_rt_region_span((long)run.idx, &base, &used)) {
            size_t full_bytes = (used / 4096) * 4096;
            if (used == (size_t)run.expected_used && full_bytes >= 8192 &&
                region_probe_hash((const uint8_t *)base, full_bytes) == run.probe_hash)
                matched = 1;
        }
        if (!matched) {
            for (long i = 0; i < nreg; i++) {
                if (!ks_rt_region_span(i, &base, &used)) continue;
                size_t full_bytes = (used / 4096) * 4096;
                if (used == (size_t)run.expected_used && full_bytes >= 8192 &&
                    region_probe_hash((const uint8_t *)base, full_bytes) == run.probe_hash) {
                    matched = 1;
                    break;
                }
            }
        }
        if (!matched) continue;
        size_t byte_off = (size_t)run.start_page * 4096;
        size_t byte_len = (size_t)run.num_pages * 4096;
        if (byte_off + byte_len > (used / 4096) * 4096) continue;
        uint8_t *dst = (uint8_t *)base + byte_off;
        if (run.kind == 0) {
            (void)madvise(dst, byte_len, MADV_DONTNEED);
        } else if (run.kind == 1 && run.ro_off + byte_len <= blob_len && (run.ro_off & 4095) == 0) {
            void *p = mmap(dst, byte_len, PROT_READ | PROT_WRITE,
                           MAP_PRIVATE | MAP_FIXED, self_exe_fd,
                           loc.file_off + (off_t)run.ro_off);
            if (p == dst) (void)madvise(dst, byte_len, MADV_RANDOM);
        }
    }
    /* Drop header PTEs of ks_ro_pages from the binary's own .rodata mapping. */
    (void)madvise((void *)ks_ro_pages, hdr_bytes, MADV_DONTNEED);
    close_self_exe();
}
#else
static void map_ro_pages(void) { close_self_exe(); }
#endif
#else
void ks_prelude_open_self(void) {}
#endif

int64_t ks_prelude_size(void) { return sizeof(ks_blob) - 1; }

void ks_prelude_digest(Slice dst) {
    if (dst.len == 64) memcpy(dst.data, ks_keys, 64);
}

void ks_prelude_slice(int64_t off, Slice dst) {
    if (off >= 0 && dst.len >= 0 && off <= ks_prelude_size() - dst.len)
        memcpy(dst.data, ks_blob + off, (size_t)dst.len);
}

/* Release whole pages of compressed data after expanding each section.
   Negative offsets are Linux native control operations:
     -1: replace deterministic startup pages with MAP_PRIVATE /proc/self/exe
     -2: record startup arena pages to stdout (--record-pages)
     -3: close /proc/self/exe without mapping (locally edited source). */
void ks_prelude_release(int64_t off, int64_t len) {
#if defined(__linux__)
    if (off == -1) { map_ro_pages(); return; }
    if (off == -2) { record_ro_pages(); close_self_exe(); return; }
    if (off == -3) { close_self_exe(); return; }
#endif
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

#ifdef KS_PRELUDE_EMBEDDED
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
#endif

int64_t ks_prelude_expand(int64_t off, int64_t size, Slice dst) {
#ifndef KS_PRELUDE_EMBEDDED
    (void)off; (void)size; (void)dst;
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
