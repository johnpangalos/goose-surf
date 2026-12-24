/* Lazy network module (out/ks-modules/net.so): HTTPS/HTTP2 via libsoup-3.0,
   outbound page WebSockets, and pull-based Content-Encoding decoding via
   http-decoder.c. Never loaded for plain loopback CDP or uncompressed HTTP/1. */
#define _GNU_SOURCE
#include "net.h"
#include <gio/gio.h>
#include <glib.h>
#include <json-c/json.h>
#include <libsoup/soup.h>
#include <string.h>

GInputStream *http_decode(GInputStream *stream, const char *encoding);

static NetHost host_cb;
static SoupSession *http_session;
static GHashTable *requests;
static GHashTable *channels;
static GPollFD *g_fds;
static int g_fds_cap;
static int g_fds_len;
static gint g_max_prio;

#define KEY(n) GINT_TO_POINTER((int)(n))

static SoupSession *ensure_http(void) {
    if (!http_session) {
        http_session = soup_session_new_with_options(
            "proxy-resolver", NULL,
            "timeout", 60,
            "max-conns-per-host", 6,
            "max-conns", 64,
            NULL);
    }
    return http_session;
}

static char *latin1_to_utf8_net(const char *s) {
    GString *out = g_string_sized_new(strlen(s));
    for (const unsigned char *p = (const unsigned char *)s; *p; p++) {
        if (*p < 0x80) g_string_append_c(out, (char)*p);
        else {
            g_string_append_c(out, (char)(0xC0 | (*p >> 6)));
            g_string_append_c(out, (char)(0x80 | (*p & 0x3F)));
        }
    }
    return g_string_free(out, FALSE);
}

static char *utf8_to_latin1_net(const char *s) {
    GString *out = g_string_sized_new(strlen(s));
    for (const unsigned char *p = (const unsigned char *)s; *p; ) {
        if (*p < 0x80) { g_string_append_c(out, (char)*p++); }
        else if ((*p & 0xE0) == 0xC0 && (p[1] & 0xC0) == 0x80) {
            unsigned int cp = ((*p & 0x1F) << 6) | (p[1] & 0x3F);
            g_string_append_c(out, (char)(cp <= 0xFF ? cp : '?'));
            p += 2;
        } else { g_string_append_c(out, (char)*p++); }
    }
    return g_string_free(out, FALSE);
}

static char *fixture_origin_uri(GUri *uri, const char *plain, const char *secure) {
    const char *host = g_uri_get_host(uri);
    const char *scheme = g_uri_get_scheme(uri);
    if (!host || !scheme || g_uri_get_userinfo(uri)) return NULL;
    if (strcmp(host, "127.0.0.1") && strcmp(host, "::1") && strcmp(host, "localhost")) return NULL;
    gboolean tls = !strcmp(scheme, secure);
    if (!tls && strcmp(scheme, plain)) return NULL;
    int port = g_uri_get_port(uri);
    if (port < 0) port = tls ? 443 : 80;
    return g_strdup_printf("%s://%s:%d", tls ? "https" : "http",
                           !strcmp(host, "::1") ? "[::1]" : host, port);
}

static gboolean local_target(GUri *uri, const char *plain, const char *secure) {
    g_autofree char *key = fixture_origin_uri(uri, plain, secure);
    return key && host_cb.origin_allowed(key);
}

static SoupMessage *browser_message(const char *method, const char *url) {
    if (!method || !url) return NULL;
    g_autoptr(GError) error = NULL;
    g_autoptr(GUri) uri = g_uri_parse(url, SOUP_HTTP_URI_FLAGS, &error);
    if (!uri && (g_error_matches(error, G_URI_ERROR, G_URI_ERROR_BAD_PATH) ||
                 g_error_matches(error, G_URI_ERROR, G_URI_ERROR_BAD_QUERY) ||
                 g_error_matches(error, G_URI_ERROR, G_URI_ERROR_BAD_FRAGMENT)) &&
        strchr(url, '%') && !strpbrk(url, " \t\n\r"))
        uri = g_uri_parse(url, SOUP_HTTP_URI_FLAGS | G_URI_FLAGS_PARSE_RELAXED, NULL);
    return uri ? soup_message_new_from_uri(method, uri) : NULL;
}

static void add_hdr(const char *k, const char *v, gpointer list) {
    json_object *pair = json_object_new_array();
    g_autofree char *key = g_utf8_make_valid(k, -1);
    g_autofree char *value = latin1_to_utf8_net(v);
    json_object_array_add(pair, json_object_new_string(key));
    json_object_array_add(pair, json_object_new_string(value));
    json_object_array_add(list, pair);
}

typedef struct {
    int id;
    SoupMessage *msg;
    GCancellable *cancel;
    GInputStream *stream;
    gsize received;
    gboolean busy, switching;
    const char *error_code;
} NetRequest;

static void emit_response_head(NetRequest *r, gboolean no_body) {
    json_object *response = json_object_new_object();
    json_object *headers = json_object_new_array();
    soup_message_headers_foreach(soup_message_get_response_headers(r->msg), add_hdr, headers);
    json_object_object_add(response, "headers", headers);
    json_object *req_headers = json_object_new_array();
    SoupMessageHeaders *rh = soup_message_get_request_headers(r->msg);
    if (!soup_message_headers_get_one(rh, "Host")) {
        GUri *u = soup_message_get_uri(r->msg);
        const char *host = g_uri_get_host(u);
        int p = g_uri_get_port(u);
        const char *scheme = g_uri_get_scheme(u);
        int def = g_strcmp0(scheme, "https") == 0 ? 443 : 80;
        g_autofree char *hval = (p > 0 && p != def) ? g_strdup_printf("%s:%d", host, p) : g_strdup(host);
        add_hdr("Host", hval, req_headers);
    }
    soup_message_headers_foreach(rh, add_hdr, req_headers);
    json_object_object_add(response, "requestHeaders", req_headers);
    SoupMessageMetrics *metrics = soup_message_get_metrics(r->msg);
    json_object_object_add(response, "headerBytes", json_object_new_int64(
        soup_message_metrics_get_response_header_bytes_received(metrics)));
    /* How many milliseconds ago each phase was, as in http1.c. */
    const guint64 times[6] = {
        soup_message_metrics_get_dns_start(metrics), soup_message_metrics_get_dns_end(metrics),
        soup_message_metrics_get_connect_start(metrics), soup_message_metrics_get_tls_start(metrics),
        soup_message_metrics_get_connect_end(metrics), soup_message_metrics_get_request_start(metrics) };
    json_object *ago = json_object_new_array();
    guint64 now = (guint64)g_get_monotonic_time();
    for (int i = 0; i < 6; i++)
        json_object_array_add(ago, times[i] ? json_object_new_double((double)(now - times[i]) / 1000.0) : NULL);
    json_object_object_add(response, "times", ago);
    json_object_object_add(response, "status", json_object_new_int(soup_message_get_status(r->msg)));
    gboolean h2 = soup_message_get_http_version(r->msg) == SOUP_HTTP_2_0;
    if (h2) json_object_object_add(response, "protocol", json_object_new_string("h2"));
    const char *reason = h2 ? "" : soup_message_get_reason_phrase(r->msg);
    json_object_object_add(response, "statusText", json_object_new_string(reason ? reason : ""));
    if (no_body) json_object_object_add(response, "noBody", json_object_new_boolean(TRUE));
    const char *text = json_object_to_json_string_ext(response, JSON_C_TO_STRING_PLAIN);
    host_cb.post(6, r->id, text, strlen(text));
    json_object_put(response);
}

static const char *map_error(GError *error, gboolean before_headers) {
    if (!error) return before_headers ? "EMPTY_RESPONSE" : "ECONNRESET";
    if (error->domain == G_TLS_ERROR) return "CERT_INVALID";
    if (error->domain == G_RESOLVER_ERROR) return "ENOTFOUND";
    if (g_error_matches(error, G_IO_ERROR, G_IO_ERROR_CONNECTION_REFUSED)) return "ECONNREFUSED";
    if (g_error_matches(error, G_IO_ERROR, G_IO_ERROR_TIMED_OUT)) return "ETIMEDOUT";
    if (g_error_matches(error, G_IO_ERROR, G_IO_ERROR_PARTIAL_INPUT) ||
        g_error_matches(error, G_IO_ERROR, G_IO_ERROR_CONNECTION_CLOSED))
        return before_headers ? "EMPTY_RESPONSE" : "ECONNRESET";
    return before_headers ? "ECONNREFUSED" : "ECONNRESET";
}

static void finish_request(NetRequest *r, gboolean ok) {
    if (r->switching) {
        /* 101 response already posted. */
    } else if (ok) {
        SoupMessageMetrics *metrics = soup_message_get_metrics(r->msg);
        guint64 wire = soup_message_metrics_get_response_body_bytes_received(metrics);
        guint64 payload = soup_message_metrics_get_response_body_size(metrics);
        char buf[48];
        int n = g_snprintf(buf, sizeof buf, "%" G_GUINT64_FORMAT " %" G_GUINT64_FORMAT, wire, payload);
        host_cb.post(15, r->id, buf, (size_t)n);
    } else {
        const char *code = r->error_code;
        host_cb.post(7, r->id, code, code ? strlen(code) : 0);
    }
    g_hash_table_remove(requests, KEY(r->id));
    g_clear_object(&r->msg);
    g_clear_object(&r->stream);
    g_object_unref(r->cancel);
    g_free(r);
}

static void got_informational(SoupMessage *msg, gpointer data) {
    NetRequest *r = data;
    if (r->switching || g_cancellable_is_cancelled(r->cancel)) return;
    if (soup_message_get_status(msg) == SOUP_STATUS_SWITCHING_PROTOCOLS) {
        r->switching = TRUE;
        r->busy = FALSE;
        emit_response_head(r, TRUE);
        g_cancellable_cancel(r->cancel);
    }
}

static void read_body(GObject *stream, GAsyncResult *result, gpointer data) {
    (void)stream;
    NetRequest *r = data;
    g_autoptr(GError) error = NULL;
    g_autoptr(GBytes) bytes = g_input_stream_read_bytes_finish(r->stream, result, &error);
    if (!bytes || g_cancellable_is_cancelled(r->cancel)) {
        if (g_error_matches(error, G_IO_ERROR, G_IO_ERROR_MESSAGE_TOO_LARGE))
            r->error_code = "ZSTD_WINDOW_SIZE_TOO_BIG";
        else if (g_error_matches(error, G_IO_ERROR, G_IO_ERROR_INVALID_DATA))
            r->error_code = "CONTENT_DECODING_FAILED";
        else r->error_code = map_error(error, FALSE);
        finish_request(r, FALSE);
        return;
    }
    gsize n;
    const guint8 *chunk = g_bytes_get_data(bytes, &n);
    if (!n) { finish_request(r, TRUE); return; }
    r->received += n;
    if (r->received > 64 * 1024 * 1024) { finish_request(r, FALSE); return; }
    r->busy = FALSE;
    g_autofree char *encoded = g_base64_encode(chunk, n);
    host_cb.post(14, r->id, encoded, strlen(encoded));
}

static void on_response(GObject *session, GAsyncResult *result, gpointer data) {
    (void)session;
    NetRequest *r = data;
    g_autoptr(GError) error = NULL;
    r->stream = soup_session_send_finish(http_session, result, &error);
    if (r->switching) { finish_request(r, TRUE); return; }
    if (!r->stream || g_cancellable_is_cancelled(r->cancel)) {
        r->error_code = map_error(error, TRUE);
        finish_request(r, FALSE);
        return;
    }
    SoupMessageHeaders *h = soup_message_get_response_headers(r->msg);
    r->stream = http_decode(r->stream, soup_message_headers_get_list(h, "Content-Encoding"));
    r->busy = FALSE;
    emit_response_head(r, FALSE);
}

static void no_stream_retry(SoupMessage *msg, gpointer data) {
    (void)data;
    g_signal_stop_emission_by_name(msg, "got-body");
}

void ks_net_init(const NetHost *host) {
    host_cb = *host;
}

int ks_net_request(int id, const char *json, size_t len) {
    g_autofree char *input = g_strndup(json, len);
    json_object *j = json_tokener_parse(input);
    if (!j) return -1;
    const char *url = json_object_get_string(json_object_object_get(j, "url"));
    const char *method = json_object_get_string(json_object_object_get(j, "method"));
    SoupMessage *msg = browser_message(method, url);
    if (!msg || !local_target(soup_message_get_uri(msg), "http", "https")) {
        g_clear_object(&msg);
        json_object_put(j);
        return -1;
    }
    soup_message_add_flags(msg, SOUP_MESSAGE_NO_REDIRECT | SOUP_MESSAGE_COLLECT_METRICS);
    if (json_object_get_boolean(json_object_object_get(j, "bodySourceNull")))
        soup_message_add_status_code_handler(msg, "got-body", SOUP_STATUS_MISDIRECTED_REQUEST,
                                             G_CALLBACK(no_stream_retry), NULL);
    const char *body = json_object_get_string(json_object_object_get(j, "body"));
    if (body) {
        gsize n;
        guchar *s = g_base64_decode(body, &n);
        g_autoptr(GBytes) payload = g_bytes_new_take(s, n);
        soup_message_set_request_body_from_bytes(msg, NULL, payload);
    }
    json_object *pairs = json_object_object_get(j, "headers");
    SoupMessageHeaders *h = soup_message_get_request_headers(msg);
    for (size_t i = 0; pairs && i < json_object_array_length(pairs); i++) {
        json_object *pair = json_object_array_get_idx(pairs, i);
        const char *k = json_object_get_string(json_object_array_get_idx(pair, 0));
        const char *v = json_object_get_string(json_object_array_get_idx(pair, 1));
        if (k && v && !strpbrk(k, "\r\n:") && !strpbrk(v, "\r\n")) {
            g_autofree char *lv = utf8_to_latin1_net(v);
            soup_message_headers_append(h, k, lv);
        }
    }
    soup_message_disable_feature(msg, SOUP_TYPE_CONTENT_DECODER);
    if (!soup_message_headers_get_one(h, "Accept-Encoding"))
        soup_message_headers_append(h, "Accept-Encoding", "gzip, deflate, br, zstd");
    NetRequest *r = g_new0(NetRequest, 1);
    r->id = id;
    r->msg = msg;
    r->cancel = g_cancellable_new();
    r->busy = TRUE;
    g_signal_connect(msg, "got-informational", G_CALLBACK(got_informational), r);
    if (!requests) requests = g_hash_table_new(NULL, NULL);
    g_hash_table_insert(requests, KEY(r->id), r);
    soup_session_send_async(ensure_http(), msg, 0, r->cancel, on_response, r);
    json_object_put(j);
    return 0;
}

int ks_net_read(int id) {
    NetRequest *r = requests ? g_hash_table_lookup(requests, KEY(id)) : NULL;
    if (!r || r->busy || !r->stream) return -1;
    r->busy = TRUE;
    g_input_stream_read_bytes_async(r->stream, 65536, 0, r->cancel, read_body, r);
    return 0;
}

int ks_net_cancel(int id) {
    NetRequest *r = requests ? g_hash_table_lookup(requests, KEY(id)) : NULL;
    if (!r) return -1;
    g_cancellable_cancel(r->cancel);
    if (!r->busy) finish_request(r, FALSE);
    return 0;
}

/* Outbound page WebSockets. */
typedef struct {
    int id;
    SoupMessage *msg;
    SoupWebsocketConnection *ws;
    GCancellable *cancel;
} NetChannel;

static void drop_channel(gpointer data) {
    NetChannel *c = data;
    if (c->ws) g_signal_handlers_disconnect_by_data(c->ws, c);
    g_clear_object(&c->ws);
    g_object_unref(c->msg);
    g_object_unref(c->cancel);
    g_free(c);
}

static void post_json_net(int kind, int id, json_object *j) {
    const char *s = json_object_to_json_string_ext(j, JSON_C_TO_STRING_PLAIN);
    host_cb.post(kind, id, s, strlen(s));
    json_object_put(j);
}

static void ws_data(SoupWebsocketConnection *ws, int type, GBytes *data, gpointer p) {
    (void)ws;
    NetChannel *c = p;
    gsize n;
    const guint8 *buf = g_bytes_get_data(data, &n);
    if (type == SOUP_WEBSOCKET_DATA_TEXT) {
        host_cb.post(10, c->id, buf, n);
    } else {
        g_autofree char *encoded = g_base64_encode(buf, n);
        host_cb.post(11, c->id, encoded, strlen(encoded));
    }
}

static void ws_closed(SoupWebsocketConnection *ws, gpointer p) {
    NetChannel *c = p;
    json_object *info = json_object_new_object();
    int code = soup_websocket_connection_get_close_code(ws);
    const char *reason = soup_websocket_connection_get_close_data(ws);
    json_object_object_add(info, "code", json_object_new_int(code ? code : 1006));
    json_object_object_add(info, "reason", json_object_new_string(reason ? reason : ""));
    json_object_object_add(info, "wasClean", json_object_new_boolean(code && code != 1006));
    post_json_net(12, c->id, info);
    g_hash_table_remove(channels, KEY(c->id));
}

static void ws_connected(GObject *s, GAsyncResult *result, gpointer p) {
    (void)s;
    NetChannel *c = p;
    c->ws = soup_session_websocket_connect_finish(http_session, result, NULL);
    if (!c->ws) {
        host_cb.post(13, c->id, NULL, 0);
        g_hash_table_remove(channels, KEY(c->id));
        return;
    }
    g_signal_connect(c->ws, "message", G_CALLBACK(ws_data), c);
    g_signal_connect(c->ws, "closed", G_CALLBACK(ws_closed), c);
    json_object *info = json_object_new_object(), *headers = json_object_new_array();
    const char *protocol = soup_websocket_connection_get_protocol(c->ws);
    soup_message_headers_foreach(soup_message_get_response_headers(c->msg), add_hdr, headers);
    json_object_object_add(info, "protocol", json_object_new_string(protocol ? protocol : ""));
    json_object_object_add(info, "headers", headers);
    post_json_net(9, c->id, info);
    if (g_cancellable_is_cancelled(c->cancel)) soup_websocket_connection_close(c->ws, 1000, NULL);
}

int ks_net_ws_open(int id, const char *json, size_t len) {
    g_autofree char *input = g_strndup(json, len);
    json_object *j = json_tokener_parse(input);
    if (!j) return -1;
    const char *url = json_object_get_string(json_object_object_get(j, "url"));
    SoupMessage *msg = browser_message("GET", url);
    if (!msg || !local_target(soup_message_get_uri(msg), "ws", "wss")) {
        g_clear_object(&msg);
        json_object_put(j);
        return -1;
    }
    soup_message_add_flags(msg, SOUP_MESSAGE_NO_REDIRECT);
    json_object *headers = json_object_object_get(j, "headers");
    SoupMessageHeaders *h = soup_message_get_request_headers(msg);
    if (headers && json_object_is_type(headers, json_type_object)) {
        json_object_object_foreach(headers, name, value) {
            const char *v = json_object_get_string(value);
            if (v && g_ascii_strcasecmp(name, "origin") && !strpbrk(name, "\r\n:") && !strpbrk(v, "\r\n"))
                soup_message_headers_append(h, name, v);
        }
    }
    const char *origin = headers ? json_object_get_string(json_object_object_get(headers, "Origin")) : NULL;
    json_object *list = json_object_object_get(j, "protocols");
    gsize n = list ? json_object_array_length(list) : 0;
    g_auto(GStrv) protocols = g_new0(char *, n + 1);
    for (gsize i = 0; i < n; i++)
        protocols[i] = g_strdup(json_object_get_string(json_object_array_get_idx(list, i)));
    NetChannel *c = g_new0(NetChannel, 1);
    c->id = id;
    c->msg = msg;
    c->cancel = g_cancellable_new();
    if (!channels) channels = g_hash_table_new_full(NULL, NULL, NULL, drop_channel);
    g_hash_table_insert(channels, KEY(c->id), c);
    soup_session_websocket_connect_async(ensure_http(), msg, origin, n ? protocols : NULL, 0, c->cancel, ws_connected, c);
    json_object_put(j);
    return 0;
}

int ks_net_ws_send(int id, int binary, const char *data, size_t len) {
    NetChannel *c = channels ? g_hash_table_lookup(channels, KEY(id)) : NULL;
    if (!c) return -1;
    if (c->ws && soup_websocket_connection_get_state(c->ws) == SOUP_WEBSOCKET_STATE_OPEN) {
        GBytes *b;
        if (!binary) b = g_bytes_new(data, len);
        else {
            g_autofree char *input = g_strndup(data, len);
            gsize n;
            guchar *buf = g_base64_decode(input, &n);
            b = g_bytes_new_take(buf, n);
        }
        soup_websocket_connection_send_message(c->ws, binary ? SOUP_WEBSOCKET_DATA_BINARY : SOUP_WEBSOCKET_DATA_TEXT, b);
        g_bytes_unref(b);
    }
    return 0;
}

int ks_net_ws_close(int id, int code, const char *reason) {
    NetChannel *c = channels ? g_hash_table_lookup(channels, KEY(id)) : NULL;
    if (!c) return -1;
    if (!c->ws) g_cancellable_cancel(c->cancel);
    else soup_websocket_connection_close(c->ws, code, reason && *reason ? reason : NULL);
    return 0;
}

/* Integrate GLib's default GMainContext into host.c's poll() loop.
   Returns the required descriptor count; if larger than `cap`, the caller
   grows its pollfd array and calls again while g_ctx_queried stays set. */
static gboolean g_ctx_acquired;
static gboolean g_ctx_queried;
static gint g_ctx_timeout;

int ks_net_poll_prepare(struct pollfd *fds, int cap, int *timeout_ms) {
    GMainContext *ctx = g_main_context_default();
    if (!g_ctx_queried) {
        if (!g_ctx_acquired) g_ctx_acquired = g_main_context_acquire(ctx);
        if (!g_ctx_acquired) return 0;
        gboolean ready = g_main_context_prepare(ctx, &g_max_prio);
        gint t = -1;
        gint n = g_main_context_query(ctx, g_max_prio, &t, g_fds, g_fds_cap);
        if (n > g_fds_cap) {
            g_fds_cap = n + 16;
            g_fds = g_realloc(g_fds, (size_t)g_fds_cap * sizeof(GPollFD));
            n = g_main_context_query(ctx, g_max_prio, &t, g_fds, g_fds_cap);
        }
        g_fds_len = n;
        g_ctx_timeout = ready ? 0 : t;
        g_ctx_queried = TRUE;
    }
    if (g_ctx_timeout >= 0 && (*timeout_ms < 0 || g_ctx_timeout < *timeout_ms))
        *timeout_ms = g_ctx_timeout;
    if (g_fds_len > cap) return g_fds_len;
    for (int i = 0; i < g_fds_len; i++) {
        fds[i].fd = g_fds[i].fd;
        fds[i].events = (short)g_fds[i].events;
        fds[i].revents = 0;
    }
    return g_fds_len;
}

void ks_net_poll_dispatch(struct pollfd *fds, int nfds) {
    GMainContext *ctx = g_main_context_default();
    if (!g_ctx_acquired) return;
    int lim = nfds < g_fds_len ? nfds : g_fds_len;
    for (int i = 0; i < lim; i++) g_fds[i].revents = (gushort)fds[i].revents;
    if (g_main_context_check(ctx, g_max_prio, g_fds, g_fds_len))
        g_main_context_dispatch(ctx);
    while (g_main_context_iteration(ctx, FALSE)) {}
    g_main_context_release(ctx);
    g_ctx_acquired = FALSE;
    g_ctx_queried = FALSE;
}

/* Pull-based Content-Encoding adapter for plain HTTP/1.1 using http_decode(). */
typedef struct {
    GInputStream parent;
    GByteArray *buf;
    gsize off;
    gboolean eof;
} FeedStream;
typedef GInputStreamClass FeedStreamClass;
G_DEFINE_TYPE(FeedStream, feed_stream, G_TYPE_INPUT_STREAM)

static gssize feed_read(GInputStream *stream, void *out, gsize count,
                        GCancellable *cancel, GError **error) {
    (void)cancel;
    FeedStream *f = (FeedStream *)stream;
    gsize avail = f->buf->len - f->off;
    if (avail > 0) {
        gsize take = avail < count ? avail : count;
        memcpy(out, f->buf->data + f->off, take);
        f->off += take;
        if (f->off == f->buf->len) { f->buf->len = 0; f->off = 0; }
        else if (f->off > 32768) {
            memmove(f->buf->data, f->buf->data + f->off, f->buf->len - f->off);
            f->buf->len -= f->off;
            f->off = 0;
        }
        return (gssize)take;
    }
    if (f->eof) return 0;
    g_set_error_literal(error, G_IO_ERROR, G_IO_ERROR_WOULD_BLOCK, "Need more input");
    return -1;
}
static void feed_finalize(GObject *obj) {
    FeedStream *f = (FeedStream *)obj;
    if (f->buf) g_byte_array_unref(f->buf);
    G_OBJECT_CLASS(feed_stream_parent_class)->finalize(obj);
}
static void feed_stream_class_init(FeedStreamClass *cls) {
    G_OBJECT_CLASS(cls)->finalize = feed_finalize;
    G_INPUT_STREAM_CLASS(cls)->read_fn = feed_read;
}
static void feed_stream_init(FeedStream *f) {
    f->buf = g_byte_array_new();
}

typedef struct {
    FeedStream *feed;
    GInputStream *top;
} NetDecoder;

void *ks_net_dec_new(const char *encoding) {
    if (!encoding || !*encoding) return NULL;
    FeedStream *feed = g_object_new(feed_stream_get_type(), NULL);
    GInputStream *base = g_object_ref(G_INPUT_STREAM(feed));
    GInputStream *top = http_decode(base, encoding);
    if (top == (GInputStream *)feed) {
        /* Unknown coding chain passed through unchanged: no decoder needed. */
        g_object_unref(top);
        g_object_unref(feed);
        return NULL;
    }
    NetDecoder *d = g_new0(NetDecoder, 1);
    d->feed = feed;
    d->top = top;
    return d;
}

void ks_net_dec_push(void *ptr, const uint8_t *data, size_t len, int eof) {
    NetDecoder *d = ptr;
    if (len > 0) g_byte_array_append(d->feed->buf, data, (guint)len);
    if (eof) d->feed->eof = TRUE;
}

int ks_net_dec_read(void *ptr, uint8_t *out, size_t cap, size_t *out_len) {
    NetDecoder *d = ptr;
    *out_len = 0;
    g_autoptr(GError) err = NULL;
    gssize n = g_input_stream_read(d->top, out, cap, NULL, &err);
    if (n > 0) { *out_len = (size_t)n; return KS_DEC_OK; }
    if (n == 0) return KS_DEC_EOF;
    if (g_error_matches(err, G_IO_ERROR, G_IO_ERROR_WOULD_BLOCK)) return KS_DEC_NEED_MORE;
    if (g_error_matches(err, G_IO_ERROR, G_IO_ERROR_MESSAGE_TOO_LARGE)) return KS_DEC_ZSTD_WINDOW;
    return KS_DEC_INVALID;
}

void ks_net_dec_free(void *ptr) {
    if (!ptr) return;
    NetDecoder *d = ptr;
    g_object_unref(d->top);
    g_object_unref(d->feed);
    g_free(d);
}
