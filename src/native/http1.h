/* Pure POSIX loopback HTTP/1.1 client with keep-alive pooling.
   Zero GLib or json-c dependencies. Compressed responses optionally
   delegate Content-Encoding decoding to lazy net.so callbacks. */
#pragma once
#include <poll.h>
#include <stddef.h>
#include <stdint.h>

typedef struct {
    char *data;
    size_t len, cap;
} Buf;

void buf_init(Buf *b);
void buf_free(Buf *b);
void buf_reserve(Buf *b, size_t extra);
void buf_append(Buf *b, const void *src, size_t n);
void buf_puts(Buf *b, const char *s);
void buf_putc(Buf *b, char c);
void buf_append_json_str(Buf *b, const char *s, size_t n);
void buf_append_latin1_json_str(Buf *b, const char *s, size_t n);
void buf_append_b64(Buf *b, const uint8_t *src, size_t n);
uint8_t *b64_decode_alloc(const char *s, size_t len, size_t *out_len);
int64_t monotonic_ms(void);

typedef struct {
    const char *key;
    const char *val;
} Http1Header;

typedef struct {
    const char *method;
    const char *host;      /* "127.0.0.1", "::1", or "localhost" */
    int port;
    const char *path;
    const char *query;     /* NULL or query without '?' */
    const char *context;   /* NULL or browser context id */
    const Http1Header *headers;
    size_t nheaders;
    const uint8_t *body;
    size_t body_len;
    int has_body;
} Http1Req;

typedef struct {
    void (*post)(int kind, int id, const void *data, size_t len);
    void *(*dec_new)(const char *encoding, int *err);
    void (*dec_push)(void *dec, const uint8_t *data, size_t len, int eof);
    int (*dec_read)(void *dec, uint8_t *out, size_t cap, size_t *out_len);
    void (*dec_free)(void *dec);
    int has_decoders;
} Http1Callbacks;

void http1_init(const Http1Callbacks *cb);
int http1_send(int id, const Http1Req *req);
int http1_read(int id);
int http1_cancel(int id);
int http1_has(int id);
int http1_poll_count(void);
int http1_poll_fill(struct pollfd *fds, int cap, int *timeout_ms);
void http1_poll_handle(const struct pollfd *fds, int nfds);
void http1_tick(void);
