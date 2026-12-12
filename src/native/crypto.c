/* Symmetric Web Crypto operations for the native host. Only the host knows
 * the key bytes. The browser context owns the key handle and permissions. */
#include <glib.h>
#include <json-c/json.h>
#include <openssl/crypto.h>
#include <openssl/evp.h>
#include <openssl/hmac.h>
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
    if (!g_strcmp0(method, "generateKey")) {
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
        result = gcm(obj, !strcmp(method, "encrypt"), key, k, input, n);
    }
    if (k) OPENSSL_cleanse(key, k);
    json_object_put(obj);
    return result;
}
