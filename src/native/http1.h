#pragma once
#include <libsoup/soup.h>
#include <json-c/json.h>

char *latin1_to_utf8(const char *);

// Adds "times" to a response head: how many milliseconds ago the lookup, the
// connection, TLS and the request started or ended, from monotonic
// microseconds in that order. 0 is a phase that didn't happen.
static inline void add_times(json_object *response, const gint64 times[6]) {
    json_object *list = json_object_new_array();
    gint64 now = g_get_monotonic_time();
    for (int i = 0; i < 6; i++)
        json_object_array_add(list, times[i] ? json_object_new_double((now - times[i]) / 1000.0) : NULL);
    json_object_object_add(response, "times", list);
}

// One plain HTTP exchange on an already approved loopback URI. The callback
// takes ownership of the body stream. Headers and error are borrowed.
typedef struct Http1 Http1;
typedef void (*Http1Ready)(void *, json_object *, GInputStream *, GError *);
Http1 *http1_send(SoupMessage *, GBytes *, GCancellable *, const char *context, Http1Ready, void *);
guint64 http1_received(Http1 *);
// The body's bytes without the chunk framing.
guint64 http1_payload(Http1 *);
gboolean http1_queued(Http1 *);
void http1_free(Http1 *, gboolean complete);
