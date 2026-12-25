/* Pure POSIX Linux I/O for the Goose CDP host (ks-serve).
   Links only libc, libm, libdl, and libpthread. HTTPS/HTTP2, outbound
   WebSockets, and compressed Content-Encoding lazy-load ks-modules/net.so.
   Optional font, locale, and crypto services lazy-load their own modules. */
#define _GNU_SOURCE
#include "http1.h"
#include "net.h"
#include <arpa/inet.h>
#include <ctype.h>
#include <dirent.h>
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <link.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <poll.h>
#include <pthread.h>
#include <signal.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/random.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <sys/uio.h>
#include <sys/un.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>
#ifdef __AVX2__
#include <immintrin.h>
#endif

static int host_advise_phdr(struct dl_phdr_info *info, size_t size, void *data) {
    (void)size; (void)data;
    if (info->dlpi_name && info->dlpi_name[0]) return 0;
    long ps = sysconf(_SC_PAGESIZE);
    if (ps <= 0) return 0;
    for (int i = 0; i < info->dlpi_phnum; i++) {
        const ElfW(Phdr) *ph = &info->dlpi_phdr[i];
        if (ph->p_type != PT_LOAD || (ph->p_flags & PF_W)) continue;
        uintptr_t lo = (info->dlpi_addr + ph->p_vaddr) & ~(uintptr_t)(ps - 1);
        uintptr_t hi = (info->dlpi_addr + ph->p_vaddr + ph->p_memsz + (uintptr_t)(ps - 1)) & ~(uintptr_t)(ps - 1);
        if (hi > lo) madvise((void *)lo, (size_t)(hi - lo), MADV_RANDOM);
    }
    return 1;
}
__attribute__((weak)) extern void ks_prelude_open_self(void);

#ifdef KS_PGO_TRAIN
static volatile sig_atomic_t pgo_stop;
static void pgo_on_term(int sig) { (void)sig; pgo_stop = 1; }
#endif

__attribute__((constructor)) static void host_mem_init(void) {
#ifdef PR_SET_THP_DISABLE
    prctl(PR_SET_THP_DISABLE, 1, 0, 0, 0);
#endif
    dl_iterate_phdr(host_advise_phdr, NULL);
    if (ks_prelude_open_self) ks_prelude_open_self();
    signal(SIGPIPE, SIG_IGN);
#ifdef KS_PGO_TRAIN
    signal(SIGTERM, pgo_on_term);
    signal(SIGINT, pgo_on_term);
#endif
}

/* ----------------------------------------------------------- buffers & base64 */
void buf_init(Buf *b) { b->data = NULL; b->len = b->cap = 0; }
void buf_free(Buf *b) { free(b->data); b->data = NULL; b->len = b->cap = 0; }
void buf_reserve(Buf *b, size_t extra) {
    if (b->len + extra + 1 <= b->cap) return;
    size_t nc = b->cap ? b->cap * 2 : 256;
    while (nc < b->len + extra + 1) nc *= 2;
    char *p = realloc(b->data, nc);
    if (!p) _exit(70);
    b->data = p;
    b->cap = nc;
}
void buf_append(Buf *b, const void *src, size_t n) {
    if (!n) return;
    buf_reserve(b, n);
    memcpy(b->data + b->len, src, n);
    b->len += n;
    b->data[b->len] = '\0';
}
void buf_puts(Buf *b, const char *s) { buf_append(b, s, strlen(s)); }
void buf_putc(Buf *b, char c) { buf_reserve(b, 1); b->data[b->len++] = c; b->data[b->len] = '\0'; }

static void append_json_escaped(Buf *b, const char *s, size_t n, int latin1) {
    buf_reserve(b, n + 16);
    buf_putc(b, '"');
    size_t i = 0;
    while (i < n) {
        size_t run = i;
        if (latin1) {
            while (i < n) {
                unsigned char c = (unsigned char)s[i];
                if (c < 0x20 || c >= 0x80 || c == '"' || c == '\\') break;
                i++;
            }
        } else {
            while (i < n) {
                unsigned char c = (unsigned char)s[i];
                if (c < 0x20 || c == '"' || c == '\\') break;
                i++;
            }
        }
        if (i > run) buf_append(b, s + run, i - run);
        if (i >= n) break;
        unsigned char c = (unsigned char)s[i++];
        if (c == '"') buf_puts(b, "\\\"");
        else if (c == '\\') buf_puts(b, "\\\\");
        else if (c == '\b') buf_puts(b, "\\b");
        else if (c == '\f') buf_puts(b, "\\f");
        else if (c == '\n') buf_puts(b, "\\n");
        else if (c == '\r') buf_puts(b, "\\r");
        else if (c == '\t') buf_puts(b, "\\t");
        else if (c < 0x20) {
            char esc[8];
            snprintf(esc, sizeof esc, "\\u%04x", c);
            buf_puts(b, esc);
        } else {
            buf_putc(b, (char)(0xC0 | (c >> 6)));
            buf_putc(b, (char)(0x80 | (c & 0x3F)));
        }
    }
    buf_putc(b, '"');
}
void buf_append_json_str(Buf *b, const char *s, size_t n) { append_json_escaped(b, s, n, 0); }
void buf_append_latin1_json_str(Buf *b, const char *s, size_t n) { append_json_escaped(b, s, n, 1); }

static const char B64_ENC[65] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
void buf_append_b64(Buf *b, const uint8_t *src, size_t n) {
    size_t out_n = ((n + 2) / 3) * 4;
    buf_reserve(b, out_n);
    char *o = b->data + b->len;
    size_t i = 0;
    while (i + 3 <= n) {
        uint32_t v = ((uint32_t)src[i] << 16) | ((uint32_t)src[i + 1] << 8) | src[i + 2];
        o[0] = B64_ENC[(v >> 18) & 63];
        o[1] = B64_ENC[(v >> 12) & 63];
        o[2] = B64_ENC[(v >> 6) & 63];
        o[3] = B64_ENC[v & 63];
        o += 4;
        i += 3;
    }
    if (i < n) {
        uint32_t v = (uint32_t)src[i] << 16;
        if (i + 1 < n) v |= (uint32_t)src[i + 1] << 8;
        o[0] = B64_ENC[(v >> 18) & 63];
        o[1] = B64_ENC[(v >> 12) & 63];
        o[2] = (i + 1 < n) ? B64_ENC[(v >> 6) & 63] : '=';
        o[3] = '=';
        o += 4;
    }
    b->len = (size_t)(o - b->data);
    b->data[b->len] = '\0';
}

static int b64_val(unsigned char c) {
    if (c >= 'A' && c <= 'Z') return c - 'A';
    if (c >= 'a' && c <= 'z') return c - 'a' + 26;
    if (c >= '0' && c <= '9') return c - '0' + 52;
    if (c == '+') return 62;
    if (c == '/') return 63;
    return -1;
}

uint8_t *b64_decode_alloc(const char *s, size_t len, size_t *out_len) {
    uint8_t *out = malloc((len / 4) * 3 + 4);
    if (!out) _exit(70);
    size_t n = 0;
    uint32_t acc = 0;
    int bits = 0;
    for (size_t i = 0; i < len; i++) {
        unsigned char c = (unsigned char)s[i];
        if (c == '=') break;
        int v = b64_val(c);
        if (v < 0) continue;
        acc = (acc << 6) | (uint32_t)v;
        bits += 6;
        if (bits >= 8) {
            bits -= 8;
            out[n++] = (uint8_t)((acc >> bits) & 0xFF);
        }
    }
    *out_len = n;
    return out;
}

static int utf8_valid(const char *s, size_t n) {
    size_t i = 0;
    while (i < n) {
        unsigned char c = (unsigned char)s[i];
        if (c < 0x80) { i++; continue; }
        if ((c & 0xE0) == 0xC0) {
            if (i + 1 >= n) return 0;
            unsigned char c1 = (unsigned char)s[i + 1];
            if ((c1 & 0xC0) != 0x80) return 0;
            uint32_t cp = ((uint32_t)(c & 0x1F) << 6) | (c1 & 0x3F);
            if (cp < 0x80) return 0;
            i += 2;
        } else if ((c & 0xF0) == 0xE0) {
            if (i + 2 >= n) return 0;
            unsigned char c1 = (unsigned char)s[i + 1], c2 = (unsigned char)s[i + 2];
            if ((c1 & 0xC0) != 0x80 || (c2 & 0xC0) != 0x80) return 0;
            uint32_t cp = ((uint32_t)(c & 0x0F) << 12) | ((uint32_t)(c1 & 0x3F) << 6) | (c2 & 0x3F);
            if (cp < 0x800 || (cp >= 0xD800 && cp <= 0xDFFF)) return 0;
            i += 3;
        } else if ((c & 0xF8) == 0xF0) {
            if (i + 3 >= n) return 0;
            unsigned char c1 = (unsigned char)s[i + 1], c2 = (unsigned char)s[i + 2], c3 = (unsigned char)s[i + 3];
            if ((c1 & 0xC0) != 0x80 || (c2 & 0xC0) != 0x80 || (c3 & 0xC0) != 0x80) return 0;
            uint32_t cp = ((uint32_t)(c & 0x07) << 18) | ((uint32_t)(c1 & 0x3F) << 12) |
                          ((uint32_t)(c2 & 0x3F) << 6) | (c3 & 0x3F);
            if (cp < 0x10000 || cp > 0x10FFFF) return 0;
            i += 4;
        } else return 0;
    }
    return 1;
}

static char *utf8_to_latin1_alloc(const char *s, size_t n) {
    char *out = malloc(n + 1);
    if (!out) _exit(70);
    size_t w = 0;
    for (size_t i = 0; i < n; ) {
        unsigned char c = (unsigned char)s[i];
        if (c < 0x80) { out[w++] = (char)c; i++; }
        else if ((c & 0xE0) == 0xC0 && i + 1 < n && ((unsigned char)s[i + 1] & 0xC0) == 0x80) {
            unsigned cp = ((unsigned)(c & 0x1F) << 6) | ((unsigned char)s[i + 1] & 0x3F);
            out[w++] = (char)(cp <= 0xFF ? cp : '?');
            i += 2;
        } else { out[w++] = (char)c; i++; }
    }
    out[w] = '\0';
    return out;
}

/* -------------------------------------------------- FIPS 180-4 SHA-1/256/384/512 */
static inline uint32_t rol32(uint32_t x, int n) { return (x << n) | (x >> (32 - n)); }
static inline uint32_t ror32(uint32_t x, int n) { return (x >> n) | (x << (32 - n)); }
static inline uint64_t ror64(uint64_t x, int n) { return (x >> n) | (x << (64 - n)); }

static void sha1_digest(const uint8_t *msg, size_t len, uint8_t out[20]) {
    uint32_t h0 = 0x67452301, h1 = 0xEFCDAB89, h2 = 0x98BADCFE, h3 = 0x10325476, h4 = 0xC3D2E1F0;
    size_t total = ((len + 9 + 63) / 64) * 64;
    uint8_t blk[64];
    for (size_t off = 0; off < total; off += 64) {
        memset(blk, 0, 64);
        if (off < len) {
            size_t cp = len - off < 64 ? len - off : 64;
            memcpy(blk, msg + off, cp);
        }
        if (len >= off && len < off + 64) blk[len - off] = 0x80;
        if (off + 64 == total) {
            uint64_t bits = (uint64_t)len * 8;
            for (int i = 0; i < 8; i++) blk[63 - i] = (uint8_t)(bits >> (i * 8));
        }
        uint32_t w[80];
        for (int i = 0; i < 16; i++)
            w[i] = ((uint32_t)blk[i * 4] << 24) | ((uint32_t)blk[i * 4 + 1] << 16) |
                   ((uint32_t)blk[i * 4 + 2] << 8) | blk[i * 4 + 3];
        for (int i = 16; i < 80; i++) w[i] = rol32(w[i - 3] ^ w[i - 8] ^ w[i - 14] ^ w[i - 16], 1);
        uint32_t a = h0, b = h1, c = h2, d = h3, e = h4;
        for (int i = 0; i < 80; i++) {
            uint32_t f, k;
            if (i < 20) { f = (b & c) | ((~b) & d); k = 0x5A827999; }
            else if (i < 40) { f = b ^ c ^ d; k = 0x6ED9EBA1; }
            else if (i < 60) { f = (b & c) | (b & d) | (c & d); k = 0x8F1BBCDC; }
            else { f = b ^ c ^ d; k = 0xCA62C1D6; }
            uint32_t t = rol32(a, 5) + f + e + k + w[i];
            e = d; d = c; c = rol32(b, 30); b = a; a = t;
        }
        h0 += a; h1 += b; h2 += c; h3 += d; h4 += e;
    }
    uint32_t hs[5] = { h0, h1, h2, h3, h4 };
    for (int i = 0; i < 5; i++) {
        out[i * 4] = (uint8_t)(hs[i] >> 24); out[i * 4 + 1] = (uint8_t)(hs[i] >> 16);
        out[i * 4 + 2] = (uint8_t)(hs[i] >> 8); out[i * 4 + 3] = (uint8_t)hs[i];
    }
}

static void sha256_digest(const uint8_t *msg, size_t len, uint8_t out[32]) {
    static const uint32_t K[64] = {
        0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
        0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
        0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
        0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
        0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
        0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
        0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
        0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
    };
    uint32_t h[8] = {
        0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19
    };
    size_t total = ((len + 9 + 63) / 64) * 64;
    uint8_t blk[64];
    for (size_t off = 0; off < total; off += 64) {
        memset(blk, 0, 64);
        if (off < len) {
            size_t cp = len - off < 64 ? len - off : 64;
            memcpy(blk, msg + off, cp);
        }
        if (len >= off && len < off + 64) blk[len - off] = 0x80;
        if (off + 64 == total) {
            uint64_t bits = (uint64_t)len * 8;
            for (int i = 0; i < 8; i++) blk[63 - i] = (uint8_t)(bits >> (i * 8));
        }
        uint32_t w[64];
        for (int i = 0; i < 16; i++)
            w[i] = ((uint32_t)blk[i * 4] << 24) | ((uint32_t)blk[i * 4 + 1] << 16) |
                   ((uint32_t)blk[i * 4 + 2] << 8) | blk[i * 4 + 3];
        for (int i = 16; i < 64; i++) {
            uint32_t s0 = ror32(w[i - 15], 7) ^ ror32(w[i - 15], 18) ^ (w[i - 15] >> 3);
            uint32_t s1 = ror32(w[i - 2], 17) ^ ror32(w[i - 2], 19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16] + s0 + w[i - 7] + s1;
        }
        uint32_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
        for (int i = 0; i < 64; i++) {
            uint32_t S1 = ror32(e, 6) ^ ror32(e, 11) ^ ror32(e, 25);
            uint32_t ch = (e & f) ^ ((~e) & g);
            uint32_t t1 = hh + S1 + ch + K[i] + w[i];
            uint32_t S0 = ror32(a, 2) ^ ror32(a, 13) ^ ror32(a, 22);
            uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
            uint32_t t2 = S0 + maj;
            hh = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;
        }
        h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }
    for (int i = 0; i < 8; i++) {
        out[i * 4] = (uint8_t)(h[i] >> 24); out[i * 4 + 1] = (uint8_t)(h[i] >> 16);
        out[i * 4 + 2] = (uint8_t)(h[i] >> 8); out[i * 4 + 3] = (uint8_t)h[i];
    }
}

static void sha512_digest(const uint8_t *msg, size_t len, int is384, uint8_t *out) {
    static const uint64_t K[80] = {
        0x428a2f98d728ae22ULL,0x7137449123ef65cdULL,0xb5c0fbcfec4d3b2fULL,0xe9b5dba58189dbbcULL,
        0x3956c25bf348b538ULL,0x59f111f1b605d019ULL,0x923f82a4af194f9bULL,0xab1c5ed5da6d8118ULL,
        0xd807aa98a3030242ULL,0x12835b0145706fbeULL,0x243185be4ee4b28cULL,0x550c7dc3d5ffb4e2ULL,
        0x72be5d74f27b896fULL,0x80deb1fe3b1696b1ULL,0x9bdc06a725c71235ULL,0xc19bf174cf692694ULL,
        0xe49b69c19ef14ad2ULL,0xefbe4786384f25e3ULL,0x0fc19dc68b8cd5b5ULL,0x240ca1cc77ac9c65ULL,
        0x2de92c6f592b0275ULL,0x4a7484aa6ea6e483ULL,0x5cb0a9dcbd41fbd4ULL,0x76f988da831153b5ULL,
        0x983e5152ee66dfabULL,0xa831c66d2db43210ULL,0xb00327c898fb213fULL,0xbf597fc7beef0ee4ULL,
        0xc6e00bf33da88fc2ULL,0xd5a79147930aa725ULL,0x06ca6351e003826fULL,0x142929670a0e6e70ULL,
        0x27b70a8546d22ffcULL,0x2e1b21385c26c926ULL,0x4d2c6dfc5ac42aedULL,0x53380d139d95b3dfULL,
        0x650a73548baf63deULL,0x766a0abb3c77b2a8ULL,0x81c2c92e47edaee6ULL,0x92722c851482353bULL,
        0xa2bfe8a14cf10364ULL,0xa81a664bbc423001ULL,0xc24b8b70d0f89791ULL,0xc76c51a30654be30ULL,
        0xd192e819d6ef5218ULL,0xd69906245565a910ULL,0xf40e35855771202aULL,0x106aa07032bbd1b8ULL,
        0x19a4c116b8d2d0c8ULL,0x1e376c085141ab53ULL,0x2748774cdf8eeb99ULL,0x34b0bcb5e19b48a8ULL,
        0x391c0cb3c5c95a63ULL,0x4ed8aa4ae3418acbULL,0x5b9cca4f7763e373ULL,0x682e6ff3d6b2b8a3ULL,
        0x748f82ee5defb2fcULL,0x78a5636f43172f60ULL,0x84c87814a1f0ab72ULL,0x8cc702081a6439ecULL,
        0x90befffa23631e28ULL,0xa4506cebde82bde9ULL,0xbef9a3f7b2c67915ULL,0xc67178f2e372532bULL,
        0xca273eceea26619cULL,0xd186b8c721c0c207ULL,0xeada7dd6cde0eb1eULL,0xf57d4f7fee6ed178ULL,
        0x06f067aa72176fbaULL,0x0a637dc5a2c898a6ULL,0x113f9804bef90daeULL,0x1b710b35131c471bULL,
        0x28db77f523047d84ULL,0x32caab7b40c72493ULL,0x3c9ebe0a15c9bebcULL,0x431d67c49c100d4cULL,
        0x4cc5d4becb3e42b6ULL,0x597f299cfc657e2aULL,0x5fcb6fab3ad6faecULL,0x6c44198c4a475817ULL
    };
    uint64_t h[8];
    if (is384) {
        h[0]=0xcbbb9d5dc1059ed8ULL; h[1]=0x629a292a367cd507ULL; h[2]=0x9159015a3070dd17ULL; h[3]=0x152fecd8f70e5939ULL;
        h[4]=0x67332667ffc00b31ULL; h[5]=0x8eb44a8768581511ULL; h[6]=0xdb0c2e0d64f98fa7ULL; h[7]=0x47b5481dbefa4fa4ULL;
    } else {
        h[0]=0x6a09e667f3bcc908ULL; h[1]=0xbb67ae8584caa73bULL; h[2]=0x3c6ef372fe94f82bULL; h[3]=0xa54ff53a5f1d36f1ULL;
        h[4]=0x510e527fade682d1ULL; h[5]=0x9b05688c2b3e6c1fULL; h[6]=0x1f83d9abfb41bd6bULL; h[7]=0x5be0cd19137e2179ULL;
    }
    size_t total = ((len + 17 + 127) / 128) * 128;
    uint8_t blk[128];
    for (size_t off = 0; off < total; off += 128) {
        memset(blk, 0, 128);
        if (off < len) {
            size_t cp = len - off < 128 ? len - off : 128;
            memcpy(blk, msg + off, cp);
        }
        if (len >= off && len < off + 128) blk[len - off] = 0x80;
        if (off + 128 == total) {
            uint64_t bits_lo = (uint64_t)len << 3;
            uint64_t bits_hi = (uint64_t)len >> 61;
            for (int i = 0; i < 8; i++) blk[127 - i] = (uint8_t)(bits_lo >> (i * 8));
            for (int i = 0; i < 8; i++) blk[119 - i] = (uint8_t)(bits_hi >> (i * 8));
        }
        uint64_t w[80];
        for (int i = 0; i < 16; i++) {
            uint64_t v = 0;
            for (int b = 0; b < 8; b++) v = (v << 8) | blk[i * 8 + b];
            w[i] = v;
        }
        for (int i = 16; i < 80; i++) {
            uint64_t s0 = ror64(w[i - 15], 1) ^ ror64(w[i - 15], 8) ^ (w[i - 15] >> 7);
            uint64_t s1 = ror64(w[i - 2], 19) ^ ror64(w[i - 2], 61) ^ (w[i - 2] >> 6);
            w[i] = w[i - 16] + s0 + w[i - 7] + s1;
        }
        uint64_t a = h[0], b = h[1], c = h[2], d = h[3], e = h[4], f = h[5], g = h[6], hh = h[7];
        for (int i = 0; i < 80; i++) {
            uint64_t S1 = ror64(e, 14) ^ ror64(e, 18) ^ ror64(e, 41);
            uint64_t ch = (e & f) ^ ((~e) & g);
            uint64_t t1 = hh + S1 + ch + K[i] + w[i];
            uint64_t S0 = ror64(a, 28) ^ ror64(a, 34) ^ ror64(a, 39);
            uint64_t maj = (a & b) ^ (a & c) ^ (b & c);
            uint64_t t2 = S0 + maj;
            hh = g; g = f; f = e; e = d + t1; d = c; c = b; b = a; a = t1 + t2;
        }
        h[0] += a; h[1] += b; h[2] += c; h[3] += d; h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }
    int words = is384 ? 6 : 8;
    for (int i = 0; i < words; i++)
        for (int b = 0; b < 8; b++)
            out[i * 8 + b] = (uint8_t)(h[i] >> (56 - b * 8));
}

/* ----------------------------------------------------------- minimal JSON */
typedef struct { const char *p, *end; } JCursor;
static void j_ws(JCursor *c) {
    while (c->p < c->end && (*c->p == ' ' || *c->p == '\t' || *c->p == '\r' || *c->p == '\n')) c->p++;
}
static int hex_val(char ch) {
    if (ch >= '0' && ch <= '9') return ch - '0';
    if (ch >= 'a' && ch <= 'f') return ch - 'a' + 10;
    if (ch >= 'A' && ch <= 'F') return ch - 'A' + 10;
    return -1;
}
static int parse_hex4(JCursor *c, uint32_t *out) {
    if (c->end - c->p < 4) return 0;
    uint32_t v = 0;
    for (int i = 0; i < 4; i++) {
        int d = hex_val(c->p[i]);
        if (d < 0) return 0;
        v = (v << 4) | (uint32_t)d;
    }
    c->p += 4;
    *out = v;
    return 1;
}
static void buf_append_utf8(Buf *b, uint32_t cp) {
    if (cp < 0x80) buf_putc(b, (char)cp);
    else if (cp < 0x800) {
        buf_putc(b, (char)(0xC0 | (cp >> 6)));
        buf_putc(b, (char)(0x80 | (cp & 0x3F)));
    } else if (cp < 0x10000) {
        buf_putc(b, (char)(0xE0 | (cp >> 12)));
        buf_putc(b, (char)(0x80 | ((cp >> 6) & 0x3F)));
        buf_putc(b, (char)(0x80 | (cp & 0x3F)));
    } else {
        buf_putc(b, (char)(0xF0 | (cp >> 18)));
        buf_putc(b, (char)(0x80 | ((cp >> 12) & 0x3F)));
        buf_putc(b, (char)(0x80 | ((cp >> 6) & 0x3F)));
        buf_putc(b, (char)(0x80 | (cp & 0x3F)));
    }
}
static int j_string(JCursor *c, Buf *out) {
    j_ws(c);
    if (c->p >= c->end || *c->p != '"') return 0;
    c->p++;
    buf_init(out);
    buf_reserve(out, 16);
    while (c->p < c->end) {
        char ch = *c->p++;
        if (ch == '"') { if (!out->data) buf_putc(out, '\0'), out->len = 0; return 1; }
        if (ch == '\\') {
            if (c->p >= c->end) goto fail;
            char e = *c->p++;
            switch (e) {
                case '"': buf_putc(out, '"'); break;
                case '\\': buf_putc(out, '\\'); break;
                case '/': buf_putc(out, '/'); break;
                case 'b': buf_putc(out, '\b'); break;
                case 'f': buf_putc(out, '\f'); break;
                case 'n': buf_putc(out, '\n'); break;
                case 'r': buf_putc(out, '\r'); break;
                case 't': buf_putc(out, '\t'); break;
                case 'u': {
                    uint32_t u1 = 0;
                    if (!parse_hex4(c, &u1)) goto fail;
                    if (u1 >= 0xD800 && u1 <= 0xDBFF && c->end - c->p >= 6 && c->p[0] == '\\' && c->p[1] == 'u') {
                        JCursor save = *c;
                        c->p += 2;
                        uint32_t u2 = 0;
                        if (parse_hex4(c, &u2) && u2 >= 0xDC00 && u2 <= 0xDFFF)
                            u1 = 0x10000 + (((u1 - 0xD800) << 10) | (u2 - 0xDC00));
                        else *c = save;
                    }
                    buf_append_utf8(out, u1);
                    break;
                }
                default: goto fail;
            }
        } else {
            buf_putc(out, ch);
        }
    }
fail:
    buf_free(out);
    return 0;
}
static int j_skip_depth(JCursor *c, int depth) {
    if (depth > 64) return 0;
    j_ws(c);
    if (c->p >= c->end) return 0;
    char ch = *c->p;
    if (ch == '"') {
        c->p++;
        while (c->p < c->end) {
            if (*c->p == '\\') {
                if (c->p + 1 >= c->end) return 0;
                c->p += 2;
                continue;
            }
            if (*c->p++ == '"') return 1;
        }
        return 0;
    }
    if (ch == '{' || ch == '[') {
        char close = (ch == '{') ? '}' : ']';
        c->p++;
        j_ws(c);
        if (c->p < c->end && *c->p == close) { c->p++; return 1; }
        for (;;) {
            if (ch == '{') {
                if (!j_skip_depth(c, depth + 1)) return 0;
                j_ws(c);
                if (c->p >= c->end || *c->p != ':') return 0;
                c->p++;
            }
            if (!j_skip_depth(c, depth + 1)) return 0;
            j_ws(c);
            if (c->p >= c->end) return 0;
            if (*c->p == ',') { c->p++; continue; }
            if (*c->p == close) { c->p++; return 1; }
            return 0;
        }
    }
    while (c->p < c->end && !strchr(",}] \t\r\n", *c->p)) c->p++;
    return 1;
}
static int j_skip(JCursor *c) { return j_skip_depth(c, 0); }

/* ----------------------------------------------------------- runtime & events */
typedef struct { void *data; int64_t len; } Slice;
typedef struct Event {
    struct Event *next;
    int kind, id;
    char *data;
    size_t len;
} Event;

static Event *ev_head, *ev_tail;
static struct { int id; char *data; size_t len; } current;
static uint64_t max_engines = 128, max_page_bytes = 128ULL * 1024 * 1024;
static int serial, listen_port = 8787;
static int server_fd = -1;
static const char *program = "out/ks-engine", *assets = "out/assets";
static char *socket_path;
static pid_t factory_pid = -1;
static int factory_stdin = -1, factory_stdout = -1;

static void post_event(int kind, int id, const void *data, size_t len) {
    Event *e = malloc(sizeof *e);
    if (!e) _exit(70);
    e->next = NULL;
    e->kind = kind;
    e->id = id;
    e->len = len;
    if (data && len > 0) {
        e->data = malloc(len + 1);
        if (!e->data) _exit(70);
        memcpy(e->data, data, len);
        e->data[len] = '\0';
    } else {
        e->data = NULL;
    }
    if (ev_tail) ev_tail->next = e;
    else ev_head = e;
    ev_tail = e;
}

static void set_current_take(char *data, size_t len) {
    free(current.data);
    current.data = data;
    current.len = len;
}
static void set_current_copy(const void *data, size_t len) {
    char *copy = NULL;
    if (data && len > 0) {
        copy = malloc(len + 1);
        if (!copy) _exit(70);
        memcpy(copy, data, len);
        copy[len] = '\0';
    }
    set_current_take(copy, len);
}

int64_t monotonic_ms(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (int64_t)ts.tv_sec * 1000 + ts.tv_nsec / 1000000;
}
int64_t event_id(void) { return current.id; }
int64_t payload_size(void) { return (int64_t)current.len; }
void copy_payload(Slice out) {
    if (out.len > 0 && (size_t)out.len == current.len && current.data)
        memcpy(out.data, current.data, (size_t)out.len);
}

/* ----------------------------------------------------------- module loading */
static int exe_module_path(const char *file, char *out, size_t cap) {
    char exe[PATH_MAX];
    ssize_t n = readlink("/proc/self/exe", exe, sizeof exe - 1);
    if (n <= 0 || n >= (ssize_t)sizeof exe - 1) return 0;
    exe[n] = '\0';
    char *slash = strrchr(exe, '/');
    if (!slash) return 0;
    *slash = '\0';
    int w = snprintf(out, cap, "%s/ks-modules/%s", exe, file);
    return w > 0 && (size_t)w < cap;
}

typedef void *(*JsonService)(const char *, size_t);

typedef struct {
    int tried;
    void *entry;
    const void *(*bytes_data)(void *gb, size_t *sz);
    void (*bytes_unref)(void *gb);
} GBytesService;

static void *load_gbytes_service(GBytesService *s, const char *file, const char *sym) {
    if (s->tried) return s->entry;
    s->tried = 1;
    char path[PATH_MAX];
    if (!exe_module_path(file, path, sizeof path)) return NULL;
    void *mod = dlopen(path, RTLD_LOCAL | RTLD_NOW);
    if (mod) {
        s->entry = dlsym(mod, sym);
        s->bytes_data = dlsym(mod, "g_bytes_get_data");
        s->bytes_unref = dlsym(mod, "g_bytes_unref");
    }
    if (!s->entry || !s->bytes_data || !s->bytes_unref) {
        fprintf(stderr, "ks-serve: %s unavailable (%s)\n", file, dlerror());
        s->entry = NULL;
        if (mod) dlclose(mod);
    }
    return s->entry;
}

static void take_gbytes(GBytesService *s, void *gb) {
    if (!gb) return;
    size_t sz = 0;
    const void *ptr = s->bytes_data(gb, &sz);
    set_current_copy(ptr, sz);
    s->bytes_unref(gb);
}

/* Lazy net.so for HTTPS/HTTP2, outbound WebSockets, and Content-Encoding. */
static struct {
    int tried, ok;
    KsNetInitFn init;
    KsNetRequestFn request;
    KsNetIdFn read;
    KsNetIdFn cancel;
    KsNetWsOpenFn ws_open;
    KsNetWsSendFn ws_send;
    KsNetWsCloseFn ws_close;
    KsNetPollPrepFn poll_prep;
    KsNetPollDispFn poll_disp;
    KsNetDecNewFn dec_new;
    KsNetDecPushFn dec_push;
    KsNetDecReadFn dec_read;
    KsNetDecFreeFn dec_free;
} net_mod;

static int origin_allowed_key(const char *key);

static int ensure_net(void) {
    if (net_mod.tried) return net_mod.ok;
    net_mod.tried = 1;
    char path[PATH_MAX];
    if (!exe_module_path("net.so", path, sizeof path)) return 0;
    void *mod = dlopen(path, RTLD_LOCAL | RTLD_NOW);
    if (!mod) {
        fprintf(stderr, "ks-serve: net.so unavailable (%s)\n", dlerror());
        return 0;
    }
    net_mod.init = dlsym(mod, "ks_net_init");
    net_mod.request = dlsym(mod, "ks_net_request");
    net_mod.read = dlsym(mod, "ks_net_read");
    net_mod.cancel = dlsym(mod, "ks_net_cancel");
    net_mod.ws_open = dlsym(mod, "ks_net_ws_open");
    net_mod.ws_send = dlsym(mod, "ks_net_ws_send");
    net_mod.ws_close = dlsym(mod, "ks_net_ws_close");
    net_mod.poll_prep = dlsym(mod, "ks_net_poll_prepare");
    net_mod.poll_disp = dlsym(mod, "ks_net_poll_dispatch");
    net_mod.dec_new = dlsym(mod, "ks_net_dec_new");
    net_mod.dec_push = dlsym(mod, "ks_net_dec_push");
    net_mod.dec_read = dlsym(mod, "ks_net_dec_read");
    net_mod.dec_free = dlsym(mod, "ks_net_dec_free");
    if (!net_mod.init || !net_mod.request || !net_mod.read || !net_mod.cancel ||
        !net_mod.ws_open || !net_mod.ws_send || !net_mod.ws_close ||
        !net_mod.poll_prep || !net_mod.poll_disp ||
        !net_mod.dec_new || !net_mod.dec_push || !net_mod.dec_read || !net_mod.dec_free) {
        fprintf(stderr, "ks-serve: net.so missing symbols\n");
        dlclose(mod);
        return 0;
    }
    NetHost nh = { .post = post_event, .origin_allowed = origin_allowed_key };
    net_mod.init(&nh);
    net_mod.ok = 1;
    return 1;
}

static int encoding_needs_decoder(const char *encoding) {
    if (!encoding) return 0;
    const char *p = encoding;
    while (*p) {
        while (*p == ' ' || *p == '\t' || *p == ',') p++;
        const char *start = p;
        while (*p && *p != ',' && *p != ' ' && *p != '\t') p++;
        size_t len = (size_t)(p - start);
        if (len == 0) continue;
        if ((len == 4 && !strncasecmp(start, "gzip", 4)) ||
            (len == 6 && !strncasecmp(start, "x-gzip", 6)) ||
            (len == 7 && !strncasecmp(start, "deflate", 7)) ||
            (len == 2 && !strncasecmp(start, "br", 2)) ||
            (len == 4 && !strncasecmp(start, "zstd", 4)))
            return 1;
    }
    return 0;
}

static int net_module_available(void) {
    char path[PATH_MAX];
    return exe_module_path("net.so", path, sizeof path) && access(path, R_OK) == 0;
}

static void *lazy_dec_new(const char *encoding, int *err) {
    if (err) *err = 0;
    if (!ensure_net()) {
        if (err && encoding_needs_decoder(encoding)) *err = 1;
        return NULL;
    }
    return net_mod.dec_new(encoding);
}
static void lazy_dec_push(void *dec, const uint8_t *data, size_t len, int eof) {
    net_mod.dec_push(dec, data, len, eof);
}
static int lazy_dec_read(void *dec, uint8_t *out, size_t cap, size_t *out_len) {
    return net_mod.dec_read(dec, out, cap, out_len);
}
static void lazy_dec_free(void *dec) {
    net_mod.dec_free(dec);
}

/* ----------------------------------------------------------- loopback URIs */
typedef struct {
    char scheme[16];
    char host[32];
    int port;
    char *path;
    char *query;
    int has_fragment;
} ParsedUri;

static void parsed_uri_free(ParsedUri *u) {
    free(u->path); free(u->query);
    u->path = u->query = NULL;
}

static int parse_loopback_uri(const char *url, const char *plain, const char *secure,
                              ParsedUri *out, char *origin_key, size_t key_cap) {
    memset(out, 0, sizeof *out);
    if (!url || strpbrk(url, " \t\r\n")) return 0;
    const char *sep = strstr(url, "://");
    if (!sep) return 0;
    size_t slen = (size_t)(sep - url);
    if (slen == 0 || slen >= sizeof out->scheme) return 0;
    for (size_t i = 0; i < slen; i++) out->scheme[i] = (char)tolower((unsigned char)url[i]);
    out->scheme[slen] = '\0';
    int tls = !strcmp(out->scheme, secure);
    if (!tls && strcmp(out->scheme, plain)) return 0;

    const char *auth = sep + 3;
    const char *auth_end = auth;
    while (*auth_end && *auth_end != '/' && *auth_end != '?' && *auth_end != '#') auth_end++;
    if (memchr(auth, '@', (size_t)(auth_end - auth))) return 0;

    const char *host_start = auth, *host_end = auth_end, *port_str = NULL;
    if (auth < auth_end && *auth == '[') {
        const char *rb = memchr(auth, ']', (size_t)(auth_end - auth));
        if (!rb) return 0;
        host_start = auth + 1;
        host_end = rb;
        if (rb + 1 < auth_end) {
            if (rb[1] != ':') return 0;
            port_str = rb + 2;
        }
    } else {
        const char *col = memchr(auth, ':', (size_t)(auth_end - auth));
        if (col) {
            host_end = col;
            port_str = col + 1;
        }
    }
    size_t hlen = (size_t)(host_end - host_start);
    if (hlen == 0 || hlen >= sizeof out->host) return 0;
    for (size_t i = 0; i < hlen; i++) out->host[i] = (char)tolower((unsigned char)host_start[i]);
    out->host[hlen] = '\0';
    if (strcmp(out->host, "127.0.0.1") && strcmp(out->host, "::1") && strcmp(out->host, "localhost"))
        return 0;

    int port = tls ? 443 : 80;
    if (port_str) {
        if (port_str == auth_end) return 0;
        long pv = 0;
        for (const char *p = port_str; p < auth_end; p++) {
            if (!isdigit((unsigned char)*p)) return 0;
            pv = pv * 10 + (*p - '0');
            if (pv > 65535) return 0;
        }
        if (pv <= 0) return 0;
        port = (int)pv;
    }
    out->port = port;

    const char *rest = auth_end;
    const char *frag = strchr(rest, '#');
    if (frag) out->has_fragment = 1;
    const char *end = frag ? frag : rest + strlen(rest);
    const char *q = memchr(rest, '?', (size_t)(end - rest));
    size_t plen = (size_t)((q ? q : end) - rest);
    out->path = malloc(plen + 1);
    memcpy(out->path, rest, plen);
    out->path[plen] = '\0';
    if (q) {
        size_t qlen = (size_t)(end - (q + 1));
        out->query = malloc(qlen + 1);
        memcpy(out->query, q + 1, qlen);
        out->query[qlen] = '\0';
    }
    snprintf(origin_key, key_cap, "%s://%s:%d",
             tls ? "https" : "http",
             !strcmp(out->host, "::1") ? "[::1]" : out->host, port);
    return 1;
}

static char **allowed_origins;
static size_t allowed_origins_len;
static int has_origin_filter;

static int origin_allowed_key(const char *key) {
    if (!has_origin_filter) return 1;
    for (size_t i = 0; i < allowed_origins_len; i++)
        if (!strcmp(allowed_origins[i], key)) return 1;
    return 0;
}

static int load_origins(void) {
    const char *setting = getenv("KS_FIXTURE_ORIGINS");
    if (!setting) return 1;
    has_origin_filter = 1;
    char *copy = strdup(setting);
    char *p = copy;
    for (;;) {
        char *comma = strchr(p, ',');
        if (comma) *comma = '\0';
        while (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n') p++;
        size_t n = strlen(p);
        while (n > 0 && (p[n - 1] == ' ' || p[n - 1] == '\t' || p[n - 1] == '\r' || p[n - 1] == '\n'))
            p[--n] = '\0';
        ParsedUri u;
        char key[128];
        if (!parse_loopback_uri(p, "http", "https", &u, key, sizeof key) ||
            u.query || u.has_fragment || (u.path[0] && strcmp(u.path, "/"))) {
            parsed_uri_free(&u);
            free(copy);
            return 0;
        }
        parsed_uri_free(&u);
        allowed_origins = realloc(allowed_origins, (allowed_origins_len + 1) * sizeof *allowed_origins);
        allowed_origins[allowed_origins_len++] = strdup(key);
        if (!comma) break;
        p = comma + 1;
    }
    free(copy);
    return 1;
}

/* ----------------------------------------------------------- CDP WS server */
#define MAX_WS_PAYLOAD (64ULL << 20)

typedef struct Client {
    struct Client *prev, *next;
    struct Client *hnext;
    int id;
    int fd;
    int ws_open;
    int closing;
    Buf in;
    size_t in_off;
    Buf out;
    size_t out_off;
    Buf frag;
    int frag_op;
} Client;

#define CLI_BUCKETS 64
static Client *clients_head, *clients_tail;
static Client *cli_buckets[CLI_BUCKETS];
static Client **cli_by_fd;
static size_t cli_by_fd_cap;

static void cli_fd_set(int fd, Client *c) {
    if (fd < 0) return;
    if ((size_t)fd >= cli_by_fd_cap) {
        size_t nc = cli_by_fd_cap ? cli_by_fd_cap * 2 : 256;
        while (nc <= (size_t)fd) nc *= 2;
        Client **p = realloc(cli_by_fd, nc * sizeof *p);
        if (!p) _exit(70);
        memset(p + cli_by_fd_cap, 0, (nc - cli_by_fd_cap) * sizeof *p);
        cli_by_fd = p;
        cli_by_fd_cap = nc;
    }
    cli_by_fd[fd] = c;
}

static void cli_hash_add(Client *c) {
    unsigned b = (unsigned)c->id & (CLI_BUCKETS - 1);
    c->hnext = cli_buckets[b];
    cli_buckets[b] = c;
}

static void cli_hash_remove(Client *c) {
    if (c->id <= 0) return;
    unsigned b = (unsigned)c->id & (CLI_BUCKETS - 1);
    Client **pp = &cli_buckets[b];
    while (*pp) {
        if (*pp == c) { *pp = c->hnext; c->hnext = NULL; return; }
        pp = &(*pp)->hnext;
    }
}

static Client *find_client(int id) {
    if (id <= 0) return NULL;
    for (Client *c = cli_buckets[(unsigned)id & (CLI_BUCKETS - 1)]; c; c = c->hnext)
        if (c->id == id) return c;
    return NULL;
}

static void drop_client(Client *c, int notify) {
    if (c->prev) c->prev->next = c->next;
    else clients_head = c->next;
    if (c->next) c->next->prev = c->prev;
    else clients_tail = c->prev;
    cli_hash_remove(c);
    if (notify && c->ws_open && c->id > 0) post_event(3, c->id, NULL, 0);
    if (c->fd >= 0) {
        cli_fd_set(c->fd, NULL);
        close(c->fd);
    }
    buf_free(&c->in);
    buf_free(&c->out);
    buf_free(&c->frag);
    free(c);
}

static void client_queue_bytes(Client *c, const void *data, size_t len) {
    if (!len) return;
    if (c->out_off == c->out.len) {
        ssize_t n = send(c->fd, data, len, MSG_NOSIGNAL);
        if (n > 0) {
            if ((size_t)n == len) return;
            data = (const char *)data + n;
            len -= (size_t)n;
        } else if (n < 0 && errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) {
            c->closing = 1;
            return;
        }
    }
    buf_append(&c->out, data, len);
}

static void client_flush(Client *c) {
    while (c->out_off < c->out.len) {
        ssize_t n = send(c->fd, c->out.data + c->out_off, c->out.len - c->out_off, MSG_NOSIGNAL);
        if (n > 0) { c->out_off += (size_t)n; continue; }
        if (n < 0 && errno == EINTR) continue;
        if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) break;
        c->closing = 1;
        break;
    }
    if (c->out_off == c->out.len) {
        if (c->out.cap > 262144) buf_free(&c->out);
        else c->out.len = 0;
        c->out_off = 0;
    }
}

static size_t ws_make_hdr(uint8_t hdr[10], uint8_t first_byte, size_t payload_len) {
    hdr[0] = first_byte;
    if (payload_len < 126) {
        hdr[1] = (uint8_t)payload_len;
        return 2;
    }
    if (payload_len <= 65535) {
        hdr[1] = 126;
        hdr[2] = (uint8_t)(payload_len >> 8);
        hdr[3] = (uint8_t)payload_len;
        return 4;
    }
    hdr[1] = 127;
    uint64_t l = (uint64_t)payload_len;
    for (int i = 0; i < 8; i++) hdr[9 - i] = (uint8_t)(l >> (i * 8));
    return 10;
}

static void ws_send_iov(Client *c, uint8_t opcode, const struct iovec *parts, int nparts) {
    if (!c || !c->ws_open || c->closing) return;
    size_t total = 0;
    for (int i = 0; i < nparts; i++) total += parts[i].iov_len;
    uint8_t hdr[10];
    size_t hlen = ws_make_hdr(hdr, (uint8_t)(0x80 | opcode), total);

    struct iovec iov[8];
    iov[0].iov_base = hdr;
    iov[0].iov_len = hlen;
    int niov = 1;
    for (int i = 0; i < nparts; i++) {
        if (parts[i].iov_len > 0) iov[niov++] = parts[i];
    }

    size_t written = 0;
    if (c->out_off == c->out.len) {
        ssize_t n = writev(c->fd, iov, niov);
        if (n > 0) written = (size_t)n;
        else if (n < 0 && errno != EAGAIN && errno != EWOULDBLOCK && errno != EINTR) {
            c->closing = 1;
            return;
        }
    }
    if (written == hlen + total) return;
    /* Queue unwritten tail. */
    size_t skip = written;
    for (int i = 0; i < niov; i++) {
        if (skip >= iov[i].iov_len) { skip -= iov[i].iov_len; continue; }
        buf_append(&c->out, (const char *)iov[i].iov_base + skip, iov[i].iov_len - skip);
        skip = 0;
    }
}

static void ws_send_frame(Client *c, uint8_t opcode, const void *data, size_t len) {
    struct iovec p = { .iov_base = (void *)data, .iov_len = len };
    ws_send_iov(c, opcode, &p, len ? 1 : 0);
}

static void ws_queue_frame(Client *c, uint8_t opcode, const void *data, size_t len) {
    if (!c || !c->ws_open || c->closing) return;
    if (len >= 16384) {
        if (c->out_off < c->out.len) client_flush(c);
        ws_send_frame(c, opcode, data, len);
        return;
    }
    uint8_t hdr[10];
    size_t hlen = ws_make_hdr(hdr, (uint8_t)(0x80 | opcode), len);
    buf_append(&c->out, (const char *)hdr, hlen);
    if (len > 0) buf_append(&c->out, (const char *)data, len);
    if (c->out.len - c->out_off >= 16384) client_flush(c);
}

static int is_browser_ws_path(const char *path) {
    if (strncmp(path, "/devtools/browser", 17) != 0) return 0;
    const char *p = path + 17;
    if (*p == '\0') return 1;
    if (*p != '/') return 0;
    for (p++; *p; p++)
        if (!isalnum((unsigned char)*p) && *p != '_' && *p != '-') return 0;
    return 1;
}

static int is_json_list_path(const char *path) {
    return !strcmp(path, "/json") || !strcmp(path, "/json/") ||
           !strcmp(path, "/json/list") || !strcmp(path, "/json/list/");
}

static void send_http_reply(Client *c, int code, const char *reason, const char *body) {
    size_t blen = body ? strlen(body) : 0;
    char hdr[256];
    int n = snprintf(hdr, sizeof hdr,
        "HTTP/1.1 %d %s\r\n%sContent-Length: %zu\r\nConnection: close\r\n\r\n",
        code, reason, body ? "Content-Type: application/json\r\n" : "", blen);
    client_queue_bytes(c, hdr, (size_t)n);
    if (blen) client_queue_bytes(c, body, blen);
    c->closing = 1;
}

static void handle_client_http(Client *c) {
    const char *end = NULL;
    for (size_t i = 3; i < c->in.len; i++) {
        if (c->in.data[i] == '\n' && c->in.data[i - 1] == '\r' &&
            c->in.data[i - 2] == '\n' && c->in.data[i - 3] == '\r') {
            end = c->in.data + i + 1;
            break;
        }
    }
    if (!end) {
        if (c->in.len > 65536) c->closing = 1;
        return;
    }
    size_t hlen = (size_t)(end - c->in.data);
    char *req = malloc(hlen + 1);
    memcpy(req, c->in.data, hlen);
    req[hlen] = '\0';

    char *line_end = strstr(req, "\r\n");
    if (!line_end) { free(req); send_http_reply(c, 400, "Bad Request", NULL); return; }
    *line_end = '\0';
    char *sp1 = strchr(req, ' ');
    char *sp2 = sp1 ? strchr(sp1 + 1, ' ') : NULL;
    if (!sp1 || !sp2) { free(req); send_http_reply(c, 400, "Bad Request", NULL); return; }
    *sp2 = '\0';
    char *path = sp1 + 1;
    char *qmark = strchr(path, '?');
    if (qmark) *qmark = '\0';

    int has_upgrade = 0, has_origin = 0;
    char ws_key[128] = {0};
    char *p = line_end + 2;
    while (*p && !(p[0] == '\r' && p[1] == '\n')) {
        char *next = strstr(p, "\r\n");
        if (!next) break;
        *next = '\0';
        char *col = strchr(p, ':');
        if (col) {
            *col = '\0';
            char *v = col + 1;
            while (*v == ' ' || *v == '\t') v++;
            size_t vl = strlen(v);
            while (vl > 0 && (v[vl - 1] == ' ' || v[vl - 1] == '\t')) v[--vl] = '\0';
            if (!strcasecmp(p, "Upgrade")) has_upgrade = 1;
            else if (!strcasecmp(p, "Origin")) has_origin = 1;
            else if (!strcasecmp(p, "Sec-WebSocket-Key") && vl < sizeof ws_key)
                memcpy(ws_key, v, vl + 1);
        }
        p = next + 2;
    }

    if (has_upgrade) {
        if (has_origin) {
            send_http_reply(c, 403, "Forbidden", NULL);
        } else if (!is_browser_ws_path(path)) {
            send_http_reply(c, 404, "Not Found", NULL);
        } else if (!ws_key[0]) {
            send_http_reply(c, 400, "Bad Request", NULL);
        } else {
            char concat[192];
            snprintf(concat, sizeof concat, "%s258EAFA5-E914-47DA-95CA-C5AB0DC85B11", ws_key);
            uint8_t digest[20];
            sha1_digest((const uint8_t *)concat, strlen(concat), digest);
            Buf acc; buf_init(&acc);
            buf_append_b64(&acc, digest, 20);
            char resp[256];
            int rn = snprintf(resp, sizeof resp,
                "HTTP/1.1 101 Switching Protocols\r\n"
                "Upgrade: websocket\r\n"
                "Connection: Upgrade\r\n"
                "Sec-WebSocket-Accept: %s\r\n\r\n", acc.data);
            buf_free(&acc);
            client_queue_bytes(c, resp, (size_t)rn);
            c->in_off = hlen;
            if (c->in_off < c->in.len) {
                memmove(c->in.data, c->in.data + c->in_off, c->in.len - c->in_off);
                c->in.len -= c->in_off;
            } else {
                c->in.len = 0;
            }
            c->in_off = 0;
            c->ws_open = 1;
            c->id = ++serial;
            cli_hash_add(c);
            post_event(1, c->id, NULL, 0);
        }
        free(req);
        return;
    }

    char version[256];
    const char *body = NULL;
    if (!strcmp(path, "/json/version") || !strcmp(path, "/json/version/")) {
        snprintf(version, sizeof version,
            "{\"Browser\":\"Chrome/151.0.0.0\",\"Protocol-Version\":\"1.3\","
            "\"User-Agent\":\"Kitesurf-Goose\","
            "\"webSocketDebuggerUrl\":\"ws://127.0.0.1:%d/devtools/browser\"}",
            listen_port);
        body = version;
    } else if (!strcmp(path, "/health") || !strcmp(path, "/")) {
        body = "{\"ok\":true}";
    } else if (is_json_list_path(path)) {
        body = "[]";
    }
    send_http_reply(c, body ? 200 : 404, body ? "OK" : "Not Found", body);
    free(req);
}

static void post_ws_client_text(int client_id, const uint8_t *payload, size_t plen);

static void handle_client_ws(Client *c) {
    for (;;) {
        size_t avail = c->in.len - c->in_off;
        if (avail < 2) break;
        const uint8_t *p = (const uint8_t *)(c->in.data + c->in_off);
        int fin = (p[0] & 0x80) != 0;
        int op = p[0] & 0x0F;
        int masked = (p[1] & 0x80) != 0;
        uint64_t plen = p[1] & 0x7F;
        size_t pos = 2;
        if (plen == 126) {
            if (avail < 4) break;
            plen = ((uint64_t)p[2] << 8) | p[3];
            pos = 4;
        } else if (plen == 127) {
            if (avail < 10) break;
            plen = 0;
            for (int i = 0; i < 8; i++) plen = (plen << 8) | p[2 + i];
            pos = 10;
        }
        if (plen > MAX_WS_PAYLOAD) { c->closing = 1; break; }
        size_t mlen = masked ? 4 : 0;
        if (avail < pos + mlen + (size_t)plen) break;

        uint8_t mask[4] = {0, 0, 0, 0};
        if (masked) { memcpy(mask, p + pos, 4); pos += 4; }
        uint8_t *payload = (uint8_t *)(c->in.data + c->in_off + pos);
        if (masked) {
            size_t i = 0, n = (size_t)plen;
            uint32_t m32;
            memcpy(&m32, mask, 4);
            uint64_t m64 = ((uint64_t)m32 << 32) | (uint64_t)m32;
            while (i + 8 <= n) {
                uint64_t v;
                memcpy(&v, payload + i, 8);
                v ^= m64;
                memcpy(payload + i, &v, 8);
                i += 8;
            }
            for (; i < n; i++) payload[i] ^= mask[i & 3];
        }
        c->in_off += pos + (size_t)plen;

        if (op == 0x8) {
            /* Close */
            uint8_t code[2] = { 0x03, 0xE8 };
            ws_send_frame(c, 0x8, code, 2);
            c->closing = 1;
            break;
        } else if (op == 0x9) {
            /* Ping -> Pong */
            ws_send_frame(c, 0xA, payload, (size_t)plen);
        } else if (op == 0xA) {
            /* Pong */
        } else if (op == 0x1 || op == 0x2 || op == 0x0) {
            if (op != 0x0) {
                c->frag.len = 0;
                c->frag_op = op;
            }
            if (c->frag.len + (size_t)plen > MAX_WS_PAYLOAD) { c->closing = 1; break; }
            if (fin && c->frag.len == 0) {
                if (c->frag_op == 0x1) post_ws_client_text(c->id, payload, (size_t)plen);
            } else {
                buf_append(&c->frag, payload, (size_t)plen);
                if (fin) {
                    if (c->frag_op == 0x1) post_ws_client_text(c->id, (const uint8_t *)c->frag.data, c->frag.len);
                    if (c->frag.cap > 262144) buf_free(&c->frag);
                    else c->frag.len = 0;
                }
            }
        }
    }
    if (c->in_off == c->in.len) {
        if (c->in.cap > 262144) buf_free(&c->in);
        else c->in.len = 0;
        c->in_off = 0;
    } else if (c->in_off > 65536) {
        memmove(c->in.data, c->in.data + c->in_off, c->in.len - c->in_off);
        c->in.len -= c->in_off;
        c->in_off = 0;
    }
}

static void client_read(Client *c) {
    char tmp[32768];
    for (;;) {
        ssize_t n = recv(c->fd, tmp, sizeof tmp, 0);
        if (n > 0) {
            buf_append(&c->in, tmp, (size_t)n);
            if (!c->ws_open) handle_client_http(c);
            if (c->ws_open && !c->closing) handle_client_ws(c);
            if (c->closing) break;
            if ((size_t)n < sizeof tmp) break;
        } else if (n == 0) {
            c->closing = 1;
            break;
        } else if (errno == EINTR) {
            continue;
        } else if (errno == EAGAIN || errno == EWOULDBLOCK) {
            break;
        } else {
            c->closing = 1;
            break;
        }
    }
}

static void accept_clients(void) {
    for (;;) {
        int fd = accept4(server_fd, NULL, NULL, SOCK_NONBLOCK | SOCK_CLOEXEC);
        if (fd < 0) {
            if (errno == EINTR) continue;
            break;
        }
        int one = 1;
        setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one);
        int sockbuf = 1048576;
        setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &sockbuf, sizeof sockbuf);
        setsockopt(fd, SOL_SOCKET, SO_RCVBUF, &sockbuf, sizeof sockbuf);
        Client *c = calloc(1, sizeof *c);
        if (!c) { close(fd); break; }
        c->fd = fd;
        cli_fd_set(fd, c);
        c->prev = clients_tail;
        if (clients_tail) clients_tail->next = c;
        else clients_head = c;
        clients_tail = c;
    }
}

/* ----------------------------------------------------------- engine pages */
typedef struct Page {
    struct Page *prev, *next;
    struct Page *hnext;
    int id, fd, pidfd;
    Buf input, output;
    size_t out_off;
    char *reply_buf;
    size_t reply_cap;
    char *reply;
    size_t reply_len;
    int string_reply;
    int started;
} Page;

#define PAGE_BUCKETS 256
static Page *pages_head, *pages_tail;
static Page *page_buckets[PAGE_BUCKETS];
static Page **page_by_fd;
static size_t page_by_fd_cap;
static size_t pages_count;
static size_t reserved_pages;

/* Small 4-slot recycled I/O buffer cache (<= 2 MiB max, flushed when idle)
   avoids malloc/realloc/free page-fault storms during parallel screenshots. */
#define RECYCLE_MAX 4
static char *recycled_bufs[RECYCLE_MAX];
static size_t recycled_caps[RECYCLE_MAX];
static int recycled_n;

static void recycle_put(char *buf, size_t cap) {
    if (!buf) return;
    if (cap >= 65536 && cap <= 524288 && recycled_n < RECYCLE_MAX && pages_count > 0) {
        recycled_bufs[recycled_n] = buf;
        recycled_caps[recycled_n] = cap;
        recycled_n++;
        return;
    }
    free(buf);
}

static void recycle_take(Buf *b) {
    if (!b->data && recycled_n > 0) {
        recycled_n--;
        b->data = recycled_bufs[recycled_n];
        b->cap = recycled_caps[recycled_n];
        b->len = 0;
        b->data[0] = '\0';
    }
}

static void recycle_clear(void) {
    while (recycled_n > 0) {
        recycled_n--;
        free(recycled_bufs[recycled_n]);
        recycled_bufs[recycled_n] = NULL;
        recycled_caps[recycled_n] = 0;
    }
}

/* Bounded C-side pre-escaped JSON body cache (<= 128 entries, <= 24 MiB,
   cleared when all pages close) so repeated subresource deliveries bypass
   JS JSON.stringify and str_utf8 completely. */
#define BODY_CACHE_SLOTS 128
#define BODY_CACHE_MAX_BYTES (24ULL * 1024 * 1024)
#define BODY_CACHE_MAX_ITEM (4ULL * 1024 * 1024)

typedef struct {
    uint32_t id;
    char *json;
    size_t len;
} CachedBody;

static CachedBody body_cache[BODY_CACHE_SLOTS];
static uint32_t body_cache_next_id = 1;
static uint32_t body_cache_ring;
static size_t body_cache_bytes;

static void body_cache_clear(void) {
    for (int i = 0; i < BODY_CACHE_SLOTS; i++) {
        free(body_cache[i].json);
        body_cache[i].json = NULL;
        body_cache[i].len = 0;
        body_cache[i].id = 0;
    }
    body_cache_bytes = 0;
    body_cache_ring = 0;
}

static const CachedBody *body_cache_find(uint32_t id) {
    if (id == 0) return NULL;
    for (int i = 0; i < BODY_CACHE_SLOTS; i++) {
        if (body_cache[i].id == id && body_cache[i].json) return &body_cache[i];
    }
    return NULL;
}

#define EXPR_CACHE_SLOTS 16
typedef struct {
    CachedBody body;
    uint64_t hash;
} ExprCacheSlot;
static ExprCacheSlot expr_cache[EXPR_CACHE_SLOTS];
static uint32_t expr_cache_ring = 0;
static uint32_t expr_cache_seq = 1;

static const CachedBody *expr_cache_find(uint32_t id) {
    if ((id & 0x80000000u) == 0) return NULL;
    for (int i = 0; i < EXPR_CACHE_SLOTS; i++) {
        if (expr_cache[i].body.id == id && expr_cache[i].body.json) return &expr_cache[i].body;
    }
    return NULL;
}

static uint32_t expr_cache_put_raw(const uint8_t *json_str, size_t n) {
    if (n < 2 || n > BODY_CACHE_MAX_ITEM * 2) return 0;
    uint64_t h = 14695981039346656037ULL;
    for (size_t i = 0; i < n; i++) {
        h ^= (uint64_t)json_str[i];
        h *= 1099511628211ULL;
    }
    for (int i = 0; i < EXPR_CACHE_SLOTS; i++) {
        if (expr_cache[i].body.json && expr_cache[i].hash == h &&
            expr_cache[i].body.len == n && memcmp(expr_cache[i].body.json, json_str, n) == 0) {
            return expr_cache[i].body.id;
        }
    }
    char *copy = (char *)malloc(n);
    if (!copy) return 0;
    memcpy(copy, json_str, n);
    uint32_t slot = expr_cache_ring++ & (EXPR_CACHE_SLOTS - 1);
    if (expr_cache[slot].body.json) free(expr_cache[slot].body.json);
    uint32_t seq = expr_cache_seq++ & 0x7FFFFFFFu;
    if (seq == 0) seq = expr_cache_seq++ & 0x7FFFFFFFu;
    uint32_t id = 0x80000000u | seq;
    expr_cache[slot].body.id = id;
    expr_cache[slot].body.json = copy;
    expr_cache[slot].body.len = n;
    expr_cache[slot].hash = h;
    return id;
}

static size_t json_skip_ws(const uint8_t *s, size_t pos, size_t n) {
    while (pos < n && (s[pos] == ' ' || s[pos] == '\t' || s[pos] == '\r' || s[pos] == '\n')) pos++;
    return pos;
}

static size_t json_scan_str(const uint8_t *s, size_t pos, size_t n) {
    if (pos >= n || s[pos] != '"') return n + 1;
    pos++;
    while (pos < n) {
        uint8_t c = s[pos++];
        if (c == '"') return pos;
        if (c == '\\') {
            if (pos >= n) return n + 1;
            pos++;
        }
    }
    return n + 1;
}

static size_t json_skip_val(const uint8_t *s, size_t pos, size_t n, int depth) {
    if (depth > 32) return n + 1;
    pos = json_skip_ws(s, pos, n);
    if (pos >= n) return n + 1;
    uint8_t c = s[pos];
    if (c == '"') return json_scan_str(s, pos, n);
    if (c == '{' || c == '[') {
        uint8_t close = (c == '{') ? '}' : ']';
        pos = json_skip_ws(s, pos + 1, n);
        if (pos < n && s[pos] == close) return pos + 1;
        for (;;) {
            if (c == '{') {
                pos = json_scan_str(s, pos, n);
                if (pos > n) return n + 1;
                pos = json_skip_ws(s, pos, n);
                if (pos >= n || s[pos] != ':') return n + 1;
                pos++;
            }
            pos = json_skip_val(s, pos, n, depth + 1);
            if (pos > n) return n + 1;
            pos = json_skip_ws(s, pos, n);
            if (pos >= n) return n + 1;
            if (s[pos] == close) return pos + 1;
            if (s[pos] != ',') return n + 1;
            pos = json_skip_ws(s, pos + 1, n);
        }
    }
    while (pos < n && s[pos] != ',' && s[pos] != '}' && s[pos] != ']' &&
           s[pos] != ' ' && s[pos] != '\t' && s[pos] != '\r' && s[pos] != '\n') pos++;
    return pos;
}

/* Intercept large incoming Runtime.evaluate expressions before UTF-16 decode & JSON.parse. */
static void post_ws_client_text(int client_id, const uint8_t *payload, size_t plen) {
    if (plen < 4096 || plen > BODY_CACHE_MAX_ITEM * 2) {
        post_event(2, client_id, payload, plen);
        return;
    }
    size_t pos = json_skip_ws(payload, 0, plen);
    if (pos >= plen || payload[pos] != '{') {
        post_event(2, client_id, payload, plen);
        return;
    }
    pos = json_skip_ws(payload, pos + 1, plen);
    int is_eval = 0;
    size_t key_start = 0, val_start = 0, val_end = 0;
    int has_expr = 0, has_ks_expr = 0;
    while (pos < plen && payload[pos] != '}') {
        size_t ks = pos;
        size_t ke = json_scan_str(payload, ks, plen);
        if (ke > plen) { has_expr = 0; break; }
        size_t klen = ke - ks;
        pos = json_skip_ws(payload, ke, plen);
        if (pos >= plen || payload[pos] != ':') { has_expr = 0; break; }
        pos = json_skip_ws(payload, pos + 1, plen);
        if (klen == 8 && memcmp(payload + ks, "\"method\"", 8) == 0) {
            size_t ve = json_scan_str(payload, pos, plen);
            if (ve > plen) { has_expr = 0; break; }
            if (ve - pos == 18 && memcmp(payload + pos, "\"Runtime.evaluate\"", 18) == 0) is_eval = 1;
            pos = ve;
        } else if (klen == 8 && memcmp(payload + ks, "\"params\"", 8) == 0 && pos < plen && payload[pos] == '{') {
            pos = json_skip_ws(payload, pos + 1, plen);
            while (pos < plen && payload[pos] != '}') {
                size_t pks = pos;
                size_t pke = json_scan_str(payload, pks, plen);
                if (pke > plen) { has_expr = 0; pos = plen + 1; break; }
                size_t pklen = pke - pks;
                pos = json_skip_ws(payload, pke, plen);
                if (pos >= plen || payload[pos] != ':') { has_expr = 0; pos = plen + 1; break; }
                pos = json_skip_ws(payload, pos + 1, plen);
                if (pklen == 12 && memcmp(payload + pks, "\"expression\"", 12) == 0 && pos < plen && payload[pos] == '"') {
                    size_t ve = json_scan_str(payload, pos, plen);
                    if (ve > plen) { has_expr = 0; pos = plen + 1; break; }
                    if (ve - pos >= 4096) {
                        key_start = pks;
                        val_start = pos;
                        val_end = ve;
                        has_expr = 1;
                    }
                    pos = ve;
                } else {
                    if (pklen == 9 && memcmp(payload + pks, "\"_ksExpr\"", 9) == 0) has_ks_expr = 1;
                    pos = json_skip_val(payload, pos, plen, 1);
                    if (pos > plen) { has_expr = 0; break; }
                }
                pos = json_skip_ws(payload, pos, plen);
                if (pos < plen && payload[pos] == ',') { pos = json_skip_ws(payload, pos + 1, plen); continue; }
                break;
            }
            if (pos >= plen || payload[pos] != '}') { has_expr = 0; break; }
            pos++;
        } else {
            pos = json_skip_val(payload, pos, plen, 0);
            if (pos > plen) { has_expr = 0; break; }
        }
        pos = json_skip_ws(payload, pos, plen);
        if (pos < plen && payload[pos] == ',') { pos = json_skip_ws(payload, pos + 1, plen); continue; }
        break;
    }
    if (is_eval && has_expr && !has_ks_expr && pos < plen && payload[pos] == '}') {
        uint32_t handle = expr_cache_put_raw(payload + val_start, val_end - val_start);
        if (handle != 0) {
            char rep[32];
            int rlen = snprintf(rep, sizeof rep, "\"_ksExpr\":%u", handle);
            size_t tail_len = plen - val_end;
            size_t out_len = key_start + (size_t)rlen + tail_len;
            char small[16384];
            char *out = out_len <= sizeof small ? small : (char *)malloc(out_len);
            if (out) {
                memcpy(out, payload, key_start);
                memcpy(out + key_start, rep, (size_t)rlen);
                memcpy(out + key_start + (size_t)rlen, payload + val_end, tail_len);
                post_event(2, client_id, out, out_len);
                if (out != small) free(out);
                return;
            }
        }
    }
    post_event(2, client_id, payload, plen);
}

static int utf8_valid_strict(const uint8_t *s, size_t n) {
    size_t i = 0;
    while (i < n) {
        while (i + 8 <= n) {
            uint64_t v;
            memcpy(&v, s + i, 8);
            if (v & 0x8080808080808080ULL) break;
            i += 8;
        }
        if (i >= n) break;
        uint8_t c = s[i];
        if (c < 0x80) { i++; continue; }
        if (c >= 0xC2 && c <= 0xDF) {
            if (i + 1 >= n || (s[i + 1] & 0xC0) != 0x80) return 0;
            i += 2;
        } else if (c >= 0xE0 && c <= 0xEF) {
            if (i + 2 >= n || (s[i + 1] & 0xC0) != 0x80 || (s[i + 2] & 0xC0) != 0x80) return 0;
            if (c == 0xE0 && s[i + 1] < 0xA0) return 0;
            if (c == 0xED && s[i + 1] >= 0xA0) return 0; /* surrogates */
            i += 3;
        } else if (c >= 0xF0 && c <= 0xF4) {
            if (i + 3 >= n || (s[i + 1] & 0xC0) != 0x80 || (s[i + 2] & 0xC0) != 0x80 || (s[i + 3] & 0xC0) != 0x80) return 0;
            if (c == 0xF0 && s[i + 1] < 0x90) return 0;
            if (c == 0xF4 && s[i + 1] >= 0x90) return 0;
            i += 4;
        } else {
            return 0;
        }
    }
    return 1;
}

static int utf8_has_surrogate(const uint8_t *s, size_t n) {
    for (size_t i = 0; i + 2 < n; i++) {
        if (s[i] == 0xED && (s[i + 1] & 0xE0) == 0xA0) return 1;
    }
    return 0;
}

static int64_t body_cache_put(const char *src, size_t n, int latin1) {
    if (n == 0 || n > BODY_CACHE_MAX_ITEM) return 0;
    if (!latin1 && utf8_has_surrogate((const uint8_t *)src, n)) return 0;
    Buf b; buf_init(&b);
    if (latin1) buf_append_latin1_json_str(&b, src, n);
    else buf_append_json_str(&b, src, n);
    if (b.len > BODY_CACHE_MAX_ITEM * 2) { buf_free(&b); return 0; }

    /* Evict oldest entries while over byte budget. */
    int tries = 0;
    while (body_cache_bytes + b.len > BODY_CACHE_MAX_BYTES && tries < BODY_CACHE_SLOTS) {
        uint32_t slot = (body_cache_ring + (uint32_t)tries) & (BODY_CACHE_SLOTS - 1);
        if (body_cache[slot].json) {
            body_cache_bytes -= body_cache[slot].len;
            free(body_cache[slot].json);
            body_cache[slot].json = NULL;
            body_cache[slot].len = 0;
            body_cache[slot].id = 0;
        }
        tries++;
    }
    uint32_t slot = body_cache_ring++ & (BODY_CACHE_SLOTS - 1);
    if (body_cache[slot].json) {
        body_cache_bytes -= body_cache[slot].len;
        free(body_cache[slot].json);
    }
    uint32_t id = body_cache_next_id++;
    if (id == 0) id = body_cache_next_id++;
    body_cache[slot].id = id;
    body_cache[slot].json = b.data;
    body_cache[slot].len = b.len;
    body_cache_bytes += b.len;
    return (int64_t)id;
}

static void page_fd_set(int fd, Page *p) {
    if (fd < 0) return;
    if ((size_t)fd >= page_by_fd_cap) {
        size_t nc = page_by_fd_cap ? page_by_fd_cap * 2 : 256;
        while (nc <= (size_t)fd) nc *= 2;
        Page **arr = realloc(page_by_fd, nc * sizeof *arr);
        if (!arr) _exit(70);
        memset(arr + page_by_fd_cap, 0, (nc - page_by_fd_cap) * sizeof *arr);
        page_by_fd = arr;
        page_by_fd_cap = nc;
    }
    page_by_fd[fd] = p;
}

static Page *find_page(int id) {
    if (id <= 0) return NULL;
    for (Page *p = page_buckets[(unsigned)id & (PAGE_BUCKETS - 1)]; p; p = p->hnext)
        if (p->id == id) return p;
    return NULL;
}

static void drop_page(Page *p) {
    if (p->prev) p->prev->next = p->next;
    else pages_head = p->next;
    if (p->next) p->next->prev = p->prev;
    else pages_tail = p->prev;
    unsigned b = (unsigned)p->id & (PAGE_BUCKETS - 1);
    Page **pp = &page_buckets[b];
    while (*pp) {
        if (*pp == p) { *pp = p->hnext; p->hnext = NULL; break; }
        pp = &(*pp)->hnext;
    }
    pages_count--;
    if (p->pidfd >= 0) {
        syscall(SYS_pidfd_send_signal, p->pidfd, SIGKILL, NULL, 0);
        close(p->pidfd);
    }
    recycle_put(p->reply_buf, p->reply_cap);
    p->reply_buf = p->reply = NULL;
    p->reply_cap = 0;
    if (p->fd >= 0) {
        page_fd_set(p->fd, NULL);
        close(p->fd);
    }
    buf_free(&p->input);
    buf_free(&p->output);
    free(p);
    if (pages_count == 0) {
        recycle_clear();
        body_cache_clear();
    }
}

static int plain_text(const char *data, size_t n) {
    for (size_t i = 0; i < n; i++)
        if ((unsigned char)data[i] < 32 || data[i] == '"' || data[i] == '\\') return 0;
    return utf8_valid(data, n);
}

static const uint8_t B64_OK[256] = {
    ['+']=1, ['/']=1, ['=']=1,
    ['0']=1,['1']=1,['2']=1,['3']=1,['4']=1,['5']=1,['6']=1,['7']=1,['8']=1,['9']=1,
    ['A']=1,['B']=1,['C']=1,['D']=1,['E']=1,['F']=1,['G']=1,['H']=1,['I']=1,['J']=1,
    ['K']=1,['L']=1,['M']=1,['N']=1,['O']=1,['P']=1,['Q']=1,['R']=1,['S']=1,['T']=1,
    ['U']=1,['V']=1,['W']=1,['X']=1,['Y']=1,['Z']=1,
    ['a']=1,['b']=1,['c']=1,['d']=1,['e']=1,['f']=1,['g']=1,['h']=1,['i']=1,['j']=1,
    ['k']=1,['l']=1,['m']=1,['n']=1,['o']=1,['p']=1,['q']=1,['r']=1,['s']=1,['t']=1,
    ['u']=1,['v']=1,['w']=1,['x']=1,['y']=1,['z']=1,
};

static int b64_valid_fast(const char *data, size_t n) {
    size_t i = 0;
#ifdef __AVX2__
    const __m256i hi_A = _mm256_set1_epi8('A' - 1);
    const __m256i lo_Z = _mm256_set1_epi8('Z' + 1);
    const __m256i hi_a = _mm256_set1_epi8('a' - 1);
    const __m256i lo_z = _mm256_set1_epi8('z' + 1);
    const __m256i hi_0 = _mm256_set1_epi8('0' - 1);
    const __m256i lo_9 = _mm256_set1_epi8('9' + 1);
    const __m256i ch_plus = _mm256_set1_epi8('+');
    const __m256i ch_slash = _mm256_set1_epi8('/');
    const __m256i ch_eq = _mm256_set1_epi8('=');
    while (i + 32 <= n) {
        __m256i v = _mm256_loadu_si256((const __m256i *)(data + i));
        __m256i ok_u = _mm256_and_si256(_mm256_cmpgt_epi8(v, hi_A), _mm256_cmpgt_epi8(lo_Z, v));
        __m256i ok_l = _mm256_and_si256(_mm256_cmpgt_epi8(v, hi_a), _mm256_cmpgt_epi8(lo_z, v));
        __m256i ok_d = _mm256_and_si256(_mm256_cmpgt_epi8(v, hi_0), _mm256_cmpgt_epi8(lo_9, v));
        __m256i ok_s = _mm256_or_si256(_mm256_or_si256(_mm256_cmpeq_epi8(v, ch_plus),
                                                       _mm256_cmpeq_epi8(v, ch_slash)),
                                       _mm256_cmpeq_epi8(v, ch_eq));
        __m256i ok = _mm256_or_si256(_mm256_or_si256(ok_u, ok_l), _mm256_or_si256(ok_d, ok_s));
        if (_mm256_movemask_epi8(ok) != -1) return 0;
        i += 32;
    }
#endif
    for (; i < n; i++) {
        if (!B64_OK[(unsigned char)data[i]]) return 0;
    }
    return 1;
}

static const char image_prefix[] = ",\"result\":{\"data\":\"";
static const char string_prefix[] = ",\"result\":{\"result\":{\"type\":\"string\",\"value\":\"";

/* Returns 1 if ownership of page->input.data was stolen into page->reply_buf. */
static int page_message(Page *page, const char *line, size_t len, size_t tail) {
    if (len >= 4096 && !page->reply && !strncmp(line, "{\"id\":", 6)) {
        const char *id = line + 6, *sep = id;
        while (sep < line + len && (unsigned char)*sep >= '0' && (unsigned char)*sep <= '9') sep++;
        if (sep > id && sep - id < 16) {
            size_t rem = (size_t)(line + len - sep);
            int text = rem >= sizeof(string_prefix) - 1 && !memcmp(sep, string_prefix, sizeof(string_prefix) - 1);
            int img = !text && rem >= sizeof(image_prefix) - 1 && !memcmp(sep, image_prefix, sizeof(image_prefix) - 1);
            if (text || img) {
                const char *suffix = text ? "\"}}}" : "\"}}";
                size_t slen = text ? 4 : 3;
                const char *data = sep + (text ? sizeof(string_prefix) : sizeof(image_prefix)) - 1;
                if (data + slen <= line + len && !memcmp(line + len - slen, suffix, slen)) {
                    size_t n = (size_t)(line + len - slen - data);
                    int ok = text ? plain_text(data, n) : b64_valid_fast(data, n);
                    if (ok) {
                        size_t id_len = (size_t)(sep - id);
                        post_event(text ? 16 : 8, page->id, id, id_len);
                        if (line == page->input.data && tail <= 1024) {
                            /* Zero-copy ownership transfer of the read buffer. */
                            char *stolen = page->input.data;
                            size_t scap = page->input.cap;
                            char *dst = (char *)data;
                            dst[n] = '\0';
                            page->reply_buf = stolen;
                            page->reply_cap = scap;
                            page->reply = dst;
                            page->reply_len = n;
                            page->string_reply = text;
                            buf_init(&page->input);
                            if (tail > 0) buf_append(&page->input, stolen + len + 1, tail);
                            return 1;
                        }
                        char *copy = malloc(n + 1);
                        if (!copy) _exit(70);
                        memcpy(copy, data, n);
                        copy[n] = '\0';
                        page->reply_buf = copy;
                        page->reply_cap = 0;
                        page->reply = copy;
                        page->reply_len = n;
                        page->string_reply = text;
                        return 0;
                    }
                }
            }
        }
    }
    post_event(4, page->id, line, len);
    return 0;
}

static void page_ended(Page *p) {
    int id = p->id;
    drop_page(p);
    post_event(5, id, NULL, 0);
}

static void page_read(Page *page) {
    for (;;) {
        recycle_take(&page->input);
        size_t chunk = 65536;
        if (page->input.cap > page->input.len + 1) {
            size_t avail = page->input.cap - page->input.len - 1;
            if (avail > chunk) chunk = avail > 262144 ? 262144 : avail;
        }
        buf_reserve(&page->input, chunk);
        ssize_t n = read(page->fd, page->input.data + page->input.len, chunk);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) return;
        if (n <= 0) { page_ended(page); return; }

        size_t start = page->input.len;
        page->input.len += (size_t)n;
        page->input.data[page->input.len] = '\0';
        char *end;
        while ((end = memchr(page->input.data + start, '\n', page->input.len - start))) {
            size_t len = (size_t)(end - page->input.data);
            if (len > max_page_bytes) { page_ended(page); return; }
            size_t tail = page->input.len - len - 1;
            int stolen = 0;
            if (!page->started) {
                int pid = 0;
                if (sscanf(page->input.data, "{\"pid\":%d}", &pid) == 1 && pid > 1)
                    page->pidfd = (int)syscall(SYS_pidfd_open, pid, 0);
                page->started = 1;
            } else if (len > 0) {
                stolen = page_message(page, page->input.data, len, tail);
            }
            if (!stolen) {
                if (len >= (1 << 20)) {
                    Buf nb; buf_init(&nb);
                    if (tail) buf_append(&nb, end + 1, tail);
                    buf_free(&page->input);
                    page->input = nb;
                } else {
                    if (tail) memmove(page->input.data, end + 1, tail);
                    page->input.len = tail;
                    if (page->input.data) page->input.data[tail] = '\0';
                }
            }
            start = 0;
        }
        if (page->input.len > max_page_bytes) { page_ended(page); return; }
        if ((size_t)n < chunk) return;
    }
}

static void page_flush(Page *p) {
    while (p->out_off < p->output.len) {
        ssize_t n = send(p->fd, p->output.data + p->out_off, p->output.len - p->out_off, MSG_NOSIGNAL);
        if (n > 0) { p->out_off += (size_t)n; continue; }
        if (n < 0 && errno == EINTR) continue;
        if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) return;
        shutdown(p->fd, SHUT_RDWR);
        return;
    }
    if (p->output.cap > 262144) buf_free(&p->output);
    else p->output.len = 0;
    p->out_off = 0;
}

static int open_page(int from_reserved) {
    if (from_reserved) {
        if (reserved_pages == 0 || pages_count >= max_engines) return -1;
    } else if (pages_count + reserved_pages >= max_engines) {
        return -1;
    }
    struct sockaddr_un addr = { .sun_family = AF_UNIX };
    if (strlen(socket_path) >= sizeof addr.sun_path) return -1;
    strcpy(addr.sun_path, socket_path);
    int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (fd < 0 || connect(fd, (struct sockaddr *)&addr, sizeof addr) < 0) {
        if (fd >= 0) close(fd);
        return -1;
    }
    int flags = fcntl(fd, F_GETFL, 0);
    if (flags < 0 || fcntl(fd, F_SETFL, flags | O_NONBLOCK) < 0) {
        close(fd);
        return -1;
    }
    int sockbuf = 1048576;
    setsockopt(fd, SOL_SOCKET, SO_RCVBUF, &sockbuf, sizeof sockbuf);
    setsockopt(fd, SOL_SOCKET, SO_SNDBUF, &sockbuf, sizeof sockbuf);
    Page *p = calloc(1, sizeof *p);
    if (!p) { close(fd); return -1; }
    if (from_reserved) reserved_pages--;
    p->id = ++serial;
    p->fd = fd;
    p->pidfd = -1;
    p->prev = pages_tail;
    if (pages_tail) pages_tail->next = p;
    else pages_head = p;
    pages_tail = p;
    unsigned b = (unsigned)p->id & (PAGE_BUCKETS - 1);
    p->hnext = page_buckets[b];
    page_buckets[b] = p;
    page_fd_set(fd, p);
    pages_count++;
    return p->id;
}

/* ----------------------------------------------------------- slow crypto */
#ifdef KS_CRYPTO
/* Making an RSA key or stretching a password can take seconds. Those run on
 * threads of their own, and the event loop reports the answer. Only a thread
 * that runs touches its job; the queue belongs to the main thread. */
enum { CRYPTO_THREADS = 4 };
typedef struct CryptoJob {
    struct CryptoJob *next;
    int id;
    char *data;
    size_t len;
    void *result;
} CryptoJob;
static GBytesService crypto_mod;
static CryptoJob *crypto_head, *crypto_tail;
static int crypto_running, crypto_pipe[2] = { -1, -1 };

static JsonService crypto_service(void) {
    return (JsonService)load_gbytes_service(&crypto_mod, "crypto.so", "ks_crypto");
}

static void *crypto_thread(void *arg) {
    CryptoJob *job = arg;
    job->result = ((JsonService)crypto_mod.entry)(job->data, job->len);
    ssize_t n;
    do { n = write(crypto_pipe[1], &job, sizeof job); } while (n < 0 && errno == EINTR);
    return NULL;
}

static void crypto_finish(CryptoJob *job) {
    size_t len = 0;
    const void *text = job->result ? crypto_mod.bytes_data(job->result, &len) : NULL;
    post_event(18, job->id, text, len);
    if (job->result) crypto_mod.bytes_unref(job->result);
    explicit_bzero(job->data, job->len);
    free(job->data);
    free(job);
}

static void crypto_start(void) {
    while (crypto_head && crypto_running < CRYPTO_THREADS) {
        CryptoJob *job = crypto_head;
        crypto_head = job->next;
        if (!crypto_head) crypto_tail = NULL;
        pthread_t tid;
        if (pthread_create(&tid, NULL, crypto_thread, job) == 0) {
            pthread_detach(tid);
            crypto_running++;
        } else crypto_finish(job);
    }
}

static int crypto_queue(int id, Slice data) {
    if (!crypto_service() || (crypto_pipe[0] < 0 && pipe2(crypto_pipe, O_CLOEXEC) < 0)) return -1;
    CryptoJob *job = calloc(1, sizeof *job);
    if (!job || !(job->data = malloc((size_t)data.len + 1))) _exit(70);
    memcpy(job->data, data.data, (size_t)data.len);
    job->len = (size_t)data.len;
    job->id = id;
    if (crypto_tail) crypto_tail->next = job;
    else crypto_head = job;
    crypto_tail = job;
    crypto_start();
    return 0;
}

static void crypto_read(void) {
    CryptoJob *job;
    ssize_t n;
    do { n = read(crypto_pipe[0], &job, sizeof job); } while (n < 0 && errno == EINTR);
    if (n != (ssize_t)sizeof job) return;
    crypto_running--;
    crypto_finish(job);
    crypto_start();
}
#endif

/* ----------------------------------------------------------- event loop */
static int poll_event(int64_t due) {
    static struct pollfd *pfds;
    static int pfds_cap;

    for (Client *c = clients_head; c; c = c->next) {
        if (c->out_off < c->out.len) client_flush(c);
    }

    while (!ev_head) {
#ifdef KS_PGO_TRAIN
        if (pgo_stop) return -1;
#endif
        int64_t now = monotonic_ms();
        int timeout_ms = -1;
        if (due >= 0) {
            int64_t rem = due - now;
            if (rem <= 0) return 0;
            timeout_ms = rem > INT32_MAX ? INT32_MAX : (int)rem;
        }

        int h1_need = http1_poll_count();
        int needed = 3 + (int)pages_count + h1_need + 64;
        for (Client *c = clients_head; c; c = c->next) needed++;
        if (needed > pfds_cap) {
            pfds_cap = needed + 64;
            pfds = realloc(pfds, (size_t)pfds_cap * sizeof *pfds);
            if (!pfds) _exit(70);
        }

        int idx = 0;
        int srv_idx = -1;
        if (server_fd >= 0) {
            srv_idx = idx;
            pfds[idx++] = (struct pollfd){ .fd = server_fd, .events = POLLIN, .revents = 0 };
        }
#ifdef KS_CRYPTO
        int crypto_idx = -1;
        if (crypto_running) {
            crypto_idx = idx;
            pfds[idx++] = (struct pollfd){ .fd = crypto_pipe[0], .events = POLLIN, .revents = 0 };
        }
#endif
        int cli_start = idx;
        for (Client *c = clients_head; c; c = c->next) {
            short ev = POLLIN;
            if (c->out_off < c->out.len) ev |= POLLOUT;
            pfds[idx++] = (struct pollfd){ .fd = c->fd, .events = ev, .revents = 0 };
        }
        int cli_end = idx;

        int page_start = idx;
        for (Page *p = pages_head; p; p = p->next) {
            short ev = POLLIN;
            if (p->out_off < p->output.len) ev |= POLLOUT;
            pfds[idx++] = (struct pollfd){ .fd = p->fd, .events = ev, .revents = 0 };
        }
        int page_end = idx;

        int h1_start = idx;
        int h1_n = http1_poll_fill(pfds + idx, pfds_cap - idx, &timeout_ms);
        idx += h1_n;

        int net_start = idx;
        int net_n = 0;
        if (net_mod.ok) {
            net_n = net_mod.poll_prep(pfds + idx, pfds_cap - idx, &timeout_ms);
            if (idx + net_n > pfds_cap) {
                pfds_cap = idx + net_n + 64;
                pfds = realloc(pfds, (size_t)pfds_cap * sizeof *pfds);
                if (!pfds) _exit(70);
                net_n = net_mod.poll_prep(pfds + idx, pfds_cap - idx, &timeout_ms);
            }
            idx += net_n;
        }

        int rc = poll(pfds, (nfds_t)idx, timeout_ms);
        if (rc < 0 && errno != EINTR) _exit(70);
#ifdef KS_PGO_TRAIN
        if (pgo_stop) return -1;
#endif

        if (srv_idx >= 0 && (pfds[srv_idx].revents & POLLIN)) accept_clients();
#ifdef KS_CRYPTO
        if (crypto_idx >= 0 && (pfds[crypto_idx].revents & POLLIN)) crypto_read();
#endif

        for (int i = cli_start; i < cli_end; i++) {
            short rev = pfds[i].revents;
            if (!rev) continue;
            int fd = pfds[i].fd;
            Client *c = (fd >= 0 && (size_t)fd < cli_by_fd_cap) ? cli_by_fd[fd] : NULL;
            if (!c) continue;
            if (rev & POLLOUT) client_flush(c);
            if (!c->closing && (rev & (POLLIN | POLLHUP | POLLERR))) client_read(c);
            if (c->closing) {
                client_flush(c);
                if (c->out_off == c->out.len || (rev & (POLLERR | POLLHUP)))
                    drop_client(c, 1);
            }
        }
        /* Reap any clients already marked closing whose write queue emptied. */
        for (Client *c = clients_head, *next; c; c = next) {
            next = c->next;
            if (c->closing && c->out_off == c->out.len) drop_client(c, 1);
        }

        for (int i = page_start; i < page_end; i++) {
            short rev = pfds[i].revents;
            if (!rev) continue;
            int fd = pfds[i].fd;
            Page *p = (fd >= 0 && (size_t)fd < page_by_fd_cap) ? page_by_fd[fd] : NULL;
            if (!p) continue;
            if (rev & POLLOUT) page_flush(p);
            if (rev & (POLLIN | POLLHUP | POLLERR)) page_read(p);
        }

        if (h1_n > 0) http1_poll_handle(pfds + h1_start, h1_n);
        else http1_tick();

        if (net_mod.ok) net_mod.poll_disp(pfds + net_start, net_n);

        if (due >= 0 && !ev_head && monotonic_ms() >= due) return 0;
    }

    Event *e = ev_head;
    ev_head = e->next;
    if (!ev_head) ev_tail = NULL;
    current.id = e->id;
    set_current_take(e->data, e->len);
    int kind = e->kind;
    free(e);
    return kind;
}

/* ----------------------------------------------------------- HTTP & WS ops */
static int handle_http_request(Slice data) {
    JCursor cur = { (const char *)data.data, (const char *)data.data + data.len };
    j_ws(&cur);
    if (cur.p >= cur.end || *cur.p != '{') return -1;
    cur.p++;

    Buf url_b = {0}, method_b = {0}, ctx_b = {0}, body_b = {0};
    int has_url = 0, has_method = 0, has_ctx = 0, has_body = 0;
    Http1Header *hdrs = NULL;
    size_t nhdrs = 0, hcap = 0;

    j_ws(&cur);
    while (cur.p < cur.end && *cur.p != '}') {
        Buf key;
        if (!j_string(&cur, &key)) goto parse_fail;
        j_ws(&cur);
        if (cur.p >= cur.end || *cur.p != ':') { buf_free(&key); goto parse_fail; }
        cur.p++;
        j_ws(&cur);

        if (cur.p >= cur.end) { buf_free(&key); goto parse_fail; }
        if (!strcmp(key.data, "url") && *cur.p == '"') {
            has_url = j_string(&cur, &url_b);
        } else if (!strcmp(key.data, "method") && *cur.p == '"') {
            has_method = j_string(&cur, &method_b);
        } else if (!strcmp(key.data, "contextId") && *cur.p == '"') {
            has_ctx = j_string(&cur, &ctx_b);
        } else if (!strcmp(key.data, "body") && *cur.p == '"') {
            has_body = j_string(&cur, &body_b);
        } else if (!strcmp(key.data, "headers") && *cur.p == '[') {
            cur.p++;
            j_ws(&cur);
            while (cur.p < cur.end && *cur.p != ']') {
                if (*cur.p != '[') { buf_free(&key); goto parse_fail; }
                cur.p++;
                Buf hk = {0}, hv = {0};
                if (!j_string(&cur, &hk)) { buf_free(&key); goto parse_fail; }
                j_ws(&cur);
                if (cur.p >= cur.end || *cur.p != ',') { buf_free(&hk); buf_free(&key); goto parse_fail; }
                cur.p++;
                if (!j_string(&cur, &hv)) { buf_free(&hk); buf_free(&key); goto parse_fail; }
                j_ws(&cur);
                if (cur.p >= cur.end || *cur.p != ']') { buf_free(&hk); buf_free(&hv); buf_free(&key); goto parse_fail; }
                cur.p++;
                if (hk.data && hv.data && !strpbrk(hk.data, "\r\n:") && !strpbrk(hv.data, "\r\n")) {
                    if (nhdrs == hcap) {
                        hcap = hcap ? hcap * 2 : 16;
                        hdrs = realloc(hdrs, hcap * sizeof *hdrs);
                    }
                    hdrs[nhdrs].key = hk.data;
                    hdrs[nhdrs].val = utf8_to_latin1_alloc(hv.data, hv.len);
                    buf_free(&hv);
                    nhdrs++;
                } else {
                    buf_free(&hk); buf_free(&hv);
                }
                j_ws(&cur);
                if (cur.p < cur.end && *cur.p == ',') { cur.p++; j_ws(&cur); }
            }
            if (cur.p < cur.end && *cur.p == ']') cur.p++;
        } else {
            if (!j_skip(&cur)) { buf_free(&key); goto parse_fail; }
        }
        buf_free(&key);
        j_ws(&cur);
        if (cur.p < cur.end && *cur.p == ',') { cur.p++; j_ws(&cur); }
    }

    if (!has_url || !has_method) goto parse_fail;
    ParsedUri u;
    char okey[128];
    if (!parse_loopback_uri(url_b.data, "http", "https", &u, okey, sizeof okey) ||
        !origin_allowed_key(okey)) {
        parsed_uri_free(&u);
        goto parse_fail;
    }

    int id = ++serial;
    int rc;
    if (!strcmp(u.scheme, "http")) {
        uint8_t *raw_body = NULL;
        size_t raw_len = 0;
        if (has_body) raw_body = b64_decode_alloc(body_b.data, body_b.len, &raw_len);
        Http1Req req = {
            .method = method_b.data,
            .host = u.host,
            .port = u.port,
            .path = u.path,
            .query = u.query,
            .context = has_ctx ? ctx_b.data : NULL,
            .headers = hdrs,
            .nheaders = nhdrs,
            .body = raw_body,
            .body_len = raw_len,
            .has_body = has_body,
        };
        rc = http1_send(id, &req);
        free(raw_body);
    } else {
        rc = ensure_net() ? net_mod.request(id, (const char *)data.data, (size_t)data.len) : -1;
    }
    parsed_uri_free(&u);
    for (size_t i = 0; i < nhdrs; i++) { free((void *)hdrs[i].key); free((void *)hdrs[i].val); }
    free(hdrs);
    buf_free(&url_b); buf_free(&method_b); buf_free(&ctx_b); buf_free(&body_b);
    return rc == 0 ? id : -1;

parse_fail:
    for (size_t i = 0; i < nhdrs; i++) { free((void *)hdrs[i].key); free((void *)hdrs[i].val); }
    free(hdrs);
    buf_free(&url_b); buf_free(&method_b); buf_free(&ctx_b); buf_free(&body_b);
    return -1;
}

static int handle_ws_open(Slice data) {
    /* Extract URL and check loopback + KS_FIXTURE_ORIGINS before loading net.so. */
    JCursor cur = { (const char *)data.data, (const char *)data.data + data.len };
    j_ws(&cur);
    if (cur.p >= cur.end || *cur.p != '{') return -1;
    cur.p++;
    Buf url_b = {0};
    int has_url = 0;
    j_ws(&cur);
    while (cur.p < cur.end && *cur.p != '}') {
        Buf key;
        if (!j_string(&cur, &key)) break;
        j_ws(&cur);
        if (cur.p >= cur.end || *cur.p != ':') { buf_free(&key); break; }
        cur.p++;
        j_ws(&cur);
        if (cur.p >= cur.end) { buf_free(&key); break; }
        if (!strcmp(key.data, "url") && *cur.p == '"') has_url = j_string(&cur, &url_b);
        else if (!j_skip(&cur)) { buf_free(&key); break; }
        buf_free(&key);
        j_ws(&cur);
        if (cur.p < cur.end && *cur.p == ',') { cur.p++; j_ws(&cur); }
    }
    if (!has_url) { buf_free(&url_b); return -1; }
    ParsedUri u;
    char okey[128];
    int ok = parse_loopback_uri(url_b.data, "ws", "wss", &u, okey, sizeof okey) && origin_allowed_key(okey);
    parsed_uri_free(&u);
    buf_free(&url_b);
    if (!ok) return -1;
    if (!ensure_net()) return -1;
    int id = ++serial;
    return net_mod.ws_open(id, (const char *)data.data, (size_t)data.len) == 0 ? id : -1;
}

/* ----------------------------------------------------------- factory & startup */
static int parse_env_u64(const char *name, uint64_t lo, uint64_t hi, uint64_t *out) {
    const char *s = getenv(name);
    if (!s) return 1;
    if (!*s || !isdigit((unsigned char)*s)) return 0;
    char *end = NULL;
    errno = 0;
    unsigned long long v = strtoull(s, &end, 10);
    if (errno || !end || *end != '\0' || v < lo || v > hi) return 0;
    *out = (uint64_t)v;
    return 1;
}

static void *watch_factory(void *arg) {
    (void)arg;
    int st;
    while (waitpid(factory_pid, &st, 0) < 0 && errno == EINTR) {}
    _exit(70);
}

static int start_host(void) {
    if (!load_origins()) {
        fprintf(stderr, "KS_FIXTURE_ORIGINS requires comma-separated loopback HTTP(S) origins\n");
        return -1;
    }
    if (!parse_env_u64("KS_MAX_ENGINES", 1, INT32_MAX, &max_engines) ||
        !parse_env_u64("KS_MAX_PAGE_BYTES", 1024, INT32_MAX, &max_page_bytes)) {
        fprintf(stderr, "Invalid native engine limit\n");
        return -1;
    }

    const char *tmp = getenv("TMPDIR");
    if (!tmp || !*tmp) tmp = "/tmp";
    char dir[PATH_MAX];
    if (snprintf(dir, sizeof dir, "%s/ks-engine-XXXXXX", tmp) >= (int)sizeof dir) return -1;
    if (!mkdtemp(dir)) { perror("ks-serve: mkdtemp"); return -1; }
    size_t sp_len = strlen(dir) + sizeof("/engine");
    socket_path = malloc(sp_len);
    snprintf(socket_path, sp_len, "%s/engine", dir);

    int in_pipe[2], out_pipe[2];
    if (pipe2(in_pipe, O_CLOEXEC) < 0 || pipe2(out_pipe, O_CLOEXEC) < 0) {
        perror("ks-serve: pipe");
        return -1;
    }

    const char *limit_names[] = {
        "KS_PAGE_RSS_MIB", "KS_FACTORY_RSS_MIB", "KS_BROWSER_RSS_MIB",
        "KS_PAGE_CPU_SECONDS", "KS_PAGE_WALL_SECONDS"
    };
    char *child_env[8];
    int env_n = 0;
    for (size_t i = 0; i < sizeof limit_names / sizeof *limit_names; i++) {
        const char *val = getenv(limit_names[i]);
        if (val) {
            size_t l = strlen(limit_names[i]) + 1 + strlen(val) + 1;
            char *entry = malloc(l);
            snprintf(entry, l, "%s=%s", limit_names[i], val);
            child_env[env_n++] = entry;
        }
    }
    child_env[env_n] = NULL;

    pid_t pid = fork();
    if (pid < 0) {
        perror("ks-serve: fork");
        return -1;
    }
    if (pid == 0) {
        dup2(in_pipe[0], 0);
        dup2(out_pipe[1], 1);
        char *argv[] = { (char *)program, "--from", socket_path, (char *)assets, NULL };
        execve(program, argv, child_env);
        perror("ks-serve: execve");
        _exit(127);
    }
    for (int i = 0; i < env_n; i++) free(child_env[i]);
    close(in_pipe[0]);
    close(out_pipe[1]);
    factory_pid = pid;
    factory_stdin = in_pipe[1];
    (void)factory_stdin;
    factory_stdout = out_pipe[0];

    server_fd = socket(AF_INET, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    if (server_fd < 0) { perror("ks-serve: socket"); return -1; }
    int one = 1;
    setsockopt(server_fd, SOL_SOCKET, SO_REUSEADDR, &one, sizeof one);
    struct sockaddr_in addr = {0};
    addr.sin_family = AF_INET;
    addr.sin_port = htons((uint16_t)listen_port);
    addr.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    if (bind(server_fd, (struct sockaddr *)&addr, sizeof addr) < 0 ||
        listen(server_fd, 64) < 0) {
        perror("ks-serve: listen");
        return -1;
    }
    socklen_t alen = sizeof addr;
    if (getsockname(server_fd, (struct sockaddr *)&addr, &alen) == 0)
        listen_port = ntohs(addr.sin_port);

    Http1Callbacks cb = {
        .post = post_event,
        .dec_new = lazy_dec_new,
        .dec_push = lazy_dec_push,
        .dec_read = lazy_dec_read,
        .dec_free = lazy_dec_free,
        .has_decoders = net_module_available(),
    };
    http1_init(&cb);
    set_current_copy(assets, strlen(assets));
    return 0;
}

/* ----------------------------------------------------------- file helpers */
static int mkdir_p(const char *path, mode_t mode) {
    char tmp[PATH_MAX];
    size_t len = strlen(path);
    if (len == 0 || len >= sizeof tmp) return -1;
    memcpy(tmp, path, len + 1);
    for (char *p = tmp + 1; *p; p++) {
        if (*p == '/') {
            *p = '\0';
            if (mkdir(tmp, mode) < 0 && errno != EEXIST) return -1;
            *p = '/';
        }
    }
    if (mkdir(tmp, mode) < 0 && errno != EEXIST) return -1;
    return 0;
}

static char *read_entire_file(const char *path, size_t *out_len) {
    int fd = open(path, O_RDONLY | O_CLOEXEC);
    if (fd < 0) return NULL;
    struct stat st;
    if (fstat(fd, &st) < 0 || !S_ISREG(st.st_mode)) { close(fd); return NULL; }
    size_t cap = st.st_size > 0 ? (size_t)st.st_size : 4096;
    char *buf = malloc(cap + 1);
    if (!buf) { close(fd); return NULL; }
    size_t got = 0;
    for (;;) {
        if (got == cap) {
            cap *= 2;
            char *nb = realloc(buf, cap + 1);
            if (!nb) { free(buf); close(fd); return NULL; }
            buf = nb;
        }
        ssize_t n = read(fd, buf + got, cap - got);
        if (n < 0 && errno == EINTR) continue;
        if (n < 0) { free(buf); close(fd); return NULL; }
        if (n == 0) break;
        got += (size_t)n;
    }
    close(fd);
    buf[got] = '\0';
    *out_len = got;
    return buf;
}

static int handle_download(Slice data) {
    JCursor cur = { (const char *)data.data, (const char *)data.data + data.len };
    j_ws(&cur);
    if (cur.p >= cur.end || *cur.p != '{') return -1;
    cur.p++;
    Buf dir = {0}, file = {0}, body = {0};
    int hdir = 0, hfile = 0, hbody = 0;
    j_ws(&cur);
    while (cur.p < cur.end && *cur.p != '}') {
        Buf key;
        if (!j_string(&cur, &key)) goto fail;
        j_ws(&cur);
        if (cur.p >= cur.end || *cur.p != ':') { buf_free(&key); goto fail; }
        cur.p++;
        j_ws(&cur);
        if (cur.p >= cur.end) { buf_free(&key); goto fail; }
        if (!strcmp(key.data, "dir") && *cur.p == '"') hdir = j_string(&cur, &dir);
        else if (!strcmp(key.data, "file") && *cur.p == '"') hfile = j_string(&cur, &file);
        else if (!strcmp(key.data, "body") && *cur.p == '"') hbody = j_string(&cur, &body);
        else if (!j_skip(&cur)) { buf_free(&key); goto fail; }
        buf_free(&key);
        j_ws(&cur);
        if (cur.p < cur.end && *cur.p == ',') { cur.p++; j_ws(&cur); }
    }
    int rc = -1;
    if (hdir && hfile && file.len > 0 && !strchr(file.data, '/') &&
        strcmp(file.data, ".") && strcmp(file.data, "..") && hbody &&
        mkdir_p(dir.data, 0700) == 0) {
        char path[PATH_MAX];
        if (snprintf(path, sizeof path, "%s/%s", dir.data, file.data) < (int)sizeof path) {
            size_t n = 0;
            uint8_t *raw = b64_decode_alloc(body.data, body.len, &n);
            int fd = open(path, O_WRONLY | O_CREAT | O_TRUNC | O_CLOEXEC, 0600);
            if (fd >= 0) {
                size_t off = 0;
                int ok = 1;
                while (off < n) {
                    ssize_t w = write(fd, raw + off, n - off);
                    if (w < 0 && errno == EINTR) continue;
                    if (w <= 0) { ok = 0; break; }
                    off += (size_t)w;
                }
                if (close(fd) == 0 && ok) rc = 0;
            }
            free(raw);
        }
    }
    buf_free(&dir); buf_free(&file); buf_free(&body);
    return rc;
fail:
    buf_free(&dir); buf_free(&file); buf_free(&body);
    return -1;
}

/* ----------------------------------------------------------- transport entry */
typedef void *(*FontService)(int64_t, int, int, int);
typedef void *(*DomainService)(const char *, size_t, int);

int64_t transport(int64_t op, int64_t id, Slice data) {
    static char *option;
    set_current_take(NULL, 0);

    if (op == -1) {
        char *arg = malloc((size_t)data.len + 1);
        memcpy(arg, data.data, (size_t)data.len);
        arg[data.len] = '\0';
        if (!option) { option = arg; return 0; }
        if (!strcmp(option, "--port")) { listen_port = atoi(arg); free(arg); }
        else if (!strcmp(option, "--assets")) assets = arg;
        else if (!strcmp(option, "--engine")) program = arg;
        else if (strcmp(option, "--host") || strcmp(arg, "127.0.0.1")) {
            fprintf(stderr, "ks-serve: invalid argument %s\n", option);
            _exit(1);
        } else free(arg);
        free(option);
        option = NULL;
        return 0;
    }
    if (op == 0) return start_host();
    if (op == 1) {
        char ready;
        ssize_t n;
        do { n = read(factory_stdout, &ready, 1); } while (n < 0 && errno == EINTR);
        if (factory_stdout >= 0) { close(factory_stdout); factory_stdout = -1; }
        if (n != 1) {
            fprintf(stderr, "ks-serve: engine did not start\n");
            return -1;
        }
        if (getenv("KS_BROWSER_RSS_MIB")) {
            pthread_t tid;
            if (pthread_create(&tid, NULL, watch_factory, NULL) == 0)
                pthread_detach(tid);
        }
        printf("kitesurf-goose listening on ws://127.0.0.1:%d/devtools/browser\n", listen_port);
        fflush(stdout);
        return 0;
    }
    if (op == 2) return poll_event(id);
    if (op == 31) {
        if (!ev_head) return 0;
        Event *e = ev_head;
        ev_head = e->next;
        if (!ev_head) ev_tail = NULL;
        current.id = e->id;
        set_current_take(e->data, e->len);
        int kind = e->kind;
        free(e);
        return kind;
    }
    if (op == 3 || op == 4) {
        Client *c = find_client((int)id);
        if (c && c->ws_open && !c->closing) {
            if (op == 4) {
                if (c->out_off < c->out.len) client_flush(c);
                uint8_t code[2] = { 0x03, 0xE8 };
                ws_send_frame(c, 0x8, code, 2);
                c->closing = 1;
                if (c->out_off == c->out.len) drop_client(c, 0);
            } else {
                ws_queue_frame(c, 0x1, data.data, (size_t)data.len);
            }
        }
        return 0;
    }
    if (op == 5) return open_page(id != 0);
    if (op == 32) {
        if (pages_count + reserved_pages >= max_engines) return -1;
        reserved_pages++;
        return 0;
    }
    if (op == 33) {
        if (reserved_pages > 0) reserved_pages--;
        return 0;
    }
    if (op == 6) {
        Page *p = find_page((int)id);
        if (p) {
            size_t queued = p->output.len - p->out_off;
            if ((uint64_t)data.len >= max_page_bytes - queued) {
                page_ended(p);
                return -1;
            }
            buf_append(&p->output, data.data, (size_t)data.len);
            buf_putc(&p->output, '\n');
            page_flush(p);
        }
        return 0;
    }
    if (op == 34) return body_cache_put((const char *)data.data, (size_t)data.len, id != 0);
    if (op == 35) {
        Page *p = find_page((int)id);
        if (!p) return 0;
        const char *s = (const char *)data.data;
        size_t n = (size_t)data.len;
        uint32_t handle = 0;
        size_t pos = 0;
        while (pos < n && s[pos] >= '0' && s[pos] <= '9') {
            handle = handle * 10u + (uint32_t)(s[pos++] - '0');
        }
        if (pos == 0 || pos + 2 > n || s[pos] != '{') return -1;
        const char *hdr = s + pos;
        size_t hlen = n - pos;
        if (hlen < 2 || hdr[hlen - 2] != '}' || hdr[hlen - 1] != '}') return -1;
        const CachedBody *cb = (handle & 0x80000000u) ? expr_cache_find(handle) : body_cache_find(handle);
        if (!cb) return -1;
        static const char body_key[] = ",\"body\":";
        static const char body_end[] = "}}\n";
        size_t total = (hlen - 2) + (sizeof(body_key) - 1) + cb->len + (sizeof(body_end) - 1);
        size_t queued = p->output.len - p->out_off;
        if ((uint64_t)total >= max_page_bytes - queued) {
            page_ended(p);
            return -1;
        }
        if (queued == 0) {
            struct iovec iov[4] = {
                { .iov_base = (void *)hdr, .iov_len = hlen - 2 },
                { .iov_base = (void *)body_key, .iov_len = sizeof(body_key) - 1 },
                { .iov_base = cb->json, .iov_len = cb->len },
                { .iov_base = (void *)body_end, .iov_len = sizeof(body_end) - 1 },
            };
            ssize_t w = writev(p->fd, iov, 4);
            if (w == (ssize_t)total) return 0;
            size_t skip = (w > 0) ? (size_t)w : 0;
            if (w < 0 && errno != EINTR && errno != EAGAIN && errno != EWOULDBLOCK) {
                shutdown(p->fd, SHUT_RDWR);
                return 0;
            }
            buf_reserve(&p->output, total - skip);
            for (int k = 0; k < 4; k++) {
                if (skip >= iov[k].iov_len) { skip -= iov[k].iov_len; continue; }
                buf_append(&p->output, (const char *)iov[k].iov_base + skip, iov[k].iov_len - skip);
                skip = 0;
            }
            page_flush(p);
            return 0;
        }
        buf_reserve(&p->output, total);
        buf_append(&p->output, hdr, hlen - 2);
        buf_append(&p->output, body_key, sizeof(body_key) - 1);
        buf_append(&p->output, cb->json, cb->len);
        buf_append(&p->output, body_end, sizeof(body_end) - 1);
        page_flush(p);
        return 0;
    }
    if (op == 36) {
        /* Splice cached JSON string as "expression" into {"t":"cdp",...,"params":{...}} */
        Page *p = find_page((int)id);
        if (!p) return 0;
        const char *s = (const char *)data.data;
        size_t n = (size_t)data.len;
        uint32_t handle = 0;
        size_t pos = 0;
        while (pos < n && s[pos] >= '0' && s[pos] <= '9') {
            handle = handle * 10u + (uint32_t)(s[pos++] - '0');
        }
        if (pos == 0 || pos + 2 > n || s[pos] != '{') return -1;
        const char *hdr = s + pos;
        size_t hlen = n - pos;
        if (hlen < 3 || hdr[hlen - 2] != '}' || hdr[hlen - 1] != '}') return -1;
        const CachedBody *cb = (handle & 0x80000000u) ? expr_cache_find(handle) : body_cache_find(handle);
        if (!cb) return -1;
        int empty_params = (hdr[hlen - 3] == '{');
        const char *ekey = empty_params ? "\"expression\":" : ",\"expression\":";
        size_t ekey_len = empty_params ? 13 : 14;
        static const char expr_end[] = "}}\n";
        size_t total = (hlen - 2) + ekey_len + cb->len + (sizeof(expr_end) - 1);
        size_t queued = p->output.len - p->out_off;
        if ((uint64_t)total >= max_page_bytes - queued) {
            page_ended(p);
            return -1;
        }
        if (queued == 0) {
            struct iovec iov[4] = {
                { .iov_base = (void *)hdr, .iov_len = hlen - 2 },
                { .iov_base = (void *)ekey, .iov_len = ekey_len },
                { .iov_base = cb->json, .iov_len = cb->len },
                { .iov_base = (void *)expr_end, .iov_len = sizeof(expr_end) - 1 },
            };
            ssize_t w = writev(p->fd, iov, 4);
            if (w == (ssize_t)total) return 0;
            size_t skip = (w > 0) ? (size_t)w : 0;
            if (w < 0 && errno != EINTR && errno != EAGAIN && errno != EWOULDBLOCK) {
                shutdown(p->fd, SHUT_RDWR);
                return 0;
            }
            buf_reserve(&p->output, total - skip);
            for (int k = 0; k < 4; k++) {
                if (skip >= iov[k].iov_len) { skip -= iov[k].iov_len; continue; }
                buf_append(&p->output, (const char *)iov[k].iov_base + skip, iov[k].iov_len - skip);
                skip = 0;
            }
            page_flush(p);
            return 0;
        }
        buf_reserve(&p->output, total);
        buf_append(&p->output, hdr, hlen - 2);
        buf_append(&p->output, ekey, ekey_len);
        buf_append(&p->output, cb->json, cb->len);
        buf_append(&p->output, expr_end, sizeof(expr_end) - 1);
        page_flush(p);
        return 0;
    }
    if (op == 38) {
        uint32_t handle = (uint32_t)id;
        const CachedBody *cb = (handle & 0x80000000u) ? expr_cache_find(handle) : body_cache_find(handle);
        if (!cb) return -1;
        set_current_take(cb->json, cb->len);
        return -2;
    }
    if (op == 39) {
        /* Direct C JSON-escape + send for Commit with raw UTF-8 HTML bytes. */
        int page_id = (int)(id >> 1);
        int streaming = (int)(id & 1);
        Page *p = find_page(page_id);
        if (!p) return 0;
        const char *s = (const char *)data.data;
        size_t n = (size_t)data.len;
        const char *nl = memchr(s, '\n', n);
        if (!nl || nl == s) return -1;
        size_t hlen = (size_t)(nl - s);
        if (hlen < 2 || s[0] != '{' || s[hlen - 1] != '}') return -1;
        const char *raw = nl + 1;
        size_t rlen = n - hlen - 1;
        if (rlen >= 3 && (uint8_t)raw[0] == 0xEF && (uint8_t)raw[1] == 0xBB && (uint8_t)raw[2] == 0xBF) {
            raw += 3;
            rlen -= 3;
        }
        if (streaming && rlen > 0 && raw[rlen - 1] == '\r') return -1;
        if (!utf8_valid_strict((const uint8_t *)raw, rlen)) return -1;
        static Buf cm_buf;
        cm_buf.len = 0;
        buf_reserve(&cm_buf, hlen + rlen + 64);
        buf_append(&cm_buf, s, hlen - 1);
        buf_puts(&cm_buf, ",\"html\":");
        buf_append_json_str(&cm_buf, raw, rlen);
        buf_puts(&cm_buf, "}\n");
        size_t total = cm_buf.len;
        size_t queued = p->output.len - p->out_off;
        if ((uint64_t)total >= max_page_bytes - queued) {
            page_ended(p);
            return -1;
        }
        if (queued == 0) {
            ssize_t w = send(p->fd, cm_buf.data, total, MSG_NOSIGNAL);
            if (w == (ssize_t)total) {
                if (cm_buf.cap > 524288) buf_free(&cm_buf);
                return 0;
            }
            size_t skip = (w > 0) ? (size_t)w : 0;
            if (w < 0 && errno != EINTR && errno != EAGAIN && errno != EWOULDBLOCK) {
                shutdown(p->fd, SHUT_RDWR);
                if (cm_buf.cap > 524288) buf_free(&cm_buf);
                return 0;
            }
            buf_append(&p->output, cm_buf.data + skip, total - skip);
            page_flush(p);
            if (cm_buf.cap > 524288) buf_free(&cm_buf);
            return 0;
        }
        buf_append(&p->output, cm_buf.data, total);
        page_flush(p);
        if (cm_buf.cap > 524288) buf_free(&cm_buf);
        return 0;
    }
    if (op == 37) {
        /* Direct C JSON-escape + writev for streaming HTML document chunks. */
        int page_id = (int)(id >> 2);
        int is_end = (int)(id & 1);
        int is_raw = (int)(id & 2);
        Page *p = find_page(page_id);
        if (!p) return 0;
        const char *s = (const char *)data.data;
        size_t n = (size_t)data.len;
        const char *nl = memchr(s, '\n', n);
        if (!nl || nl == s) return -1;
        size_t l_len = (size_t)(nl - s);
        const char *txt = nl + 1;
        size_t t_len = n - l_len - 1;
        if (is_raw) {
            if (!is_end && t_len > 0 && txt[t_len - 1] == '\r') return -1;
            if (!utf8_valid_strict((const uint8_t *)txt, t_len)) return -1;
        } else if (utf8_has_surrogate((const uint8_t *)txt, t_len)) return -1;
        static Buf ds_buf;
        ds_buf.len = 0;
        buf_reserve(&ds_buf, t_len + l_len + 96);
        buf_puts(&ds_buf, "{\"t\":\"fetched\",\"id\":-1,\"r\":{\"documentStream\":");
        buf_append_json_str(&ds_buf, s, l_len);
        buf_puts(&ds_buf, ",\"text\":");
        buf_append_json_str(&ds_buf, txt, t_len);
        buf_puts(&ds_buf, is_end ? ",\"end\":true}}\n" : ",\"end\":false}}\n");
        size_t total = ds_buf.len;
        size_t queued = p->output.len - p->out_off;
        if ((uint64_t)total >= max_page_bytes - queued) {
            page_ended(p);
            return -1;
        }
        if (queued == 0) {
            ssize_t w = send(p->fd, ds_buf.data, total, MSG_NOSIGNAL);
            if (w == (ssize_t)total) {
                if (ds_buf.cap > 524288) buf_free(&ds_buf);
                return 0;
            }
            size_t skip = (w > 0) ? (size_t)w : 0;
            if (w < 0 && errno != EINTR && errno != EAGAIN && errno != EWOULDBLOCK) {
                shutdown(p->fd, SHUT_RDWR);
                if (ds_buf.cap > 524288) buf_free(&ds_buf);
                return 0;
            }
            buf_append(&p->output, ds_buf.data + skip, total - skip);
            page_flush(p);
            if (ds_buf.cap > 524288) buf_free(&ds_buf);
            return 0;
        }
        buf_append(&p->output, ds_buf.data, total);
        page_flush(p);
        if (ds_buf.cap > 524288) buf_free(&ds_buf);
        return 0;
    }
    if (op == 7) {
        Page *p = find_page((int)id);
        if (p) drop_page(p);
        return 0;
    }
    if (op == 8) return handle_http_request(data);
    if (op == 9 || op == 22) {
        if (http1_has((int)id)) return op == 9 ? http1_cancel((int)id) : http1_read((int)id);
        if (net_mod.ok) return op == 9 ? net_mod.cancel((int)id) : net_mod.read((int)id);
        return -1;
    }
    if (op == 16) return handle_ws_open(data);
    if (op >= 17 && op <= 19) {
        if (!net_mod.ok) return -1;
        if (op == 19) {
            char *input = malloc((size_t)data.len + 1);
            memcpy(input, data.data, (size_t)data.len);
            input[data.len] = '\0';
            char *reason = NULL;
            int code = (int)strtol(input, &reason, 10);
            int rc = net_mod.ws_close((int)id, code, (reason && *reason) ? reason + 1 : NULL);
            free(input);
            return rc;
        }
        return net_mod.ws_send((int)id, op == 18, (const char *)data.data, (size_t)data.len);
    }
    if (op == 21) {
        uint8_t r[16];
        if (getrandom(r, 16, 0) != 16) {
            for (int i = 0; i < 16; i++) r[i] = (uint8_t)rand();
        }
        r[6] = (uint8_t)((r[6] & 0x0F) | 0x40);
        r[8] = (uint8_t)((r[8] & 0x3F) | 0x80);
        static const char HEX[] = "0123456789ABCDEF";
        char *uuid = malloc(33);
        for (int i = 0; i < 16; i++) {
            uuid[i * 2] = HEX[r[i] >> 4];
            uuid[i * 2 + 1] = HEX[r[i] & 0xF];
        }
        uuid[32] = '\0';
        set_current_take(uuid, 32);
        return -2;
    }
    if (op == 20) {
        const char *touch = getenv("KS_TOUCH");
        return touch ? atoi(touch) : 0;
    }
    if (op == 24) {
        size_t len = 0;
        uint8_t *raw = b64_decode_alloc((const char *)data.data, (size_t)data.len, &len);
        uint8_t digest[64];
        size_t dlen = 0;
        if (id == 1) { sha1_digest(raw, len, digest); dlen = 20; }
        else if (id == 256) { sha256_digest(raw, len, digest); dlen = 32; }
        else if (id == 384) { sha512_digest(raw, len, 1, digest); dlen = 48; }
        else if (id == 512) { sha512_digest(raw, len, 0, digest); dlen = 64; }
        else { free(raw); return -1; }
        free(raw);
        Buf out; buf_init(&out);
        buf_append_b64(&out, digest, dlen);
        set_current_take(out.data, out.len);
        return -2;
    }
    if (op == 26) {
#ifdef KS_CRYPTO
        JsonService run = crypto_service();
        if (!data.len) return run != NULL;
        if (run) take_gbytes(&crypto_mod, run((const char *)data.data, (size_t)data.len));
#else
        if (!data.len) return 0;
#endif
        return -2;
    }
#ifdef KS_CRYPTO
    if (op == 41) return crypto_queue(id, data);
#endif
    if (op == 25) {
#ifdef KS_ICU
        static GBytesService intl;
        JsonService run = (JsonService)load_gbytes_service(&intl, "intl.so", "ks_intl");
        if (run) take_gbytes(&intl, run((const char *)data.data, (size_t)data.len));
#endif
        return -2;
    }
    if (op == 23) {
#ifdef KS_FONTCONFIG
        static GBytesService font;
        FontService run = (FontService)load_gbytes_service(&font, "font.so", "ks_font");
        if (run) take_gbytes(&font, run(id >> 3, (int)(id & 1), (int)(id & 2), (int)(id & 4)));
#endif
        return -2;
    }
    if (op == 30) {
        char *path = malloc((size_t)data.len + 1);
        memcpy(path, data.data, (size_t)data.len);
        path[data.len] = '\0';
        DIR *dir = opendir(path);
        if (!dir) { free(path); return -1; }
        Buf out; buf_init(&out);
        buf_putc(&out, '[');
        int first = 1;
        struct dirent *ent;
        while ((ent = readdir(dir))) {
            const char *name = ent->d_name;
            if (!strcmp(name, ".") || !strcmp(name, "..")) continue;
            size_t nlen = strlen(name);
            if (!utf8_valid(name, nlen)) continue;
            char child[PATH_MAX];
            if (snprintf(child, sizeof child, "%s/%s", path, name) >= (int)sizeof child) continue;
            struct stat st;
            if (lstat(child, &st) != 0 || (!S_ISDIR(st.st_mode) && !S_ISREG(st.st_mode))) continue;
            if (!first) buf_putc(&out, ',');
            first = 0;
            buf_putc(&out, '[');
            buf_append_json_str(&out, name, nlen);
            buf_puts(&out, S_ISDIR(st.st_mode) ? ",true]" : ",false]");
        }
        closedir(dir);
        free(path);
        buf_putc(&out, ']');
        set_current_take(out.data, out.len);
        return -2;
    }
    if (op == 10 || op == 11 || op == 27) {
        char path[PATH_MAX];
        if (op == 11) {
            if ((size_t)data.len >= sizeof path) return -1;
            memcpy(path, data.data, (size_t)data.len);
            path[data.len] = '\0';
        } else {
            if (snprintf(path, sizeof path, "%s/%s", assets,
                         op == 10 ? "editing.js" : "scene_host.wasm") >= (int)sizeof path)
                return -1;
        }
        size_t n = 0;
        char *bytes = read_entire_file(path, &n);
        if (!bytes) return -1;
        if (op != 10) {
            Buf out; buf_init(&out);
            buf_append_b64(&out, (const uint8_t *)bytes, n);
            free(bytes);
            set_current_take(out.data, out.len);
        } else {
            set_current_take(bytes, n);
        }
        return -2;
    }
    if (op == 14 || op == 15) {
        Page *page = find_page((int)id);
        if (!page || !page->reply) return -1;
        char *rbuf = page->reply_buf;
        size_t rcap = page->reply_cap;
        char *reply = page->reply;
        size_t rlen = page->reply_len;
        int is_str = page->string_reply;
        page->reply_buf = NULL;
        page->reply_cap = 0;
        page->reply = NULL;
        page->reply_len = 0;
        if (op == 15) {
            if (reply == rbuf) {
                set_current_take(rbuf, rlen);
            } else {
                set_current_copy(reply, rlen);
                recycle_put(rbuf, rcap);
            }
            return -2;
        }
        /* Zero-copy writev: [ws_hdr, cdp_hdr[:-1], prefix, reply, suffix]. */
        char stack_hdr[256];
        char *header = (size_t)data.len < sizeof stack_hdr ? stack_hdr : malloc((size_t)data.len + 1);
        if (!header) _exit(70);
        memcpy(header, data.data, (size_t)data.len);
        header[data.len] = '\0';
        char *end = NULL;
        int cid = (int)strtol(header, &end, 10);
        Client *c = find_client(cid);
        if (c && c->ws_open && !c->closing && end && *end == '{') {
            size_t hlen = strlen(end);
            if (hlen > 0) {
                const char *pfx = is_str ? string_prefix : image_prefix;
                const char *sfx = is_str ? "\"}}}" : "\"}}";
                struct iovec parts[4] = {
                    { .iov_base = end, .iov_len = hlen - 1 },
                    { .iov_base = (void *)pfx, .iov_len = strlen(pfx) },
                    { .iov_base = reply, .iov_len = rlen },
                    { .iov_base = (void *)sfx, .iov_len = strlen(sfx) },
                };
                ws_send_iov(c, 0x1, parts, 4);
            }
        }
        if (header != stack_hdr) free(header);
        recycle_put(rbuf, rcap);
        return 0;
    }
    if (op == 13) return handle_download(data);
    if (op == 12) {
#ifdef KS_ICU
        static GBytesService domain;
        DomainService run = (DomainService)load_gbytes_service(&domain, "intl.so", "ks_domain");
        if (run) {
            take_gbytes(&domain, run((const char *)data.data, (size_t)data.len, id != 0));
            return -2;
        }
#endif
        if (id) return -2;
        /* Pure ASCII hostname fallback when intl.so is absent. */
        int ascii = 1;
        for (int64_t i = 0; i < data.len; i++)
            if ((unsigned char)((const char *)data.data)[i] >= 0x80) { ascii = 0; break; }
        if (ascii) {
            char *out = malloc((size_t)data.len + 1);
            for (int64_t i = 0; i < data.len; i++)
                out[i] = (char)tolower((unsigned char)((const char *)data.data)[i]);
            out[data.len] = '\0';
            set_current_take(out, (size_t)data.len);
        }
        return -2;
    }
    return 0;
}
