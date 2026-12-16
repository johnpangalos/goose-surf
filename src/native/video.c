/* One Annex B access unit at a time. The page's media clock and MP4 sample
   tables live in the prelude. Decoders are created only after confinement.
   Never hand a decoder pointer or a borrowed output plane to the page. */
#include <stdint.h>
#include <stddef.h>
#include <wels/codec_api.h>

typedef struct { uint8_t *data; int64_t len; } Bytes;
typedef struct { ISVCDecoder *decoder; int64_t id, used; } Slot;
static Slot slots[4];
static int64_t generation;

static void discard(Slot *s) {
    if (s->decoder) {
        (*s->decoder)->Uninitialize(s->decoder);
        WelsDestroyDecoder(s->decoder);
    }
    *s = (Slot){0};
}

static uint8_t clip(int value) {
    return value < 0 ? 0 : value > 255 ? 255 : (uint8_t)value;
}

void video_rgba420(Bytes output, int width, int height, uint8_t **plane, int *stride) {
    /* Limited-range BT.601 for the baseline SD streams supported here. */
    uint8_t *p = output.data;
    for (int64_t y = 0; y < height; ++y) {
        const uint8_t *luma = plane[0] + y * stride[0];
        const uint8_t *u = plane[1] + y / 2 * stride[1];
        const uint8_t *v = plane[2] + y / 2 * stride[2];
        for (int x = 0; x < width; ++x) {
            int c = 298 * (luma[x] - 16) + 128;
            int d = u[x/2] - 128, e = v[x/2] - 128;
            *p++ = clip((c + 409*e) >> 8);
            *p++ = clip((c - 100*d - 208*e) >> 8);
            *p++ = clip((c + 516*d) >> 8);
            *p++ = 255;
        }
    }
}

int64_t ks_decode_avc(int64_t id, Bytes input, Bytes output, int64_t width, int64_t height) {
    Slot *s = slots;
    for (size_t i = 0; i < sizeof slots / sizeof *slots; ++i) {
        if (id && slots[i].id == id) { s = slots + i; break; }
        if (slots[i].used < s->used) s = slots + i;
    }
    if (id && s->id != id) return -1; /* evicted, restart from a sync sample */
    if (!input.len) {
        if (id) discard(s);
        return 0;
    }
    if (width <= 0 || height <= 0 || width > 2048 || height > 2048 ||
        input.len < 0 || input.len > 4194304 ||
        (output.len && output.len != width * height * 4)) return 0;
    if (!id) {
        discard(s);
        ISVCDecoder *decoder = NULL;
        if (WelsCreateDecoder(&decoder) || !decoder) return 0;
        SDecodingParam settings = {0};
        settings.sVideoProperty.eVideoBsType = VIDEO_BITSTREAM_AVC;
        settings.eEcActiveIdc = ERROR_CON_DISABLE;
        if ((*decoder)->Initialize(decoder, &settings)) {
            WelsDestroyDecoder(decoder);
            return 0;
        }
        s->decoder = decoder;
        s->id = ++generation;
    }
    s->used = ++generation;
    unsigned char *plane[3] = {0};
    SBufferInfo info = {0};
    DECODING_STATE status = (*s->decoder)->DecodeFrameNoDelay(
        s->decoder, input.data, (int)input.len, plane, &info);
    // A Main or High profile stream can make the decoder hold the
    // picture for reordering. The MP4 reader rejects composition offsets,
    // so the current picture can be presented in decode order.
    if (status == dsErrorFree && !info.iBufferStatus)
        status = (*s->decoder)->FlushFrame(s->decoder,plane,&info);
    SSysMEMBuffer *pic = &info.UsrData.sSystemBuffer;
    if (status != dsErrorFree || info.iBufferStatus != 1 ||
        pic->iWidth != width || pic->iHeight != height || pic->iFormat != videoFormatI420 ||
        !plane[0] || !plane[1] || !plane[2] ||
        pic->iStride[0] < width || pic->iStride[1] < (width + 1) / 2) {
        discard(s);
        return 0;
    }
    if (!output.len) return s->id;
    int stride[] = {pic->iStride[0],pic->iStride[1],pic->iStride[1]};
    video_rgba420(output,width,height,plane,stride);
    return s->id;
}
