/* Pure POSIX plain HTTP/1.1 client for loopback origins.
   Keep the header octets until the web platform extracts ByteStrings.
   No proxy, redirects, cookies, or automatic retries. Only fully framed
   HTTP/1.1 responses leave a reusable keep-alive socket. */
#define _GNU_SOURCE
#include "http1.h"
#include "net.h"
#include <arpa/inet.h>
#include <ctype.h>
#include <errno.h>
#include <fcntl.h>
#include <netinet/in.h>
#include <netinet/tcp.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/socket.h>
#include <time.h>
#include <unistd.h>

#define MAX_HEAD (64 * 1024)
#define MAX_BODY (64 * 1024 * 1024)
#define IDLE_MS 2000
#define REQ_TIMEOUT_MS 60000
#define MAX_IDLE 64
#define MAX_ACTIVE 256
#define PER_ORIGIN 6

static Http1Callbacks hcb;

static int is_tchar(unsigned char c) {
    if (isalnum(c)) return 1;
    switch (c) {
        case '!': case '#': case '$': case '%': case '&': case '\'':
        case '*': case '+': case '-': case '.': case '^': case '_':
        case '`': case '|': case '~': return 1;
        default: return 0;
    }
}

static int valid_token(const char *s) {
    if (!s || !*s) return 0;
    for (; *s; ++s) if (!is_tchar((unsigned char)*s)) return 0;
    return 1;
}

static char *trim_ows(char *s) {
    while (*s == ' ' || *s == '\t') ++s;
    size_t n = strlen(s);
    while (n > 0 && (s[n - 1] == ' ' || s[n - 1] == '\t')) s[--n] = 0;
    return s;
}

static int parse_u64_base(const char *s, int base, uint64_t *out) {
    if (!s || !*s) return 0;
    uint64_t v = 0;
    for (const char *p = s; *p; ++p) {
        unsigned d;
        if (*p >= '0' && *p <= '9') d = (unsigned)(*p - '0');
        else if (base == 16 && *p >= 'a' && *p <= 'f') d = (unsigned)(*p - 'a' + 10);
        else if (base == 16 && *p >= 'A' && *p <= 'F') d = (unsigned)(*p - 'A' + 10);
        else return 0;
        if (d >= (unsigned)base) return 0;
        if (v > (UINT64_MAX - d) / (uint64_t)base) return 0;
        v = v * (uint64_t)base + d;
    }
    *out = v;
    return 1;
}

typedef enum {
    ST_QUEUED = 0,
    ST_CONNECTING,
    ST_WRITING,
    ST_HEAD,
    ST_BODY_IDLE,
    ST_BODY_READING,
} ReqState;

typedef struct Http1Conn {
    struct Http1Conn *prev, *next;
    struct Http1Conn *hnext;
    int id;
    ReqState state;
    int fd;
    int try_v6_fallback;
    char *host;
    int port;
    char *origin;
    char *context;
    char *method;
    uint32_t conn_id;
    int reused;
    int reusable;
    int64_t deadline_ms;

    Buf req_buf;
    size_t req_sent;
    Buf req_headers_json;

    Buf in_buf;
    size_t in_off;
    size_t scanned;
    unsigned interim;

    /* Body framing state. */
    int empty;
    int chunked;
    int eof_mode;
    int chunk_sep;
    int raw_done;
    uint64_t chunk_left;
    uint64_t wire_received;
    uint64_t payload_received;  /* the same without the chunk framing */
    size_t decoded_received;

    /* Optional Content-Encoding decoder from lazy net.so. */
    void *dec;
    int dec_eof_pushed;
    int read_pending;

    int64_t times[6];  /* microseconds, see http1_times_json */
} Http1Conn;

typedef struct IdleConn {
    struct IdleConn *prev, *next;
    char *origin;
    char *context;
    int fd;
    uint32_t conn_id;
    int64_t expires_ms;
} IdleConn;

#define H1_BUCKETS 256
static Http1Conn *conns_head, *conns_tail;
static Http1Conn *conn_buckets[H1_BUCKETS];
static Http1Conn **conn_by_fd;
static size_t conn_by_fd_cap;
static IdleConn *idle_head, *idle_tail;
static IdleConn **idle_by_fd;
static size_t idle_by_fd_cap;
static int idle_count;
static int running_count;
static uint32_t next_conn_id;

static void h1_conn_fd_set(int fd, Http1Conn *c) {
    if (fd < 0) return;
    if ((size_t)fd >= conn_by_fd_cap) {
        size_t nc = conn_by_fd_cap ? conn_by_fd_cap * 2 : 256;
        while (nc <= (size_t)fd) nc *= 2;
        Http1Conn **p = realloc(conn_by_fd, nc * sizeof *p);
        if (!p) _exit(70);
        memset(p + conn_by_fd_cap, 0, (nc - conn_by_fd_cap) * sizeof *p);
        conn_by_fd = p;
        conn_by_fd_cap = nc;
    }
    conn_by_fd[fd] = c;
}

static void h1_idle_fd_set(int fd, IdleConn *i) {
    if (fd < 0) return;
    if ((size_t)fd >= idle_by_fd_cap) {
        size_t nc = idle_by_fd_cap ? idle_by_fd_cap * 2 : 256;
        while (nc <= (size_t)fd) nc *= 2;
        IdleConn **p = realloc(idle_by_fd, nc * sizeof *p);
        if (!p) _exit(70);
        memset(p + idle_by_fd_cap, 0, (nc - idle_by_fd_cap) * sizeof *p);
        idle_by_fd = p;
        idle_by_fd_cap = nc;
    }
    idle_by_fd[fd] = i;
}

static void conn_list_add(Http1Conn *c) {
    c->prev = conns_tail;
    c->next = NULL;
    if (conns_tail) conns_tail->next = c;
    else conns_head = c;
    conns_tail = c;
    unsigned b = (unsigned)c->id & (H1_BUCKETS - 1);
    c->hnext = conn_buckets[b];
    conn_buckets[b] = c;
}

static void conn_list_remove(Http1Conn *c) {
    if (c->prev) c->prev->next = c->next;
    else conns_head = c->next;
    if (c->next) c->next->prev = c->prev;
    else conns_tail = c->prev;
    c->prev = c->next = NULL;
    unsigned b = (unsigned)c->id & (H1_BUCKETS - 1);
    Http1Conn **pp = &conn_buckets[b];
    while (*pp) {
        if (*pp == c) { *pp = c->hnext; c->hnext = NULL; break; }
        pp = &(*pp)->hnext;
    }
}

static Http1Conn *find_conn(int id) {
    if (id <= 0) return NULL;
    for (Http1Conn *c = conn_buckets[(unsigned)id & (H1_BUCKETS - 1)]; c; c = c->hnext)
        if (c->id == id) return c;
    return NULL;
}

static int active_for_origin(const char *origin) {
    int n = 0;
    for (Http1Conn *c = conns_head; c; c = c->next)
        if (c->state != ST_QUEUED && !strcmp(c->origin, origin)) n++;
    return n;
}

static void idle_discard(IdleConn *i) {
    if (i->prev) i->prev->next = i->next;
    else idle_head = i->next;
    if (i->next) i->next->prev = i->prev;
    else idle_tail = i->prev;
    idle_count--;
    if (i->fd >= 0) {
        h1_idle_fd_set(i->fd, NULL);
        close(i->fd);
    }
    free(i->origin);
    free(i->context);
    free(i);
}

static int socket_quiet(int fd) {
    if (fd < 0) return 0;
    struct pollfd p = { .fd = fd, .events = POLLIN };
    int rc = poll(&p, 1, 0);
    if (rc < 0) return errno == EINTR;
    return rc == 0;
}

static void park_conn(Http1Conn *c) {
    if (!c->reusable || c->fd < 0 || c->chunked || c->eof_mode || c->chunk_left != 0 ||
        c->in_off != c->in_buf.len || !socket_quiet(c->fd))
        return;
    while (idle_count >= MAX_IDLE && idle_tail) idle_discard(idle_tail);
    IdleConn *i = calloc(1, sizeof *i);
    if (!i) return;
    i->origin = c->origin; c->origin = NULL;
    i->context = c->context; c->context = NULL;
    h1_conn_fd_set(c->fd, NULL);
    i->fd = c->fd; c->fd = -1;
    h1_idle_fd_set(i->fd, i);
    i->conn_id = c->conn_id;
    i->expires_ms = monotonic_ms() + IDLE_MS;
    i->next = idle_head;
    if (idle_head) idle_head->prev = i;
    else idle_tail = i;
    idle_head = i;
    idle_count++;
}

static void schedule(void);

static void finish_conn(Http1Conn *c, int ok, const char *err_code) {
    int was_active = (c->state != ST_QUEUED);
    conn_list_remove(c);
    if (was_active) {
        running_count--;
        if (ok) park_conn(c);
    }
    if (ok) {
        char num[48];
        int n = snprintf(num, sizeof num, "%llu %llu", (unsigned long long)c->wire_received,
                         (unsigned long long)c->payload_received);
        hcb.post(15, c->id, num, (size_t)n);
    } else {
        hcb.post(7, c->id, err_code, err_code ? strlen(err_code) : 0);
    }
    if (c->dec) hcb.dec_free(c->dec);
    if (c->fd >= 0) {
        h1_conn_fd_set(c->fd, NULL);
        close(c->fd);
    }
    buf_free(&c->req_buf);
    buf_free(&c->req_headers_json);
    buf_free(&c->in_buf);
    free(c->host);
    free(c->origin);
    free(c->context);
    free(c->method);
    free(c);
    schedule();
}

static int64_t monotonic_us(void) {
    struct timespec ts;
    clock_gettime(CLOCK_MONOTONIC, &ts);
    return (int64_t)ts.tv_sec * 1000000 + ts.tv_nsec / 1000;
}

/* "times" of a response head: how many milliseconds ago the lookup started
   and ended, the connection started, TLS started, the connection was made
   and the request was sent. null is a phase that didn't happen. */
static void http1_times_json(Buf *b, const int64_t times[6]) {
    int64_t now = monotonic_us();
    buf_puts(b, "\"times\":[");
    for (int i = 0; i < 6; i++) {
        char num[40];
        if (times[i]) snprintf(num, sizeof num, "%.3f", (double)(now - times[i]) / 1000.0);
        else snprintf(num, sizeof num, "null");
        if (i) buf_putc(b, ',');
        buf_puts(b, num);
    }
    buf_putc(b, ']');
}

static int start_connect(Http1Conn *c, int use_v6) {
    /* Loopback names need no lookup: it starts and ends at once. */
    c->times[0] = c->times[1] = c->times[2] = monotonic_us();
    c->times[4] = 0;
    int fam = use_v6 ? AF_INET6 : AF_INET;
    int fd = socket(fam, SOCK_STREAM | SOCK_NONBLOCK | SOCK_CLOEXEC, 0);
    if (fd < 0) return -1;
    int one = 1;
    setsockopt(fd, IPPROTO_TCP, TCP_NODELAY, &one, sizeof one);
    int rc;
    if (use_v6) {
        struct sockaddr_in6 a = {0};
        a.sin6_family = AF_INET6;
        a.sin6_port = htons((uint16_t)c->port);
        a.sin6_addr = in6addr_loopback;
        rc = connect(fd, (struct sockaddr *)&a, sizeof a);
    } else {
        struct sockaddr_in a = {0};
        a.sin_family = AF_INET;
        a.sin_port = htons((uint16_t)c->port);
        a.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
        rc = connect(fd, (struct sockaddr *)&a, sizeof a);
    }
    if (rc < 0 && errno != EINPROGRESS) {
        int e = errno;
        close(fd);
        errno = e;
        return -1;
    }
    c->fd = fd;
    h1_conn_fd_set(fd, c);
    c->conn_id = ++next_conn_id;
    c->state = (rc == 0) ? ST_WRITING : ST_CONNECTING;
    return 0;
}

static const char *errno_to_code(int e, int before_headers) {
    if (e == ECONNREFUSED) return "ECONNREFUSED";
    if (e == ETIMEDOUT) return "ETIMEDOUT";
    if (e == ECONNRESET || e == EPIPE) return before_headers ? "EMPTY_RESPONSE" : "ECONNRESET";
    return before_headers ? "ECONNREFUSED" : "ECONNRESET";
}

static void try_write_request(Http1Conn *c) {
    if (!c->times[5]) {
        c->times[5] = monotonic_us();
        if (c->times[2]) c->times[4] = c->times[5];
    }
    while (c->req_sent < c->req_buf.len) {
        ssize_t n = send(c->fd, c->req_buf.data + c->req_sent,
                         c->req_buf.len - c->req_sent, MSG_NOSIGNAL);
        if (n > 0) {
            c->req_sent += (size_t)n;
            c->deadline_ms = monotonic_ms() + REQ_TIMEOUT_MS;
            continue;
        }
        if (n < 0 && errno == EINTR) continue;
        if (n < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) return;
        finish_conn(c, 0, errno_to_code(errno, 1));
        return;
    }
    buf_free(&c->req_buf);
    c->state = ST_HEAD;
    c->deadline_ms = monotonic_ms() + REQ_TIMEOUT_MS;
}

static void start_exchange(Http1Conn *c) {
    int64_t now = monotonic_ms();
    c->deadline_ms = now + REQ_TIMEOUT_MS;
    int count = active_for_origin(c->origin);
    IdleConn *oldest = NULL;
    for (IdleConn *i = idle_head, *next; i; i = next) {
        next = i->next;
        if (strcmp(i->origin, c->origin)) continue;
        if (now >= i->expires_ms || !socket_quiet(i->fd)) {
            idle_discard(i);
            continue;
        }
        int same_ctx = (!i->context && !c->context) ||
                       (i->context && c->context && !strcmp(i->context, c->context));
        if (same_ctx) {
            h1_idle_fd_set(i->fd, NULL);
            c->fd = i->fd; i->fd = -1;
            h1_conn_fd_set(c->fd, c);
            c->conn_id = i->conn_id;
            c->reused = 1;
            idle_discard(i);
            c->state = ST_WRITING;
            c->deadline_ms = monotonic_ms() + REQ_TIMEOUT_MS;
            try_write_request(c);
            return;
        }
        count++;
        oldest = i;
    }
    if (oldest && count > PER_ORIGIN) idle_discard(oldest);
    if (idle_tail && idle_count + running_count > MAX_ACTIVE) idle_discard(idle_tail);

    int use_v6 = (!strcmp(c->host, "::1") || !strcmp(c->host, "[::1]"));
    c->try_v6_fallback = (!strcmp(c->host, "localhost"));
    if (start_connect(c, use_v6) < 0) {
        if (c->try_v6_fallback) {
            c->try_v6_fallback = 0;
            if (start_connect(c, 1) == 0) {
                if (c->state == ST_WRITING) try_write_request(c);
                return;
            }
        }
        finish_conn(c, 0, errno_to_code(errno, 1));
        return;
    }
    if (c->state == ST_WRITING) try_write_request(c);
}

static void schedule(void) {
    for (Http1Conn *c = conns_head, *next; c && running_count < MAX_ACTIVE; c = next) {
        next = c->next;
        if (c->state != ST_QUEUED) continue;
        if (active_for_origin(c->origin) >= PER_ORIGIN) continue;
        running_count++;
        c->state = ST_CONNECTING;
        start_exchange(c);
    }
}

static void add_req_header(Buf *req, Buf *hdr_json, const char *k, const char *v) {
    if (hdr_json->len > 1) buf_putc(hdr_json, ',');
    buf_putc(hdr_json, '[');
    buf_append_json_str(hdr_json, k, strlen(k));
    buf_putc(hdr_json, ',');
    buf_append_latin1_json_str(hdr_json, v, strlen(v));
    buf_putc(hdr_json, ']');
    buf_puts(req, k);
    buf_puts(req, ": ");
    buf_puts(req, v);
    buf_puts(req, "\r\n");
}

int http1_send(int id, const Http1Req *req) {
    if (!valid_token(req->method)) return -1;
    const char *path = (req->path && *req->path) ? req->path : "/";
    if (strpbrk(path, " \t\r\n") || (req->query && strpbrk(req->query, " \t\r\n"))) return -1;

    Http1Conn *c = calloc(1, sizeof *c);
    if (!c) return -1;
    c->id = id;
    c->fd = -1;
    c->state = ST_QUEUED;
    c->host = strdup(req->host);
    c->port = req->port > 0 ? req->port : 80;
    c->method = strdup(req->method);
    c->context = req->context ? strdup(req->context) : NULL;
    char orig[128];
    snprintf(orig, sizeof orig, "%s:%d", req->host, c->port);
    c->origin = strdup(orig);

    buf_init(&c->req_buf);
    buf_init(&c->req_headers_json);
    buf_init(&c->in_buf);
    buf_putc(&c->req_headers_json, '[');

    buf_puts(&c->req_buf, req->method);
    buf_putc(&c->req_buf, ' ');
    buf_puts(&c->req_buf, path);
    if (req->query) {
        buf_putc(&c->req_buf, '?');
        buf_puts(&c->req_buf, req->query);
    }
    buf_puts(&c->req_buf, " HTTP/1.1\r\n");

    const char *disp_host = strchr(req->host, ':') ? "[::1]" : req->host;
    char auth[128];
    if (c->port != 80) {
        snprintf(auth, sizeof auth, "%s:%d", disp_host, c->port);
        disp_host = auth;
    }
    add_req_header(&c->req_buf, &c->req_headers_json, "Host", disp_host);

    int has_accept_enc = 0;
    for (size_t i = 0; i < req->nheaders; i++) {
        const char *k = req->headers[i].key;
        const char *v = req->headers[i].val;
        if (!k || !v || !valid_token(k) || strpbrk(v, "\r\n")) {
            buf_free(&c->req_buf); buf_free(&c->req_headers_json);
            free(c->host); free(c->origin); free(c->context); free(c->method); free(c);
            return -1;
        }
        if (!strcasecmp(k, "Host") || !strcasecmp(k, "Connection") ||
            !strcasecmp(k, "Content-Length") || !strcasecmp(k, "Transfer-Encoding"))
            continue;
        if (!strcasecmp(k, "Accept-Encoding")) has_accept_enc = 1;
        add_req_header(&c->req_buf, &c->req_headers_json, k, v);
    }
    if (!has_accept_enc && hcb.has_decoders)
        add_req_header(&c->req_buf, &c->req_headers_json, "Accept-Encoding", "gzip, deflate, br, zstd");
    if (req->has_body || !strcmp(req->method, "POST") || !strcmp(req->method, "PUT")) {
        char sz[32];
        snprintf(sz, sizeof sz, "%zu", req->body_len);
        add_req_header(&c->req_buf, &c->req_headers_json, "Content-Length", sz);
    }
    buf_putc(&c->req_headers_json, ']');
    buf_puts(&c->req_buf, "\r\n");
    if (req->body_len > 0 && req->body)
        buf_append(&c->req_buf, req->body, req->body_len);

    conn_list_add(c);
    if (active_for_origin(c->origin) < PER_ORIGIN && running_count < MAX_ACTIVE)
        schedule();
    return 0;
}

/* Parse a complete header block. Returns: 1=complete, 0=interim, -1=invalid. */
static int parse_head(Http1Conn *c, char *head, size_t len, size_t count) {
    int persistent = (c->context != NULL) && !c->interim && (count == len + 4);
    char *p = head;
    char *end = head + len;
    /* Split into lines on '\n'. */
    char **lines = NULL;
    size_t nlines = 0, cap = 0;
    while (1) {
        char *nl = memchr(p, '\n', (size_t)(end - p));
        if (nlines == cap) {
            cap = cap ? cap * 2 : 32;
            lines = realloc(lines, cap * sizeof *lines);
        }
        lines[nlines++] = p;
        if (!nl) break;
        *nl = 0;
        p = nl + 1;
    }
    int status = 0;
    int http10 = 0;
    char *reason = NULL;
    int ok_parse = 0;
    Buf headers_json; buf_init(&headers_json);
    Buf encoding; buf_init(&encoding);
    char *cl_val = NULL;
    int chunked = 0;

    for (size_t i = 0; i < nlines; i++) {
        char *cr = strchr(lines[i], '\r');
        if (cr && cr[1]) goto invalid;
        if (!cr && i + 1 < nlines) persistent = 0;
        if (cr) *cr = 0;
    }
    {
        char *sl = lines[0];
        if (!sl || (strncmp(sl, "HTTP/1.1 ", 9) && strncmp(sl, "HTTP/1.0 ", 9))) goto invalid;
        http10 = (sl[7] == '0');
        sl += 9;
        while (*sl == ' ' || *sl == '\t') ++sl;
        if (!isdigit((unsigned char)*sl)) goto invalid;
        for (int i = 0; isdigit((unsigned char)*sl); ++i) {
            if (i == 3) goto invalid;
            status = status * 10 + (*sl++ - '0');
        }
        if (*sl && *sl != ' ' && *sl != '\t') goto invalid;
        reason = trim_ows(sl);
        if (strpbrk(reason, "\r\n")) goto invalid;
        if (status >= 100 && status < 200 && status != 101) {
            free(lines);
            buf_free(&headers_json);
            buf_free(&encoding);
            return (++c->interim > 16) ? -1 : 0;
        }
    }

    buf_putc(&headers_json, '[');
    for (size_t i = 1; i < nlines; i++) {
        char *key = lines[i];
        char *colon = strchr(key, ':');
        if (!colon) goto invalid;
        *colon = 0;
        char *val = trim_ows(colon + 1);
        if (!valid_token(key) || strpbrk(val, "\r\n")) goto invalid;

        if (headers_json.len > 1) buf_putc(&headers_json, ',');
        buf_putc(&headers_json, '[');
        buf_append_json_str(&headers_json, key, strlen(key));
        buf_putc(&headers_json, ',');
        buf_append_latin1_json_str(&headers_json, val, strlen(val));
        buf_putc(&headers_json, ']');

        if (!strcasecmp(key, "Connection")) {
            if (strcasecmp(val, "keep-alive")) persistent = 0;
        } else if (!strcasecmp(key, "Upgrade")) {
            persistent = 0;
        } else if (!strcasecmp(key, "Content-Length")) {
            if (cl_val || strchr(val, ',')) persistent = 0;
            char *cur = val;
            do {
                char *comma = strchr(cur, ',');
                if (comma) *comma++ = 0;
                cur = trim_ows(cur);
                if (!cl_val) cl_val = strdup(cur);
                else if (strcmp(cl_val, cur)) goto invalid;
                cur = comma;
            } while (cur);
        } else if (!strcasecmp(key, "Transfer-Encoding")) {
            if (chunked || strcasecmp(val, "chunked")) goto invalid;
            chunked = 1;
        } else if (!strcasecmp(key, "Content-Encoding")) {
            if (encoding.len) buf_putc(&encoding, ',');
            buf_puts(&encoding, val);
        }
    }
    buf_putc(&headers_json, ']');
    if (chunked && cl_val) goto invalid;

    c->empty = (status == 101 || status == 204 || status == 205 || status == 304 ||
                !strcmp(c->method, "HEAD"));
    if (!c->empty) {
        c->chunked = chunked;
        if (!chunked) {
            if (!cl_val || !*cl_val || cl_val[strspn(cl_val, "0123456789")] != 0) {
                c->eof_mode = 1;
                c->chunk_left = UINT64_MAX;
            } else if (!parse_u64_base(cl_val, 10, &c->chunk_left)) {
                goto invalid;
            }
        }
    }
    c->reusable = persistent && !http10 && status != 101 && !c->eof_mode && status >= 200 && status <= 599;
    if (!c->empty && encoding.len > 0) {
        buf_putc(&encoding, '\0');
        int dec_err = 0;
        c->dec = hcb.dec_new(encoding.data, &dec_err);
        if (dec_err) {
            free(cl_val);
            free(lines);
            buf_free(&headers_json);
            buf_free(&encoding);
            return -2;
        }
    }

    Buf resp; buf_init(&resp);
    char hdr_num[160];
    int n = snprintf(hdr_num, sizeof hdr_num,
        "{\"connectionId\":%u,\"connectionReused\":%s,%s\"status\":%d,\"statusText\":",
        c->conn_id, c->reused ? "true" : "false",
        http10 ? "\"protocol\":\"http/1.0\"," : "", status);
    buf_append(&resp, hdr_num, (size_t)n);
    buf_append_latin1_json_str(&resp, reason, strlen(reason));
    buf_puts(&resp, ",\"headers\":");
    buf_append(&resp, headers_json.data, headers_json.len);
    buf_puts(&resp, ",\"requestHeaders\":");
    buf_append(&resp, c->req_headers_json.data, c->req_headers_json.len);
    n = snprintf(hdr_num, sizeof hdr_num, ",\"headerBytes\":%zu%s,", count, c->empty ? ",\"noBody\":true" : "");
    buf_append(&resp, hdr_num, (size_t)n);
    http1_times_json(&resp, c->times);
    buf_putc(&resp, '}');

    c->state = ST_BODY_IDLE;
    hcb.post(6, c->id, resp.data, resp.len);
    buf_free(&resp);
    if (c->empty) finish_conn(c, 1, NULL);
    ok_parse = 1;

invalid:
    free(cl_val);
    free(lines);
    buf_free(&headers_json);
    buf_free(&encoding);
    return ok_parse ? 1 : -1;
}

static void compact_in(Http1Conn *c) {
    if (c->in_off == 0) return;
    size_t rem = c->in_buf.len - c->in_off;
    if (rem > 0) memmove(c->in_buf.data, c->in_buf.data + c->in_off, rem);
    c->in_buf.len = rem;
    c->in_off = 0;
}

static void try_read_head(Http1Conn *c) {
    for (;;) {
        char tmp[16384];
        ssize_t got = recv(c->fd, tmp, sizeof tmp, 0);
        if (got > 0) {
            c->deadline_ms = monotonic_ms() + REQ_TIMEOUT_MS;
            if (c->in_buf.len - c->in_off + (size_t)got > MAX_HEAD + 16384) {
                finish_conn(c, 0, "EMPTY_RESPONSE");
                return;
            }
            buf_append(&c->in_buf, tmp, (size_t)got);
        } else if (got < 0 && errno == EINTR) {
            continue;
        } else if (got < 0 && (errno == EAGAIN || errno == EWOULDBLOCK)) {
            got = 1; /* not EOF, just check buffered data once then wait */
        }

        for (;;) {
            size_t n = c->in_buf.len - c->in_off;
            const char *buf = c->in_buf.data + c->in_off;
            size_t count = 0, hlen = 0;
            for (size_t i = c->scanned; i < n; i++) {
                if (buf[i] != '\n') continue;
                if (i && buf[i - 1] == '\n') { count = i + 1; hlen = i - 1; break; }
                if (i >= 3 && !memcmp(buf + i - 3, "\r\n\r\n", 4)) { count = i + 1; hlen = i - 3; break; }
            }
            if (!count && got == 0) {
                if (!n || buf[n - 1] != '\n') { finish_conn(c, 0, "EMPTY_RESPONSE"); return; }
                count = n;
                hlen = n - 1;
            }
            if (!count) {
                if (n >= MAX_HEAD) { finish_conn(c, 0, "EMPTY_RESPONSE"); return; }
                c->scanned = n;
                if (got == 0) { finish_conn(c, 0, "EMPTY_RESPONSE"); return; }
                if (got < 0) { finish_conn(c, 0, errno_to_code(errno, 1)); return; }
                return;
            }
            if (!hlen || memchr(buf, 0, count)) { finish_conn(c, 0, "EMPTY_RESPONSE"); return; }
            char *head = malloc(hlen + 1);
            memcpy(head, buf, hlen);
            head[hlen] = 0;
            c->in_off += count;
            compact_in(c);
            c->scanned = 0;
            int r = parse_head(c, head, hlen, count);
            free(head);
            if (r == 1) return;
            if (r == -2) { finish_conn(c, 0, "CONTENT_DECODING_FAILED"); return; }
            if (r < 0) { finish_conn(c, 0, "EMPTY_RESPONSE"); return; }
        }
    }
}

/* Read one CRLF-terminated line from in_buf (returns 1=got line, 0=need more, -1=invalid). */
static int take_chunk_line(Http1Conn *c, char **out_line, size_t *budget) {
    size_t avail = c->in_buf.len - c->in_off;
    const char *p = c->in_buf.data + c->in_off;
    const char *nl = memchr(p, '\n', avail);
    if (!nl) {
        if (avail >= *budget) return -1;
        return 0;
    }
    size_t count = (size_t)(nl + 1 - p);
    if (count > *budget || count < 2 || nl[-1] != '\r' || memchr(p, 0, count)) return -1;
    *budget -= count;
    char *s = malloc(count - 1);
    memcpy(s, p, count - 2);
    s[count - 2] = 0;
    c->in_off += count;
    *out_line = s;
    return 1;
}

/* Extract up to `cap` dechunked raw bytes from `in_buf` (pulling from fd if empty).
   Returns: >0 bytes produced, 0=raw EOF, -2=would block, -1=framing/IO error. */
static ssize_t pull_raw_body(Http1Conn *c, uint8_t *out, size_t cap) {
    if (c->empty || c->raw_done) return 0;

    for (;;) {
        if (c->chunked && c->chunk_left == 0) {
            /* Parse optional chunk separator + hex size + optional trailers. */
            size_t saved_off = c->in_off;
            size_t budget = MAX_HEAD;
            int need_more = 0;
            if (c->chunk_sep) {
                char *end = NULL;
                int r = take_chunk_line(c, &end, &budget);
                if (r < 0) return -1;
                if (r == 0) { need_more = 1; goto refill_chunk; }
                int non_empty = (*end != 0);
                free(end);
                if (non_empty) return -1;
            }
            {
                char *sz_line = NULL;
                int r = take_chunk_line(c, &sz_line, &budget);
                if (r < 0) return -1;
                if (r == 0) { need_more = 1; goto refill_chunk; }
                char *semi = strchr(sz_line, ';');
                if (semi) *semi = 0;
                uint64_t sz = 0;
                int ok = parse_u64_base(sz_line, 16, &sz);
                free(sz_line);
                if (!ok) return -1;
                if (sz > 0) {
                    c->chunk_sep = 1;
                    c->chunk_left = sz;
                    c->wire_received += (uint64_t)(MAX_HEAD - budget);
                } else {
                    /* Consume trailer lines until empty line. */
                    for (;;) {
                        char *tr = NULL;
                        int tr_r = take_chunk_line(c, &tr, &budget);
                        if (tr_r < 0) return -1;
                        if (tr_r == 0) { need_more = 1; goto refill_chunk; }
                        int empty_tr = (*tr == 0);
                        free(tr);
                        if (empty_tr) break;
                    }
                    c->chunk_sep = 1;
                    c->chunked = 0;
                    c->raw_done = 1;
                    c->wire_received += (uint64_t)(MAX_HEAD - budget);
                    compact_in(c);
                    return 0;
                }
            }
        refill_chunk:
            if (need_more) {
                c->in_off = saved_off;
                compact_in(c);
                char tmp[16384];
                ssize_t got = recv(c->fd, tmp, sizeof tmp, 0);
                if (got > 0) {
                    c->deadline_ms = monotonic_ms() + REQ_TIMEOUT_MS;
                    buf_append(&c->in_buf, tmp, (size_t)got);
                    continue;
                }
                if (got == 0) return -1;
                if (errno == EINTR) continue;
                if (errno == EAGAIN || errno == EWOULDBLOCK) return -2;
                return -1;
            }
        }

        if (!c->chunked && c->chunk_left == 0) {
            c->raw_done = 1;
            return 0;
        }

        size_t want = cap;
        if (!c->eof_mode && c->chunk_left < (uint64_t)want) want = (size_t)c->chunk_left;

        size_t avail = c->in_buf.len - c->in_off;
        if (avail > 0) {
            size_t take = avail < want ? avail : want;
            memcpy(out, c->in_buf.data + c->in_off, take);
            c->in_off += take;
            if (c->in_off == c->in_buf.len) { c->in_buf.len = 0; c->in_off = 0; }
            else if (c->in_off > 32768) compact_in(c);
            if (!c->eof_mode) c->chunk_left -= take;
            c->wire_received += take;
            c->payload_received += take;
            return (ssize_t)take;
        }

        size_t total = 0;
        while (total < want) {
            ssize_t got = recv(c->fd, out + total, want - total, 0);
            if (got > 0) {
                c->deadline_ms = monotonic_ms() + REQ_TIMEOUT_MS;
                if (!c->eof_mode) c->chunk_left -= (uint64_t)got;
                c->wire_received += (uint64_t)got;
                c->payload_received += (uint64_t)got;
                total += (size_t)got;
                if (!c->eof_mode && c->chunk_left == 0) break;
                continue;
            }
            if (got == 0) {
                if (total > 0) return (ssize_t)total;
                if (c->eof_mode) { c->raw_done = 1; return 0; }
                return -1;
            }
            if (errno == EINTR) continue;
            if (errno == EAGAIN || errno == EWOULDBLOCK) {
                return total > 0 ? (ssize_t)total : -2;
            }
            return total > 0 ? (ssize_t)total : -1;
        }
        return (ssize_t)total;
    }
}

static void try_read_body(Http1Conn *c) {
    if (!c->read_pending) return;
    static uint8_t out[262144];
    if (!c->dec) {
        ssize_t n = pull_raw_body(c, out, sizeof out);
        if (n == -2) { c->state = ST_BODY_READING; return; }
        if (n < 0) { finish_conn(c, 0, "ECONNRESET"); return; }
        c->read_pending = 0;
        c->state = ST_BODY_IDLE;
        if (n == 0) { finish_conn(c, 1, NULL); return; }
        c->decoded_received += (size_t)n;
        if (c->decoded_received > MAX_BODY) { finish_conn(c, 0, NULL); return; }
        hcb.post(17, c->id, out, (size_t)n);
        return;
    }

    for (;;) {
        size_t produced = 0;
        int rc = hcb.dec_read(c->dec, out, sizeof out, &produced);
        if (rc == KS_DEC_OK && produced > 0) {
            c->read_pending = 0;
            c->state = ST_BODY_IDLE;
            c->decoded_received += produced;
            if (c->decoded_received > MAX_BODY) { finish_conn(c, 0, NULL); return; }
            hcb.post(17, c->id, out, produced);
            return;
        }
        if (rc == KS_DEC_EOF) {
            c->read_pending = 0;
            c->state = ST_BODY_IDLE;
            finish_conn(c, 1, NULL);
            return;
        }
        if (rc == KS_DEC_ZSTD_WINDOW) { finish_conn(c, 0, "ZSTD_WINDOW_SIZE_TOO_BIG"); return; }
        if (rc == KS_DEC_INVALID) { finish_conn(c, 0, "CONTENT_DECODING_FAILED"); return; }
        /* KS_DEC_NEED_MORE */
        if (c->dec_eof_pushed) { finish_conn(c, 0, "CONTENT_DECODING_FAILED"); return; }
        uint8_t raw[32768];
        ssize_t n = pull_raw_body(c, raw, sizeof raw);
        if (n == -2) { c->state = ST_BODY_READING; return; }
        if (n < 0) { finish_conn(c, 0, "ECONNRESET"); return; }
        if (n == 0) {
            c->dec_eof_pushed = 1;
            hcb.dec_push(c->dec, NULL, 0, 1);
        } else {
            hcb.dec_push(c->dec, raw, (size_t)n, 0);
        }
    }
}

void http1_init(const Http1Callbacks *cb) {
    hcb = *cb;
}

int http1_has(int id) {
    return find_conn(id) != NULL;
}

int http1_read(int id) {
    Http1Conn *c = find_conn(id);
    if (!c || c->state != ST_BODY_IDLE || c->read_pending) return -1;
    c->read_pending = 1;
    c->deadline_ms = monotonic_ms() + REQ_TIMEOUT_MS;
    try_read_body(c);
    return 0;
}

int http1_cancel(int id) {
    Http1Conn *c = find_conn(id);
    if (!c) return -1;
    finish_conn(c, 0, NULL);
    return 0;
}

void http1_tick(void) {
    int64_t now = monotonic_ms();
    for (IdleConn *i = idle_head, *next; i; i = next) {
        next = i->next;
        if (now >= i->expires_ms) idle_discard(i);
    }
    for (Http1Conn *c = conns_head, *next; c; c = next) {
        next = c->next;
        if (c->state != ST_QUEUED && c->state != ST_BODY_IDLE && now >= c->deadline_ms) {
            finish_conn(c, 0, "ETIMEDOUT");
        }
    }
}

int http1_poll_count(void) {
    int n = idle_count;
    for (Http1Conn *c = conns_head; c; c = c->next) {
        if (c->fd >= 0 && c->state != ST_QUEUED && c->state != ST_BODY_IDLE) n++;
    }
    return n;
}

int http1_poll_fill(struct pollfd *fds, int cap, int *timeout_ms) {
    int64_t now = monotonic_ms();
    int n = 0;
    for (IdleConn *i = idle_head; i && n < cap; i = i->next) {
        if (i->fd >= 0) {
            fds[n++] = (struct pollfd){ .fd = i->fd, .events = POLLIN, .revents = 0 };
            int64_t rem = i->expires_ms - now;
            if (rem < 0) rem = 0;
            if (*timeout_ms < 0 || rem < *timeout_ms) *timeout_ms = (int)rem;
        }
    }
    for (Http1Conn *c = conns_head; c && n < cap; c = c->next) {
        if (c->fd < 0 || c->state == ST_QUEUED || c->state == ST_BODY_IDLE) continue;
        short ev = 0;
        if (c->state == ST_CONNECTING || c->state == ST_WRITING) ev = POLLOUT;
        else if (c->state == ST_HEAD || c->state == ST_BODY_READING) ev = POLLIN;
        if (ev) {
            fds[n++] = (struct pollfd){ .fd = c->fd, .events = ev, .revents = 0 };
            int64_t rem = c->deadline_ms - now;
            if (rem < 0) rem = 0;
            if (*timeout_ms < 0 || rem < *timeout_ms) *timeout_ms = (int)rem;
        }
    }
    return n;
}

void http1_poll_handle(const struct pollfd *fds, int nfds) {
    for (int k = 0; k < nfds; k++) {
        if (!fds[k].revents) continue;
        int fd = fds[k].fd;
        /* Check idle sockets first in O(1). */
        IdleConn *found_idle = (fd >= 0 && (size_t)fd < idle_by_fd_cap) ? idle_by_fd[fd] : NULL;
        if (found_idle) {
            idle_discard(found_idle);
            continue;
        }
        Http1Conn *c = (fd >= 0 && (size_t)fd < conn_by_fd_cap) ? conn_by_fd[fd] : NULL;
        if (!c) continue;
        if (c->state == ST_CONNECTING) {
            int err = 0;
            socklen_t elen = sizeof err;
            if (getsockopt(fd, SOL_SOCKET, SO_ERROR, &err, &elen) < 0) err = errno;
            if (err != 0) {
                h1_conn_fd_set(c->fd, NULL);
                close(c->fd);
                c->fd = -1;
                if (c->try_v6_fallback && (err == ECONNREFUSED || err == ENETUNREACH)) {
                    c->try_v6_fallback = 0;
                    if (start_connect(c, 1) == 0) {
                        if (c->state == ST_WRITING) try_write_request(c);
                        continue;
                    }
                    err = errno;
                }
                finish_conn(c, 0, errno_to_code(err, 1));
                continue;
            }
            c->state = ST_WRITING;
            c->deadline_ms = monotonic_ms() + REQ_TIMEOUT_MS;
            try_write_request(c);
        } else if (c->state == ST_WRITING) {
            try_write_request(c);
        } else if (c->state == ST_HEAD) {
            try_read_head(c);
        } else if (c->state == ST_BODY_READING) {
            try_read_body(c);
        }
    }
    http1_tick();
}
