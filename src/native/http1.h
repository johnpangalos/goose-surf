#pragma once
#include <libsoup/soup.h>
#include <json-c/json.h>

char *latin1_to_utf8(const char *);

// One plain HTTP exchange on an already approved loopback URI. The callback
// takes ownership of the body stream. Headers and error are borrowed.
typedef struct Http1 Http1;
typedef void (*Http1Ready)(void *, json_object *, GInputStream *, GError *);
Http1 *http1_send(SoupMessage *, GBytes *, GCancellable *, const char *context, Http1Ready, void *);
guint64 http1_received(Http1 *);
gboolean http1_queued(Http1 *);
void http1_free(Http1 *, gboolean complete);
