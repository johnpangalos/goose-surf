/* Web Crypto operations for the native host. Only the host knows
 * the key bytes. The browser context owns the key handle and permissions. */
#include <glib.h>
#include <json-c/json.h>
#include <openssl/bn.h>
#include <openssl/core_names.h>
#include <openssl/crypto.h>
#include <openssl/ecdsa.h>
#include <openssl/evp.h>
#include <openssl/hmac.h>
#include <openssl/kdf.h>
#include <openssl/param_build.h>
#include <openssl/rand.h>
#include <openssl/rsa.h>
#include <openssl/x509.h>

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

static const EVP_MD *digest_of(json_object *obj) {
    int bits = json_object_get_int(json_object_object_get(obj, "bits"));
    return bits == 256 ? EVP_sha256() : bits == 384 ? EVP_sha384() :
           bits == 512 ? EVP_sha512() : bits == 1 ? EVP_sha1() : NULL;
}

static GBytes *pbkdf2(json_object *obj, const guchar *key, gsize k) {
    const EVP_MD *hash = digest_of(obj);
    int64_t iterations = json_object_get_int64(json_object_object_get(obj, "iterations"));
    int bytes = json_object_get_int(json_object_object_get(obj, "bytes"));
    if (!hash || iterations <= 0 || iterations > G_MAXINT || bytes < 0 || k > G_MAXINT) return NULL;
    if (!bytes) return binary_result((const guchar *)"", 0);
    gsize sn;
    g_autofree guchar *salt = decode(obj, "salt", &sn);
    if (sn > G_MAXINT) return NULL;
    g_autofree guchar *out = g_malloc(bytes);
    GBytes *result = NULL;
    if (PKCS5_PBKDF2_HMAC(k ? (const char *)key : "", (int)k, sn ? salt : (const guchar *)"",
                          (int)sn, (int)iterations, hash, bytes, out) == 1)
        result = binary_result(out, bytes);
    OPENSSL_cleanse(out, bytes);
    return result;
}

// Asymmetric keys travel as DER: SubjectPublicKeyInfo or PKCS #8.
static const char *text_of(json_object *obj, const char *name) {
    const char *s = json_object_get_string(json_object_object_get(obj, name));
    return s ? s : "";
}

static void put_bytes(json_object *out, const char *name, const guchar *data, gsize n) {
    g_autofree char *encoded = g_base64_encode(data, n);
    json_object_object_add(out, name, json_object_new_string(encoded));
}

// A width of zero writes the shortest form.
static gboolean put_number(json_object *out, const char *name, const EVP_PKEY *key,
                           const char *param, int width) {
    BIGNUM *n = NULL;
    if (!EVP_PKEY_get_bn_param(key, param, &n)) return FALSE;
    if (!width) width = BN_num_bytes(n);
    g_autofree guchar *buf = g_malloc0(width + 1);
    gboolean ok = BN_bn2binpad(n, buf, width) == width;
    if (ok) put_bytes(out, name, buf, width);
    OPENSSL_cleanse(buf, width);
    BN_clear_free(n);
    return ok;
}

static gboolean put_der(json_object *out, const char *name, EVP_PKEY *key, gboolean secret) {
    unsigned char *der = NULL;
    int n = -1;
    if (secret) {
        PKCS8_PRIV_KEY_INFO *info = EVP_PKEY2PKCS8(key);
        if (info) n = i2d_PKCS8_PRIV_KEY_INFO(info, &der);
        PKCS8_PRIV_KEY_INFO_free(info);
    } else n = i2d_PUBKEY(key, &der);
    if (n > 0) put_bytes(out, name, der, n);
    OPENSSL_clear_free(der, n > 0 ? n : 0);
    return n > 0;
}

static EVP_PKEY *read_der(json_object *obj, const char *name, gboolean secret) {
    gsize n;
    g_autofree guchar *der = decode(obj, name, &n);
    if (!n || n > G_MAXINT) return NULL;
    const unsigned char *p = der;
    EVP_PKEY *key = NULL;
    if (secret) {
        PKCS8_PRIV_KEY_INFO *info = d2i_PKCS8_PRIV_KEY_INFO(NULL, &p, n);
        if (info && p == der + n) key = EVP_PKCS82PKEY(info);
        PKCS8_PRIV_KEY_INFO_free(info);
    } else {
        key = d2i_PUBKEY(NULL, &p, n);
        if (key && p != der + n) { EVP_PKEY_free(key); key = NULL; }
    }
    OPENSSL_cleanse(der, n);
    return key;
}

static const char *curve_of(const EVP_PKEY *key) {
    char name[64];
    if (!EVP_PKEY_get_group_name(key, name, sizeof name, NULL)) return "";
    return !strcmp(name, "prime256v1") ? "P-256" : !strcmp(name, "secp384r1") ? "P-384" :
           !strcmp(name, "secp521r1") ? "P-521" : "";
}

static int curve_bytes(const char *curve) {
    return !strcmp(curve, "P-256") ? 32 : !strcmp(curve, "P-384") ? 48 :
           !strcmp(curve, "P-521") ? 66 : 0;
}

static EVP_PKEY *from_parts(json_object *obj, const char *type, gboolean secret) {
    static const char *const rsa[][2] = {
        {"n", OSSL_PKEY_PARAM_RSA_N}, {"e", OSSL_PKEY_PARAM_RSA_E}, {"d", OSSL_PKEY_PARAM_RSA_D},
        {"p", OSSL_PKEY_PARAM_RSA_FACTOR1}, {"q", OSSL_PKEY_PARAM_RSA_FACTOR2},
        {"dp", OSSL_PKEY_PARAM_RSA_EXPONENT1}, {"dq", OSSL_PKEY_PARAM_RSA_EXPONENT2},
        {"qi", OSSL_PKEY_PARAM_RSA_COEFFICIENT1}};
    OSSL_PARAM_BLD *build = OSSL_PARAM_BLD_new();
    BIGNUM *numbers[8] = {NULL};
    OSSL_PARAM *params = NULL;
    EVP_PKEY_CTX *ctx = NULL;
    EVP_PKEY *key = NULL;
    gsize pn = 0;
    g_autofree guchar *point = decode(obj, "point", &pn);
    gboolean ec = !strcmp(type, "EC");
    int count = ec ? 0 : secret ? 8 : 2;
    if (!build) return NULL;
    for (int i = 0; i < count; ++i) {
        gsize n;
        g_autofree guchar *bytes = decode(obj, rsa[i][0], &n);
        if (!n || n > 4096 || !(numbers[i] = BN_bin2bn(bytes, n, NULL)) ||
            !OSSL_PARAM_BLD_push_BN(build, rsa[i][1], numbers[i])) goto end;
    }
    if (ec) {
        // Uncompressed or compressed points only, never infinity or hybrid.
        if (!pn || (point[0] != 2 && point[0] != 3 && point[0] != 4) ||
            !OSSL_PARAM_BLD_push_utf8_string(build, OSSL_PKEY_PARAM_GROUP_NAME, text_of(obj, "curve"), 0) ||
            !OSSL_PARAM_BLD_push_octet_string(build, OSSL_PKEY_PARAM_PUB_KEY, point, pn)) goto end;
        if (secret) {
            gsize n;
            g_autofree guchar *bytes = decode(obj, "d", &n);
            if (!n || n > 66 || !(numbers[0] = BN_bin2bn(bytes, n, NULL)) ||
                !OSSL_PARAM_BLD_push_BN(build, OSSL_PKEY_PARAM_PRIV_KEY, numbers[0])) goto end;
        }
    }
    params = OSSL_PARAM_BLD_to_param(build);
    ctx = EVP_PKEY_CTX_new_from_name(NULL, type, NULL);
    if (!params || !ctx || EVP_PKEY_fromdata_init(ctx) <= 0 ||
        EVP_PKEY_fromdata(ctx, &key, secret ? EVP_PKEY_KEYPAIR : EVP_PKEY_PUBLIC_KEY, params) <= 0)
        key = NULL;
end:
    for (int i = 0; i < 8; ++i) BN_clear_free(numbers[i]);
    EVP_PKEY_CTX_free(ctx);
    OSSL_PARAM_free(params);
    OSSL_PARAM_BLD_free(build);
    return key;
}

// The private numbers of an RSA key must agree with each other. This does not
// test primality, which is slow.
static gboolean rsa_consistent(const EVP_PKEY *key) {
    static const char *const names[] = {
        OSSL_PKEY_PARAM_RSA_N, OSSL_PKEY_PARAM_RSA_E, OSSL_PKEY_PARAM_RSA_D,
        OSSL_PKEY_PARAM_RSA_FACTOR1, OSSL_PKEY_PARAM_RSA_FACTOR2,
        OSSL_PKEY_PARAM_RSA_EXPONENT1, OSSL_PKEY_PARAM_RSA_EXPONENT2,
        OSSL_PKEY_PARAM_RSA_COEFFICIENT1};
    BIGNUM *v[8] = {NULL};
    BN_CTX *ctx = BN_CTX_new();
    BIGNUM *r = BN_new(), *m = BN_new();
    gboolean ok = ctx && r && m;
    for (int i = 0; ok && i < 8; ++i) ok = EVP_PKEY_get_bn_param(key, names[i], &v[i]);
    ok = ok && BN_is_odd(v[0]) && BN_is_odd(v[1]) && !BN_is_one(v[1]) &&
         BN_is_odd(v[3]) && !BN_is_one(v[3]) && BN_is_odd(v[4]) && !BN_is_one(v[4]) &&
         BN_mul(r, v[3], v[4], ctx) && !BN_cmp(r, v[0]) &&
         BN_mod_mul(r, v[7], v[4], v[3], ctx) && BN_is_one(r);
    for (int i = 0; ok && i < 2; ++i)
        ok = BN_sub(m, v[3 + i], BN_value_one()) && BN_nnmod(r, v[2], m, ctx) &&
             !BN_cmp(r, v[5 + i]) && BN_mod_mul(r, v[1], v[5 + i], m, ctx) && BN_is_one(r);
    for (int i = 0; i < 8; ++i) BN_clear_free(v[i]);
    BN_free(r);
    BN_free(m);
    BN_CTX_free(ctx);
    return ok;
}

static gboolean key_is_valid(EVP_PKEY *key, const char *type, gboolean secret) {
    if (!EVP_PKEY_is_a(key, type)) return FALSE;
    if (!strcmp(type, "RSA")) {
        if (secret) return rsa_consistent(key);
        BIGNUM *n = NULL, *e = NULL;
        gboolean ok = EVP_PKEY_get_bn_param(key, OSSL_PKEY_PARAM_RSA_N, &n) &&
                      EVP_PKEY_get_bn_param(key, OSSL_PKEY_PARAM_RSA_E, &e) &&
                      BN_is_odd(n) && BN_is_odd(e) && !BN_is_one(e);
        BN_free(n);
        BN_free(e);
        return ok;
    }
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_from_pkey(NULL, key, NULL);
    gboolean ok = ctx && EVP_PKEY_public_check(ctx) == 1 &&
                  (!secret || EVP_PKEY_pairwise_check(ctx) == 1);
    EVP_PKEY_CTX_free(ctx);
    return ok;
}

static gboolean describe(json_object *out, const EVP_PKEY *key, const char *type) {
    if (!strcmp(type, "EC")) {
        json_object_object_add(out, "curve", json_object_new_string(curve_of(key)));
        return TRUE;
    }
    json_object_object_add(out, "bits", json_object_new_int(EVP_PKEY_get_bits(key)));
    return put_number(out, "e", key, OSSL_PKEY_PARAM_RSA_E, 0);
}

static EVP_PKEY *generate_pair(json_object *obj, const char *type) {
    if (!strcmp(type, "EC")) return EVP_PKEY_Q_keygen(NULL, NULL, "EC", text_of(obj, "curve"));
    int bits = json_object_get_int(json_object_object_get(obj, "bits"));
    gsize n;
    g_autofree guchar *bytes = decode(obj, "e", &n);
    BIGNUM *e = n && n <= 8 ? BN_bin2bn(bytes, n, NULL) : NULL;
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_from_name(NULL, "RSA", NULL);
    EVP_PKEY *key = NULL;
    if (!e || !ctx || bits < 512 || bits > 16384 || EVP_PKEY_keygen_init(ctx) <= 0 ||
        EVP_PKEY_CTX_set_rsa_keygen_bits(ctx, bits) <= 0 ||
        EVP_PKEY_CTX_set1_rsa_keygen_pubexp(ctx, e) <= 0 || EVP_PKEY_generate(ctx, &key) <= 0)
        key = NULL;
    EVP_PKEY_CTX_free(ctx);
    BN_free(e);
    return key;
}

// ECDSA signatures are r and s side by side, each as wide as the curve.
static GBytes *signature(json_object *obj, EVP_PKEY *key, gboolean verify,
                         const guchar *data, gsize n) {
    const EVP_MD *hash = digest_of(obj);
    if (!hash) return NULL;
    gboolean ec = EVP_PKEY_is_a(key, "EC");
    int width = ec ? curve_bytes(curve_of(key)) : 0;
    EVP_MD_CTX *ctx = EVP_MD_CTX_new();
    EVP_PKEY_CTX *pctx = NULL;
    GBytes *result = NULL;
    gsize sn = 0;
    g_autofree guchar *sig = decode(obj, "sig", &sn);
    unsigned char *der = NULL;
    int ready = ctx && (verify ? EVP_DigestVerifyInit(ctx, &pctx, hash, NULL, key)
                               : EVP_DigestSignInit(ctx, &pctx, hash, NULL, key)) > 0;
    json_object *salt = json_object_object_get(obj, "salt");
    if (ready && salt) {
        int64_t length = json_object_get_int64(salt);
        ready = length >= 0 && length <= G_MAXINT &&
                EVP_PKEY_CTX_set_rsa_padding(pctx, RSA_PKCS1_PSS_PADDING) > 0 &&
                EVP_PKEY_CTX_set_rsa_pss_saltlen(pctx, (int)length) > 0 &&
                EVP_PKEY_CTX_set_rsa_mgf1_md(pctx, hash) > 0;
    }
    if (verify) {
        int valid = 0;
        if (ready && !ec)
            valid = EVP_DigestVerify(ctx, sig, sn, data, n) == 1;
        else if (ready && width && sn == 2 * (gsize)width) {
            ECDSA_SIG *pair = ECDSA_SIG_new();
            BIGNUM *r = BN_bin2bn(sig, width, NULL), *s = BN_bin2bn(sig + width, width, NULL);
            if (pair && r && s && ECDSA_SIG_set0(pair, r, s)) {
                r = s = NULL;
                int size = i2d_ECDSA_SIG(pair, &der);
                valid = size > 0 && EVP_DigestVerify(ctx, der, size, data, n) == 1;
            }
            BN_free(r);
            BN_free(s);
            ECDSA_SIG_free(pair);
        }
        // An unusable salt length also means that nothing verifies.
        result = g_bytes_new_static(valid ? "yes" : "no", valid ? 3 : 2);
    } else if (ready) {
        size_t size = 0;
        if (EVP_DigestSign(ctx, NULL, &size, data, n) > 0) {
            g_autofree guchar *out = g_malloc(size);
            if (EVP_DigestSign(ctx, out, &size, data, n) > 0) {
                if (!ec) result = binary_result(out, size);
                else {
                    const unsigned char *p = out;
                    ECDSA_SIG *pair = d2i_ECDSA_SIG(NULL, &p, size);
                    guchar fixed[2 * 66];
                    if (pair && width &&
                        BN_bn2binpad(ECDSA_SIG_get0_r(pair), fixed, width) == width &&
                        BN_bn2binpad(ECDSA_SIG_get0_s(pair), fixed + width, width) == width)
                        result = binary_result(fixed, 2 * width);
                    ECDSA_SIG_free(pair);
                }
            }
        }
    }
    OPENSSL_free(der);
    EVP_MD_CTX_free(ctx);
    return result;
}

// RSAES-OAEP with one digest for the label and for MGF1.
static GBytes *oaep(json_object *obj, EVP_PKEY *key, gboolean encrypt,
                    const guchar *data, gsize n) {
    const EVP_MD *hash = digest_of(obj);
    int modulus = EVP_PKEY_get_size(key);
    // A ciphertext is exactly as long as the modulus.
    if (!hash || !EVP_PKEY_is_a(key, "RSA") || modulus <= 0 || (!encrypt && n != (gsize)modulus))
        return NULL;
    gsize ln;
    g_autofree guchar *label = decode(obj, "label", &ln);
    if (ln > G_MAXINT) return NULL;
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_from_pkey(NULL, key, NULL);
    g_autofree guchar *out = g_malloc(modulus);
    size_t size = modulus;
    GBytes *result = NULL;
    if (!ctx || (encrypt ? EVP_PKEY_encrypt_init(ctx) : EVP_PKEY_decrypt_init(ctx)) <= 0 ||
        EVP_PKEY_CTX_set_rsa_padding(ctx, RSA_PKCS1_OAEP_PADDING) <= 0 ||
        EVP_PKEY_CTX_set_rsa_oaep_md(ctx, hash) <= 0 ||
        EVP_PKEY_CTX_set_rsa_mgf1_md(ctx, hash) <= 0) goto end;
    if (ln) {
        // The context takes ownership of the copy.
        unsigned char *copy = OPENSSL_memdup(label, ln);
        if (!copy || EVP_PKEY_CTX_set0_rsa_oaep_label(ctx, copy, (int)ln) <= 0) {
            OPENSSL_free(copy);
            goto end;
        }
    }
    if (!n) data = (const guchar *)"";
    if ((encrypt ? EVP_PKEY_encrypt(ctx, out, &size, data, n)
                 : EVP_PKEY_decrypt(ctx, out, &size, data, n)) > 0)
        result = binary_result(out, size);
end:
    OPENSSL_cleanse(out, modulus);
    EVP_PKEY_CTX_free(ctx);
    return result;
}

// The x coordinate of the shared point, as wide as the curve's field.
static GBytes *agreement(json_object *obj, EVP_PKEY *key) {
    EVP_PKEY *peer = read_der(obj, "peer", FALSE);
    EVP_PKEY_CTX *ctx = EVP_PKEY_CTX_new_from_pkey(NULL, key, NULL);
    unsigned char secret[66];
    size_t size = sizeof secret;
    GBytes *result = NULL;
    if (peer && ctx && EVP_PKEY_derive_init(ctx) > 0 && EVP_PKEY_derive_set_peer(ctx, peer) > 0 &&
        EVP_PKEY_derive(ctx, secret, &size) > 0)
        result = binary_result(secret, size);
    OPENSSL_cleanse(secret, sizeof secret);
    EVP_PKEY_CTX_free(ctx);
    EVP_PKEY_free(peer);
    return result;
}

// Ed25519 and X25519, whose keys and signatures have one size each.
static EVP_PKEY *okp_key(json_object *obj, const char *curve, gboolean secret) {
    const char *op = text_of(obj, "op");
    if (!strcmp(op, "generate")) return EVP_PKEY_Q_keygen(NULL, NULL, curve);
    if (strcmp(op, "import") || strcmp(text_of(obj, "format"), "parts"))
        return read_der(obj, "key", secret);
    gsize xn, dn;
    g_autofree guchar *x = decode(obj, "x", &xn);
    g_autofree guchar *d = decode(obj, "d", &dn);
    EVP_PKEY *key = NULL;
    if (!secret) {
        if (xn == 32) key = EVP_PKEY_new_raw_public_key_ex(NULL, curve, NULL, x, xn);
    } else if (xn == 32 && dn == 32) {
        key = EVP_PKEY_new_raw_private_key_ex(NULL, curve, NULL, d, dn);
        // The two halves must belong together.
        unsigned char made[32];
        size_t size = sizeof made;
        if (key && (!EVP_PKEY_get_raw_public_key(key, made, &size) || size != 32 || memcmp(made, x, 32))) {
            EVP_PKEY_free(key);
            key = NULL;
        }
    }
    OPENSSL_cleanse(d, dn);
    return key;
}

static GBytes *okp_signature(json_object *obj, EVP_PKEY *key, gboolean verify,
                             const guchar *data, gsize n) {
    gsize sn = 0;
    g_autofree guchar *sig = decode(obj, "sig", &sn);
    EVP_MD_CTX *ctx = EVP_MD_CTX_new();
    GBytes *result = NULL;
    if (ctx && verify) {
        if (EVP_DigestVerifyInit(ctx, NULL, NULL, NULL, key) > 0) {
            int valid = sn == 64 && EVP_DigestVerify(ctx, sig, sn, data, n) == 1;
            result = g_bytes_new_static(valid ? "yes" : "no", valid ? 3 : 2);
        }
    } else if (ctx) {
        unsigned char out[64];
        size_t size = sizeof out;
        if (EVP_DigestSignInit(ctx, NULL, NULL, NULL, key) > 0 &&
            EVP_DigestSign(ctx, out, &size, data, n) > 0)
            result = binary_result(out, size);
    }
    EVP_MD_CTX_free(ctx);
    return result;
}

static GBytes *okp(json_object *obj, const guchar *input, gsize n) {
    const char *op = text_of(obj, "op");
    gboolean secret = json_object_get_boolean(json_object_object_get(obj, "private"));
    gboolean generate = !strcmp(op, "generate"), import = !strcmp(op, "import");
    // Only generation and import name a curve; other keys were checked then.
    const char *curve = text_of(obj, "curve");
    EVP_PKEY *key = okp_key(obj, curve, secret);
    if (!key) return NULL;
    GBytes *result = NULL;
    json_object *out = json_object_new_object();
    gboolean ok = FALSE;
    if (generate) {
        ok = put_der(out, "public", key, FALSE) && put_der(out, "private", key, TRUE);
    } else if (import) {
        ok = EVP_PKEY_is_a(key, curve) && put_der(out, "key", key, secret);
    } else if (!strcmp(op, "export")) {
        unsigned char bytes[32];
        size_t size = sizeof bytes;
        ok = EVP_PKEY_get_raw_public_key(key, bytes, &size) > 0 && size == 32;
        if (ok) put_bytes(out, "x", bytes, size);
        if (ok && secret) {
            size = sizeof bytes;
            ok = EVP_PKEY_get_raw_private_key(key, bytes, &size) > 0 && size == 32;
            if (ok) put_bytes(out, "d", bytes, size);
            OPENSSL_cleanse(bytes, sizeof bytes);
        }
    } else if (!strcmp(op, "sign") || !strcmp(op, "verify")) {
        result = okp_signature(obj, key, !strcmp(op, "verify"), input, n);
    } else if (!strcmp(op, "derive")) {
        // OpenSSL refuses an all-zero shared secret, as RFC 7748 allows.
        result = agreement(obj, key);
    }
    if (ok) {
        const char *text = json_object_to_json_string(out);
        result = binary_result((const guchar *)text, strlen(text));
    }
    json_object_put(out);
    EVP_PKEY_free(key);
    return result;
}

static GBytes *asymmetric(json_object *obj, const guchar *input, gsize n) {
    if (!strcmp(text_of(obj, "type"), "OKP")) return okp(obj, input, n);
    const char *op = text_of(obj, "op");
    const char *type = strcmp(text_of(obj, "type"), "EC") ? "RSA" : "EC";
    gboolean secret = json_object_get_boolean(json_object_object_get(obj, "private"));
    gboolean generate = !strcmp(op, "generate"), import = !strcmp(op, "import");
    EVP_PKEY *key = generate ? generate_pair(obj, type) :
                    import && !strcmp(text_of(obj, "format"), "parts") ? from_parts(obj, type, secret) :
                    read_der(obj, "key", secret);
    if (!key) return NULL;
    GBytes *result = NULL;
    json_object *out = json_object_new_object();
    if (!strcmp(type, "EC"))
        EVP_PKEY_set_utf8_string_param(key, OSSL_PKEY_PARAM_EC_POINT_CONVERSION_FORMAT, "uncompressed");
    gboolean ok = FALSE;
    if (generate) {
        ok = describe(out, key, type) && put_der(out, "public", key, FALSE) &&
             put_der(out, "private", key, TRUE);
    } else if (import) {
        ok = key_is_valid(key, type, secret) && describe(out, key, type) &&
             put_der(out, "key", key, secret);
    } else if (!strcmp(op, "export")) {
        if (!strcmp(type, "EC")) {
            int width = curve_bytes(curve_of(key));
            ok = width && put_number(out, "x", key, OSSL_PKEY_PARAM_EC_PUB_X, width) &&
                 put_number(out, "y", key, OSSL_PKEY_PARAM_EC_PUB_Y, width) &&
                 (!secret || put_number(out, "d", key, OSSL_PKEY_PARAM_PRIV_KEY, width));
        } else {
            ok = put_number(out, "n", key, OSSL_PKEY_PARAM_RSA_N, 0) &&
                 put_number(out, "e", key, OSSL_PKEY_PARAM_RSA_E, 0) &&
                 (!secret || (put_number(out, "d", key, OSSL_PKEY_PARAM_RSA_D, 0) &&
                              put_number(out, "p", key, OSSL_PKEY_PARAM_RSA_FACTOR1, 0) &&
                              put_number(out, "q", key, OSSL_PKEY_PARAM_RSA_FACTOR2, 0) &&
                              put_number(out, "dp", key, OSSL_PKEY_PARAM_RSA_EXPONENT1, 0) &&
                              put_number(out, "dq", key, OSSL_PKEY_PARAM_RSA_EXPONENT2, 0) &&
                              put_number(out, "qi", key, OSSL_PKEY_PARAM_RSA_COEFFICIENT1, 0)));
        }
    } else if (!strcmp(op, "sign") || !strcmp(op, "verify")) {
        result = signature(obj, key, !strcmp(op, "verify"), input, n);
    } else if (!strcmp(op, "encrypt") || !strcmp(op, "decrypt")) {
        result = oaep(obj, key, !strcmp(op, "encrypt"), input, n);
    } else if (!strcmp(op, "derive") && !strcmp(type, "EC")) {
        result = agreement(obj, key);
    }
    if (ok) {
        const char *text = json_object_to_json_string(out);
        result = binary_result((const guchar *)text, strlen(text));
    }
    json_object_put(out);
    EVP_PKEY_free(key);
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
        result = json_object_object_get(obj, "iterations") ? pbkdf2(obj, key, k) : hkdf(obj, key, k);
    } else if (!g_strcmp0(method, "asymmetric")) {
        result = asymmetric(obj, input, n);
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
