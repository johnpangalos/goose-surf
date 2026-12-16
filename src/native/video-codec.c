/* Single-threaded WebCodecs sessions. All encoded packets and raw planes
   are copied before returning. libvpx never borrows a script's frame. */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <wels/codec_api.h>
#ifdef KS_AOM
#include <aom/aom_decoder.h>
#include <aom/aomcx.h>
#include <aom/aomdx.h>
#endif
#ifdef KS_VPX
#include <vpx/vpx_decoder.h>
#include <vpx/vp8cx.h>
#include <vpx/vp8dx.h>
#endif

typedef struct { uint8_t *data; int64_t len; } Bytes;
typedef struct { int64_t *data; int64_t len; } CodecArgs;
enum { OP, ID, WIDTH, HEIGHT, FORMAT, BITRATE, FPS, KEY, SRC_W, SRC_H, PROFILE, MODE };
enum { VP8 = 1, VP9, AVC, AV1 };
enum { I420 = 1, NV12, RGBA, BGRA };
typedef struct {
    int64_t id, used, frame;
    int op, w, h;
    ISVCEncoder *encoder;
    ISVCDecoder *decoder;
#ifdef KS_AOM
    aom_codec_ctx_t av1;
#endif
#ifdef KS_VPX
    vpx_codec_ctx_t ctx;
#endif
} Session;
static Session sessions[8];
static int64_t serial;

static void release(Session *s) {
#ifdef KS_AOM
    if (s->av1.iface) aom_codec_destroy(&s->av1);
#endif
#ifdef KS_VPX
    if (s->ctx.iface) vpx_codec_destroy(&s->ctx);
#endif
    if (s->encoder) {
        (*s->encoder)->Uninitialize(s->encoder);
        WelsDestroySVCEncoder(s->encoder);
    }
    if (s->decoder) {
        (*s->decoder)->Uninitialize(s->decoder);
        WelsDestroyDecoder(s->decoder);
    }
    *s = (Session){0};
}

static int valid(int64_t w, int64_t h) {
    return w > 0 && h > 0 && w <= 2048 && h <= 2048;
}

static int frame_size(int w, int h) {
    return w*h + 2*((w+1)/2)*((h+1)/2);
}

void video_rgba420(Bytes output, int width, int height, uint8_t **plane, int *stride);

static int pack(Bytes out, int64_t *args, int w, int h, uint8_t **planes, int *stride) {
    if (args[MODE]) {
        if (!valid(w,h) || w != args[WIDTH] || h != args[HEIGHT]) return 0;
        if (args[MODE] == 2) return 1; // Decode-only sample during a seek.
        if (out.len != 4*w*h) return 0;
        for (int i = 0; i < 3; i++)
            if (!planes[i] || stride[i] < (i ? (w+1)/2 : w)) return 0;
        video_rgba420(out,w,h,planes,stride);
        return out.len;
    }
    if (!valid(w,h) || out.len < frame_size(w,h)) return 0;
    uint8_t *dst = out.data;
    for (int i = 0; i < 3; i++) {
        int cols = i ? (w+1)/2 : w, rows = i ? (h+1)/2 : h;
        if (!planes[i] || stride[i] < cols) return 0;
        for (int j = 0; j < rows; j++, dst += cols)
            memcpy(dst, planes[i] + j*stride[i], cols);
    }
    args[WIDTH] = w;
    args[HEIGHT] = h;
    return frame_size(w,h);
}

// Packed RGBA/BGRA to limited-range BT.601. Average each chroma cell,
// including the smaller cells along the edge of odd-sized frames.
static int planar(Bytes in, int fmt, int w, int h, uint8_t *dst) {
    int size = frame_size(w,h);
    uint8_t *u = dst+w*h, *v = u+(size-w*h)/2;
    if (fmt == I420 || fmt == NV12) {
        if (in.len != size) return 0;
        memcpy(dst, in.data, fmt == I420 ? size : w*h);
        if (fmt == NV12) for (int i = w*h; i < size; i += 2) {
            *u++ = in.data[i];
            *v++ = in.data[i+1];
        }
        return 1;
    }
    if ((fmt != RGBA && fmt != BGRA) || in.len != 4*w*h) return 0;
    for (int y = 0; y < h; y += 2) for (int x = 0; x < w; x += 2) {
        int su = 0, sv = 0, count = 0;
        for (int j = y; j < y+2 && j < h; j++) for (int i = x; i < x+2 && i < w; i++) {
            const uint8_t *p = in.data + (j*w+i)*4;
            int r = p[fmt == BGRA ? 2 : 0], g = p[1], b = p[fmt == BGRA ? 0 : 2];
            dst[j*w+i] = 16 + ((66*r + 129*g + 25*b + 128) >> 8);
            su += -38*r - 74*g + 112*b;
            sv += 112*r - 94*g - 18*b;
            count++;
        }
        *u++ = 128 + ((su/count+128) >> 8);
        *v++ = 128 + ((sv/count+128) >> 8);
    }
    return 1;
}

// Scale each 4:2:0 plane at its own resolution. Sample at pixel centres.
static void resize_frame(uint8_t *dst, int w, int h, const uint8_t *src, int sw, int sh) {
    for (int plane = 0; plane < 3; plane++) {
        for (int y = 0; y < h; y++) {
            const uint8_t *row = src + (2*y+1)*sh/(2*h)*sw;
            for (int x = 0; x < w; x++) *dst++ = row[(2*x+1)*sw/(2*w)];
        }
        src += sw*sh;
        if (!plane) {
            w = (w+1)/2; h = (h+1)/2;
            sw = (sw+1)/2; sh = (sh+1)/2;
        }
    }
}

static int avc_encode(Session *s, int64_t *a, uint8_t *data, Bytes out) {
    int w = s->w, h = s->h;
    if ((w|h)&1 || w < 16 || h < 16) return 0;
    if (!s->encoder) {
        if (WelsCreateSVCEncoder(&s->encoder) || !s->encoder) return 0;
        int quiet = WELS_LOG_QUIET;
        (*s->encoder)->SetOption(s->encoder, ENCODER_OPTION_TRACE_LEVEL, &quiet);
        SEncParamExt cfg;
        if ((*s->encoder)->GetDefaultParams(s->encoder, &cfg)) return 0;
        cfg.iPicWidth = cfg.sSpatialLayers[0].iVideoWidth = w;
        cfg.iPicHeight = cfg.sSpatialLayers[0].iVideoHeight = h;
        cfg.iTargetBitrate = cfg.sSpatialLayers[0].iSpatialBitrate = a[BITRATE];
        cfg.fMaxFrameRate = cfg.sSpatialLayers[0].fFrameRate = a[FPS];
        cfg.iMultipleThreadIdc = 1;
        cfg.bEnableFrameSkip = 0;
        cfg.iRCMode = RC_OFF_MODE;
        cfg.iEntropyCodingModeFlag = a[PROFILE] != PRO_BASELINE;
        cfg.sSpatialLayers[0].uiProfileIdc = a[PROFILE];
        if ((*s->encoder)->InitializeExt(s->encoder, &cfg)) return 0;
    }
    SSourcePicture pic = {.iColorFormat = videoFormatI420, .iPicWidth = w, .iPicHeight = h,
        .iStride = {w,w/2,w/2}, .pData = {data,data+w*h,data+w*h+w*h/4},
        .uiTimeStamp = s->frame++ * 1000 / a[FPS]};
    SFrameBSInfo bs = {0};
    if ((*s->encoder)->EncodeFrame(s->encoder, &pic, &bs)) return 0;
    int total = 0;
    for (int i = 0; i < bs.iLayerNum; i++) {
        SLayerBSInfo *layer = &bs.sLayerInfo[i];
        int n = 0;
        for (int j = 0; j < layer->iNalCount; j++) {
            int amount = layer->pNalLengthInByte[j];
            if (amount < 0 || amount > out.len-total-n) return 0;
            n += amount;
        }
        if (n) memcpy(out.data+total, layer->pBsBuf, n);
        total += n;
    }
    a[KEY] = bs.eFrameType == videoFrameTypeIDR;
    return total;
}

static int avc_decode(Session *s, int64_t *a, Bytes in, Bytes out) {
    if (!s->decoder) {
        if (WelsCreateDecoder(&s->decoder) || !s->decoder) return 0;
        SDecodingParam cfg = {0};
        cfg.sVideoProperty.eVideoBsType = VIDEO_BITSTREAM_AVC;
        cfg.eEcActiveIdc = ERROR_CON_DISABLE;
        if ((*s->decoder)->Initialize(s->decoder, &cfg)) return 0;
    }
    uint8_t *planes[3] = {0};
    SBufferInfo info = {0};
    if ((*s->decoder)->DecodeFrameNoDelay(s->decoder, in.data, in.len, planes, &info)) return 0;
    // This low-latency path accepts one decode-order picture per packet.
    if (!info.iBufferStatus && (*s->decoder)->FlushFrame(s->decoder,planes,&info)) return 0;
    SSysMEMBuffer *pic = &info.UsrData.sSystemBuffer;
    if (info.iBufferStatus != 1 || pic->iFormat != videoFormatI420) return 0;
    int stride[] = {pic->iStride[0],pic->iStride[1],pic->iStride[1]};
    return pack(out, a, pic->iWidth, pic->iHeight, planes, stride);
}

#ifdef KS_VPX
static int vp_encode(Session *s, int64_t *a, uint8_t *data, Bytes out) {
    int w = s->w, h = s->h;
    if (!s->ctx.iface) {
        vpx_codec_iface_t *iface = s->op == VP8 ? vpx_codec_vp8_cx() : vpx_codec_vp9_cx();
        vpx_codec_enc_cfg_t cfg;
        if (vpx_codec_enc_config_default(iface, &cfg, 0)) return 0;
        cfg.g_threads = 1;
        cfg.g_w = w;
        cfg.g_h = h;
        cfg.g_timebase = (vpx_rational_t){1,a[FPS]};
        cfg.g_lag_in_frames = 0;
        cfg.rc_target_bitrate = (a[BITRATE]+999)/1000;
        if (a[MODE] & 1) cfg.rc_end_usage = VPX_CBR;
        if (a[MODE] & 2) {
            cfg.ts_number_layers = cfg.ts_periodicity = 2;
            cfg.ts_layer_id[1] = 1;
            cfg.ts_rate_decimator[0] = 2;
            cfg.ts_rate_decimator[1] = 1;
            cfg.ts_target_bitrate[0] = (cfg.rc_target_bitrate*2+2)/3;
            cfg.ts_target_bitrate[1] = cfg.rc_target_bitrate;
        }
        if (vpx_codec_enc_init(&s->ctx, iface, &cfg, 0)) return 0;
        if (vpx_codec_control(&s->ctx, VP8E_SET_CPUUSED, 6)) return 0;
    }
    vpx_image_t img;
    if (!vpx_img_wrap(&img, VPX_IMG_FMT_I420, w,h,1,data)) return 0;
    // vpx_img_wrap rounds the storage dimensions for odd frame sizes.
    img.planes[1] = data+w*h;
    img.planes[2] = data+w*h+((w+1)/2)*((h+1)/2);
    img.stride[0] = w;
    img.stride[1] = img.stride[2] = (w+1)/2;
    int flags = a[KEY] ? VPX_EFLAG_FORCE_KF : 0;
    if (a[MODE] & 2) {
        int layer = a[KEY] ? 0 : (s->frame & 1);
        if (vpx_codec_control(&s->ctx, VP8E_SET_TEMPORAL_LAYER_ID, layer)) return 0;
        // The base layer depends on LAST alone. Enhancement frames
        // cannot update reference frames or entropy used by the base.
        flags |= VP8_EFLAG_NO_REF_GF | VP8_EFLAG_NO_REF_ARF;
        if (layer) flags |= VP8_EFLAG_NO_UPD_LAST | VP8_EFLAG_NO_UPD_GF |
                            VP8_EFLAG_NO_UPD_ARF | VP8_EFLAG_NO_UPD_ENTROPY;
    }
    if (vpx_codec_encode(&s->ctx, &img, s->frame++, 1, flags, VPX_DL_REALTIME)) return 0;
    vpx_codec_iter_t iter = NULL;
    const vpx_codec_cx_pkt_t *pkt;
    while ((pkt = vpx_codec_get_cx_data(&s->ctx, &iter))) {
        if (pkt->kind != VPX_CODEC_CX_FRAME_PKT) continue;
        if (pkt->data.frame.sz > (size_t)out.len) return 0;
        a[KEY] = !!(pkt->data.frame.flags & VPX_FRAME_IS_KEY);
        memcpy(out.data, pkt->data.frame.buf, pkt->data.frame.sz);
        return pkt->data.frame.sz;
    }
    return 0;
}

static int vp_decode(Session *s, int64_t *a, Bytes in, Bytes out) {
    if (!s->ctx.iface) {
        vpx_codec_iface_t *iface = s->op == -VP8 ? vpx_codec_vp8_dx() : vpx_codec_vp9_dx();
        vpx_codec_stream_info_t info = {.sz=sizeof info};
        if (vpx_codec_peek_stream_info(iface,in.data,in.len,&info) || !valid(info.w,info.h)) return 0;
        vpx_codec_dec_cfg_t cfg = {.threads=1};
        if (vpx_codec_dec_init(&s->ctx,iface,&cfg,0)) return 0;
    }
    if (vpx_codec_decode(&s->ctx,in.data,in.len,NULL,0)) return 0;
    vpx_codec_iter_t iter = NULL;
    vpx_image_t *img = vpx_codec_get_frame(&s->ctx,&iter);
    if (!img || img->fmt != VPX_IMG_FMT_I420 || vpx_codec_get_frame(&s->ctx,&iter)) return 0;
    return pack(out,a,img->d_w,img->d_h,img->planes,img->stride);
}
#endif

#ifdef KS_AOM
static int av1_encode(Session *s, int64_t *a, uint8_t *data, Bytes out) {
    int w = s->w, h = s->h;
    if (!s->av1.iface) {
        aom_codec_iface_t *iface = aom_codec_av1_cx();
        aom_codec_enc_cfg_t cfg;
        if (aom_codec_enc_config_default(iface, &cfg, AOM_USAGE_REALTIME)) return 0;
        cfg.g_threads = 1;
        cfg.g_w = w;
        cfg.g_h = h;
        cfg.g_timebase = (aom_rational_t){1,a[FPS]};
        cfg.g_lag_in_frames = 0;
        cfg.rc_target_bitrate = (a[BITRATE]+999)/1000;
        cfg.rc_end_usage = (a[MODE] & 1) ? AOM_CBR : AOM_VBR;
        if (aom_codec_enc_init(&s->av1,iface,&cfg,0)) return 0;
        if (aom_codec_control(&s->av1,AOME_SET_CPUUSED,8)) return 0;
    }
    aom_image_t img;
    if (!aom_img_wrap(&img,AOM_IMG_FMT_I420,w,h,1,data)) return 0;
    img.planes[1] = data+w*h;
    img.planes[2] = data+w*h+((w+1)/2)*((h+1)/2);
    img.stride[0] = w;
    img.stride[1] = img.stride[2] = (w+1)/2;
    if (aom_codec_encode(&s->av1,&img,s->frame++,1,a[KEY] ? AOM_EFLAG_FORCE_KF : 0)) return 0;
    aom_codec_iter_t iter = NULL;
    const aom_codec_cx_pkt_t *pkt;
    while ((pkt = aom_codec_get_cx_data(&s->av1,&iter))) {
        if (pkt->kind != AOM_CODEC_CX_FRAME_PKT) continue;
        if (pkt->data.frame.sz > (size_t)out.len) return 0;
        a[KEY] = !!(pkt->data.frame.flags & AOM_FRAME_IS_KEY);
        memcpy(out.data,pkt->data.frame.buf,pkt->data.frame.sz);
        return pkt->data.frame.sz;
    }
    return 0;
}

static int av1_decode(Session *s, int64_t *a, Bytes in, Bytes out) {
    if (!s->av1.iface) {
        aom_codec_iface_t *iface = aom_codec_av1_dx();
        aom_codec_stream_info_t info = {0};
        if (aom_codec_peek_stream_info(iface,in.data,in.len,&info) || !valid(info.w,info.h)) return 0;
        aom_codec_dec_cfg_t cfg = {.threads=1,.allow_lowbitdepth=1};
        if (aom_codec_dec_init(&s->av1,iface,&cfg,0)) return 0;
    }
    if (aom_codec_decode(&s->av1,in.data,in.len,NULL)) return 0;
    aom_codec_iter_t iter = NULL;
    aom_image_t *img = aom_codec_get_frame(&s->av1,&iter);
    if (!img || aom_codec_get_frame(&s->av1,&iter)) return 0;
    // ImageDecoder needs the original AV1 planes, including 10/12-bit
    // samples and 4:2:2 or 4:4:4 chroma. Keep video output unchanged.
    if (a[MODE] == 3 && (!a[PROFILE] || img->mc != AOM_CICP_MC_IDENTITY)) {
        int w = img->d_w, h = img->d_h, depth = img->bit_depth;
        int sx = img->x_chroma_shift, sy = img->y_chroma_shift;
        if (!valid(w,h) || w != a[WIDTH] || h != a[HEIGHT] || img->monochrome ||
            (depth != 8 && depth != 10 && depth != 12) || sx > 1 || sy > sx) return 0;
        int unit = depth > 8 ? 2 : 1, total = 0;
        if ((img->fmt & AOM_IMG_FMT_HIGHBITDEPTH) != (unit == 2 ? AOM_IMG_FMT_HIGHBITDEPTH : 0)) return 0;
        for (int i=0; i<3; i++) {
            int row = unit * (i && sx ? (w+1)/2 : w);
            int rows = i && sy ? (h+1)/2 : h;
            if (!img->planes[i] || img->stride[i] < row || total + rows*row > out.len) return 0;
            for (int y=0; y<rows; y++,total+=row)
                memcpy(out.data+total,img->planes[i]+y*img->stride[i],row);
        }
        // Low byte describes the storage, high bytes carry CICP codes.
        a[KEY] = depth | (sx << 4) | (sy << 5) | (img->range << 6) |
                 ((int64_t)img->cp << 8) | ((int64_t)img->tc << 16) | ((int64_t)img->mc << 24);
        return total;
    }
    if (a[MODE] && img->fmt == AOM_IMG_FMT_I444 && img->mc == AOM_CICP_MC_IDENTITY) {
        // AV1 identity matrix pictures store the original G, B and R planes.
        int w = img->d_w, h = img->d_h;
        if (!valid(w,h) || w != a[WIDTH] || h != a[HEIGHT]) return 0;
        if (a[MODE] == 2) return 1;
        if (out.len < 4*w*h) return 0;
        if (a[MODE] == 3) a[KEY] = 0;
        for (int i=0; i<3; i++) if (!img->planes[i] || img->stride[i] < w) return 0;
        uint8_t *dst = out.data;
        for (int y=0; y<h; y++) for (int x=0; x<w; x++) {
            int r = a[MODE] == 3 ? 1 : 2, b = 3-r;
            *dst++ = img->planes[r][y*img->stride[r]+x];
            *dst++ = img->planes[0][y*img->stride[0]+x];
            *dst++ = img->planes[b][y*img->stride[b]+x];
            *dst++ = 255;
        }
        return 4*w*h;
    }
    if (img->fmt != AOM_IMG_FMT_I420) return 0;
    return pack(out,a,img->d_w,img->d_h,img->planes,img->stride);
}
#endif

int64_t ks_video_codec(CodecArgs args, Bytes in, Bytes out) {
    int mask = 1 << AVC;
#ifdef KS_AOM
    mask |= 1 << AV1;
#endif
#ifdef KS_VPX
    mask |= (1 << VP8) | (1 << VP9);
#endif
    if (!args.len) return mask;
    if (args.len != 12) return 0;
    int64_t *a = args.data, op = a[OP];
    if (!op || op < -AV1 || op > AV1 || !(mask & (1 << abs((int)op)))) return 0;
    Session *s = sessions;
    for (size_t i = 0; i < sizeof sessions/sizeof *sessions; i++) {
        if (a[ID] && sessions[i].id == a[ID]) { s = sessions+i; break; }
        if (sessions[i].used < s->used) s = sessions+i;
    }
    if (a[ID] && (a[ID] != s->id || op != s->op)) return -1;
    if (!in.len) {
        if (a[ID]) release(s);
        return 0;
    }
    if (!a[ID] || (op == AVC && a[KEY])) {
        release(s);
        s->op = op;
        s->id = ++serial;
        a[ID] = s->id;
    }
    s->used = ++serial;
    int n = 0;
    if (op > 0 && valid(a[WIDTH],a[HEIGHT]) && valid(a[SRC_W],a[SRC_H]) && a[FPS] > 0 && a[FPS] <= 240 &&
        a[BITRATE] > 0 && a[BITRATE] <= 1000000000 &&
        (!s->w || (s->w == a[WIDTH] && s->h == a[HEIGHT]))) {
        int w = s->w = a[WIDTH], h = s->h = a[HEIGHT];
        int sw = a[SRC_W], sh = a[SRC_H];
        int scale = sw != w || sh != h;
        uint8_t *data = malloc(frame_size(w,h) + (scale ? frame_size(sw,sh) : 0));
        if (!data) { release(s); return 0; }
        uint8_t *source = scale ? data + frame_size(w,h) : data;
        if (planar(in,a[FORMAT],sw,sh,source)) {
            if (scale) resize_frame(data,w,h,source,sw,sh);
            if (op == AVC) n = avc_encode(s,a,data,out);
#ifdef KS_AOM
            else if (op == AV1) n = av1_encode(s,a,data,out);
#endif
#ifdef KS_VPX
            else n = vp_encode(s,a,data,out);
#endif
        }
        free(data);
    } else if (op < 0 && in.len > 0 && in.len <= 4194304) {
        if (op == -AVC) n = avc_decode(s,a,in,out);
#ifdef KS_AOM
        else if (op == -AV1) n = av1_decode(s,a,in,out);
#endif
#ifdef KS_VPX
        else n = vp_decode(s,a,in,out);
#endif
    }
    if (!n) release(s);
    return n;
}
