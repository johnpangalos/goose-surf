// Plain HTTP on loopback. Keep the header octets until the web platform
// has extracted its ByteStrings. No proxy, redirects, cookies or retries.
// Exchange one message at a time. Only fully framed HTTP/1.1 responses
// can leave a reusable socket. HTTPS and WebSockets stay with libsoup.
#include "http1.h"
#include <glib-unix.h>

GInputStream *http_decode(GInputStream *, const char *);
#define MAX_HEAD (64 * 1024)

typedef struct {
    GFilterInputStream parent;
    guint64 received, payload, left;
    gboolean chunked, separator, eof;
} Http1Body;
typedef GFilterInputStreamClass Http1BodyClass;
G_DEFINE_TYPE(Http1Body, http1_body, G_TYPE_FILTER_INPUT_STREAM)

static gboolean bad_frame(GError **error) {
    g_set_error_literal(error, G_IO_ERROR, G_IO_ERROR_PARTIAL_INPUT, "Invalid HTTP framing");
    return FALSE;
}

// Lines are bounded even when the peer never sends a delimiter. Only
// chunk framing is parsed on body reads, below the content decoders.
static char *line(GBufferedInputStream *in, guint *budget, GCancellable *cancel, GError **error) {
    for (;;) {
        gsize n;
        const guint8 *p = g_buffered_input_stream_peek_buffer(in, &n);
        const guint8 *end = memchr(p, '\n', n);
        if (end) {
            gsize count = end + 1 - p;
            if (count > *budget || count < 2 || end[-1] != '\r' || memchr(p, 0, count)) break;
            *budget -= count;
            char *result = g_strndup((const char *)p, count - 2);
            g_input_stream_skip(G_INPUT_STREAM(in), count, NULL, NULL);
            return result;
        }
        if (n >= *budget) break;
        gssize got = g_buffered_input_stream_fill(in, -1, cancel, error);
        if (got < 0) return NULL;
        if (!got) break;
    }
    bad_frame(error);
    return NULL;
}

static gboolean next_chunk(Http1Body *body, GBufferedInputStream *in, GCancellable *cancel, GError **error) {
    guint budget = MAX_HEAD;
    if (body->separator) {
        g_autofree char *end = line(in, &budget, cancel, error);
        if (!end) return FALSE;
        if (*end) return bad_frame(error);
    }
    g_autofree char *size = line(in, &budget, cancel, error);
    if (!size) return FALSE;
    char *ext = strchr(size, ';');
    if (ext) *ext = 0;
    if (!g_ascii_string_to_unsigned(size, 16, 0, G_MAXUINT64, &body->left, NULL))
        return bad_frame(error);
    body->separator = TRUE;
    if (body->left) { body->received += MAX_HEAD - budget; return TRUE; }
    // Trailer fields do not change the already published response.
    for (;;) {
        g_autofree char *trailer = line(in, &budget, cancel, error);
        if (!trailer) return FALSE;
        if (!*trailer) { body->received += MAX_HEAD - budget; return TRUE; }
    }
}
static gssize read_part(GInputStream *stream, void *out, gsize n, GCancellable *cancel, GError **error) {
    Http1Body *b = (Http1Body *)stream;
    GInputStream *in = g_filter_input_stream_get_base_stream(G_FILTER_INPUT_STREAM(b));
    if (b->chunked && !b->left) {
        if (!next_chunk(b, G_BUFFERED_INPUT_STREAM(in), cancel, error)) return -1;
        if (!b->left) b->chunked = FALSE;
    }
    if (!b->left) return 0;
    gssize got = g_input_stream_read(in, out, MIN(b->left, n), cancel, error);
    if (!got && !b->eof) { bad_frame(error); return -1; }
    if (got > 0) { b->left -= got; b->received += got; b->payload += got; }
    return got;
}
static void http1_body_class_init(Http1BodyClass *cls) { G_INPUT_STREAM_CLASS(cls)->read_fn = read_part; }
static void http1_body_init(Http1Body *b) {}

struct Http1 {
    SoupMessage *msg;
    GCancellable *cancel;
    Http1Ready ready;
    void *owner;
    GSocketConnection *connection;
    GBufferedInputStream *in;
    GBytes *payload;
    GString *request;
    json_object *request_headers;
    Http1Body *body;
    guint scanned, interim;
    char *origin, *context;
    guint connection_id;
    gboolean queued, reusable, reused;
    gint64 times[6]; // see add_times
};

static char *trim(char *s) {
    s += strspn(s, " \t");
    char *end = s + strlen(s);
    while (end > s && (end[-1] == ' ' || end[-1] == '\t')) *--end = 0;
    return s;
}
static gboolean token(const char *s) {
    if (!*s) return FALSE;
    for (; *s; ++s) if (!g_ascii_isalnum(*s) && !strchr("!#$%&'*+-.^_`|~", *s)) return FALSE;
    return TRUE;
}
static json_object *bytestring(const char *s) {
    const unsigned char *p = (const unsigned char *)s;
    while (*p && *p < 128) ++p;
    if (!*p) return json_object_new_string(s);
    g_autofree char *utf8 = latin1_to_utf8(s);
    return json_object_new_string(utf8);
}
static void field(json_object *list, const char *key, const char *value) {
    json_object *pair = json_object_new_array();
    json_object_array_add(pair, json_object_new_string(key));
    json_object_array_add(pair, bytestring(value));
    json_object_array_add(list, pair);
}

typedef enum { INVALID, INTERIM, COMPLETE } Result;
static Result parse_head(Http1 *h, char *head, gsize count) {
    // A tolerant parse can still deliver a response without reusing its socket.
    gboolean persistent = h->context && !h->interim && count == strlen(head) + 4;
    g_auto(GStrv) lines = g_strsplit(head, "\n", -1);
    for (char **s = lines; *s; ++s) {
        char *cr = strchr(*s, '\r');
        if (cr && cr[1]) return INVALID;
        if (!cr && s[1]) persistent = FALSE;
        if (cr) *cr = 0;
    }
    char *p = lines[0];
    if (!p || (strncmp(p, "HTTP/1.1 ", 9) && strncmp(p, "HTTP/1.0 ", 9))) return INVALID;
    gboolean http10 = p[7] == '0';
    p += 9;
    while (*p == ' ' || *p == '\t') ++p;
    if (!g_ascii_isdigit(*p)) return INVALID;
    guint status = 0;
    for (int i = 0; g_ascii_isdigit(*p); ++i) {
        if (i == 3) return INVALID;
        status = status * 10 + *p++ - '0';
    }
    if (*p && *p != ' ' && *p != '\t') return INVALID;
    char *reason = trim(p);
    if (strpbrk(reason, "\r\n")) return INVALID;
    if (status >= 100 && status < 200 && status != 101)
        return ++h->interim > 16 ? INVALID : INTERIM;

    g_autoptr(GString) encoding = g_string_new(NULL);
    g_autofree char *length = NULL;
    gboolean chunked = FALSE;
    json_object *headers = json_object_new_array();
    for (guint i = 1; lines[i]; ++i) {
        char *key = lines[i], *colon = strchr(key, ':');
        if (!colon) goto invalid;
        *colon = 0;
        char *value = trim(colon + 1);
        if (!token(key) || strpbrk(value, "\r\n")) goto invalid;
        field(headers, key, value);
        if (!g_ascii_strcasecmp(key, "Connection")) {
            if (g_ascii_strcasecmp(value, "keep-alive")) persistent = FALSE;
        } else if (!g_ascii_strcasecmp(key, "Upgrade")) {
            persistent = FALSE;
        } else if (!g_ascii_strcasecmp(key, "Content-Length")) {
            if (length || strchr(value, ',')) persistent = FALSE;
            // Compare each spelling, including empty members, before
            // interpreting one consistent value as a decimal byte count.
            do {
                char *next = strchr(value, ',');
                if (next) *next++ = 0;
                value = trim(value);
                if (!length) length = g_strdup(value);
                else if (strcmp(length, value)) goto invalid;
                value = next;
            } while (value);
        } else if (!g_ascii_strcasecmp(key, "Transfer-Encoding")) {
            if (chunked || g_ascii_strcasecmp(value, "chunked")) goto invalid;
            chunked = TRUE;
        } else if (!g_ascii_strcasecmp(key, "Content-Encoding")) {
            if (encoding->len) g_string_append_c(encoding, ',');
            g_string_append(encoding, value);
        }
    }
    if (chunked && length) goto invalid;
    gboolean empty = status == 101 || status == 204 || status == 205 || status == 304 ||
                     !strcmp(soup_message_get_method(h->msg), "HEAD");
    Http1Body *b = g_object_new(http1_body_get_type(), "base-stream", h->in, NULL);
    h->body = b;
    if (!empty) {
        b->chunked = chunked;
        if (!chunked && (!length || !*length || length[strspn(length, "0123456789")])) {
            b->eof = TRUE;
            b->left = G_MAXUINT64;
        } else if (!chunked && !g_ascii_string_to_unsigned(length, 10, 0, G_MAXUINT64, &b->left, NULL))
            goto invalid;
    }
    h->reusable = persistent && !http10 && !empty && !b->eof && status >= 200 && status <= 599;
    json_object *response = json_object_new_object();
    json_object_object_add(response, "connectionId", json_object_new_int64(h->connection_id));
    json_object_object_add(response, "connectionReused", json_object_new_boolean(h->reused));
    if (http10) json_object_object_add(response, "protocol", json_object_new_string("http/1.0"));
    json_object_object_add(response, "status", json_object_new_int(status));
    json_object_object_add(response, "statusText", bytestring(reason));
    json_object_object_add(response, "headers", headers);
    json_object_object_add(response, "requestHeaders", json_object_get(h->request_headers));
    json_object_object_add(response, "headerBytes", json_object_new_int64(count));
    add_times(response, h->times);
    GInputStream *stream = G_INPUT_STREAM(g_object_ref(b));
    if (!empty && encoding->len) stream = http_decode(stream, encoding->str);
    h->ready(h->owner, response, stream, NULL);
    json_object_put(response);
    return COMPLETE;
invalid:
    json_object_put(headers);
    return INVALID;
}

// Read only the header block up front. Any read-ahead stays in the same
// buffered stream for the first pull, even across interim responses.
static void filled(GObject *source, GAsyncResult *result, gpointer data) {
    Http1 *h = data;
    g_autoptr(GError) error = NULL;
    gssize got = g_buffered_input_stream_fill_finish(h->in, result, &error);
    if (got < 0) goto fail;
    for (;;) {
        gsize n;
        const guint8 *buf = g_buffered_input_stream_peek_buffer(h->in, &n);
        // Accept CRLF and bare LF. A closing peer can also end a header
        // block at the last complete line, without an extra blank line.
        gsize count = 0, len = 0;
        for (gsize i = h->scanned; i < n; ++i) {
            if (buf[i] != '\n') continue;
            if (i && buf[i-1] == '\n') { count = i+1; len = i-1; break; }
            if (i >= 3 && !memcmp(buf+i-3, "\r\n\r\n", 4)) { count = i+1; len = i-3; break; }
        }
        if (!count && !got) {
            if (!n || buf[n-1] != '\n') goto fail;
            count = n;
            len = n-1;
        }
        if (!count) {
            if (n >= MAX_HEAD) goto fail;
            h->scanned = n;
            g_buffered_input_stream_fill_async(h->in, -1, 0, h->cancel, filled, h);
            return;
        }
        if (!len || memchr(buf, 0, count)) goto fail;
        g_autofree char *head = g_strndup((const char *)buf, len);
        g_input_stream_skip(G_INPUT_STREAM(h->in), count, NULL, NULL);
        h->scanned = 0;
        Result parsed = parse_head(h, head, count);
        if (parsed == COMPLETE) return;
        if (parsed == INVALID) goto fail;
    }
fail:
    h->ready(h->owner, NULL, NULL, error);
}
static void written(GObject *source, GAsyncResult *result, gpointer data) {
    Http1 *h = data;
    g_autoptr(GError) error = NULL;
    if (!g_output_stream_write_all_finish(G_OUTPUT_STREAM(source), result, NULL, &error)) {
        h->ready(h->owner, NULL, NULL, error);
        return;
    }
    g_string_free(h->request, TRUE); h->request = NULL;
    GInputStream *in = g_io_stream_get_input_stream(G_IO_STREAM(h->connection));
    h->in = G_BUFFERED_INPUT_STREAM(g_buffered_input_stream_new_sized(in, MAX_HEAD));
    // The connection owns the socket. Each exchange owns its own read-ahead.
    g_filter_input_stream_set_close_base_stream(G_FILTER_INPUT_STREAM(h->in), FALSE);
    g_buffered_input_stream_fill_async(h->in, -1, 0, h->cancel, filled, h);
}
static void add_header(Http1 *h, const char *k, const char *v) {
    field(h->request_headers, k, v);
    g_string_append_printf(h->request, "%s: %s\r\n", k, v);
}
static void send_request(Http1 *h) {
    GUri *uri = soup_message_get_uri(h->msg);
    const char *host = g_uri_get_host(uri), *method = soup_message_get_method(h->msg);
    const char *path = g_uri_get_path(uri), *query = g_uri_get_query(uri);
    int port = g_uri_get_port(uri);
    if (!token(method) || strpbrk(path, " \t\r\n") || (query && strpbrk(query, " \t\r\n"))) goto fail;
    h->request = g_string_new(NULL);
    g_string_append_printf(h->request, "%s %s%s%s HTTP/1.1\r\n", method,
        *path ? path : "/", query ? "?" : "", query ? query : "");
    if (strchr(host, ':')) host = "[::1]";
    char authority[64];
    if (port > 0 && port != 80) {
        g_snprintf(authority, sizeof authority, "%s:%d", host, port);
        host = authority;
    }
    add_header(h, "Host", host);
    SoupMessageHeadersIter iter;
    soup_message_headers_iter_init(&iter, soup_message_get_request_headers(h->msg));
    const char *k, *v;
    while (soup_message_headers_iter_next(&iter, &k, &v)) {
        if (!token(k) || strpbrk(v, "\r\n")) goto fail;
        if (!g_ascii_strcasecmp(k, "Host") || !g_ascii_strcasecmp(k, "Connection") ||
            !g_ascii_strcasecmp(k, "Content-Length") || !g_ascii_strcasecmp(k, "Transfer-Encoding")) continue;
        add_header(h, k, v);
    }
    gsize length = h->payload ? g_bytes_get_size(h->payload) : 0;
    if (h->payload || !strcmp(method, "POST") || !strcmp(method, "PUT")) {
        char size[32];
        g_snprintf(size, sizeof size, "%zu", length);
        add_header(h, "Content-Length", size);
    }
    g_string_append(h->request, "\r\n");
    if (length) g_string_append_len(h->request, g_bytes_get_data(h->payload, NULL), length);
    g_clear_pointer(&h->payload, g_bytes_unref);
    GOutputStream *out = g_io_stream_get_output_stream(G_IO_STREAM(h->connection));
    h->times[5] = g_get_monotonic_time();
    g_output_stream_write_all_async(out, h->request->str, h->request->len, 0, h->cancel, written, h);
    return;
fail:
    h->ready(h->owner, NULL, NULL, NULL);
}

static void connecting(GSocketClient *client, GSocketClientEvent event, GSocketConnectable *to,
                       GIOStream *connection, gpointer data) {
    Http1 *h = data;
    if (event == G_SOCKET_CLIENT_RESOLVING) h->times[0] = g_get_monotonic_time();
    else if (event == G_SOCKET_CLIENT_RESOLVED) h->times[1] = g_get_monotonic_time();
    else if (event == G_SOCKET_CLIENT_CONNECTING) h->times[2] = g_get_monotonic_time();
    else if (event == G_SOCKET_CLIENT_CONNECTED) h->times[4] = g_get_monotonic_time();
}
static void connected(GObject *source, GAsyncResult *result, gpointer data) {
    static guint next_id;
    Http1 *h = data;
    g_autoptr(GError) error = NULL;
    h->connection = g_socket_client_connect_finish(G_SOCKET_CLIENT(source), result, &error);
    if (!h->connection) {
        h->ready(h->owner, NULL, NULL, error);
        return;
    }
    h->connection_id = ++next_id;
    send_request(h);
}

// Only the main loop touches this list. An idle socket must have neither
// unread data nor a pending close. Recheck at checkout, even if the timer
// has not run yet. Never replay a request after starting its write.
#define IDLE_MS 2000
#define MAX_IDLE 16
#define MAX_ACTIVE 64
#define PER_ORIGIN 6
typedef struct {
    char *origin, *context;
    GSocketConnection *connection;
    guint connection_id, timer, watch;
    gint64 expires;
} Idle;
static GQueue idle, pending;
static GHashTable *active;
static guint running;

static gboolean quiet(GSocketConnection *connection) {
    GSocket *socket = g_socket_connection_get_socket(connection);
    return !g_socket_is_closed(socket) &&
        !g_socket_condition_check(socket, G_IO_IN | G_IO_HUP | G_IO_ERR | G_IO_NVAL);
}
static void discard(Idle *i) {
    g_queue_remove(&idle, i);
    if (i->timer) g_source_remove(i->timer);
    if (i->watch) g_source_remove(i->watch);
    g_clear_object(&i->connection);
    g_free(i->origin);
    g_free(i->context);
    g_free(i);
}
static gboolean expire(gpointer data) {
    Idle *i = data;
    i->timer = 0;
    discard(i);
    return G_SOURCE_REMOVE;
}
static gboolean idle_input(gint fd, GIOCondition condition, gpointer data) {
    Idle *i = data;
    i->watch = 0;
    discard(i);
    return G_SOURCE_REMOVE;
}
static void park(Http1 *h) {
    if (!h->reusable || h->body->left || h->body->chunked ||
        g_buffered_input_stream_get_available(h->in) || !quiet(h->connection)) return;
    if (idle.length >= MAX_IDLE) discard(idle.tail->data);
    Idle *i = g_new0(Idle, 1);
    i->origin = g_steal_pointer(&h->origin);
    i->context = g_steal_pointer(&h->context);
    i->connection = g_steal_pointer(&h->connection);
    i->connection_id = h->connection_id;
    i->expires = g_get_monotonic_time() + IDLE_MS * 1000;
    i->timer = g_timeout_add(IDLE_MS, expire, i);
    int fd = g_socket_get_fd(g_socket_connection_get_socket(i->connection));
    i->watch = g_unix_fd_add(fd, G_IO_IN | G_IO_HUP | G_IO_ERR, idle_input, i);
    g_queue_push_head(&idle, i);
}
static gboolean start_exchange(gpointer data) {
    Http1 *h = data;
    if (g_cancellable_is_cancelled(h->cancel)) {
        h->ready(h->owner, NULL, NULL, NULL);
        return G_SOURCE_REMOVE;
    }
    guint count = GPOINTER_TO_UINT(g_hash_table_lookup(active, h->origin));
    Idle *oldest = NULL;
    for (GList *p = idle.head, *next; p; p = next) {
        next = p->next;
        Idle *i = p->data;
        if (strcmp(i->origin, h->origin)) continue;
        if (g_get_monotonic_time() >= i->expires || !quiet(i->connection)) {
            discard(i);
            continue;
        }
        if (!g_strcmp0(i->context, h->context)) {
            h->connection = g_steal_pointer(&i->connection);
            h->connection_id = i->connection_id;
            h->reused = TRUE;
            discard(i);
            send_request(h);
            return G_SOURCE_REMOVE;
        }
        ++count;
        oldest = i;
    }
    // A pool full of other contexts cannot consume a new context's slots.
    if (oldest && count > PER_ORIGIN) discard(oldest);
    if (idle.length && idle.length + running > MAX_ACTIVE) discard(idle.tail->data);
    GUri *uri = soup_message_get_uri(h->msg);
    const char *host = g_uri_get_host(uri);
    int port = g_uri_get_port(uri);
    if (port < 0) port = 80;
    g_autoptr(GSocketClient) client = g_socket_client_new();
    g_socket_client_set_enable_proxy(client, FALSE);
    g_socket_client_set_timeout(client, 60);
    g_autoptr(GSocketConnectable) address = !strcmp(host, "localhost") ?
        g_network_address_new_loopback(port) : g_network_address_new(host, port);
    g_signal_connect(client, "event", G_CALLBACK(connecting), h);
    g_socket_client_connect_async(client, address, h->cancel, connected, h);
    return G_SOURCE_REMOVE;
}

static void schedule(void) {
    for (GList *p = pending.head, *next; p && running < MAX_ACTIVE; p = next) {
        next = p->next;
        Http1 *h = p->data;
        guint count = GPOINTER_TO_UINT(g_hash_table_lookup(active, h->origin));
        if (count >= PER_ORIGIN) continue;
        g_queue_delete_link(&pending, p);
        h->queued = FALSE;
        g_hash_table_replace(active, g_strdup(h->origin), GUINT_TO_POINTER(count+1));
        ++running;
        // A reused socket can fail validation immediately. Publish the
        // request handle to the caller before invoking its callback.
        if (idle.length) g_idle_add_full(G_PRIORITY_DEFAULT, start_exchange, h, NULL);
        else start_exchange(h);
    }
}
Http1 *http1_send(SoupMessage *msg, GBytes *payload, GCancellable *cancel, const char *context, Http1Ready ready, void *owner) {
    Http1 *h = g_new0(Http1, 1);
    h->msg = msg;
    h->cancel = cancel;
    h->context = g_strdup(context);
    h->ready = ready;
    h->owner = owner;
    h->request_headers = json_object_new_array();
    h->payload = payload ? g_bytes_ref(payload) : NULL;
    if (!active) active = g_hash_table_new_full(g_str_hash, g_str_equal, g_free, NULL);
    GUri *uri = soup_message_get_uri(msg);
    int port = g_uri_get_port(uri);
    h->origin = g_strdup_printf("%s:%d", g_uri_get_host(uri), port < 0 ? 80 : port);
    h->queued = TRUE;
    g_queue_push_tail(&pending, h);
    if (GPOINTER_TO_UINT(g_hash_table_lookup(active, h->origin)) < PER_ORIGIN) schedule();
    return h;
}
gboolean http1_queued(Http1 *h) { return h && h->queued; }
guint64 http1_received(Http1 *h) { return h->body->received; }
guint64 http1_payload(Http1 *h) { return h->body->payload; }
void http1_free(Http1 *h, gboolean complete) {
    if (!h) return;
    if (h->queued) g_queue_remove(&pending, h);
    else {
        guint count = GPOINTER_TO_UINT(g_hash_table_lookup(active, h->origin));
        if (count == 1) g_hash_table_remove(active, h->origin);
        else g_hash_table_replace(active, g_strdup(h->origin), GUINT_TO_POINTER(count-1));
        --running;
        if (complete && !g_cancellable_is_cancelled(h->cancel)) park(h);
    }
    if (h->request) g_string_free(h->request, TRUE);
    json_object_put(h->request_headers);
    g_clear_pointer(&h->payload, g_bytes_unref);
    g_clear_object(&h->body);
    g_clear_object(&h->in);
    g_clear_object(&h->connection);
    g_free(h->origin);
    g_free(h->context);
    g_free(h);
    schedule();
}
