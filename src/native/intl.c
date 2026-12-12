/* Locale data for the native adapter. The page owns Intl objects and caches
 * their results. Each call here owns only a single ICU operation. */
#include <glib.h>
#include <json-c/json.h>
#include <unicode/ubrk.h>
#include <unicode/ucol.h>
#include <unicode/ucurr.h>
#include <unicode/udat.h>
#include <unicode/udatpg.h>
#include <unicode/uloc.h>
#include <unicode/unum.h>
#include <unicode/unumsys.h>
#include <unicode/upluralrules.h>
#include <unicode/ustring.h>

static const char *field(json_object *obj, const char *name) {
    const char *s = json_object_get_string(json_object_object_get(obj, name));
    return s ? s : "";
}

static json_object *formatted(const UChar *s, int32_t n, UErrorCode status) {
    if (U_FAILURE(status) || n < 0) return NULL;
    g_autofree char *utf8 = g_utf16_to_utf8(s, n, NULL, NULL, NULL);
    return utf8 ? json_object_new_string(utf8) : NULL;
}

static json_object *number(const char *loc, json_object *o, const char *input) {
    UErrorCode status = U_ZERO_ERROR;
    const char *style = field(o, "style");
    UNumberFormatStyle kind = UNUM_DECIMAL;
    if (!strcmp(style, "percent")) kind = UNUM_PERCENT;
    if (!strcmp(style, "currency")) kind = UNUM_CURRENCY;
    UNumberFormat *fmt = unum_open(kind, NULL, 0, loc, NULL, &status);
    if (!fmt) return NULL;
    if (kind == UNUM_CURRENCY) {
        g_autofree UChar *code = g_utf8_to_utf16(field(o, "currency"), -1, NULL, NULL, NULL);
        unum_setTextAttribute(fmt, UNUM_CURRENCY_CODE, code, -1, &status);
    }
    unum_setAttribute(fmt, UNUM_ROUNDING_MODE, UNUM_ROUND_HALFUP);
    unum_setAttribute(fmt, UNUM_MIN_INTEGER_DIGITS, json_object_get_int(json_object_object_get(o, "minimumIntegerDigits")));
    unum_setAttribute(fmt, UNUM_MIN_FRACTION_DIGITS, json_object_get_int(json_object_object_get(o, "minimumFractionDigits")));
    unum_setAttribute(fmt, UNUM_MAX_FRACTION_DIGITS, json_object_get_int(json_object_object_get(o, "maximumFractionDigits")));
    if (!strcmp(field(o, "useGrouping"), "false")) unum_setAttribute(fmt, UNUM_GROUPING_USED, 0);
    UChar buf[2048];
    int32_t n = unum_formatDecimal(fmt, input, -1, buf, G_N_ELEMENTS(buf), NULL, &status);
    unum_close(fmt);
    return formatted(buf, n, status);
}

static json_object *date(const char *loc, json_object *o, const char *input) {
    UErrorCode status = U_ZERO_ERROR;
    g_autofree UChar *tz = g_utf8_to_utf16(field(o, "timeZone"), -1, NULL, NULL, NULL);
    g_autofree UChar *skeleton = g_utf8_to_utf16(field(o, "skeleton"), -1, NULL, NULL, NULL);
    UDateTimePatternGenerator *gen = udatpg_open(loc, &status);
    if (!gen) return NULL;
    UChar pattern[256], buf[512];
    int32_t length = udatpg_getBestPattern(gen, skeleton, -1, pattern, G_N_ELEMENTS(pattern), &status);
    udatpg_close(gen);
    if (U_FAILURE(status)) return NULL;
    UDateFormat *fmt = udat_open(UDAT_PATTERN, UDAT_PATTERN, loc, tz, -1, pattern, length, &status);
    if (!fmt) return NULL;
    int32_t n = udat_format(fmt, g_ascii_strtod(input, NULL), buf, G_N_ELEMENTS(buf), NULL, &status);
    udat_close(fmt);
    return formatted(buf, n, status);
}

static json_object *segments(const char *loc, const char *granularity, json_object *text) {
    UBreakIteratorType kind = UBRK_CHARACTER;
    if (!strcmp(granularity, "word")) kind = UBRK_WORD;
    if (!strcmp(granularity, "sentence")) kind = UBRK_SENTENCE;
    int32_t len = json_object_get_string_len(text), units = 0;
    g_autofree UChar *utf16 = g_new(UChar, len + 1);
    UErrorCode status = U_ZERO_ERROR;
    u_strFromUTF8(utf16, len + 1, &units, json_object_get_string(text), len, &status);
    UBreakIterator *it = ubrk_open(kind, loc, utf16, units, &status);
    if (!it) return NULL;
    json_object *list = json_object_new_array();
    int32_t start = ubrk_first(it), end;
    while ((end = ubrk_next(it)) != UBRK_DONE) {
        json_object *pair = json_object_new_array();
        json_object_array_add(pair, json_object_new_int(start));
        if (kind == UBRK_WORD)
            json_object_array_add(pair, json_object_new_boolean(ubrk_getRuleStatus(it) >= UBRK_WORD_NONE_LIMIT));
        json_object_array_add(list, pair);
        start = end;
    }
    ubrk_close(it);
    return list;
}

static json_object *operate(json_object *req) {
    const char *method = field(req, "method"), *tag = field(req, "locale");
    UErrorCode status = U_ZERO_ERROR;
    char loc[ULOC_FULLNAME_CAPACITY];
    int32_t used;
    uloc_forLanguageTag(tag, loc, sizeof loc, &used, &status);
    if (status != U_ZERO_ERROR || used == 0 || (size_t)used != strlen(tag)) return NULL;
    if (!strcmp(method, "canonical")) {
        char out[ULOC_FULLNAME_CAPACITY];
        uloc_toLanguageTag(loc, out, sizeof out, TRUE, &status);
        return status == U_ZERO_ERROR ? json_object_new_string(out) : NULL;
    }
    if (!strcmp(method, "digits")) {
        UNumberingSystem *system = unumsys_open(loc, &status);
        if (!system) return NULL;
        json_object *result = json_object_new_string(unumsys_getName(system));
        unumsys_close(system);
        return result;
    }
    json_object *o = json_object_object_get(req, "options");
    json_object *a = json_object_object_get(req, "a");
    if (!json_object_is_type(o, json_type_object) || !json_object_is_type(a, json_type_string)) return NULL;
    const char *input = json_object_get_string(a);
    if (!strcmp(method, "currencyDigits")) {
        g_autofree UChar *code = g_utf8_to_utf16(input, -1, NULL, NULL, NULL);
        int32_t digits = ucurr_getDefaultFractionDigits(code, &status);
        return U_SUCCESS(status) ? json_object_new_int(digits) : NULL;
    }
    if (!strcmp(method, "number")) return number(loc, o, input);
    if (!strcmp(method, "date")) return date(loc, o, input);
    if (!strcmp(method, "segment")) return segments(loc, field(o, "granularity"), a);
    if (!strcmp(method, "select")) {
        UPluralType type = !strcmp(field(o, "type"), "ordinal") ? UPLURAL_TYPE_ORDINAL : UPLURAL_TYPE_CARDINAL;
        UPluralRules *rules = uplrules_openForType(loc, type, &status);
        if (!rules) return NULL;
        UChar buf[32];
        int32_t n = uplrules_select(rules, g_ascii_strtod(input, NULL), buf, G_N_ELEMENTS(buf), &status);
        uplrules_close(rules);
        return formatted(buf, n, status);
    }
    if (!strcmp(method, "compare")) {
        json_object *b = json_object_object_get(req, "b");
        if (!json_object_is_type(b, json_type_string)) return NULL;
        UCollator *collator = ucol_open(loc, &status);
        if (!collator) return NULL;
        const char *s = field(o, "sensitivity");
        if (!strcmp(s, "base") || !strcmp(s, "case")) ucol_setStrength(collator, UCOL_PRIMARY);
        if (!strcmp(s, "accent")) ucol_setStrength(collator, UCOL_SECONDARY);
        if (!strcmp(s, "case")) ucol_setAttribute(collator, UCOL_CASE_LEVEL, UCOL_ON, &status);
        if (!strcmp(field(o, "numeric"), "true")) ucol_setAttribute(collator, UCOL_NUMERIC_COLLATION, UCOL_ON, &status);
        UCollationResult r = ucol_strcollUTF8(collator, input, json_object_get_string_len(a),
            json_object_get_string(b), json_object_get_string_len(b), &status);
        ucol_close(collator);
        return U_SUCCESS(status) ? json_object_new_int(r) : NULL;
    }
    return NULL;
}

GBytes *ks_intl(const char *data, gsize len) {
    g_autofree char *text = g_strndup(data, len);
    json_object *req = json_tokener_parse(text);
    if (!req) return NULL;
    json_object *result = operate(req);
    json_object_put(req);
    if (!result) return NULL;
    const char *out = json_object_to_json_string_ext(result, JSON_C_TO_STRING_PLAIN);
    GBytes *bytes = g_bytes_new(out, strlen(out));
    json_object_put(result);
    return bytes;
}
