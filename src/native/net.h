/* Lazy network module interface between pure-POSIX ks-serve and net.so.
   net.so is loaded via dlopen only when HTTPS/HTTP2, outbound WebSockets,
   or compressed HTTP Content-Encoding is needed. */
#pragma once
#include <poll.h>
#include <stddef.h>
#include <stdint.h>

typedef struct {
    void (*post)(int kind, int id, const void *data, size_t len);
    int (*origin_allowed)(const char *origin_key);
} NetHost;

/* Decoder status codes returned by ks_net_dec_read(). */
enum {
    KS_DEC_OK = 0,
    KS_DEC_EOF = 1,
    KS_DEC_NEED_MORE = 2,
    KS_DEC_INVALID = -1,
    KS_DEC_ZSTD_WINDOW = -2,
};

typedef void (*KsNetInitFn)(const NetHost *host);
typedef int (*KsNetRequestFn)(int id, const char *json, size_t len);
typedef int (*KsNetIdFn)(int id);
typedef int (*KsNetWsOpenFn)(int id, const char *json, size_t len);
typedef int (*KsNetWsSendFn)(int id, int binary, const char *data, size_t len);
typedef int (*KsNetWsCloseFn)(int id, int code, const char *reason);
typedef int (*KsNetPollPrepFn)(struct pollfd *fds, int cap, int *timeout_ms);
typedef void (*KsNetPollDispFn)(struct pollfd *fds, int nfds);

typedef void *(*KsNetDecNewFn)(const char *encoding);
typedef void (*KsNetDecPushFn)(void *dec, const uint8_t *data, size_t len, int eof);
typedef int (*KsNetDecReadFn)(void *dec, uint8_t *out, size_t cap, size_t *out_len);
typedef void (*KsNetDecFreeFn)(void *dec);
