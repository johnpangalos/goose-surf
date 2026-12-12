/* Symmetric Web Crypto operations for the native host. Only the host knows
 * the key bytes. The browser context owns the key handle and permissions. */
#include <glib.h>
#include <json-c/json.h>
#include <openssl/crypto.h>
#include <openssl/evp.h>
#include <openssl/hmac.h>
#include <openssl/kdf.h>
#include <openssl/rand.h>

static GBytes *binary_result(const unsigned char *data, gsize n) {
    g_autofree char *encoded = g_base64_encode(data, n);
    // A successful decryption may return zero bytes.
    return g_bytes_new_take(g_strconcat("+", encoded, NULL), strlen(encoded) + 1);
}

static guchar *decode(json_object *obj, const char *name, gsize *n) {
    const char *s = json_object_get_string(json_object_object_get(obj, name));
    return g_base64_decode(s ? s : "", n);
}

static GBytes *gcm(json_object *obj, int encrypt, const guchar *key, gsize k,
                   const guchar *data, gsize n) {
    const EVP_CIPHER *cipher = k == 16 ? EVP_aes_128_gcm() : k == 24 ? EVP_aes_192_gcm() :
                               k == 32 ? EVP_aes_256_gcm() : NULL;
    int tag = json_object_get_int(json_object_object_get(obj, "tag"));
    if (!cipher || !(tag == 4 || tag == 8 || (tag >= 12 && tag <= 16))) return NULL;
    if (!encrypt) {
        if (n < (gsize)tag) return NULL;
        n -= tag;
    }
    gsize ivn, aadn;
    g_autofree guchar *iv = decode(obj, "iv", &ivn);
    g_autofree guchar *aad = decode(obj, "aad", &aadn);
    if (!ivn || ivn > G_MAXINT || aadn > G_MAXINT || n > G_MAXINT - 32) return NULL;
    EVP_CIPHER_CTX *ctx = EVP_CIPHER_CTX_new();
    if (!ctx) return NULL;
    g_autofree guchar *buf = g_malloc(n + 32);
    GBytes *result = NULL;
    int count = 0, last = 0;
    if (!EVP_CipherInit_ex(ctx, cipher, NULL, NULL, NULL, encrypt) ||
        !EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_SET_IVLEN, (int)ivn, NULL) ||
        !EVP_CipherInit_ex(ctx, NULL, NULL, key, iv, encrypt)) goto end;
    if (aadn && !EVP_CipherUpdate(ctx, NULL, &last, aad, (int)aadn)) goto end;
    if (n && !EVP_CipherUpdate(ctx, buf, &count, data, (int)n)) goto end;
    if (!encrypt && !EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_SET_TAG, tag, (void *)(data+n))) goto end;
    if (EVP_CipherFinal_ex(ctx, buf + count, &last) <= 0) goto end;
    count += last;
    if (encrypt) {
        if (!EVP_CIPHER_CTX_ctrl(ctx, EVP_CTRL_GCM_GET_TAG, tag, buf + count)) goto end;
        count += tag;
    }
    result = binary_result(buf, count);
end:
    OPENSSL_cleanse(buf, n + 32);
    EVP_CIPHER_CTX_free(ctx);
    return result;
}

static GBytes *aes_blocks(json_object *obj, int encrypt, gboolean ctr,
                          const guchar *key, gsize k, const guchar *data, gsize n) {
    gsize ivn;
    g_autofree guchar *iv = decode(obj, "iv", &ivn);
    if (ivn != 16 || n > G_MAXINT - 32 || (k != 16 && k != 24 && k != 32)) return NULL;
    const EVP_CIPHER *cipher;
    int first = (int)n;
    guchar restart[16];
    if (ctr) {
        cipher = k == 16 ? EVP_aes_128_ctr() : k == 24 ? EVP_aes_192_ctr() : EVP_aes_256_ctr();
        int bits = json_object_get_int(json_object_object_get(obj, "bits"));
        gsize blocks = (n + 15) / 16;
        if (bits < 1 || bits > 128 || (bits < 32 && blocks > (1ULL << bits))) return NULL;
        // EVP increments the entire counter. Split once at the requested
        // bit boundary and restart with the original high bits intact.
        memcpy(restart, iv, sizeof restart);
        gsize remaining = 1;
        for (int i = 0; i < bits; ++i) {
            unsigned mask = 1u << (i % 8);
            int byte = 15 - i / 8;
            restart[byte] &= ~mask;
            if (remaining < blocks && !(iv[byte] & mask))
                remaining += i >= 32 ? blocks : (1u << i);
        }
        if (remaining < blocks) first = (int)(remaining * 16);
    } else {
        cipher = k == 16 ? EVP_aes_128_cbc() : k == 24 ? EVP_aes_192_cbc() : EVP_aes_256_cbc();
        if (!encrypt && (!n || n % 16)) return NULL;
    }
    EVP_CIPHER_CTX *ctx = EVP_CIPHER_CTX_new();
    if (!ctx) return NULL;
    g_autofree guchar *buf = g_malloc(n + 32);
    GBytes *result = NULL;
    int count = 0, last = 0;
    if (!EVP_CipherInit_ex(ctx, cipher, NULL, key, iv, encrypt)) goto end;
    if (first && !EVP_CipherUpdate(ctx, buf, &count, data, first)) goto end;
    if (first < (int)n) {
        if (!EVP_CipherInit_ex(ctx, cipher, NULL, key, restart, encrypt) ||
            !EVP_CipherUpdate(ctx, buf + count, &last, data + first, (int)n - first)) goto end;
        count += last;
    }
    if (EVP_CipherFinal_ex(ctx, buf + count, &last) > 0) result = binary_result(buf, count + last);
end:
    OPENSSL_cleanse(buf, n + 32);
    EVP_CIPHER_CTX_free(ctx);
    return result;
}

static GBytes *hkdf(json_object *obj, const guchar *key, gsize k) {
    int bits = json_object_get_int(json_object_object_get(obj, "bits"));
    const EVP_MD *hash = bits == 256 ? EVP_sha256() : bits == 384 ? EVP_sha384() :
                         bits == 512 ? EVP_sha512() : bits == 1 ? EVP_sha1() : NULL;
    int bytes = json_object_get_int(json_object_object_get(obj, "bytes"));
    if (!hash || bytes <= 0 || bytes > 255 * EVP_MD_size(hash) || k > G_MAXINT) return NULL;
    gsize sn, in;
    g_autofree guchar *salt = decode(obj, "salt", &sn);
    g_autofree guchar *info = decode(obj, "info", &in);
    if (sn > G_MAXINT || in > G_MAXINT) return NULL;
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_id(EVP_PKEY_HKDF, NULL);
    if (!ctx) return NULL;
    g_autofree guchar *out = g_malloc(bytes);
    size_t size = bytes;
    GBytes *result = NULL;
    if (EVP_PKEY_derive_init(ctx) > 0 && EVP_PKEY_CTX_set_hkdf_md(ctx, hash) > 0 &&
        (!sn || EVP_PKEY_CTX_set1_hkdf_salt(ctx, salt, (int)sn) > 0) &&
        EVP_PKEY_CTX_set1_hkdf_key(ctx, k ? key : (const guchar *)"", (int)k) > 0 &&
        (!in || EVP_PKEY_CTX_add1_hkdf_info(ctx, info, (int)in) > 0) &&
        EVP_PKEY_derive(ctx, out, &size) > 0 && size == (size_t)bytes)
        result = binary_result(out, size);
    OPENSSL_cleanse(out, bytes);
    EVP_PKEY_CTX_free(ctx);
    return result;
}

GBytes *ks_crypto(const char *data, gsize len) {
    if (len >= G_MAXINT) return NULL;
    g_autofree char *text = g_strndup(data, len);
    json_object *obj = json_tokener_parse(text);
    if (!obj) return NULL;
    const char *method = json_object_get_string(json_object_object_get(obj, "method"));
    GBytes *result = NULL;
    gsize k, n;
    g_autofree guchar *key = decode(obj, "key", &k);
    g_autofree guchar *input = decode(obj, "input", &n);
    if (!g_strcmp0(method, "deriveBits") || !g_strcmp0(method, "deriveKey")) {
        result = hkdf(obj, key, k);
    } else if (!g_strcmp0(method, "generateKey")) {
        int bytes = json_object_get_int(json_object_object_get(obj, "bytes"));
        if (bytes > 0 && bytes <= 65536) {
            g_autofree guchar *buf = g_malloc(bytes);
            if (RAND_bytes(buf, bytes) == 1) result = binary_result(buf, bytes);
            OPENSSL_cleanse(buf, bytes);
        }
    } else if (k && (!g_strcmp0(method, "sign") || !g_strcmp0(method, "verify"))) {
        int bits = json_object_get_int(json_object_object_get(obj, "bits"));
        const EVP_MD *hash = bits == 256 ? EVP_sha256() : bits == 384 ? EVP_sha384() :
                             bits == 512 ? EVP_sha512() : bits == 1 ? EVP_sha1() : NULL;
        guchar mac[EVP_MAX_MD_SIZE];
        unsigned int size = 0;
        if (hash && HMAC(hash, key, (int)k, input, n, mac, &size)) {
            if (!strcmp(method, "sign")) result = binary_result(mac, size);
            else {
                gsize sn;
                g_autofree guchar *sig = decode(obj, "sig", &sn);
                int valid = sn == size && !CRYPTO_memcmp(sig, mac, size);
                result = g_bytes_new_static(valid ? "yes" : "no", valid ? 3 : 2);
            }
        }
        OPENSSL_cleanse(mac, sizeof mac);
    } else if (!g_strcmp0(method, "encrypt") || !g_strcmp0(method, "decrypt")) {
        const char *mode = json_object_get_string(json_object_object_get(obj, "mode"));
        int encrypt = !strcmp(method, "encrypt");
        if (!mode) result = gcm(obj, encrypt, key, k, input, n);
        else if (!strcmp(mode, "CBC") || !strcmp(mode, "CTR"))
            result = aes_blocks(obj, encrypt, !strcmp(mode, "CTR"), key, k, input, n);
    }
    if (k) OPENSSL_cleanse(key, k);
    json_object_put(obj);
    return result;
}
