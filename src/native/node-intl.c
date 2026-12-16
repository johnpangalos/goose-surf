/* Node-API entry point for the same JSON locale service used by ks-serve.
 * This shim is a development build artifact. The packaged browser needs
 * only intl.so and has no dependency on Node. */
#include <glib.h>
#include <node_api.h>

GBytes *ks_intl(const char *data, gsize len);

static napi_value query(napi_env env, napi_callback_info info) {
    napi_value input, result;
    size_t argc = 1, len;
    if (napi_get_cb_info(env, info, &argc, &input, NULL, NULL) != napi_ok || argc != 1 ||
        napi_get_value_string_utf8(env, input, NULL, 0, &len) != napi_ok) {
        napi_throw_type_error(env, NULL, "Expected an Intl request string");
        return NULL;
    }
    g_autofree char *data = g_malloc(len + 1);
    if (napi_get_value_string_utf8(env, input, data, len + 1, &len) != napi_ok) {
        napi_throw_error(env, NULL, "Could not read Intl request");
        return NULL;
    }
    g_autoptr(GBytes) reply = ks_intl(data, len);
    if (!reply) {
        napi_get_null(env, &result);
    } else {
        gsize size;
        const char *json = g_bytes_get_data(reply, &size);
        if (napi_create_string_utf8(env, json, size, &result) != napi_ok) {
            napi_throw_error(env, NULL, "Could not return Intl result");
            return NULL;
        }
    }
    return result;
}

NAPI_MODULE_INIT() {
    napi_value fn;
    if (napi_create_function(env, "query", NAPI_AUTO_LENGTH, query, NULL, &fn) != napi_ok)
        return NULL;
    return fn;
}
