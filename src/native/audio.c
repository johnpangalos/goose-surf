/* One synchronous packet per call. Native codecs own their history, never
   retain JS storage, and receive aligned copies of the PCM samples. */
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <opus/opus_multistream.h>
#ifdef KS_AAC
#include <fdk-aac/aacdecoder_lib.h>
#include <fdk-aac/aacenc_lib.h>
#endif
#ifdef KS_MP3
#include <mpg123.h>
#endif
#ifdef KS_FLAC
#include <FLAC/stream_decoder.h>
#endif
#ifdef KS_VORBIS
#include <vorbis/codec.h>
#endif

typedef struct { uint8_t *data; int64_t len; } Bytes;
typedef struct { int64_t *data; int64_t len; } CodecArgs;
enum { OP, ID, RATE, CHANNELS, BITRATE, COMPLEXITY, LOSS, FLAGS, SIGNAL, APPLICATION };
enum { OPUS = 1, AAC, MP3, FLAC, VORBIS };
typedef struct {
    int64_t id, used;
    int op, rate, channels;
    OpusEncoder *enc;
    OpusMSDecoder *dec;
#ifdef KS_AAC
    HANDLE_AACDECODER aac_dec;
    HANDLE_AACENCODER aac_enc;
    int aac_delay;
#endif
#ifdef KS_MP3
    mpg123_handle *mp3;
#endif
#ifdef KS_FLAC
    uint8_t flac[42];
#endif
#ifdef KS_VORBIS
    vorbis_info info;
    vorbis_comment comment;
    vorbis_dsp_state dsp;
    vorbis_block block;
    int headers, ready;
    int64_t packet;
#endif
} Session;

static void clear(Session *s) {
    if (s->enc) opus_encoder_destroy(s->enc);
    if (s->dec) opus_multistream_decoder_destroy(s->dec);
#ifdef KS_AAC
    if (s->aac_dec) aacDecoder_Close(s->aac_dec);
    if (s->aac_enc) aacEncClose(&s->aac_enc);
#endif
#ifdef KS_MP3
    if (s->mp3) mpg123_delete(s->mp3);
#endif
#ifdef KS_VORBIS
    if (s->ready) { vorbis_block_clear(&s->block); vorbis_dsp_clear(&s->dsp); }
    if (s->headers) { vorbis_comment_clear(&s->comment); vorbis_info_clear(&s->info); }
#endif
    memset(s, 0, sizeof *s);
}

static int opus_encode_block(Session *s, int64_t *p, Bytes in, Bytes out) {
    const int ch = s->channels, flags = p[FLAGS];
    if (ch > 2 || in.len % (ch * 4) || in.len > 5760 * ch * 4) return -1;
    const int frames = in.len / (ch * 4);
    if (frames % 120) return -1;
    // Opus packets can contain several equal-sized frames. Keep the
    // individual packets alive until the repacketizer finishes reading.
    int unit = 120;
    for (int n = 960; n >= 120; n /= 2)
        if (frames % n == 0) { unit = n; break; }
    if (frames == 1920 || frames == 2880) unit = frames;
    if (!s->enc) {
        int error;
        int app = p[APPLICATION] == 1 ? OPUS_APPLICATION_VOIP :
                  p[APPLICATION] == 2 ? OPUS_APPLICATION_RESTRICTED_LOWDELAY : OPUS_APPLICATION_AUDIO;
        s->enc = opus_encoder_create(48000, ch, app, &error);
        if (!s->enc) return -1;
        if (opus_encoder_ctl(s->enc, OPUS_SET_BITRATE(p[BITRATE] ? (int)p[BITRATE] : OPUS_AUTO)) ||
            opus_encoder_ctl(s->enc, OPUS_SET_COMPLEXITY((int)p[COMPLEXITY])) ||
            opus_encoder_ctl(s->enc, OPUS_SET_VBR(!(flags & 1))) ||
            opus_encoder_ctl(s->enc, OPUS_SET_INBAND_FEC(!!(flags & 2))) ||
            opus_encoder_ctl(s->enc, OPUS_SET_DTX(!!(flags & 4))) ||
            opus_encoder_ctl(s->enc, OPUS_SET_PACKET_LOSS_PERC((int)p[LOSS])) ||
            opus_encoder_ctl(s->enc, OPUS_SET_SIGNAL(p[SIGNAL] == 1 ? OPUS_SIGNAL_VOICE :
                                                    p[SIGNAL] == 2 ? OPUS_SIGNAL_MUSIC : OPUS_AUTO))) return -1;
    }
    int delay;
    if (opus_encoder_ctl(s->enc, OPUS_GET_LOOKAHEAD(&delay))) return -1;
    p[FLAGS] = delay;
    float samples[5760*2];
    memcpy(samples, in.data, in.len);
    if (frames == unit) return opus_encode_float(s->enc, samples, frames, out.data, 8192);
    OpusRepacketizer *rp = opus_repacketizer_create();
    if (!rp) return -1;
    uint8_t packets[48*1500];
    int result = -1;
    for (int i = 0; i < frames / unit; i++) {
        uint8_t *part = packets + i*1500;
        int len = opus_encode_float(s->enc, samples+i*unit*ch, unit, part, 1500);
        if (len <= 0 || opus_repacketizer_cat(rp, part, len)) goto done;
    }
    result = opus_repacketizer_out(rp, out.data, out.len);
done:
    opus_repacketizer_destroy(rp);
    return result;
}

static int opus_decode_block(Session *s, int64_t *p, Bytes in, Bytes desc, Bytes out) {
    const int ch = s->channels;
    if (!s->dec) {
        int error, streams = 1, coupled = ch-1;
        uint8_t map[2] = {0,1}, *mapping = map;
        if (ch > 2) {
            if (desc.len < 21+ch || memcmp(desc.data,"OpusHead",8) || desc.data[9] != ch) return -1;
            streams = desc.data[19];
            coupled = desc.data[20];
            mapping = desc.data+21;
        }
        s->dec = opus_multistream_decoder_create(48000,ch,streams,coupled,mapping,&error);
        if (!s->dec) return -1;
    }
    float pcm[5760*8];
    int frames = opus_multistream_decode_float(s->dec,in.data,in.len,pcm,5760,0);
    if (frames <= 0 || frames*ch*4 > out.len) return -1;
    p[RATE] = 48000;
    memcpy(out.data,pcm,frames*ch*4);
    return frames*ch*4;
}

#ifdef KS_AAC
static int aac_encode_block(Session *s, int64_t *p, Bytes in, Bytes out) {
    const int ch = s->channels, flags = p[FLAGS];
    if (ch > 2 || in.len != 1024*ch*4) return -1;
    if (!s->aac_enc) {
        HANDLE_AACENCODER *a = &s->aac_enc;
        int bitrate = p[BITRATE] ? p[BITRATE] : 64000*ch;
        if (aacEncOpen(a,0,ch) ||
            aacEncoder_SetParam(*a,AACENC_AOT,AOT_AAC_LC) ||
            aacEncoder_SetParam(*a,AACENC_SAMPLERATE,s->rate) ||
            aacEncoder_SetParam(*a,AACENC_CHANNELMODE,ch == 1 ? MODE_1 : MODE_2) ||
            aacEncoder_SetParam(*a,AACENC_BITRATE,bitrate) ||
            aacEncoder_SetParam(*a,AACENC_TRANSMUX,flags & 8 ? TT_MP4_ADTS : TT_MP4_RAW)) return -1;
        if (!(flags & 1)) {
            int per = bitrate/ch;
            int mode = per < 32000 ? 1 : per < 48000 ? 2 : per < 64000 ? 3 : per < 96000 ? 4 : 5;
            if (aacEncoder_SetParam(*a,AACENC_BITRATEMODE,mode)) return -1;
        }
        AACENC_InfoStruct info;
        if (aacEncEncode(*a,NULL,NULL,NULL,NULL) || aacEncInfo(*a,&info) || info.frameLength != 1024)
            return -1;
        s->aac_delay = info.nDelay;
    }
    p[FLAGS] = s->aac_delay;
    INT_PCM pcm[2048];
    for (int i=0; i<1024*ch; ++i) {
        float v;
        memcpy(&v,in.data+4*i,4);
        pcm[i] = v >= 1 ? 32767 : v <= -1 ? -32768 : v == v ? (int)(v*32768) : 0;
    }
    void *src = pcm, *dst = out.data;
    int inp = IN_AUDIO_DATA, size = 1024*ch*sizeof(INT_PCM), step = sizeof(INT_PCM);
    int bitstream = OUT_BITSTREAM_DATA, cap = out.len, byte = 1;
    AACENC_BufDesc input = {1,&src,&inp,&size,&step};
    AACENC_BufDesc output = {1,&dst,&bitstream,&cap,&byte};
    AACENC_InArgs args = {.numInSamples=1024*ch};
    AACENC_OutArgs reply = {0};
    if (aacEncEncode(s->aac_enc,&input,&output,&args,&reply)) return -1;
    return reply.numOutBytes;
}

static int aac_decode_block(Session *s, int64_t *p, Bytes in, Bytes desc, Bytes out) {
    if (!s->aac_dec) {
        s->aac_dec = aacDecoder_Open(desc.len ? TT_MP4_RAW : TT_MP4_ADTS,1);
        if (!s->aac_dec) return -1;
        UINT len = desc.len;
        if (len && aacDecoder_ConfigRaw(s->aac_dec,&desc.data,&len)) return -1;
    }
    UINT len = in.len, valid = len;
    INT_PCM pcm[8*2048];
    if (aacDecoder_Fill(s->aac_dec,&in.data,&len,&valid) || valid ||
        aacDecoder_DecodeFrame(s->aac_dec,pcm,8*2048,0)) return -1;
    CStreamInfo *info = aacDecoder_GetStreamInfo(s->aac_dec);
    if (!info || info->numChannels < 1 || info->numChannels > 8 ||
        info->frameSize < 1 || info->frameSize > 2048) return -1;
    p[CHANNELS] = info->numChannels;
    p[RATE] = info->sampleRate;
    int n = info->frameSize*info->numChannels;
    for (int i=0; i<n; ++i) {
        float sample = pcm[i]/32768.f;
        memcpy(out.data+4*i,&sample,4);
    }
    return n*4;
}
#endif

#ifdef KS_MP3
static int mp3_decode_block(Session *s, int64_t *p, Bytes in, Bytes out) {
    if (!s->mp3) {
        s->mp3 = mpg123_new(NULL,NULL);
        if (!s->mp3 || mpg123_param(s->mp3,MPG123_ADD_FLAGS,
            MPG123_FORCE_FLOAT|MPG123_NO_READAHEAD|MPG123_QUIET,0) || mpg123_open_feed(s->mp3)) return -1;
    }
    if (mpg123_feed(s->mp3,in.data,in.len)) return -1;
    unsigned char *pcm;
    size_t size;
    int status = mpg123_decode_frame(s->mp3,NULL,&pcm,&size);
    if (status == MPG123_NEW_FORMAT) status = mpg123_decode_frame(s->mp3,NULL,&pcm,&size);
    long rate;
    int ch, encoding;
    if (status != MPG123_OK || size > (size_t)out.len ||
        mpg123_getformat(s->mp3,&rate,&ch,&encoding) || encoding != MPG123_ENC_FLOAT_32) return -1;
    p[RATE] = rate;
    p[CHANNELS] = ch;
    memcpy(out.data,pcm,size);
    return size;
}
#endif

#ifdef KS_FLAC
// FLAC frames are independently decodable with the STREAMINFO block.
// Omit unrelated tags and padding from the per-frame decoder input.
typedef struct {
    Bytes header, frame, output;
    int written, channels, rate;
    int error;
} FlacInput;

static FLAC__StreamDecoderReadStatus flac_read(const FLAC__StreamDecoder *d,
        FLAC__byte *dst, size_t *len, void *ctx) {
    (void)d;
    FlacInput *f = ctx;
    Bytes *b = f->header.len ? &f->header : &f->frame;
    if (*len > (size_t)b->len) *len = b->len;
    if (!*len) return FLAC__STREAM_DECODER_READ_STATUS_END_OF_STREAM;
    memcpy(dst,b->data,*len);
    b->data += *len;
    b->len -= *len;
    return FLAC__STREAM_DECODER_READ_STATUS_CONTINUE;
}
static FLAC__StreamDecoderWriteStatus flac_write(const FLAC__StreamDecoder *d,
        const FLAC__Frame *frame, const FLAC__int32 *const planes[], void *ctx) {
    (void)d;
    FlacInput *f = ctx;
    int ch = frame->header.channels, n = frame->header.blocksize, bits = frame->header.bits_per_sample;
    if (ch < 1 || ch > 8 || bits < 1 || bits > 32 || n < 1 || n > f->output.len/(ch*4))
        return FLAC__STREAM_DECODER_WRITE_STATUS_ABORT;
    float scale = 1.f/(1u << (bits-1));
    float *pcm = malloc(n*ch*4);
    if (!pcm) return FLAC__STREAM_DECODER_WRITE_STATUS_ABORT;
    for (int i=0; i<n; ++i)
        for (int j=0; j<ch; ++j) pcm[i*ch+j] = planes[j][i]*scale;
    f->channels = ch;
    f->rate = frame->header.sample_rate;
    f->written = n*ch*4;
    memcpy(f->output.data,pcm,f->written);
    free(pcm);
    return FLAC__STREAM_DECODER_WRITE_STATUS_CONTINUE;
}
static void flac_error(const FLAC__StreamDecoder *d, FLAC__StreamDecoderErrorStatus status, void *ctx) {
    (void)d; (void)status;
    ((FlacInput *)ctx)->error = 1;
}
static int flac_decode_block(Session *s, int64_t *p, Bytes in, Bytes desc, Bytes out) {
    if (desc.len) {
        if (desc.len < 42 || memcmp(desc.data,"fLaC",4) || (desc.data[4] & 127) ||
            desc.data[5] || desc.data[6] || desc.data[7] != 34) return -1;
        memcpy(s->flac,desc.data,42);
        s->flac[4] = 128;
    }
    FlacInput f = {.header={s->flac,42},.frame=in,.output=out};
    FLAC__StreamDecoder *d = FLAC__stream_decoder_new();
    if (!d) return -1;
    int ok = FLAC__stream_decoder_init_stream(d,flac_read,NULL,NULL,NULL,NULL,flac_write,NULL,
                 flac_error,&f) == FLAC__STREAM_DECODER_INIT_STATUS_OK &&
             FLAC__stream_decoder_process_until_end_of_metadata(d) &&
             FLAC__stream_decoder_process_single(d);
    FLAC__stream_decoder_delete(d);
    if (!ok || f.error || !f.written) return -1;
    p[CHANNELS] = f.channels;
    p[RATE] = f.rate;
    return f.written;
}
#endif

#ifdef KS_VORBIS
static int vorbis_open(Session *s, Bytes desc) {
    if (desc.len < 3 || desc.data[0] != 2) return -1;
    // Xiph lacing stores lengths for the first two headers.
    int len[3] = {0}, pos = 1;
    for (int i=0; i<2; ++i) {
        int byte;
        do {
            if (pos >= desc.len) return -1;
            byte = desc.data[pos++];
            len[i] += byte;
        } while (byte == 255);
    }
    len[2] = desc.len-pos-len[0]-len[1];
    if (len[2] <= 0) return -1;
    vorbis_info_init(&s->info);
    vorbis_comment_init(&s->comment);
    s->headers = 1;
    for (int i=0; i<3; ++i) {
        ogg_packet packet = {.packet=desc.data+pos,.bytes=len[i],.b_o_s=!i,.packetno=i};
        if (vorbis_synthesis_headerin(&s->info,&s->comment,&packet)) return -1;
        pos += len[i];
    }
    if (s->info.channels != s->channels || vorbis_synthesis_init(&s->dsp,&s->info)) return -1;
    s->ready = 1;
    return vorbis_block_init(&s->dsp,&s->block);
}
static int vorbis_decode_block(Session *s, int64_t *p, Bytes in, Bytes desc, Bytes out) {
    if (!s->ready && vorbis_open(s,desc)) return -1;
    ogg_packet packet = {.packet=in.data,.bytes=in.len,.packetno=3+s->packet++,.granulepos=-1};
    if (vorbis_synthesis(&s->block,&packet) || vorbis_synthesis_blockin(&s->dsp,&s->block)) return -1;
    float **planes;
    int n = vorbis_synthesis_pcmout(&s->dsp,&planes), ch = s->info.channels;
    if (n <= 0) return n;
    if (n > out.len/(ch*4)) return -1;
    for (int i=0; i<n; ++i)
        for (int j=0; j<ch; ++j) memcpy(out.data+4*(i*ch+j),planes[j]+i,4);
    if (vorbis_synthesis_read(&s->dsp,n)) return -1;
    p[RATE] = s->info.rate;
    return n*ch*4;
}
#endif

// Use a bounded pool and never recycle a handle when reclaiming an idle slot.
int64_t ks_audio_codec(CodecArgs args, Bytes in, Bytes desc, Bytes out) {
    static Session pool[16];
    static int64_t clock;
    if (!args.len) {
        int caps = 1 << OPUS;
#ifdef KS_AAC
        caps |= 1 << AAC;
#endif
#ifdef KS_MP3
        caps |= 1 << MP3;
#endif
#ifdef KS_FLAC
        caps |= 1 << FLAC;
#endif
#ifdef KS_VORBIS
        caps |= 1 << VORBIS;
#endif
        return caps;
    }
    if (args.len < 10) return -1;
    int64_t *p = args.data;
    Session *s = pool;
    for (size_t i = 0; i < sizeof pool / sizeof *pool; ++i) {
        if (p[ID] && pool[i].id == p[ID]) { s = pool+i; break; }
        if (pool[i].used < s->used) s = pool+i;
    }
    if (p[ID] && (s->id != p[ID] || s->op != p[OP])) return -1;
    if (!in.len) { if (p[ID]) clear(s); return 0; }
    if (in.len > 16777216 || out.len < 262144 || p[CHANNELS] < 1 || p[CHANNELS] > 8 ||
        p[RATE] < 3000 || p[RATE] > 768000) return -1;
    if (!p[ID]) {
        clear(s);
        s->op = p[OP];
        s->channels = p[CHANNELS];
        s->rate = p[RATE];
        s->id = ++clock;
    }
    if (s->channels != p[CHANNELS] || s->rate != p[RATE]) return -1;
    s->used = ++clock;
    p[ID] = s->id;
    int n = -1;
    switch (s->op) {
#ifdef KS_AAC
    case AAC: n = aac_encode_block(s,p,in,out); break;
    case -AAC: n = aac_decode_block(s,p,in,desc,out); break;
#endif
#ifdef KS_MP3
    case -MP3: n = mp3_decode_block(s,p,in,out); break;
#endif
#ifdef KS_FLAC
    case -FLAC: n = flac_decode_block(s,p,in,desc,out); break;
#endif
#ifdef KS_VORBIS
    case -VORBIS: n = vorbis_decode_block(s,p,in,desc,out); break;
#endif
    case OPUS: n = opus_encode_block(s,p,in,out); break;
    case -OPUS: n = opus_decode_block(s,p,in,desc,out); break;
    }
    if (n < 0) clear(s);
    return n;
}
