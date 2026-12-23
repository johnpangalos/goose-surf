/* Linux I/O for the Goose CDP host. No callbacks enter the VM. The driver
   dequeues one message at a time and drains JS microtasks between messages. */
#include "http1.h"
#include <glib-unix.h>
#include <sys/socket.h>
#include <sys/stat.h>
#include <sys/un.h>
#include <sys/syscall.h>
#include <errno.h>
#include <stdint.h>
#include <stdio.h>
#include <unistd.h>
#include <signal.h>
#include <json-c/json.h>
#include <dlfcn.h>

/* The main loop is single-threaded. Resolve each optional service at
   most once and keep it resident for the lifetime of the host. Module
   names are constants and the directory belongs to this executable.
   The working directory and --assets only supply data. */
typedef struct { gboolean tried; void *entry; } Service;
typedef GBytes *(*JsonService)(const char *, gsize);
typedef GBytes *(*FontService)(int64_t, gboolean, gboolean, gboolean);

static void *load_service(Service *service, const char *file, const char *entry) {
    if (service->tried) return service->entry;
    service->tried = TRUE;
    g_autofree char *exe = g_file_read_link("/proc/self/exe", NULL);
    if (!exe) return NULL;
    g_autofree char *dir = g_path_get_dirname(exe);
    g_autofree char *path = g_build_filename(dir, "ks-modules", file, NULL);
    void *module = dlopen(path, RTLD_LOCAL | RTLD_NOW);
    if (module) service->entry = dlsym(module, entry);
    if (!service->entry) {
        g_printerr("ks-serve: %s unavailable (%s)\n", file, dlerror());
        if (module) dlclose(module);
    }
    return service->entry;
}

typedef struct { void *data; int64_t len; } Slice;
typedef struct { int kind, id; GBytes *data; } Event;
static GQueue queue;
static Event current;
static GHashTable *clients, *pages;
static guint64 max_engines = 128, max_page_bytes = 128 * 1024 * 1024;
static int serial, port = 8787;
static const char *program = "out/ks-engine", *assets = "out/assets";
static char *socket_path;
static SoupServer *server;
static SoupSession *http;
static GSubprocess *factory;
static SoupSession *ensure_http(void) {
    if (!http) http = soup_session_new_with_options("proxy-resolver", NULL, "timeout", 60, "max-conns-per-host", 6, "max-conns", 64, NULL);
    return http;
}
#define KEY(n) GINT_TO_POINTER((int)(n))

static void post(int kind, int id, GBytes *data) {
    Event *e = g_new(Event, 1);
    *e = (Event){kind, id, data};
    g_queue_push_tail(&queue, e);
}
int64_t monotonic_ms(void) { return g_get_monotonic_time() / 1000; }
int64_t event_id(void) { return current.id; }
int64_t payload_size(void) { return current.data ? g_bytes_get_size(current.data) : 0; }
void copy_payload(Slice out) {
    if (out.len && out.len == payload_size()) memcpy(out.data, g_bytes_get_data(current.data, NULL), out.len);
}
static gboolean wake(gpointer p) { *(int *)p = 0; return G_SOURCE_REMOVE; }
static int poll_event(int64_t due) {
    int64_t delay = due < 0 ? -1 : MAX(0, due - monotonic_ms());
    int timer = 0;
    if (delay > 0) timer = g_timeout_add(MIN(delay, G_MAXINT), wake, &timer);
    while (g_queue_is_empty(&queue) && (timer || delay < 0)) g_main_context_iteration(NULL, TRUE);
    if (timer) g_source_remove(timer);
    Event *e = g_queue_pop_head(&queue);
    if (!e) return 0;
    current = *e;
    g_free(e);
    return current.kind;
}
static void message(SoupWebsocketConnection *ws, int type, GBytes *data, gpointer key) {
    if (type == SOUP_WEBSOCKET_DATA_TEXT) post(2, GPOINTER_TO_INT(key), g_bytes_ref(data));
}
static void closed(SoupWebsocketConnection *ws, gpointer key) {
    post(3, GPOINTER_TO_INT(key), NULL);
    g_hash_table_remove(clients, key);
}
static void connected(SoupServer *s, SoupServerMessage *m, const char *path, SoupWebsocketConnection *ws, gpointer p) {
    int id = ++serial;
    soup_websocket_connection_set_max_incoming_payload_size(ws, 64 << 20);
#if SOUP_CHECK_VERSION(3,8,0)
    soup_websocket_connection_set_max_total_message_size(ws, 64 << 20);
#endif
    g_hash_table_insert(clients, KEY(id), g_object_ref(ws));
    g_signal_connect(ws, "message", G_CALLBACK(message), KEY(id));
    g_signal_connect(ws, "closed", G_CALLBACK(closed), KEY(id));
    post(1, id, NULL);
}
static gboolean is_browser_ws_path(const char *path) {
    if (strncmp(path, "/devtools/browser", 17) != 0) return FALSE;
    const char *p = path + 17;
    if (*p == '\0') return TRUE;
    if (*p != '/') return FALSE;
    for (p++; *p; p++) {
        if (!g_ascii_isalnum(*p) && *p != '_' && *p != '-') return FALSE;
    }
    return TRUE;
}
static gboolean is_json_list_path(const char *path) {
    return !strcmp(path, "/json") || !strcmp(path, "/json/") ||
           !strcmp(path, "/json/list") || !strcmp(path, "/json/list/");
}
static void route(SoupServer *s, SoupServerMessage *m, const char *path, GHashTable *q, gpointer p) {
    SoupMessageHeaders *h = soup_server_message_get_request_headers(m);
    if (soup_message_headers_get_one(h, "Upgrade")) {
        if (soup_message_headers_get_one(h, "Origin"))
            soup_server_message_set_status(m, 403, NULL);
        else if (!is_browser_ws_path(path))
            soup_server_message_set_status(m, 404, NULL);
        return;
    }
    const char *body = NULL;
    g_autofree char *version = NULL;
    if (!strcmp(path, "/json/version") || !strcmp(path, "/json/version/"))
        body = version = g_strdup_printf("{\"Browser\":\"Chrome/151.0.0.0\",\"Protocol-Version\":\"1.3\",\"User-Agent\":\"Kitesurf-Goose\",\"webSocketDebuggerUrl\":\"ws://127.0.0.1:%d/devtools/browser\"}", port);
    else if (!strcmp(path, "/health") || !strcmp(path, "/")) body = "{\"ok\":true}";
    else if (is_json_list_path(path)) body = "[]";
    soup_server_message_set_status(m, body ? 200 : 404, NULL);
    if (body) soup_server_message_set_response(m, "application/json", SOUP_MEMORY_COPY, body, strlen(body));
}

// Each connection to the preloaded factory forks a sandboxed page. Writes
// are nonblocking so large documents cannot hold up an unrelated page.
typedef struct {
    int id, fd, pidfd;
    guint reader, writer;
    GString *input, *output;
    GBytes *reply;
    gboolean string_reply;
    gboolean started;
} Page;
static void drop_page(gpointer p) {
    Page *page = p;
    if (page->reader) g_source_remove(page->reader);
    if (page->writer) g_source_remove(page->writer);
    if (page->pidfd >= 0) {
        syscall(SYS_pidfd_send_signal, page->pidfd, SIGKILL, NULL, 0);
        close(page->pidfd);
    }
    g_clear_pointer(&page->reply, g_bytes_unref);
    close(page->fd);
    g_string_free(page->input, TRUE);
    g_string_free(page->output, TRUE);
    g_free(page);
}
// Keep one large payload per engine outside the string arena until the CDP
// header is ready. Only forward a single, unescaped string. Other replies
// (including exceptions with extra fields) still go through the JSON parser.
static gboolean plain_text(const char *data, gsize n) {
    for (gsize i = 0; i < n; i++)
        if ((unsigned char)data[i] < 32 || data[i] == '"' || data[i] == '\\') return FALSE;
    return g_utf8_validate(data, n, NULL);
}
static const char image_prefix[] = ",\"result\":{\"data\":\"";
static const char string_prefix[] = ",\"result\":{\"result\":{\"type\":\"string\",\"value\":\"";
static void page_message(Page *page, const char *line, gsize len) {
    if (len >= 4096 && !page->reply && g_str_has_prefix(line, "{\"id\":")) {
        const char *id = line + 6, *sep = id;
        while (g_ascii_isdigit(*sep)) sep++;
        if (sep > id && sep - id < 16) {
            gboolean text = g_str_has_prefix(sep, string_prefix);
            const char *suffix = text ? "\"}}}" : "\"}}";
            const char *end = line + len - strlen(suffix);
            const char *data = sep + (text ? sizeof(string_prefix) : sizeof(image_prefix)) - 1;
            gsize n = end - data;
            if ((text || g_str_has_prefix(sep, image_prefix)) && !memcmp(end, suffix, strlen(suffix)) &&
                (text ? plain_text(data, n) : strspn(data, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=") == n)) {
                page->reply = g_bytes_new(data, n);
                page->string_reply = text;
                post(text ? 16 : 8, page->id, g_bytes_new(id, sep - id));
                return;
            }
        }
    }
    post(4, page->id, g_bytes_new(line, len));
}
static gboolean page_ended(Page *page) {
    post(5, page->id, NULL);
    page->reader = 0;
    g_hash_table_remove(pages, KEY(page->id));
    return G_SOURCE_REMOVE;
}
static gboolean receive_line(int fd, GIOCondition cond, gpointer p) {
    Page *page = p;
    char buf[32768];
    ssize_t n = read(fd, buf, sizeof(buf));
    if (n < 0 && (errno == EAGAIN || errno == EINTR)) return G_SOURCE_CONTINUE;
    if (n <= 0) return page_ended(page);
    GString *in = page->input;
    gsize start = in->len;
    g_string_append_len(in, buf, n);
    char *end;
    while ((end = memchr(in->str + start, '\n', in->len - start))) {
        gsize len = end - in->str;
        if (len > max_page_bytes) return page_ended(page);
        if (!page->started) {
            int pid;
            if (sscanf(in->str, "{\"pid\":%d}", &pid) == 1 && pid > 1)
                page->pidfd = syscall(SYS_pidfd_open, pid, 0);
            page->started = TRUE;
        } else if (len) page_message(page, in->str, len);
        if (len >= (1 << 20)) {
            page->input = g_string_new_len(end + 1, in->len - len - 1);
            g_string_free(in, TRUE);
            in = page->input;
        } else g_string_erase(in, 0, len + 1);
        start = 0;
    }
    if (in->len > max_page_bytes) return page_ended(page);
    return G_SOURCE_CONTINUE;
}
static gboolean flush_page(int fd, GIOCondition cond, gpointer p) {
    Page *page = p;
    GString *out = page->output;
    ssize_t sent = send(fd, out->str, out->len, MSG_NOSIGNAL);
    if (sent > 0) g_string_erase(out, 0, sent);
    else if (sent < 0 && errno != EAGAIN && errno != EINTR) shutdown(fd, SHUT_RDWR);
    if (out->len && (sent > 0 || errno == EAGAIN || errno == EINTR)) return G_SOURCE_CONTINUE;
    page->writer = 0;
    return G_SOURCE_REMOVE;
}
static int open_page(void) {
    if (g_hash_table_size(pages) >= max_engines) return -1;
    struct sockaddr_un addr = {.sun_family = AF_UNIX};
    g_strlcpy(addr.sun_path, socket_path, sizeof(addr.sun_path));
    int fd = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
    if (fd < 0 || connect(fd, (struct sockaddr *)&addr, sizeof(addr)) < 0 || !g_unix_set_fd_nonblocking(fd, TRUE, NULL)) {
        if (fd >= 0) close(fd);
        return -1;
    }
    Page *page = g_new0(Page, 1);
    page->id = ++serial;
    page->fd = fd;
    page->pidfd = -1;
    page->input = g_string_new(NULL);
    page->output = g_string_new(NULL);
    page->reader = g_unix_fd_add(fd, G_IO_IN | G_IO_HUP | G_IO_ERR, receive_line, page);
    g_hash_table_insert(pages, KEY(page->id), page);
    return page->id;
}
// A fixture can opt into an exact subset of loopback origins. Check the
// parsed transport URI on every hop. ws and wss share their HTTP origins.
static GHashTable *fixture_origins;
static char *fixture_origin(GUri *uri, const char *plain, const char *secure) {
    const char *host = g_uri_get_host(uri);
    const char *scheme = g_uri_get_scheme(uri);
    if (!host || !scheme || g_uri_get_userinfo(uri)) return NULL;
    if (strcmp(host, "127.0.0.1") && strcmp(host, "::1") && strcmp(host, "localhost")) return NULL;
    gboolean tls = !strcmp(scheme, secure);
    if (!tls && strcmp(scheme, plain)) return NULL;
    int port = g_uri_get_port(uri);
    if (port < 0) port = tls ? 443 : 80;
    return g_strdup_printf("%s://%s:%d", tls ? "https" : "http", !strcmp(host, "::1") ? "[::1]" : host, port);
}

static gboolean load_origins(void) {
    const char *setting = g_getenv("KS_FIXTURE_ORIGINS");
    if (!setting) return TRUE;
    fixture_origins = g_hash_table_new_full(g_str_hash, g_str_equal, g_free, NULL);
    g_auto(GStrv) entries = g_strsplit(setting, ",", -1);
    for (char **s = entries; *s; s++) {
        g_autoptr(GUri) uri = g_uri_parse(g_strstrip(*s), G_URI_FLAGS_NONE, NULL);
        if (!uri || g_uri_get_query(uri) || g_uri_get_fragment(uri)) return FALSE;
        const char *path = g_uri_get_path(uri);
        if (*path && strcmp(path, "/")) return FALSE;
        char *key = fixture_origin(uri, "http", "https");
        if (!key) return FALSE;
        g_hash_table_add(fixture_origins, key);
    }
    return TRUE;
}

// Enforce a configured browser budget even if the host VM is busy. The
// factory owns the RSS samples and exits if no page eviction can suffice.
static gpointer watch_factory(gpointer data) {
    g_subprocess_wait(G_SUBPROCESS(data), NULL, NULL);
    _exit(70);
}

static int start(void) {
    if (!load_origins()) {
        g_printerr("KS_FIXTURE_ORIGINS requires comma-separated loopback HTTP(S) origins\n");
        return -1;
    }
    g_autoptr(GError) err = NULL;
    const char *count = g_getenv("KS_MAX_ENGINES"), *bytes = g_getenv("KS_MAX_PAGE_BYTES");
    if ((count && !g_ascii_string_to_unsigned(count, 10, 1, G_MAXINT, &max_engines, &err)) ||
        (bytes && !g_ascii_string_to_unsigned(bytes, 10, 1024, G_MAXINT, &max_page_bytes, &err))) {
        g_printerr("Invalid native engine limit: %s\n", err->message);
        return -1;
    }
    g_autofree char *dir = g_dir_make_tmp("ks-engine-XXXXXX", &err);
    if (!dir) goto failed;
    socket_path = g_build_filename(dir, "engine", NULL);
    GSubprocessLauncher *launch = g_subprocess_launcher_new(G_SUBPROCESS_FLAGS_STDIN_PIPE | G_SUBPROCESS_FLAGS_STDOUT_PIPE);
    char *empty[] = { NULL };
    g_subprocess_launcher_set_environ(launch, empty);
    const char *limits[] = { "KS_PAGE_RSS_MIB", "KS_FACTORY_RSS_MIB", "KS_BROWSER_RSS_MIB", "KS_PAGE_CPU_SECONDS", "KS_PAGE_WALL_SECONDS" };
    for (size_t i = 0; i < G_N_ELEMENTS(limits); i++) {
        const char *value = g_getenv(limits[i]);
        if (value) g_subprocess_launcher_setenv(launch, limits[i], value, TRUE);
    }
    factory = g_subprocess_launcher_spawn(launch, &err, program, "--from", socket_path, assets, NULL);
    g_object_unref(launch);
    if (!factory) goto failed;
    clients = g_hash_table_new_full(NULL, NULL, NULL, g_object_unref);
    pages = g_hash_table_new_full(NULL, NULL, NULL, drop_page);
    server = soup_server_new(NULL, NULL);
    // CDP stays on loopback. Avoid recompressing PNG and other encoded
    // payloads. Outbound page WebSockets still negotiate independently.
    soup_server_remove_websocket_extension(server, SOUP_TYPE_WEBSOCKET_EXTENSION_DEFLATE);
    soup_server_add_early_handler(server, NULL, route, NULL, NULL);
    soup_server_add_websocket_handler(server, "/devtools/browser", NULL, NULL, connected, NULL, NULL);
    if (!soup_server_listen_local(server, port, SOUP_SERVER_LISTEN_IPV4_ONLY, &err)) goto failed;
    GSList *uris = soup_server_get_uris(server);
    port = g_uri_get_port(uris->data);
    g_slist_free_full(uris, (GDestroyNotify)g_uri_unref);
    current.data = g_bytes_new(assets, strlen(assets));
    return 0;
failed:
    g_printerr("ks-serve: %s\n", err ? err->message : "engine did not start");
    return -1;
}

GInputStream *http_decode(GInputStream *stream, const char *encoding);

// The shared network module checks each redirect. The adapter handles one
// loopback HTTP exchange, with no proxy, cookie jar or automatic redirects.
typedef struct {
    int id;
    SoupMessage *msg;
    GCancellable *cancel;
    GInputStream *stream;
    Http1 *plain;
    gsize received;
    gboolean busy, switching;
    const char *error_code;
} Request;
static GHashTable *requests;
char *latin1_to_utf8(const char *s) {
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
static char *utf8_to_latin1(const char *s) {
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
static void header(const char *k, const char *v, gpointer list) {
    json_object *pair = json_object_new_array();
    g_autofree char *key = g_utf8_make_valid(k, -1);
    g_autofree char *value = latin1_to_utf8(v);
    json_object_array_add(pair, json_object_new_string(key));
    json_object_array_add(pair, json_object_new_string(value));
    json_object_array_add(list, pair);
}
static void emit_response_head(Request *r, gboolean no_body) {
    json_object *response = json_object_new_object();
    json_object *headers = json_object_new_array();
    soup_message_headers_foreach(soup_message_get_response_headers(r->msg), header, headers);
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
        header("Host", hval, req_headers);
    }
    soup_message_headers_foreach(rh, header, req_headers);
    json_object_object_add(response, "requestHeaders", req_headers);
    SoupMessageMetrics *metrics = soup_message_get_metrics(r->msg);
    json_object_object_add(response, "headerBytes", json_object_new_int64(
        soup_message_metrics_get_response_header_bytes_received(metrics)));
    const gint64 times[6] = {
        soup_message_metrics_get_dns_start(metrics), soup_message_metrics_get_dns_end(metrics),
        soup_message_metrics_get_connect_start(metrics), soup_message_metrics_get_tls_start(metrics),
        soup_message_metrics_get_connect_end(metrics), soup_message_metrics_get_request_start(metrics) };
    add_times(response, times);
    json_object_object_add(response, "status", json_object_new_int(soup_message_get_status(r->msg)));
    // libsoup synthesizes a reason phrase from the status code on HTTP/2.
    gboolean h2 = soup_message_get_http_version(r->msg) == SOUP_HTTP_2_0;
    if (h2) json_object_object_add(response, "protocol", json_object_new_string("h2"));
    const char *reason = h2 ? "" : soup_message_get_reason_phrase(r->msg);
    json_object_object_add(response, "statusText", json_object_new_string(reason ? reason : ""));
    if (no_body) json_object_object_add(response, "noBody", json_object_new_boolean(TRUE));
    const char *text = json_object_to_json_string_ext(response, JSON_C_TO_STRING_PLAIN);
    post(6, r->id, g_bytes_new(text, strlen(text)));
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
// A request is either awaiting one GIO callback or waiting for the host
// to pull the next chunk. The host never queues a second read.
static void finish_request(Request *r, gboolean ok) {
    if (r->switching) {
        // 101 response already posted in got_informational.
    } else if (ok) {
        // GInputStream yields decoded chunks. The completed message also
        // knows the encoded body length, including HTTP chunk framing.
        guint64 wire = r->plain ? http1_received(r->plain) :
            soup_message_metrics_get_response_body_bytes_received(soup_message_get_metrics(r->msg));
        guint64 payload = r->plain ? http1_payload(r->plain) :
            soup_message_metrics_get_response_body_size(soup_message_get_metrics(r->msg));
        char *length = g_strdup_printf("%" G_GUINT64_FORMAT " %" G_GUINT64_FORMAT, wire, payload);
        post(15, r->id, g_bytes_new_take(length, strlen(length)));
    } else {
        const char *code = r->error_code;
        post(7, r->id, code ? g_bytes_new_static(code, strlen(code)) : NULL);
    }
    g_hash_table_remove(requests, KEY(r->id));
    http1_free(r->plain, ok);
    g_clear_object(&r->msg);
    g_clear_object(&r->stream);
    g_object_unref(r->cancel);
    g_free(r);
}
static void got_informational(SoupMessage *msg, gpointer data) {
    Request *r = data;
    if (r->switching || g_cancellable_is_cancelled(r->cancel)) return;
    if (soup_message_get_status(msg) == SOUP_STATUS_SWITCHING_PROTOCOLS) {
        r->switching = TRUE;
        r->busy = FALSE;
        emit_response_head(r, TRUE);
        g_cancellable_cancel(r->cancel);
    }
}
static void read_body(GObject *stream, GAsyncResult *result, gpointer data) {
    Request *r = data;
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
    char *encoded = g_base64_encode(chunk, n);
    post(14, r->id, g_bytes_new_take(encoded, strlen(encoded)));
}
static void plain_response(void *owner, json_object *head, GInputStream *stream, GError *error) {
    Request *r = owner;
    r->stream = stream;
    if (!stream || g_cancellable_is_cancelled(r->cancel)) {
        r->error_code = map_error(error, TRUE);
        finish_request(r, FALSE);
        return;
    }
    r->busy = FALSE;
    const char *text = json_object_to_json_string_ext(head, JSON_C_TO_STRING_PLAIN);
    post(6, r->id, g_bytes_new(text, strlen(text)));
}
static void response(GObject *session, GAsyncResult *result, gpointer data) {
    Request *r = data;
    g_autoptr(GError) error = NULL;
    r->stream = soup_session_send_finish(http, result, &error);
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
static gboolean local_target(GUri *uri, const char *plain, const char *secure) {
    g_autofree char *key = fixture_origin(uri, plain, secure);
    return key && (!fixture_origins || g_hash_table_contains(fixture_origins, key));
}
/* A browser URL can contain a literal percent, e.g. ?width=50%.
   Keep the encoded request target intact. Only retry errors in the
   target, never errors parsing the scheme or authority. Both callers
   check the final message URI against the allowed origins. */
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
// libsoup's got-body handler normally requeues a 421 on a new connection.
// A streaming request has no replayable source. Keep its original response,
// including the buffered error body, and stop only this status's retry.
static void no_stream_retry(SoupMessage *msg, gpointer data) {
    g_signal_stop_emission_by_name(msg, "got-body");
}
static int request(Slice data) {
    g_autofree char *input = g_strndup(data.data, data.len);
    json_object *j = json_tokener_parse(input);
    if (!j) return -1;
    const char *url = json_object_get_string(json_object_object_get(j, "url"));
    const char *method = json_object_get_string(json_object_object_get(j, "method"));
    SoupMessage *msg = browser_message(method, url);
    if (!msg) { json_object_put(j); return -1; }
    if (!local_target(soup_message_get_uri(msg), "http", "https")) {
        g_object_unref(msg);
        json_object_put(j);
        return -1;
    }
    soup_message_add_flags(msg, SOUP_MESSAGE_NO_REDIRECT | SOUP_MESSAGE_COLLECT_METRICS);
    gboolean plain = !strcmp(g_uri_get_scheme(soup_message_get_uri(msg)), "http");
    if (!plain && json_object_get_boolean(json_object_object_get(j, "bodySourceNull")))
        soup_message_add_status_code_handler(msg, "got-body", SOUP_STATUS_MISDIRECTED_REQUEST,
                                             G_CALLBACK(no_stream_retry), NULL);
    g_autoptr(GBytes) payload = NULL;
    const char *body = json_object_get_string(json_object_object_get(j, "body"));
    if (body) {
        gsize n;
        guchar *s = g_base64_decode(body, &n);
        payload = g_bytes_new_take(s, n);
        if (!plain) soup_message_set_request_body_from_bytes(msg, NULL, payload);
    }
    json_object *pairs = json_object_object_get(j, "headers");
    SoupMessageHeaders *h = soup_message_get_request_headers(msg);
    for (size_t i = 0; pairs && i < json_object_array_length(pairs); i++) {
        json_object *pair = json_object_array_get_idx(pairs, i);
        const char *k = json_object_get_string(json_object_array_get_idx(pair, 0));
        const char *v = json_object_get_string(json_object_array_get_idx(pair, 1));
        if (k && v && !strpbrk(k, "\r\n:") && !strpbrk(v, "\r\n")) {
            g_autofree char *lv = utf8_to_latin1(v);
            soup_message_headers_append(h, k, lv);
        }
    }
    /* Decode only on body reads. libsoup can return malformed gzip as plain text. */
    soup_message_disable_feature(msg, SOUP_TYPE_CONTENT_DECODER);
    if (!soup_message_headers_get_one(h, "Accept-Encoding"))
        soup_message_headers_append(h, "Accept-Encoding", "gzip, deflate, br, zstd");
    Request *r = g_new0(Request, 1);
    r->id = ++serial;
    r->msg = msg;
    r->cancel = g_cancellable_new();
    r->busy = TRUE;
    g_signal_connect(msg, "got-informational", G_CALLBACK(got_informational), r);
    if (!requests) requests = g_hash_table_new(NULL, NULL);
    g_hash_table_insert(requests, KEY(r->id), r);
    if (plain) {
        const char *context = json_object_get_string(json_object_object_get(j, "contextId"));
        r->plain = http1_send(msg, payload, r->cancel, context, plain_response, r);
    } else soup_session_send_async(ensure_http(), msg, 0, r->cancel, response, r);
    json_object_put(j);
    return r->id;
}

// WebSockets opened by the page have their own channels, separate from CDP.
typedef struct {
    int id;
    SoupMessage *msg;
    SoupWebsocketConnection *ws;
    GCancellable *cancel;
} Channel;
static GHashTable *channels;
static void drop_channel(gpointer data) {
    Channel *c = data;
    if (c->ws) g_signal_handlers_disconnect_by_data(c->ws, c);
    g_clear_object(&c->ws);
    g_object_unref(c->msg);
    g_object_unref(c->cancel);
    g_free(c);
}
static void post_json(int kind, int id, json_object *j) {
    const char *s = json_object_to_json_string_ext(j, JSON_C_TO_STRING_PLAIN);
    post(kind, id, g_bytes_new(s, strlen(s)));
    json_object_put(j);
}
static void socket_data(SoupWebsocketConnection *ws, int type, GBytes *data, gpointer p) {
    Channel *c = p;
    if (type == SOUP_WEBSOCKET_DATA_TEXT) post(10, c->id, g_bytes_ref(data));
    else {
        gsize n;
        const guchar *buf = g_bytes_get_data(data, &n);
        char *encoded = g_base64_encode(buf, n);
        post(11, c->id, g_bytes_new_take(encoded, strlen(encoded)));
    }
}
static void socket_closed(SoupWebsocketConnection *ws, gpointer p) {
    Channel *c = p;
    json_object *info = json_object_new_object();
    int code = soup_websocket_connection_get_close_code(ws);
    const char *reason = soup_websocket_connection_get_close_data(ws);
    json_object_object_add(info, "code", json_object_new_int(code ? code : 1006));
    json_object_object_add(info, "reason", json_object_new_string(reason ? reason : ""));
    json_object_object_add(info, "wasClean", json_object_new_boolean(code && code != 1006));
    post_json(12, c->id, info);
    g_hash_table_remove(channels, KEY(c->id));
}
static void socket_connected(GObject *s, GAsyncResult *result, gpointer p) {
    Channel *c = p;
    c->ws = soup_session_websocket_connect_finish(http, result, NULL);
    if (!c->ws) {
        post(13, c->id, NULL);
        g_hash_table_remove(channels, KEY(c->id));
        return;
    }
    g_signal_connect(c->ws, "message", G_CALLBACK(socket_data), c);
    g_signal_connect(c->ws, "closed", G_CALLBACK(socket_closed), c);
    json_object *info = json_object_new_object(), *headers = json_object_new_array();
    const char *protocol = soup_websocket_connection_get_protocol(c->ws);
    soup_message_headers_foreach(soup_message_get_response_headers(c->msg), header, headers);
    json_object_object_add(info, "protocol", json_object_new_string(protocol ? protocol : ""));
    json_object_object_add(info, "headers", headers);
    post_json(9, c->id, info);
    if (g_cancellable_is_cancelled(c->cancel)) soup_websocket_connection_close(c->ws, 1000, NULL);
}
static int open_socket(Slice data) {
    g_autofree char *input = g_strndup(data.data, data.len);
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
    json_object_object_foreach(headers, name, value) {
        const char *v = json_object_get_string(value);
        if (v && g_ascii_strcasecmp(name, "origin") && !strpbrk(name, "\r\n:") && !strpbrk(v, "\r\n"))
            soup_message_headers_append(h, name, v);
    }
    const char *origin = json_object_get_string(json_object_object_get(headers, "Origin"));
    json_object *list = json_object_object_get(j, "protocols");
    gsize n = list ? json_object_array_length(list) : 0;
    g_auto(GStrv) protocols = g_new0(char *, n+1);
    for (gsize i = 0; i < n; i++)
        protocols[i] = g_strdup(json_object_get_string(json_object_array_get_idx(list, i)));
    Channel *c = g_new0(Channel, 1);
    c->id = ++serial;
    c->msg = msg;
    c->cancel = g_cancellable_new();
    if (!channels) channels = g_hash_table_new_full(NULL, NULL, NULL, drop_channel);
    g_hash_table_insert(channels, KEY(c->id), c);
    soup_session_websocket_connect_async(ensure_http(), msg, origin, n ? protocols : NULL, 0, c->cancel, socket_connected, c);
    json_object_put(j);
    return c->id;
}

int64_t transport(int64_t op, int64_t id, Slice data) {
    static char *option;
    g_clear_pointer(&current.data, g_bytes_unref);
    if (op == -1) {
        char *arg = g_strndup(data.data, data.len);
        if (!option) { option = arg; return 0; }
        if (!strcmp(option, "--port")) port = atoi(arg);
        else if (!strcmp(option, "--assets")) assets = arg;
        else if (!strcmp(option, "--engine")) program = arg;
        else if (strcmp(option, "--host") || strcmp(arg, "127.0.0.1")) g_error("Invalid argument %s", option);
        g_clear_pointer(&option, g_free);
        return 0;
    }
    if (op == 0) return start();
    if (op == 1) {
        g_autoptr(GError) err = NULL;
        char ready;
        if (!factory || g_input_stream_read(g_subprocess_get_stdout_pipe(factory), &ready, 1, NULL, &err) != 1) {
            g_printerr("ks-serve: %s\n", err ? err->message : "engine did not start");
            return -1;
        }
        if (g_getenv("KS_BROWSER_RSS_MIB"))
            g_thread_unref(g_thread_new("ks-factory", watch_factory, factory));
        g_print("kitesurf-goose listening on ws://127.0.0.1:%d/devtools/browser\n", port);
        fflush(stdout);
    }
    if (op == 2) return poll_event(id);
    if (op == 3 || op == 4) {
        SoupWebsocketConnection *ws = g_hash_table_lookup(clients, KEY(id));
        if (ws && soup_websocket_connection_get_state(ws) == SOUP_WEBSOCKET_STATE_OPEN) {
            if (op == 4) soup_websocket_connection_close(ws, 1000, NULL);
            else {
                GBytes *b = g_bytes_new(data.data, data.len);
                soup_websocket_connection_send_message(ws, SOUP_WEBSOCKET_DATA_TEXT, b);
                g_bytes_unref(b);
            }
        }
    }
    if (op == 5) return open_page();
    if (op == 6) {
        Page *page = g_hash_table_lookup(pages, KEY(id));
        if (page) {
            /* Frame the message here so the VM can release its JSON result
               without retaining a second string for the trailing newline. */
            if ((guint64)data.len >= max_page_bytes - page->output->len) {
                post(5, page->id, NULL);
                g_hash_table_remove(pages, KEY(id));
                return -1;
            }
            g_string_append_len(page->output, data.data, data.len);
            g_string_append_c(page->output, '\n');
            if (!page->writer && flush_page(page->fd, 0, page))
                page->writer = g_unix_fd_add(page->fd, G_IO_OUT, flush_page, page);
        }
    }
    if (op == 7) g_hash_table_remove(pages, KEY(id));
    if (op == 16) return open_socket(data);
    if (op >= 17 && op <= 19) {
        Channel *c = channels ? g_hash_table_lookup(channels, KEY(id)) : NULL;
        if (!c) return -1;
        if (op == 19) {
            g_autofree char *input = g_strndup(data.data, data.len);
            char *reason;
            int code = strtol(input, &reason, 10);
            if (!c->ws) g_cancellable_cancel(c->cancel);
            else soup_websocket_connection_close(c->ws, code, *reason ? reason+1 : NULL);
        } else if (c->ws && soup_websocket_connection_get_state(c->ws) == SOUP_WEBSOCKET_STATE_OPEN) {
            GBytes *b;
            if (op == 17) b = g_bytes_new(data.data, data.len);
            else {
                g_autofree char *input = g_strndup(data.data, data.len);
                gsize n;
                guchar *buf = g_base64_decode(input, &n);
                b = g_bytes_new_take(buf, n);
            }
            soup_websocket_connection_send_message(c->ws, op == 17 ? SOUP_WEBSOCKET_DATA_TEXT : SOUP_WEBSOCKET_DATA_BINARY, b);
            g_bytes_unref(b);
        }
    }
    if (op == 21) {
        char *uuid = g_uuid_string_random();
        int n = 0;
        for (int i = 0; uuid[i]; i++)
            if (uuid[i] != '-') uuid[n++] = g_ascii_toupper(uuid[i]);
        current.data = g_bytes_new_take(uuid, n);
        return -2;
    }
    if (op == 20) {
        const char *touch = g_getenv("KS_TOUCH");
        return touch ? atoi(touch) : 0;
    }
    if (op == 8) return request(data);
    if (op == 26) {
#ifdef KS_CRYPTO
        static Service crypto;
        JsonService run = load_service(&crypto, "crypto.so", "ks_crypto");
        if (!data.len) return run != NULL;
        if (run) current.data = run(data.data, data.len);
#else
        if (!data.len) return 0;
#endif
        return -2;
    }
    if (op == 25) {
#ifdef KS_ICU
        static Service intl;
        JsonService run = load_service(&intl, "intl.so", "ks_intl");
        if (run) current.data = run(data.data, data.len);
#endif
        return -2;
    }
    if (op == 23) {
#ifdef KS_FONTCONFIG
        static Service font;
        FontService run = load_service(&font, "font.so", "ks_font");
        if (run) current.data = run(id >> 3, id & 1, id & 2, id & 4);
#endif
        return -2;
    }
    if (op == 24) {
        GChecksumType type;
        switch (id) {
            case 1: type = G_CHECKSUM_SHA1; break;
            case 256: type = G_CHECKSUM_SHA256; break;
            case 384: type = G_CHECKSUM_SHA384; break;
            case 512: type = G_CHECKSUM_SHA512; break;
            default: return -1;
        }
        g_autofree char *input = g_strndup(data.data, data.len);
        gsize len;
        g_autofree guchar *bytes = g_base64_decode(input, &len);
        g_autoptr(GChecksum) sum = g_checksum_new(type);
        if (len) g_checksum_update(sum, bytes, len);
        guchar digest[64];
        len = sizeof digest;
        g_checksum_get_digest(sum, digest, &len);
        char *encoded = g_base64_encode(digest, len);
        current.data = g_bytes_new_take(encoded, strlen(encoded));
        return -2;
    }
    if (op == 9 || op == 22) {
        Request *r = requests ? g_hash_table_lookup(requests, KEY(id)) : NULL;
        if (!r) return -1;
        if (op == 9) {
            g_cancellable_cancel(r->cancel);
            if (!r->busy || http1_queued(r->plain)) finish_request(r, FALSE);
        } else {
            if (r->busy || !r->stream) return -1;
            r->busy = TRUE;
            g_input_stream_read_bytes_async(r->stream, 65536, 0, r->cancel, read_body, r);
        }
        return 0;
    }
    if (op == 30) {
        // One directory at a time for a CDP directory selection. Ignore
        // symlinks, devices and other non-file entries during traversal.
        g_autofree char *path = g_strndup(data.data, data.len);
        g_autoptr(GDir) dir = g_dir_open(path, 0, NULL);
        if (!dir) return -1;
        json_object *list = json_object_new_array();
        const char *name;
        while ((name = g_dir_read_name(dir))) {
            if (!g_utf8_validate(name, -1, NULL)) continue;
            g_autofree char *child = g_build_filename(path, name, NULL);
            struct stat st;
            if (lstat(child, &st) || (!S_ISDIR(st.st_mode) && !S_ISREG(st.st_mode))) continue;
            json_object *entry = json_object_new_array();
            json_object_array_add(entry, json_object_new_string(name));
            json_object_array_add(entry, json_object_new_boolean(S_ISDIR(st.st_mode)));
            json_object_array_add(list, entry);
        }
        const char *json = json_object_to_json_string_ext(list, JSON_C_TO_STRING_PLAIN);
        current.data = g_bytes_new(json, strlen(json));
        json_object_put(list);
        return -2;
    }
    if (op == 10 || op == 11 || op == 27) {
        g_autofree char *path = op == 11 ? g_strndup(data.data, data.len) :
            g_build_filename(assets, op == 10 ? "editing.js" : "scene_host.wasm", NULL);
        char *bytes;
        gsize n;
        if (!g_file_get_contents(path, &bytes, &n, NULL)) return -1;
        if (op != 10) {
            char *encoded = g_base64_encode((guchar *)bytes, n);
            g_free(bytes);
            bytes = encoded;
            n = strlen(bytes);
        }
        current.data = g_bytes_new_take(bytes, n);
        return -2;
    }
    if (op == 14 || op == 15) {
        Page *page = g_hash_table_lookup(pages, KEY(id));
        if (!page || !page->reply) return -1;
        current.data = g_steal_pointer(&page->reply);
        if (op == 15) return -2;
        // A decimal connection number followed by a serialized CDP header.
        g_autofree char *header = g_strndup(data.data, data.len);
        char *end;
        int client = strtol(header, &end, 10);
        SoupWebsocketConnection *ws = g_hash_table_lookup(clients, KEY(client));
        if (ws && *end == '{' && soup_websocket_connection_get_state(ws) == SOUP_WEBSOCKET_STATE_OPEN) {
            GString *out = g_string_sized_new(payload_size() + data.len + sizeof(string_prefix) + 4);
            g_string_append_len(out, end, strlen(end) - 1);
            g_string_append(out, page->string_reply ? string_prefix : image_prefix);
            g_string_append_len(out, g_bytes_get_data(current.data, NULL), payload_size());
            g_string_append(out, page->string_reply ? "\"}}}" : "\"}}");
            GBytes *frame = g_string_free_to_bytes(out);
            soup_websocket_connection_send_message(ws, SOUP_WEBSOCKET_DATA_TEXT, frame);
            g_bytes_unref(frame);
        }
        g_clear_pointer(&current.data, g_bytes_unref);
    }
    if (op == 13) {
        // Only the CDP client's configured download directory is used.
        g_autofree char *input = g_strndup(data.data, data.len);
        json_object *j = json_tokener_parse(input);
        if (!j) return -1;
        const char *dir = json_object_get_string(json_object_object_get(j, "dir"));
        const char *file = json_object_get_string(json_object_object_get(j, "file"));
        const char *body = json_object_get_string(json_object_object_get(j, "body"));
        int result = -1;
        if (dir && file && *file && !strchr(file, '/') && strcmp(file, ".") && strcmp(file, "..") &&
            body && !g_mkdir_with_parents(dir, 0700)) {
            g_autofree char *path = g_build_filename(dir, file, NULL);
            gsize n;
            g_autofree guchar *buf = g_base64_decode(body, &n);
            if (g_file_set_contents(path, (char *)buf, n, NULL)) result = 0;
        }
        json_object_put(j);
        return result;
    }
    if (op == 12) {
#ifdef KS_ICU
        typedef GBytes *(*DomainService)(const char *, gsize, gboolean);
        static Service domain;
        DomainService run = load_service(&domain, "intl.so", "ks_domain");
        if (run) {
            current.data = run(data.data, data.len, id != 0);
            return -2;
        }
#endif
        if (id) return -2;
        g_autofree char *input = g_strndup(data.data, data.len);
        char *name = g_hostname_to_ascii(input);
        if (name) current.data = g_bytes_new_take(name, strlen(name));
        return -2;
    }
    return 0;
}
