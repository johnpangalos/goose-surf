/* Pull-based HTTP content decoding. Each filter consumes just enough input
   to satisfy the next GInputStream read, including for stacked encodings. */
#include <gio/gio.h>
#include <brotli/decode.h>
#include <zlib.h>
#include <zstd.h>
#include <zstd_errors.h>

typedef enum { GZIP, DEFLATE, BROTLI, ZSTD } Coding;
typedef struct {
    GObject parent;
    Coding coding;
    ZSTD_DStream *zstd;
    BrotliDecoderState *br;
    z_stream z;
    gboolean finished;
} HttpDecoder;
typedef GObjectClass HttpDecoderClass;
static void converter_init(GConverterIface *iface);
G_DEFINE_TYPE_WITH_CODE(HttpDecoder, http_decoder, G_TYPE_OBJECT,
                        G_IMPLEMENT_INTERFACE(G_TYPE_CONVERTER, converter_init))

static void clear_decoder(HttpDecoder *d) {
    ZSTD_freeDStream(d->zstd);
    d->zstd = NULL;
    BrotliDecoderDestroyInstance(d->br);
    d->br = NULL;
    if (d->z.state) inflateEnd(&d->z);
    d->z = (z_stream){0};
    d->finished = FALSE;
}
static void finalize(GObject *obj) {
    clear_decoder((HttpDecoder *)obj);
    G_OBJECT_CLASS(http_decoder_parent_class)->finalize(obj);
}
static void http_decoder_class_init(HttpDecoderClass *cls) { cls->finalize = finalize; }
static void http_decoder_init(HttpDecoder *d) {}
static void reset(GConverter *conv) { clear_decoder((HttpDecoder *)conv); }

static GConverterResult convert(GConverter *conv, const void *input, gsize len,
                                void *out, gsize size, GConverterFlags flags,
                                gsize *read, gsize *written, GError **error) {
    HttpDecoder *d = (HttpDecoder *)conv;
    *read = *written = 0;
    if (d->finished) {
        /* Drain the HTTP message even if this coding ignores trailing bytes. */
        *read = len;
    } else if (d->coding == ZSTD) {
        if (!d->zstd) {
            d->zstd = ZSTD_createDStream();
            /* Bound each frame's history to 8 MiB, independently of the
               decoded response limit. The setting persists across frames. */
            if (!d->zstd || ZSTD_isError(ZSTD_DCtx_setParameter(d->zstd, ZSTD_d_windowLogMax, 23)))
                goto invalid;
        }
        ZSTD_inBuffer src = {input, len, 0};
        ZSTD_outBuffer dst = {out, size, 0};
        size_t rc = ZSTD_decompressStream(d->zstd, &dst, &src);
        if (ZSTD_getErrorCode(rc) == ZSTD_error_frameParameter_windowTooLarge) {
            g_set_error_literal(error, G_IO_ERROR, G_IO_ERROR_MESSAGE_TOO_LARGE, "Zstandard window too large");
            return G_CONVERTER_ERROR;
        }
        if (ZSTD_isError(rc)) goto invalid;
        *read = src.pos;
        *written = dst.pos;
    } else if (d->coding == BROTLI) {
        if (!d->br) d->br = BrotliDecoderCreateInstance(NULL, NULL, NULL);
        if (!d->br) goto invalid;
        const guint8 *src = input;
        guint8 *dst = out;
        size_t in_left = len, out_left = size;
        BrotliDecoderResult rc = BrotliDecoderDecompressStream(d->br, &in_left, &src, &out_left, &dst, NULL);
        if (rc == BROTLI_DECODER_RESULT_ERROR) goto invalid;
        *read = len - in_left;
        *written = size - out_left;
        d->finished = rc == BROTLI_DECODER_RESULT_SUCCESS;
    } else if (len || d->z.state) {
        z_stream *z = &d->z;
        if (!z->state) {
            if (d->coding == GZIP && *(const guint8 *)input != 0x1f) goto invalid;
            /* Some servers send raw DEFLATE without a zlib wrapper. */
            int bits = d->coding == GZIP ? 16 + MAX_WBITS :
                ((*(const guint8 *)input & 15) == Z_DEFLATED ? MAX_WBITS : -MAX_WBITS);
            if (inflateInit2(z, bits) != Z_OK) goto invalid;
        }
        z->next_in = (Bytef *)input;
        z->avail_in = len;
        z->next_out = out;
        z->avail_out = size;
        /* Chromium ends gzip at the last DEFLATE block, before the
           gzip trailer or a second member. */
        int rc = inflate(z, d->coding == GZIP ? Z_BLOCK : Z_NO_FLUSH);
        if (rc != Z_OK && rc != Z_STREAM_END && rc != Z_BUF_ERROR) goto invalid;
        *read = len - z->avail_in;
        *written = size - z->avail_out;
        d->finished = rc == Z_STREAM_END || (d->coding == GZIP && (z->data_type & 192) == 192);
    }
    if (*read || *written) return G_CONVERTER_CONVERTED;
    if (flags & G_CONVERTER_INPUT_AT_END) return G_CONVERTER_FINISHED;
    g_set_error_literal(error, G_IO_ERROR, G_IO_ERROR_PARTIAL_INPUT, "Need more compressed data");
    return G_CONVERTER_ERROR;
invalid:
    g_set_error_literal(error, G_IO_ERROR, G_IO_ERROR_INVALID_DATA, "Invalid HTTP content encoding");
    return G_CONVERTER_ERROR;
}
static void converter_init(GConverterIface *iface) {
    iface->convert = convert;
    iface->reset = reset;
}

/* Takes ownership of stream. Unknown coding chains pass through intact. */
GInputStream *http_decode(GInputStream *stream, const char *encoding) {
    if (!encoding) return stream;
    Coding coding[10];
    g_auto(GStrv) names = g_strsplit(encoding, ",", G_N_ELEMENTS(coding) + 1);
    guint n = 0;
    for (; names[n]; n++) {
        if (n == G_N_ELEMENTS(coding)) return stream;
        const char *s = g_strstrip(names[n]);
        if (!g_ascii_strcasecmp(s, "gzip") || !g_ascii_strcasecmp(s, "x-gzip")) coding[n] = GZIP;
        else if (!g_ascii_strcasecmp(s, "deflate")) coding[n] = DEFLATE;
        else if (!g_ascii_strcasecmp(s, "br")) coding[n] = BROTLI;
        else if (!g_ascii_strcasecmp(s, "zstd")) coding[n] = ZSTD;
        else return stream;
    }
    while (n) {
        HttpDecoder *d = g_object_new(http_decoder_get_type(), NULL);
        d->coding = coding[--n];
        GInputStream *decoded = g_converter_input_stream_new(stream, G_CONVERTER(d));
        g_object_unref(d);
        g_object_unref(stream);
        stream = decoded;
    }
    return stream;
}
