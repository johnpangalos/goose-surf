/* Locale data for the native adapter. The page owns Intl objects and caches
 * their results. Keep only the most recently used collator per thread. */
#include <glib.h>
#include <math.h>
#include <json-c/json.h>
#include <unicode/ubrk.h>
#include <unicode/uchar.h>
#include <unicode/uidna.h>
#include <unicode/ucal.h>
#include <unicode/uscript.h>
#include <unicode/ucol.h>
#include <unicode/ucurr.h>
#include <unicode/udat.h>
#include <unicode/udatpg.h>
#include <unicode/uloc.h>
#include <unicode/uldnames.h>
#include <unicode/unum.h>
#include <unicode/ulistformatter.h>
#include <unicode/ufieldpositer.h>
#include <unicode/unumsys.h>
#include <unicode/upluralrules.h>
#include <unicode/ustring.h>
#include <unicode/ucasemap.h>
#if U_ICU_VERSION_MAJOR_NUM >= 71
#include <unicode/ureldatefmt.h>
#include <unicode/udateintervalformat.h>
#include <unicode/unumberrangeformatter.h>
#include <unicode/unumberformatter.h>
#endif

static const char *field(json_object *obj, const char *name) {
    const char *s = json_object_get_string(json_object_object_get(obj, name));
    return s ? s : "";
}

// ICU can emit a multi-digit scientific exponent with all the lead
// surrogates first, followed by all the trails. Repair only that layout
// of decimal digits, preserving the field offsets and all other text.
static char *repair_exponent(const UChar *s, int32_t n) {
    g_autofree UChar *copy = NULL;
    for (int32_t i = 0; i < n;) {
        if (!U16_IS_LEAD(s[i])) { i++; continue; }
        int32_t start = i++;
        while (i < n && s[i] == s[start]) i++;
        int32_t count = i - start;
        if (count < 2) continue;
        if (count > n - i) return NULL;
        if (!copy) {
            copy = g_new(UChar, n);
            memcpy(copy, s, n * sizeof(*s));
        }
        for (int32_t j = 0; j < count; ++j) {
            UChar trail = s[i+j];
            if (!U16_IS_TRAIL(trail) || u_charDigitValue(U16_GET_SUPPLEMENTARY(s[start], trail)) < 0)
                return NULL;
            copy[start+2*j] = s[start];
            copy[start+2*j+1] = trail;
        }
        i += count;
    }
    return copy ? g_utf16_to_utf8(copy, n, NULL, NULL, NULL) : NULL;
}

static json_object *formatted(const UChar *s, int32_t n, UErrorCode status) {
    if (U_FAILURE(status) || n < 0) return NULL;
    g_autofree char *utf8 = g_utf16_to_utf8(s, n, NULL, NULL, NULL);
    if (!utf8 && s) utf8 = repair_exponent(s, n);
    return utf8 ? json_object_new_string(utf8) : NULL;
}

static void append_part(json_object *out, const char *type, const UChar *s, int32_t n) {
    json_object *part = json_object_new_object();
    json_object_object_add(part, "type", json_object_new_string(type));
    json_object_object_add(part, "value", formatted(s, n, U_ZERO_ERROR));
    json_object_array_add(out, part);
}

static const char *date_part(int32_t id) {
    switch (id) {
        case UDAT_ERA_FIELD: return "era";
        case UDAT_YEAR_FIELD: case UDAT_EXTENDED_YEAR_FIELD: return "year";
        case UDAT_YEAR_NAME_FIELD: return "yearName";
        case UDAT_RELATED_YEAR_FIELD: return "relatedYear";
        case UDAT_MONTH_FIELD: case UDAT_STANDALONE_MONTH_FIELD: return "month";
        case UDAT_DATE_FIELD: return "day";
        case UDAT_DAY_OF_WEEK_FIELD: case UDAT_STANDALONE_DAY_FIELD: return "weekday";
        case UDAT_HOUR_OF_DAY0_FIELD: case UDAT_HOUR_OF_DAY1_FIELD:
        case UDAT_HOUR0_FIELD: case UDAT_HOUR1_FIELD: return "hour";
        case UDAT_MINUTE_FIELD: return "minute";
        case UDAT_SECOND_FIELD: return "second";
        case UDAT_FRACTIONAL_SECOND_FIELD: return "fractionalSecond";
        case UDAT_AM_PM_FIELD: case UDAT_AM_PM_MIDNIGHT_NOON_FIELD:
        case UDAT_FLEXIBLE_DAY_PERIOD_FIELD: return "dayPeriod";
        case UDAT_TIMEZONE_FIELD: case UDAT_TIMEZONE_GENERIC_FIELD:
        case UDAT_TIMEZONE_LOCALIZED_GMT_OFFSET_FIELD: case UDAT_TIMEZONE_RFC_FIELD:
        case UDAT_TIMEZONE_SPECIAL_FIELD: case UDAT_TIMEZONE_ISO_FIELD:
        case UDAT_TIMEZONE_ISO_LOCAL_FIELD: return "timeZoneName";
        default: return "literal";
    }
}
static const char *number_part(int32_t id) {
    switch (id) {
#if U_ICU_VERSION_MAJOR_NUM >= 71
        case UNUM_APPROXIMATELY_SIGN_FIELD: return "approximatelySign";
#endif
        case UNUM_EXPONENT_SYMBOL_FIELD: return "exponentSeparator";
        case UNUM_EXPONENT_SIGN_FIELD: return "exponentMinusSign";
        case UNUM_EXPONENT_FIELD: return "exponentInteger";
        case UNUM_COMPACT_FIELD: return "compact";
        case UNUM_INTEGER_FIELD: return "integer";
        case UNUM_FRACTION_FIELD: return "fraction";
        case UNUM_DECIMAL_SEPARATOR_FIELD: return "decimal";
        case UNUM_GROUPING_SEPARATOR_FIELD: return "group";
        case UNUM_CURRENCY_FIELD: return "currency";
        case UNUM_MEASURE_UNIT_FIELD: return "unit";
        case UNUM_PERCENT_FIELD: return "percentSign";
        case UNUM_SIGN_FIELD: return "minusSign";
        default: return "literal";
    }
}

static json_object *parts(UFieldPositionIterator *it, const UChar *s, int32_t n,
                          UErrorCode status, gboolean date) {
    if (!it || U_FAILURE(status) || n < 0) return NULL;
    g_autofree int32_t *fields = g_new(int32_t, n);
    for (int32_t i = 0; i < n; i++) fields[i] = -1;
    int32_t a, b, field;
    while ((field = ufieldpositer_next(it, &a, &b)) >= 0) {
        if (a < 0 || b > n) return NULL;
        // The integer field contains grouping separators. Preserve the
        // more specific field regardless of ICU's iteration order.
        for (int32_t i = a; i < b; i++)
            if (date || field != UNUM_INTEGER_FIELD || fields[i] < 0) fields[i] = field;
    }
    json_object *out = json_object_new_array();
    for (int32_t i = 0; i < n; ) {
        int32_t j = i + 1;
        while (j < n && fields[j] == fields[i]) j++;
        append_part(out, date ? date_part(fields[i]) : number_part(fields[i]), s+i, j-i);
        i = j;
    }
    return out;
}

static json_object *list_format(const char *loc, json_object *o, json_object *list) {
    if (!json_object_is_type(list, json_type_array)) return NULL;
    size_t n = json_object_array_length(list);
    if (n > G_MAXINT) return NULL;
    g_autoptr(GPtrArray) strings = g_ptr_array_new_with_free_func(g_free);
    g_autofree int32_t *lengths = g_new(int32_t, n);
    for (size_t i = 0; i < n; i++) {
        json_object *item = json_object_array_get_idx(list, i);
        if (!json_object_is_type(item, json_type_string)) return NULL;
        glong size;
        UChar *s = g_utf8_to_utf16(json_object_get_string(item), -1, NULL, &size, NULL);
        if (!s) return NULL;
        g_ptr_array_add(strings, s);
        lengths[i] = size;
    }
    const char *style = field(o, "style"), *type = field(o, "type");
    UListFormatterWidth width = !strcmp(style, "short") ? ULISTFMT_WIDTH_SHORT :
        !strcmp(style, "narrow") ? ULISTFMT_WIDTH_NARROW : ULISTFMT_WIDTH_WIDE;
    UListFormatterType kind = !strcmp(type, "unit") ? ULISTFMT_TYPE_UNITS :
        !strcmp(type, "disjunction") ? ULISTFMT_TYPE_OR : ULISTFMT_TYPE_AND;
    UErrorCode status = U_ZERO_ERROR;
    UListFormatter *fmt = ulistfmt_openForType(loc, kind, width, &status);
    if (!fmt) return NULL;
    UFormattedList *res = ulistfmt_openResult(&status);
    UConstrainedFieldPosition *pos = ucfpos_open(&status);
    json_object *out = NULL;
    if (U_SUCCESS(status)) {
        ulistfmt_formatStringsToResult(fmt, (const UChar *const *)strings->pdata, lengths, n, res, &status);
        const UFormattedValue *value = ulistfmt_resultAsValue(res, &status);
        ucfpos_constrainCategory(pos, UFIELD_CATEGORY_LIST, &status);
        int32_t size = 0;
        const UChar *s = ufmtval_getString(value, &size, &status);
        out = json_object_new_array();
        while (ufmtval_nextPosition(value, pos, &status)) {
            int32_t start = 0, end = 0;
            ucfpos_getIndexes(pos, &start, &end, &status);
            if (U_FAILURE(status) || start < 0 || end > size || end < start) break;
            const char *type = ucfpos_getField(pos, &status) == ULISTFMT_ELEMENT_FIELD ? "element" : "literal";
            append_part(out, type, s + start, end - start);
        }
    }
    if (pos) ucfpos_close(pos);
    if (res) ulistfmt_closeResult(res);
    ulistfmt_close(fmt);
    if (U_FAILURE(status)) { if (out) json_object_put(out); return NULL; }
    return out;
}

#if U_ICU_VERSION_MAJOR_NUM < 71
static json_object *number(const char *loc, json_object *o, const char *input) {
    // Ask the caller for the options consumed by the legacy formatter.
    if (!json_object_object_get(o, "style")) return json_object_new_boolean(FALSE);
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
    json_object *result;
    if (json_object_get_boolean(json_object_object_get(o, "parts"))) {
        UChar check[2048];
        UFieldPositionIterator *it = ufieldpositer_open(&status);
        int32_t m = unum_formatDoubleForFields(fmt, g_ascii_strtod(input, NULL), check, G_N_ELEMENTS(check), it, &status);
        // Keep decimal precision. A double may lose digits of a BigInt.
        result = U_SUCCESS(status) && n == m && !memcmp(buf, check, n * sizeof(UChar))
            ? parts(it, buf, n, status, FALSE) : NULL;
        if (it) ufieldpositer_close(it);
    } else result = formatted(buf, n, status);
    unum_close(fmt);
    return result;
}

#endif

static UDateFormatStyle date_style(const char *style) {
    if (!strcmp(style, "short")) return UDAT_SHORT;
    if (!strcmp(style, "medium")) return UDAT_MEDIUM;
    if (!strcmp(style, "long")) return UDAT_LONG;
    if (!strcmp(style, "full")) return UDAT_FULL;
    return UDAT_NONE;
}

// Use the pattern chosen by ICU for both JS resolvedOptions and formatting.
// Intervals use its skeleton so they select the same fields as single dates.
static json_object *date_pattern(const char *loc, json_object *o) {
    UDateFormatStyle day = date_style(field(o, "dateStyle"));
    UDateFormatStyle time = date_style(field(o, "timeStyle"));
    UErrorCode status = U_ZERO_ERROR;
    UChar pattern[512], skel[256];
    int32_t n;
    UDateTimePatternGenerator *gen = udatpg_open(loc, &status);
    if (!gen) return NULL;
    if (day != UDAT_NONE || time != UDAT_NONE) {
        UDateFormat *fmt = udat_open(time, day, loc, NULL, 0, NULL, 0, &status);
        if (!fmt) { udatpg_close(gen); return NULL; }
        n = udat_toPattern(fmt, FALSE, pattern, G_N_ELEMENTS(pattern), &status);
        udat_close(fmt);
    } else {
        g_autofree UChar *skeleton = g_utf8_to_utf16(field(o, "skeleton"), -1, NULL, NULL, NULL);
        if (!skeleton) { udatpg_close(gen); return NULL; }
        n = udatpg_getBestPatternWithOptions(gen, skeleton, -1, UDATPG_MATCH_HOUR_FIELD_LENGTH,
                                             pattern, G_N_ELEMENTS(pattern), &status);
    }
    int32_t k = udatpg_getSkeleton(gen, pattern, n, skel, G_N_ELEMENTS(skel), &status);
    udatpg_close(gen);
    if (U_FAILURE(status) || n <= 0 || k <= 0) return NULL;
    json_object *out = json_object_new_object();
    json_object_object_add(out, "pattern", formatted(pattern, n, status));
    json_object_object_add(out, "skeleton", formatted(skel, k, status));
    return out;
}

// ECMAScript dates use proleptic Gregorian rules across the full Temporal range.
static void date_calendar(UCalendar *cal, UErrorCode *status) {
    const char *type = ucal_getType(cal, status);
    if (type && (!strcmp(type, "gregorian") || !strcmp(type, "iso8601")))
        ucal_setGregorianChange(cal, -1e20, status);
}

static void copy_symbol_table(UDateFormat *dst, UDateFormat *src, UDateFormatSymbolType kind) {
    UErrorCode st = U_ZERO_ERROR;
    int32_t count = udat_countSymbols(src, kind);
    for (int32_t i = 0; i < count; i++) {
        UChar sym[128];
        st = U_ZERO_ERROR;
        int32_t len = udat_getSymbols(src, kind, i, sym, G_N_ELEMENTS(sym), &st);
        if (U_SUCCESS(st) && len > 0) udat_setSymbols(dst, kind, i, sym, len, &st);
    }
}

static void fill_iso_months(UDateFormat *fmt, const char *loc) {
    if (udat_countSymbols(fmt, UDAT_MONTHS) > 0) return;
    UErrorCode st = U_ZERO_ERROR;
    char greg[ULOC_FULLNAME_CAPACITY];
    g_strlcpy(greg, loc, sizeof greg);
    char *ca = strstr(greg, "calendar=iso8601");
    if (ca) {
        g_autofree char *prefix = g_strndup(greg, (gsize)(ca - greg));
        g_snprintf(greg, sizeof greg, "%scalendar=gregorian%s", prefix, ca + 16);
    } else if ((ca = strstr(greg, "-ca-iso8601"))) {
        g_autofree char *prefix = g_strndup(greg, (gsize)(ca - greg));
        g_snprintf(greg, sizeof greg, "%s-ca-gregory%s", prefix, ca + 11);
    } else {
        g_strlcat(greg, "@calendar=gregorian", sizeof greg);
    }
    UDateFormat *ref = udat_open(UDAT_NONE, UDAT_LONG, greg, NULL, 0, NULL, 0, &st);
    if (!ref) return;
    static const UDateFormatSymbolType kinds[] = {
        UDAT_MONTHS, UDAT_SHORT_MONTHS, UDAT_NARROW_MONTHS,
        UDAT_STANDALONE_MONTHS, UDAT_STANDALONE_SHORT_MONTHS, UDAT_STANDALONE_NARROW_MONTHS,
    };
    for (size_t i = 0; i < G_N_ELEMENTS(kinds); i++) copy_symbol_table(fmt, ref, kinds[i]);
    udat_close(ref);
}

static void copy_era_symbol(UDateFormat *fmt, UDateFormatSymbolType kind, int32_t from, int32_t to) {
    UErrorCode st = U_ZERO_ERROR;
    UChar sym[64];
    int32_t len = udat_getSymbols(fmt, kind, from, sym, G_N_ELEMENTS(sym), &st);
    if (U_SUCCESS(st) && len > 0) udat_setSymbols(fmt, kind, to, sym, len, &st);
}

static void set_era_ascii(UDateFormat *fmt, UDateFormatSymbolType kind, int32_t index, const char *text) {
    UErrorCode st = U_ZERO_ERROR;
    UChar sym[32];
    int32_t len = 0;
    while (text[len] && len < 32) { sym[len] = (UChar)(unsigned char)text[len]; len++; }
    udat_setSymbols(fmt, kind, index, sym, len, &st);
}

static json_object *date(const char *loc, json_object *o, double input) {
    UErrorCode status = U_ZERO_ERROR;
    g_autofree UChar *tz = g_utf8_to_utf16(field(o, "timeZone"), -1, NULL, NULL, NULL);
    g_autofree UChar *pattern = g_utf8_to_utf16(field(o, "pattern"), -1, NULL, NULL, NULL);
    if (!tz || !pattern || !*pattern) return NULL;
    UChar buf[512];
    UDateFormat *fmt = udat_open(UDAT_PATTERN, UDAT_PATTERN, loc, tz, -1, pattern, -1, &status);
    if (!fmt) return NULL;
    const UCalendar *calendar = udat_getCalendar(fmt);
    const char *type = calendar ? ucal_getType(calendar, &status) : NULL;
    if (type && (!strcmp(type, "gregorian") || !strcmp(type, "iso8601"))) {
        UCalendar *cal = ucal_clone(calendar, &status);
        if (cal) {
            date_calendar(cal, &status);
            if (U_SUCCESS(status)) udat_setCalendar(fmt, cal);
            ucal_close(cal);
        }
        if (!strcmp(type, "iso8601")) fill_iso_months(fmt, loc);
    } else if (type && (!strcmp(type, "coptic") || g_str_has_prefix(type, "islamic"))) {
        UErrorCode cst = U_ZERO_ERROR;
        UCalendar *cal = ucal_clone(calendar, &cst);
        if (cal && U_SUCCESS(cst)) {
            ucal_setMillis(cal, input, &cst);
            if (U_SUCCESS(cst)) {
                if (!strcmp(type, "coptic") && ucal_get(cal, UCAL_ERA, &cst) == 0 && U_SUCCESS(cst)) {
                    copy_era_symbol(fmt, UDAT_ERAS, 1, 0);
                    copy_era_symbol(fmt, UDAT_ERA_NAMES, 1, 0);
                } else if (g_str_has_prefix(type, "islamic") && ucal_get(cal, UCAL_EXTENDED_YEAR, &cst) <= 0 && U_SUCCESS(cst)) {
                    set_era_ascii(fmt, UDAT_ERA_NAMES, 0, "Before Hijra");
                    set_era_ascii(fmt, UDAT_ERAS, 0, "BH");
                }
            }
        }
        if (cal) ucal_close(cal);
    }
    gboolean split = json_object_get_boolean(json_object_object_get(o, "parts"));
    UFieldPositionIterator *it = split ? ufieldpositer_open(&status) : NULL;
    int32_t n = udat_formatForFields(fmt, input, buf, G_N_ELEMENTS(buf), it, &status);
    json_object *result = split ? parts(it, buf, n, status, TRUE) : formatted(buf, n, status);
    if (it) ufieldpositer_close(it);
    udat_close(fmt);
    return result;
}

static json_object *case_map(const char *loc, json_object *arg, gboolean upper) {
    UErrorCode status = U_ZERO_ERROR;
    UCaseMap *map = ucasemap_open(loc, 0, &status);
    if (!map) return NULL;
    const char *input = json_object_get_string(arg);
    int32_t len = json_object_get_string_len(arg);
    char small[512];
    g_autofree char *large = NULL;
    int32_t (*convert)(const UCaseMap *, char *, int32_t, const char *, int32_t, UErrorCode *) =
        upper ? ucasemap_utf8ToUpper : ucasemap_utf8ToLower;
    int32_t n = convert(map, small, sizeof(small), input, len, &status);
    if (status == U_BUFFER_OVERFLOW_ERROR && n > 0) {
        status = U_ZERO_ERROR;
        large = g_malloc(n);
        n = convert(map, large, n, input, len, &status);
    }
    ucasemap_close(map);
    return U_SUCCESS(status) && n >= 0 ? json_object_new_string_len(large ? large : small, n) : NULL;
}

static json_object *segments(const char *loc, const char *granularity, json_object *text, json_object *position) {
    UBreakIteratorType kind = UBRK_CHARACTER;
    if (!strcmp(granularity, "word")) kind = UBRK_WORD;
    if (!strcmp(granularity, "line")) kind = UBRK_LINE;
    if (!strcmp(granularity, "sentence")) kind = UBRK_SENTENCE;
    int32_t len = json_object_get_string_len(text), units = 0;
    g_autofree UChar *utf16 = g_new(UChar, len + 1);
    UErrorCode status = U_ZERO_ERROR;
    u_strFromUTF8(utf16, len + 1, &units, json_object_get_string(text), len, &status);
    UBreakIterator *it = ubrk_open(kind, loc, utf16, units, &status);
    if (!it) return NULL;
    json_object *list = json_object_new_array();
    // A caret asks about one UTF-16 position. Do not materialize a list
    // of all the other boundaries in the paragraph.
    if (position) {
        int32_t index = json_object_get_int(position);
        if (index >= 0 && index < units) {
            int32_t end = ubrk_following(it, index);
            int32_t start = ubrk_previous(it);
            json_object_array_add(list, json_object_new_int(start));
            json_object_array_add(list, json_object_new_int(end));
        }
        ubrk_close(it);
        return list;
    }
    int32_t start = ubrk_first(it), end;
    while ((end = ubrk_next(it)) != UBRK_DONE) {
        if (kind == UBRK_LINE) {
            json_object_array_add(list, json_object_new_int(end));
            continue;
        }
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

#if U_ICU_VERSION_MAJOR_NUM >= 71
// ICU reports field positions and which endpoint contributed each span
// independently. Group separators can also overlap an integer field.
static json_object *value_parts(const UFormattedValue *v, json_object *o,
                                gboolean date, const char *unit, UErrorCode status) {
    if (!v || U_FAILURE(status)) return NULL;
    int32_t n = 0;
    const UChar *s = ufmtval_getString(v, &n, &status);
    if (!s || U_FAILURE(status)) return NULL;
    if (!json_object_get_boolean(json_object_object_get(o, "parts"))) return formatted(s, n, status);
    g_autofree int32_t *fields = g_new(int32_t, n);
    g_autofree guint8 *source = g_new0(guint8, n);
    for (int32_t i = 0; i < n; i++) fields[i] = -1;
    UConstrainedFieldPosition *pos = ucfpos_open(&status);
    if (!pos) return NULL;
    while (ufmtval_nextPosition(v, pos, &status)) {
        int32_t category = ucfpos_getCategory(pos, &status);
        int32_t id = ucfpos_getField(pos, &status);
        int32_t start = 0, end = 0;
        ucfpos_getIndexes(pos, &start, &end, &status);
        if (U_FAILURE(status) || start < 0 || end > n) { status = U_INTERNAL_PROGRAM_ERROR; break; }
        if (category == (date ? UFIELD_CATEGORY_DATE_INTERVAL_SPAN : UFIELD_CATEGORY_NUMBER_RANGE_SPAN)) {
            for (int32_t i = start; i < end; i++) source[i] = id == 0 ? 1 : 2;
        } else if (category == (date ? UFIELD_CATEGORY_DATE : UFIELD_CATEGORY_NUMBER)) {
            for (int32_t i = start; i < end; i++)
                if (date || id != UNUM_INTEGER_FIELD || fields[i] < 0) fields[i] = id;
        }
    }
    ucfpos_close(pos);
    if (U_FAILURE(status)) return NULL;
    json_object *out = json_object_new_array();
    for (int32_t i = 0; i < n; ) {
        int32_t j = i + 1;
        while (j < n && fields[j] == fields[i] && (!date || source[j] == source[i])) j++;
        if (!date && !unit) {
            for (int32_t k = i+1; k < j; k++) {
                if (source[k] != source[i]) { source[i] = 0; break; }
            }
        }
        const char *type = date ? date_part(fields[i]) : number_part(fields[i]);
        if (!date && fields[i] == UNUM_SIGN_FIELD && (s[i] == '+' || s[i] == 0xff0b)) type = "plusSign";
        append_part(out, type, s+i, j-i);
        json_object *part = json_object_array_get_idx(out, json_object_array_length(out)-1);
        if (!unit) {
            const char *origin = source[i] == 1 ? "startRange" : source[i] == 2 ? "endRange" : "shared";
            json_object_object_add(part, "source", json_object_new_string(origin));
        } else if (*unit && fields[i] >= 0) json_object_object_add(part, "unit", json_object_new_string(unit));
        i = j;
    }
    return out;
}

static json_object *relative_time(const char *loc, json_object *o, double value, const char *unit) {
    static const char *units[] = {"year","quarter","month","week","day","hour","minute","second"};
    unsigned i = 0;
    while (i < G_N_ELEMENTS(units) && strcmp(unit, units[i])) i++;
    if (i == G_N_ELEMENTS(units)) return NULL;
    const char *style = field(o, "style");
    UErrorCode status = U_ZERO_ERROR;
    // Honor CLDR minimumGroupingDigits (e.g. Polish groups 10,000 but not 1,000).
    UNumberFormat *number = unum_open(UNUM_DECIMAL, NULL, 0, loc, NULL, &status);
    if (!number) return NULL;
    unum_setAttribute(number, UNUM_MINIMUM_GROUPING_DIGITS, UNUM_MINIMUM_GROUPING_DIGITS_AUTO);
    URelativeDateTimeFormatter *fmt = ureldatefmt_open(loc, number,
        !strcmp(style, "short") ? UDAT_STYLE_SHORT : !strcmp(style, "narrow") ? UDAT_STYLE_NARROW : UDAT_STYLE_LONG,
        UDISPCTX_CAPITALIZATION_NONE, &status);
    if (!fmt) return NULL;
    UFormattedRelativeDateTime *res = ureldatefmt_openResult(&status);
    json_object *out = NULL;
    if (res) {
        URelativeDateTimeUnit kind = (URelativeDateTimeUnit)(UDAT_REL_UNIT_YEAR+i);
        if (!strcmp(field(o, "numeric"), "auto")) ureldatefmt_formatToResult(fmt, value, kind, res, &status);
        else ureldatefmt_formatNumericToResult(fmt, value, kind, res, &status);
        const UFormattedValue *v = ureldatefmt_resultAsValue(res, &status);
        out = value_parts(v, o, FALSE, unit, status);
        ureldatefmt_closeResult(res);
    }
    ureldatefmt_close(fmt);
    return out;
}

static json_object *date_range(const char *loc, json_object *o, double a, double b) {
    g_autofree UChar *skeleton = g_utf8_to_utf16(field(o, "skeleton"), -1, NULL, NULL, NULL);
    g_autofree UChar *tz = g_utf8_to_utf16(field(o, "timeZone"), -1, NULL, NULL, NULL);
    UErrorCode status = U_ZERO_ERROR;
    char fmt_loc[ULOC_FULLNAME_CAPACITY];
    const char *use_loc = loc;
    const char *ca = strstr(loc, "calendar=iso8601");
    if (ca) {
        g_autofree char *prefix = g_strndup(loc, (gsize)(ca - loc));
        g_snprintf(fmt_loc, sizeof fmt_loc, "%scalendar=gregorian%s", prefix, ca + 16);
        use_loc = fmt_loc;
    } else if ((ca = strstr(loc, "-ca-iso8601"))) {
        g_autofree char *prefix = g_strndup(loc, (gsize)(ca - loc));
        g_snprintf(fmt_loc, sizeof fmt_loc, "%s-ca-gregory%s", prefix, ca + 11);
        use_loc = fmt_loc;
    }
    UDateIntervalFormat *fmt = udtitvfmt_open(use_loc, skeleton, -1, tz, -1, &status);
    if (!fmt) return NULL;
    UFormattedDateInterval *res = udtitvfmt_openResult(&status);
    json_object *out = NULL;
    if (res) {
        UCalendar *from = ucal_open(tz, -1, use_loc, UCAL_DEFAULT, &status);
        if (from) {
            date_calendar(from, &status);
            UCalendar *to = ucal_clone(from, &status);
            if (to) {
                ucal_setMillis(from, a, &status);
                ucal_setMillis(to, b, &status);
                udtitvfmt_formatCalendarToResult(fmt, from, to, res, &status);
                ucal_close(to);
            }
            ucal_close(from);
        }
        const UFormattedValue *v = udtitvfmt_resultAsValue(res, &status);
        // When the requested fields agree, ICU's interval pattern may
        // still spell dates differently. Reuse the single-date pattern.
        UConstrainedFieldPosition *pos = ucfpos_open(&status);
        if (v && pos) {
            ucfpos_constrainCategory(pos, UFIELD_CATEGORY_DATE_INTERVAL_SPAN, &status);
            if (ufmtval_nextPosition(v, pos, &status))
                out = value_parts(v, o, TRUE, NULL, status);
            else if (U_SUCCESS(status)) {
                out = date(loc, o, a);
                if (out && json_object_is_type(out, json_type_array))
                    for (size_t i = 0; i < json_object_array_length(out); i++)
                        json_object_object_add(json_object_array_get_idx(out, i), "source", json_object_new_string("shared"));
            }
        }
        if (pos) ucfpos_close(pos);
        udtitvfmt_closeResult(res);
    }
    udtitvfmt_close(fmt);
    return out;
}

// A page usually formats many distinct values with one formatter.
// Keep one compiled skeleton per service thread. No per-page keys or
// formatted values are retained, and changing the locale replaces it.
typedef struct {
    char *locale, *skeleton;
    UNumberFormatter *format;
} NumberFormatter;

static void close_number_formatter(gpointer data) {
    NumberFormatter *f = data;
    unumf_close(f->format);
    g_free(f->locale);
    g_free(f->skeleton);
    g_free(f);
}

static const UNumberFormatter *number_formatter(const char *loc, const char *spec, UErrorCode *status) {
    static GPrivate last = G_PRIVATE_INIT(close_number_formatter);
    NumberFormatter *f = g_private_get(&last);
    if (f && !strcmp(loc, f->locale) && !strcmp(spec, f->skeleton)) return f->format;
    g_autofree UChar *skeleton = g_utf8_to_utf16(spec, -1, NULL, NULL, NULL);
    if (!skeleton) return NULL;
    UNumberFormatter *fmt = unumf_openForSkeletonAndLocale(skeleton, -1, loc, status);
    if (U_FAILURE(*status) || !fmt) {
        if (fmt) unumf_close(fmt);
        return NULL;
    }
    f = g_new(NumberFormatter, 1);
    f->format = fmt;
    f->locale = g_strdup(loc);
    f->skeleton = g_strdup(spec);
    g_private_replace(&last, f);
    return fmt;
}

// Single values use the same ICU precision and field positions as ranges.
// Do not round a BigInt to a double to find the start/end of its fields.
static json_object *format_number(const char *loc, json_object *o, const char *input, gboolean plural) {
    UErrorCode status = U_ZERO_ERROR;
    const UNumberFormatter *fmt = number_formatter(loc, field(o, "skeleton"), &status);
    if (!fmt) return NULL;
    UFormattedNumber *res = unumf_openResult(&status);
    json_object *out = NULL;
    if (res) {
        unumf_formatDecimal(fmt, input, (int32_t)strlen(input), res, &status);
        if (plural) {
            UPluralType type = !strcmp(field(o, "type"), "ordinal") ? UPLURAL_TYPE_ORDINAL : UPLURAL_TYPE_CARDINAL;
            UPluralRules *rules = uplrules_openForType(loc, type, &status);
            if (rules) {
                UChar buf[32];
                int32_t n = uplrules_selectFormatted(rules, res, buf, G_N_ELEMENTS(buf), &status);
                out = formatted(buf, n, status);
                uplrules_close(rules);
            }
        } else {
            const UFormattedValue *v = unumf_resultAsValue(res, &status);
            out = value_parts(v, o, FALSE, "", status);
        }
        unumf_closeResult(res);
    }
    return out;
}

static json_object *number_batch(const char *loc, json_object *o, json_object *input) {
    if (!json_object_is_type(input, json_type_array)) return NULL;
    size_t n = json_object_array_length(input);
    if (n > 2048) return NULL;
    UErrorCode status = U_ZERO_ERROR;
    const UNumberFormatter *fmt = number_formatter(loc, field(o, "skeleton"), &status);
    if (!fmt) return NULL;
    UFormattedNumber *res = unumf_openResult(&status);
    if (!res) return NULL;
    json_object *out = json_object_new_array();
    for (size_t i = 0; i < n; i++) {
        json_object *value = json_object_array_get_idx(input, i);
        if (!json_object_is_type(value, json_type_string) || json_object_get_string_len(value) > 32) goto fail;
        unumf_formatDecimal(fmt, json_object_get_string(value), json_object_get_string_len(value), res, &status);
        const UFormattedValue *v = unumf_resultAsValue(res, &status);
        json_object *label = value_parts(v, o, FALSE, "", status);
        if (!label) goto fail;
        json_object_array_add(out, label);
    }
    unumf_closeResult(res);
    return out;
fail:
    unumf_closeResult(res);
    json_object_put(out);
    return NULL;
}

static json_object *number_range(const char *loc, json_object *o, const char *a, const char *b, gboolean plural) {
    g_autofree UChar *skeleton = g_utf8_to_utf16(field(o, "skeleton"), -1, NULL, NULL, NULL);
    UErrorCode status = U_ZERO_ERROR;
    // ICU distinguishes opposite signs even when signDisplay suppresses
    // them. Use the approximate form when the displayed values coincide.
    if (!plural && ((*a == '-') != (*b == '-')) && strstr(field(o, "skeleton"), "sign-")) {
        json_object *plain = json_object_new_object();
        json_object_object_add(plain, "skeleton", json_object_get(json_object_object_get(o, "skeleton")));
        json_object *left = format_number(loc, plain, a, FALSE);
        json_object *right = format_number(loc, plain, b, FALSE);
        if (left && right && json_object_equal(left, right)) b = a;
        if (left) json_object_put(left);
        if (right) json_object_put(right);
        json_object_put(plain);
    }
    UNumberRangeFormatter *fmt = unumrf_openForSkeletonWithCollapseAndIdentityFallback(skeleton, -1,
        UNUM_RANGE_COLLAPSE_AUTO, UNUM_IDENTITY_FALLBACK_APPROXIMATELY, loc, NULL, &status);
    if (!fmt) return NULL;
    UFormattedNumberRange *res = unumrf_openResult(&status);
    json_object *out = NULL;
    if (res) {
        unumrf_formatDecimalRange(fmt, a, (int32_t)strlen(a), b, (int32_t)strlen(b), res, &status);
        if (plural) {
            UPluralType type = !strcmp(field(o, "type"), "ordinal") ? UPLURAL_TYPE_ORDINAL : UPLURAL_TYPE_CARDINAL;
            UPluralRules *rules = uplrules_openForType(loc, type, &status);
            if (rules) {
                UChar buf[32];
                int32_t n = uplrules_selectForRange(rules, res, buf, G_N_ELEMENTS(buf), &status);
                out = formatted(buf, n, status);
                uplrules_close(rules);
            }
        } else {
            const UFormattedValue *v = unumrf_resultAsValue(res, &status);
            out = value_parts(v, o, FALSE, NULL, status);
        }
        unumrf_closeResult(res);
    }
    unumrf_close(fmt);
    return out;
}
#endif

static json_object *display_name(const char *loc, json_object *o, const char *code) {
    const char *type = field(o, "type"), *style = field(o, "style");
    UErrorCode status = U_ZERO_ERROR;
    UChar buf[1024];
    int32_t n = 0;
    if (!strcmp(type, "dateTimeField")) {
        static const char *names[] = {"era", "year", "quarter", "month", "weekOfYear",
            "", "weekday", "", "", "day", "dayPeriod", "hour", "minute", "second", "", "timeZoneName"};
        UDateTimePGDisplayWidth width = !strcmp(style, "short") ? UDATPG_ABBREVIATED :
            !strcmp(style, "narrow") ? UDATPG_NARROW : UDATPG_WIDE;
        for (size_t i = 0; i < G_N_ELEMENTS(names); ++i) {
            if (!*names[i] || strcmp(names[i], code)) continue;
            UDateTimePatternGenerator *p = udatpg_open(loc, &status);
            if (!p) return NULL;
            n = udatpg_getFieldDisplayName(p, (UDateTimePatternField)i, width, buf, G_N_ELEMENTS(buf), &status);
            udatpg_close(p);
            return formatted(buf, n, status);
        }
        return NULL;
    }
    if (!strcmp(type, "currency")) {
        UChar iso[4];
        u_strFromUTF8(iso, 4, NULL, code, -1, &status);
        if (U_FAILURE(status) || strlen(code) != 3) return NULL;
        const UChar *s = ucurr_getName(iso, loc, UCURR_LONG_NAME, NULL, &n, &status);
        if (!s || (n == 3 && !u_strncmp(iso, s, 3))) return json_object_new_string("");
        return formatted(s, n, status);
    }
    UDisplayContext contexts[] = {
        !strcmp(field(o, "languageDisplay"), "dialect") ? UDISPCTX_DIALECT_NAMES : UDISPCTX_STANDARD_NAMES,
        !strcmp(style, "long") ? UDISPCTX_LENGTH_FULL : UDISPCTX_LENGTH_SHORT,
        UDISPCTX_NO_SUBSTITUTE
    };
    ULocaleDisplayNames *names = uldn_openForContext(loc, contexts, G_N_ELEMENTS(contexts), &status);
    if (!names) return NULL;
    if (!strcmp(type, "region"))
        n = uldn_regionDisplayName(names, code, buf, G_N_ELEMENTS(buf), &status);
    else if (!strcmp(type, "script"))
        n = uldn_scriptDisplayName(names, code, buf, G_N_ELEMENTS(buf), &status);
    else if (!strcmp(type, "calendar")) {
        const char *key = uloc_toLegacyType("calendar", code);
        n = uldn_keyValueDisplayName(names, "calendar", key ? key : code, buf, G_N_ELEMENTS(buf), &status);
    } else {
        char id[ULOC_FULLNAME_CAPACITY];
        int32_t used = 0;
        uloc_forLanguageTag(code, id, sizeof id, &used, &status);
        if (status != U_ZERO_ERROR || (size_t)used != strlen(code)) { uldn_close(names); return NULL; }
        n = uldn_localeDisplayName(names, id, buf, G_N_ELEMENTS(buf), &status);
    }
    uldn_close(names);
    if (status == U_ILLEGAL_ARGUMENT_ERROR || status == U_MISSING_RESOURCE_ERROR)
        return json_object_new_string("");
    return formatted(buf, n, status);
}

// Lookup truncates subtags, while ICU may also infer a script, e.g. zh-TW
// matches zh-Hant-TW. Preserve the requested spelling in the latter case.
static gboolean collator_locale(const char *loc, char *base, UErrorCode *status) {
    uloc_getBaseName(loc, base, ULOC_FULLNAME_CAPACITY, status);
    if (U_FAILURE(*status)) return FALSE;
    while (*base) {
        for (int32_t i = 0; i < ucol_countAvailable(); ++i) {
            const char *available = ucol_getAvailable(i);
            if (!strcmp(base, available)) return TRUE;
            const char *script = strchr(available, '_');
            if (script && strlen(script) > 5 && script[5] == '_' &&
                (size_t)(script - available) == strcspn(base, "_") &&
                !strncmp(base, available, script - available) && !strcmp(base + (script - available), script + 5)) return TRUE;
        }
        char *end = strrchr(base, '_');
        if (!end) break;
        *end = '\0';
    }
    g_strlcpy(base, "en_US", ULOC_FULLNAME_CAPACITY);
    return FALSE;
}

// Only the three relevant Unicode extensions participate in collation.
// Other ICU keywords must not override sensitivity or punctuation.
typedef struct {
    char locale[ULOC_FULLNAME_CAPACITY];
    char name[ULOC_FULLNAME_CAPACITY];
    UCollator *value;
    char *key;
    char requested[ULOC_FULLNAME_CAPACITY];
} Collation;

static gboolean open_collator(Collation *c, const char *loc, json_object *o, UErrorCode *status) {
    char id[ULOC_FULLNAME_CAPACITY], co[ULOC_FULLNAME_CAPACITY] = {0};
    char order[ULOC_FULLNAME_CAPACITY] = {0}, num[ULOC_FULLNAME_CAPACITY] = {0};
    if (collator_locale(loc, id, status)) {
        uloc_getKeywordValue(loc, "collation", co, sizeof co, status);
        uloc_getKeywordValue(loc, "colcasefirst", order, sizeof order, status);
        uloc_getKeywordValue(loc, "colnumeric", num, sizeof num, status);
    }
    if (U_FAILURE(*status)) return FALSE;
    g_strlcpy(c->locale, id, sizeof c->locale);
    const char *want = field(o, "collation");
    const char *option = *want ? uloc_toLegacyType("co", want) : NULL;
    gboolean search = !strcmp(field(o, "usage"), "search");
    gboolean from_tag = FALSE, supported = FALSE;
    g_strlcpy(c->name, "default", sizeof c->name);
    UEnumeration *types = ucol_getKeywordValuesForLocale("collation", id, FALSE, status);
    if (!types) return FALSE;
    const char *type;
    gboolean first = TRUE;
    while ((type = uenum_next(types, NULL, status))) {
        if (strcmp(type, "standard") && strcmp(type, "search")) {
            if (first && !search) {
                const char *value = uloc_toUnicodeLocaleType("co", type);
                if (value) g_strlcpy(c->name, value, sizeof c->name);
            }
            if (!strcmp(type, co)) from_tag = TRUE;
            if (option && !g_ascii_strcasecmp(type, option)) supported = TRUE;
        }
        first = FALSE;
    }
    uenum_close(types);
    const char *selection = supported ? option : from_tag ? co : NULL;
    if (selection) {
        const char *value = uloc_toUnicodeLocaleType("co", selection);
        if (!search && value) g_strlcpy(c->name, value, sizeof c->name);
        // An overriding option changes the comparison but drops the
        // overridden extension from the reported locale.
        gboolean keep_tag = !supported || (!g_ascii_strcasecmp(co, option) && value && !strcmp(value, want));
        if (from_tag ? keep_tag : !search)
            uloc_setKeywordValue("collation", selection, c->locale, sizeof c->locale, status);
    }
    if (search || selection)
        uloc_setKeywordValue("collation", search ? "search" : selection, id, sizeof id, status);

    const char *kf = field(o, "caseFirst"), *kn = field(o, "numeric");
    if (!strcmp(order, "lower") || !strcmp(order, "upper") || !strcmp(order, "no")) {
        const char *v = !strcmp(order, "no") ? "false" : order;
        if (!*kf || !strcmp(kf, v)) {
            kf = v;
            uloc_setKeywordValue("colcasefirst", order, c->locale, sizeof c->locale, status);
        }
    }
    if (!strcmp(num, "yes") || !strcmp(num, "no")) {
        const char *v = !strcmp(num, "yes") ? "true" : "false";
        if (!*kn || !strcmp(kn, v)) {
            kn = v;
            uloc_setKeywordValue("colnumeric", num, c->locale, sizeof c->locale, status);
        }
    }
    UCollator *collator = ucol_open(id, status);
    if (!collator) return FALSE;
    ucol_setAttribute(collator, UCOL_NORMALIZATION_MODE, UCOL_ON, status);
    if (*kf) ucol_setAttribute(collator, UCOL_CASE_FIRST,
        !strcmp(kf, "upper") ? UCOL_UPPER_FIRST : !strcmp(kf, "lower") ? UCOL_LOWER_FIRST : UCOL_OFF, status);
    if (*kn) ucol_setAttribute(collator, UCOL_NUMERIC_COLLATION, !strcmp(kn, "true") ? UCOL_ON : UCOL_OFF, status);
    const char *punct = field(o, "ignorePunctuation");
    if (*punct) ucol_setAttribute(collator, UCOL_ALTERNATE_HANDLING,
        !strcmp(punct, "true") ? UCOL_SHIFTED : UCOL_NON_IGNORABLE, status);
    const char *s = field(o, "sensitivity");
    if (!strcmp(s, "base") || !strcmp(s, "case")) ucol_setStrength(collator, UCOL_PRIMARY);
    if (!strcmp(s, "accent")) ucol_setStrength(collator, UCOL_SECONDARY);
    if (!strcmp(s, "case")) ucol_setAttribute(collator, UCOL_CASE_LEVEL, UCOL_ON, status);
    if (U_FAILURE(*status)) { ucol_close(collator); return FALSE; }
    c->value = collator;
    return TRUE;
}

static void free_collator(void *ptr) {
    Collation *c = ptr;
    ucol_close(c->value);
    g_free(c->key);
    g_free(c);
}

static Collation *get_collator(const char *loc, json_object *o, UErrorCode *status) {
    static GPrivate previous = G_PRIVATE_INIT(free_collator);
    Collation *cached = g_private_get(&previous);
    const char *key = json_object_to_json_string_ext(o, JSON_C_TO_STRING_PLAIN);
    if (cached && !strcmp(cached->requested, loc) && !strcmp(cached->key, key)) return cached;
    Collation *c = g_new0(Collation, 1);
    if (!open_collator(c, loc, o, status)) { g_free(c); return NULL; }
    g_strlcpy(c->requested, loc, sizeof c->requested);
    c->key = g_strdup(key);
    g_private_replace(&previous, c);
    return c;
}

static json_object *collator_options(const Collation *config, json_object *o) {
    UErrorCode status = U_ZERO_ERROR;
    UCollator *c = config->value;
    char tag[ULOC_FULLNAME_CAPACITY];
    UColAttributeValue order = ucol_getAttribute(c, UCOL_CASE_FIRST, &status);
    const char *first = order == UCOL_UPPER_FIRST ? "upper" : order == UCOL_LOWER_FIRST ? "lower" : "false";
    gboolean numeric = ucol_getAttribute(c, UCOL_NUMERIC_COLLATION, &status) == UCOL_ON;
    gboolean punct = ucol_getAttribute(c, UCOL_ALTERNATE_HANDLING, &status) == UCOL_SHIFTED;
    uloc_toLanguageTag(config->locale, tag, sizeof tag, TRUE, &status);
    if (U_FAILURE(status)) return NULL;
    json_object *resolved = json_object_new_object();
    json_object_object_add(resolved, "locale", json_object_new_string(tag));
    json_object_object_add(resolved, "usage", json_object_new_string(field(o, "usage")));
    json_object_object_add(resolved, "sensitivity", json_object_new_string(field(o, "sensitivity")));
    json_object_object_add(resolved, "ignorePunctuation", json_object_new_boolean(punct));
    json_object_object_add(resolved, "collation", json_object_new_string(config->name));
    json_object_object_add(resolved, "numeric", json_object_new_boolean(numeric));
    json_object_object_add(resolved, "caseFirst", json_object_new_string(first));
    return resolved;
}

// The caller owns the strings. Return a permutation so a stable sort keeps
// the original code units, including distinct strings that collate equally.
typedef struct {
    const char *text;
    int32_t len;
    int32_t index;
} CollatedString;

static gint collated_compare(gconstpointer a, gconstpointer b, gpointer user) {
    const CollatedString *x = a, *y = b;
    const Collation *c = user;
    UErrorCode status = U_ZERO_ERROR;
    UCollationResult r = ucol_strcollUTF8(c->value, x->text, x->len, y->text, y->len, &status);
    return U_SUCCESS(status) && r != UCOL_EQUAL ? r : x->index - y->index;
}

static json_object *collator_order(Collation *c, json_object *values) {
    if (!json_object_is_type(values, json_type_array)) return NULL;
    size_t n = json_object_array_length(values);
    if (!n || n > 8192) return NULL;
    CollatedString *entries = g_new(CollatedString, n);
    for (size_t i = 0; i < n; ++i) {
        json_object *v = json_object_array_get_idx(values, i);
        if (!json_object_is_type(v, json_type_string)) { g_free(entries); return NULL; }
        entries[i] = (CollatedString){json_object_get_string(v), json_object_get_string_len(v), i};
    }
#if GLIB_CHECK_VERSION(2, 82, 0)
    g_sort_array(entries, n, sizeof *entries, collated_compare, c);
#else
    g_qsort_with_data(entries, n, sizeof *entries, collated_compare, c);
#endif
    json_object *out = json_object_new_array();
    for (size_t i = 0; i < n; ++i) json_object_array_add(out, json_object_new_int(entries[i].index));
    g_free(entries);
    return out;
}

static gboolean add_language_tag(json_object *result, const char *key, const char *loc, UErrorCode *status) {
    char value[ULOC_FULLNAME_CAPACITY];
    int32_t n = uloc_toLanguageTag(loc, value, sizeof value, TRUE, status);
    if (U_FAILURE(*status) || n >= (int32_t)sizeof value) return FALSE;
    json_object_object_add(result, key, json_object_new_string(value));
    return TRUE;
}

static json_object *locale_info(const char *loc) {
    char id[ULOC_FULLNAME_CAPACITY];
    UErrorCode status = U_ZERO_ERROR;
    json_object *result = json_object_new_object();
    int32_t len = uloc_getBaseName(loc, id, sizeof id, &status);
    if (U_FAILURE(status) || len >= (int32_t)sizeof id ||
        !add_language_tag(result, "baseName", id, &status)) goto fail;
    // Apply likely subtags only to the base. ICU 74 duplicates the
    // private-use suffix when expanding und-x-... as a whole.
    const char *suffix = strchr(loc, '@');
    for (int minimize = 0; minimize <= 1; ++minimize) {
        char adjusted[ULOC_FULLNAME_CAPACITY];
        UErrorCode likely = U_ZERO_ERROR;
        int32_t n = minimize ? uloc_minimizeSubtags(id, adjusted, sizeof adjusted, &likely)
                             : uloc_addLikelySubtags(id, adjusted, sizeof adjusted, &likely);
        // Keep the original locale if ICU cannot infer likely subtags,
        // for example for an unregistered eight-letter language.
        const char *tag = loc;
        if (U_SUCCESS(likely) && n < (int32_t)sizeof adjusted &&
            (!suffix || g_strlcat(adjusted, suffix, sizeof adjusted) < sizeof adjusted))
            tag = adjusted;
        if (!add_language_tag(result, minimize ? "min" : "max", tag, &status)) goto fail;
    }
    return result;
fail:
    json_object_put(result);
    return NULL;
}

static json_object *locale_list(UEnumeration *list, const char *key, UErrorCode status) {
    if (!list) return NULL;
    json_object *values = json_object_new_array();
    const char *s;
    while ((s = uenum_next(list, NULL, &status))) {
        if (key) {
            if (!strcmp(key, "co") && (!strcmp(s, "standard") || !strcmp(s, "search"))) continue;
            s = uloc_toUnicodeLocaleType(key, s);
            if (s && !strcmp(key, "ca") && (!strcmp(s, "islamic") || !strcmp(s, "islamic-rgsa"))) continue;
        }
        if (s) json_object_array_add(values, json_object_new_string(s));
    }
    uenum_close(list);
    if (U_FAILURE(status)) { json_object_put(values); return NULL; }
    return values;
}

static json_object *available_values(const char *key) {
    UErrorCode status = U_ZERO_ERROR;
    UEnumeration *list;
    if (!strcmp(key, "calendar")) {
        list = ucal_getKeywordValuesForLocale("calendar", "und", FALSE, &status);
        return locale_list(list, "ca", status);
    }
    if (!strcmp(key, "collation")) {
        list = ucol_getKeywordValues("collation", &status);
        return locale_list(list, "co", status);
    }
    if (!strcmp(key, "currency")) {
        list = ucurr_openISOCurrencies(UCURR_COMMON | UCURR_NON_DEPRECATED, &status);
        return locale_list(list, NULL, status);
    }
    if (!strcmp(key, "timeZone")) {
        list = ucal_openTimeZoneIDEnumeration(UCAL_ZONE_TYPE_CANONICAL, NULL, NULL, &status);
        if (!list) return NULL;
        json_object *zones = json_object_new_array();
        const char *name;
        while ((name = uenum_next(list, NULL, &status))) {
            // Fixed offsets have no geographical region. UTC is the primary
            // identifier for both Etc/UTC and Etc/GMT.
            if (g_str_has_prefix(name, "SystemV/") || !strcmp(name, "Etc/Unknown") ||
                !strcmp(name, "Etc/GMT")) continue;
            json_object_array_add(zones, json_object_new_string(!strcmp(name, "Etc/UTC") ? "UTC" : name));
        }
        uenum_close(list);
        if (U_FAILURE(status)) { json_object_put(zones); return NULL; }
        return zones;
    }
    if (!strcmp(key, "numberingSystem")) {
        list = unumsys_openAvailableNames(&status);
        if (!list) return NULL;
        json_object *out = json_object_new_array();
        const char *name;
        while ((name = uenum_next(list, NULL, &status))) {
            UNumberingSystem *system = unumsys_openByName(name, &status);
            if (!system) break;
            if (!unumsys_isAlgorithmic(system) && unumsys_getRadix(system) == 10)
                json_object_array_add(out, json_object_new_string(name));
            unumsys_close(system);
        }
        uenum_close(list);
        if (U_FAILURE(status)) { json_object_put(out); return NULL; }
        return out;
    }
    return NULL;
}

// Some ICU versions honor a region override but ignore a subdivision
// when choosing calendars. Use the subdivision's territory only if the
// locale has neither a region override nor an explicit country.
static const char *calendar_region(const char *loc, char adjusted[ULOC_FULLNAME_CAPACITY]) {
    char country[ULOC_COUNTRY_CAPACITY], sd[9];
    UErrorCode status = U_ZERO_ERROR;
    if (uloc_getCountry(loc, country, sizeof country, &status) ||
        uloc_getKeywordValue(loc, "rg", sd, sizeof sd, &status)) return loc;
    int32_t n = uloc_getKeywordValue(loc, "sd", sd, sizeof sd, &status);
    if (U_FAILURE(status) || n < 3 || n > 7) return loc;
    int prefix = g_ascii_isdigit(sd[0]) ? 3 : 2;
    if (n <= prefix || n > prefix + 4) return loc;
    for (int i = 0; i < prefix; ++i)
        if (prefix == 3 ? !g_ascii_isdigit(sd[i]) : !g_ascii_isalpha(sd[i])) return loc;
    memcpy(sd + prefix, "zzzz", 5);
    g_strlcpy(adjusted, loc, ULOC_FULLNAME_CAPACITY);
    n = uloc_setKeywordValue("rg", sd, adjusted, ULOC_FULLNAME_CAPACITY, &status);
    return U_SUCCESS(status) && n < ULOC_FULLNAME_CAPACITY ? adjusted : loc;
}

static json_object *locale_data(const char *loc, const char *method) {
    UErrorCode status = U_ZERO_ERROR;
    if (!strcmp(method, "localeInfo")) return locale_info(loc);
    if (!strcmp(method, "getCalendars")) {
        char adjusted[ULOC_FULLNAME_CAPACITY];
        UEnumeration *list = ucal_getKeywordValuesForLocale("calendar", calendar_region(loc, adjusted), TRUE, &status);
        return locale_list(list, "ca", status);
    }
    if (!strcmp(method, "getCollations")) {
        UEnumeration *list = ucol_getKeywordValuesForLocale("collation", loc, FALSE, &status);
        return locale_list(list, "co", status);
    }
    if (!strcmp(method, "getHourCycles")) {
        UDateTimePatternGenerator *gen = udatpg_open(loc, &status);
        if (!gen) return NULL;
        UDateFormatHourCycle cycle = udatpg_getDefaultHourCycle(gen, &status);
        udatpg_close(gen);
        if (U_FAILURE(status)) return NULL;
        const char *s = cycle == UDAT_HOUR_CYCLE_11 ? "h11" : cycle == UDAT_HOUR_CYCLE_12 ? "h12" :
            cycle == UDAT_HOUR_CYCLE_24 ? "h24" : "h23";
        json_object *result = json_object_new_array();
        json_object_array_add(result, json_object_new_string(s));
        return result;
    }
    if (!strcmp(method, "getNumberingSystems")) {
        UNumberingSystem *system = unumsys_open(loc, &status);
        if (!system) return NULL;
        json_object *result = json_object_new_array();
        json_object_array_add(result, json_object_new_string(unumsys_getName(system)));
        unumsys_close(system);
        return result;
    }
    if (!strcmp(method, "getTextInfo")) {
        json_object *result = json_object_new_object();
        char full[ULOC_FULLNAME_CAPACITY], script[ULOC_SCRIPT_CAPACITY];
        // Preserve an explicit unknown script. Likely-subtag expansion
        // replaces Zzzz with a language default.
        int32_t n = uloc_getScript(loc, script, sizeof script, &status);
        if (!n && U_SUCCESS(status)) {
            uloc_addLikelySubtags(loc, full, sizeof full, &status);
            n = uloc_getScript(full, script, sizeof script, &status);
        }
        if (n && U_SUCCESS(status)) {
            int32_t code = u_getPropertyValueEnum(UCHAR_SCRIPT, script);
            if (code > USCRIPT_INHERITED && code != USCRIPT_UNKNOWN &&
                code != USCRIPT_BRAILLE && uscript_getUsage(code) > USCRIPT_USAGE_UNKNOWN) {
                json_object_object_add(result, "direction", json_object_new_string(uscript_isRightToLeft(code) ? "rtl" : "ltr"));
            }
        }
        return result;
    }
    if (!strcmp(method, "getTimeZones")) {
        char region[ULOC_COUNTRY_CAPACITY];
        if (!uloc_getCountry(loc, region, sizeof region, &status) || U_FAILURE(status)) return NULL;
        UEnumeration *list = ucal_openTimeZoneIDEnumeration(UCAL_ZONE_TYPE_CANONICAL_LOCATION, region, NULL, &status);
        return locale_list(list, NULL, status);
    }
    if (!strcmp(method, "getWeekInfo")) {
        UCalendar *cal = ucal_open(NULL, 0, loc, UCAL_DEFAULT, &status);
        if (!cal) return NULL;
        json_object *result = json_object_new_object(), *weekend = json_object_new_array();
        int32_t start = ucal_getAttribute(cal, UCAL_FIRST_DAY_OF_WEEK);
        json_object_object_add(result, "firstDay", json_object_new_int(start == UCAL_SUNDAY ? 7 : start-1));
        for (int i = 1; i <= 7; ++i) {
            UCalendarDaysOfWeek day = (UCalendarDaysOfWeek)(i % 7 + 1);
            if (ucal_getDayOfWeekType(cal, day, &status) != UCAL_WEEKDAY)
                json_object_array_add(weekend, json_object_new_int(i));
        }
        ucal_close(cal);
        json_object_object_add(result, "weekend", weekend);
        if (U_FAILURE(status)) { json_object_put(result); return NULL; }
        return result;
    }
    return NULL;
}

#ifdef KS_ICU_ALIASES
void ks_locale_canonical(char *, size_t, UErrorCode *);
_Bool ks_plural_locale(const char *, UErrorCode *);
#endif

// Look up the closest supported parent before applying the nu keyword.
// ICU indexes some language-region pairs only under an explicit script.
static json_object *number_locale(const char *loc, gboolean plural) {
#ifndef KS_ICU_ALIASES
    (void)plural;
#endif
    UErrorCode status = U_ZERO_ERROR;
    char base[ULOC_FULLNAME_CAPACITY];
    uloc_getBaseName(loc, base, sizeof base, &status);
    if (U_FAILURE(status)) return NULL;
    while (*base) {
        gboolean found = FALSE;
#ifdef KS_ICU_ALIASES
        if (plural) {
            found = ks_plural_locale(base, &status);
            if (U_FAILURE(status)) return NULL;
        } else
#endif
        {
            for (int32_t i = 0; i < unum_countAvailable(); ++i) {
                const char *entry = unum_getAvailable(i);
                if (!strcmp(base, entry)) { found = TRUE; break; }
                const char *suffix = strchr(entry, '_');
                if (suffix && strlen(suffix) > 5 && suffix[5] == '_' &&
                    strcspn(base, "_") == (size_t)(suffix-entry) &&
                    !strncmp(entry, base, suffix-entry) && !strcmp(suffix+5, base+(suffix-entry))) {
                    found = TRUE;
                    break;
                }
            }
        }
        if (found) {
            char tag[ULOC_FULLNAME_CAPACITY];
            uloc_toLanguageTag(base, tag, sizeof tag, TRUE, &status);
            return status == U_ZERO_ERROR ? json_object_new_string(tag) : NULL;
        }
        char *end = strrchr(base, '_');
        if (!end) break;
        *end = 0;
    }
    return json_object_new_string("");
}

static int64_t days_from_civil(int64_t y, int64_t m, int64_t d) {
    y -= m <= 2;
    int64_t era = (y >= 0 ? y : y - 399) / 400;
    int64_t yoe = y - era * 400;
    int64_t doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
    int64_t doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    return era * 146097 + doe - 719468;
}

static void civil_from_days(int64_t z, int64_t *y, int64_t *m, int64_t *d) {
    z += 719468;
    int64_t era = (z >= 0 ? z : z - 146096) / 146097;
    int64_t doe = z - era * 146097;
    int64_t yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    *y = yoe + era * 400;
    int64_t doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    int64_t mp = (5 * doy + 2) / 153;
    *d = doy - (153 * mp + 2) / 5 + 1;
    *m = mp + (mp < 10 ? 3 : -9);
    *y += (*m <= 2);
}

static const char *icu_calendar_id(const char *cal) {
    if (!strcmp(cal, "gregory")) return "gregorian";
    if (!strcmp(cal, "ethioaa") || !strcmp(cal, "ethiopic-amete-alem")) return "ethiopic-amete-alem";
    if (!strcmp(cal, "islamicc")) return "islamic-civil";
    return cal;
}

static int32_t cal_eyr_offset(UCalendar *cal, const char *cal_id) {
    if (strcmp(cal_id, "chinese") && strcmp(cal_id, "dangi")) return 0;
    UErrorCode st = U_ZERO_ERROR;
    ucal_setMillis(cal, days_from_civil(1970, 6, 1) * 86400000.0 + 43200000.0, &st);
    int32_t eyr = ucal_get(cal, UCAL_EXTENDED_YEAR, &st);
    return U_SUCCESS(st) ? eyr - 1970 : 0;
}

static void format_month_code(const char *cal_id, int32_t month_f, int32_t ordm, int32_t is_leap,
                              int32_t months_in_year, char out[8]) {
    if (!strcmp(cal_id, "hebrew")) {
        if (months_in_year == 13) {
            if (ordm < 5) g_snprintf(out, 8, "M%02d", ordm + 1);
            else if (ordm == 5) g_strlcpy(out, "M05L", 8);
            else g_snprintf(out, 8, "M%02d", ordm);
        } else {
            g_snprintf(out, 8, "M%02d", ordm + 1);
        }
    } else if (!strcmp(cal_id, "chinese") || !strcmp(cal_id, "dangi")) {
        g_snprintf(out, 8, "M%02d%s", month_f + 1, is_leap ? "L" : "");
    } else {
        g_snprintf(out, 8, "M%02d", ordm + 1);
    }
}

static json_object *cal_read_fields(UCalendar *cal, const char *cal_id, int32_t eyr_off,
                                    int64_t iso_y, int64_t iso_m, int64_t iso_d) {
    UErrorCode st = U_ZERO_ERROR;
    int32_t eyr = ucal_get(cal, UCAL_EXTENDED_YEAR, &st);
    int32_t uyr = ucal_get(cal, UCAL_YEAR, &st);
    int32_t month_f = ucal_get(cal, UCAL_MONTH, &st);
    int32_t ordm = ucal_get(cal, UCAL_ORDINAL_MONTH, &st);
    int32_t is_leap = ucal_get(cal, UCAL_IS_LEAP_MONTH, &st);
    int32_t day = ucal_get(cal, UCAL_DATE, &st);
    int32_t months_in_year = ucal_getLimit(cal, UCAL_ORDINAL_MONTH, UCAL_ACTUAL_MAXIMUM, &st) + 1;
    int32_t days_in_month = ucal_getLimit(cal, UCAL_DATE, UCAL_ACTUAL_MAXIMUM, &st);
    if (U_FAILURE(st)) return NULL;
    int32_t year = eyr, era_year = uyr;
    gboolean has_era = TRUE;
    if (!strcmp(cal_id, "buddhist")) { year = eyr + 543; era_year = year; }
    else if (!strcmp(cal_id, "roc")) { year = eyr - 1911; era_year = uyr; }
    else if (!strcmp(cal_id, "chinese") || !strcmp(cal_id, "dangi")) { year = eyr - eyr_off; has_era = FALSE; }
    else if (!strcmp(cal_id, "iso8601")) { has_era = FALSE; }
    char mc[8];
    format_month_code(cal_id, month_f, ordm, is_leap, months_in_year, mc);
    json_object *out = json_object_new_object();
    json_object_object_add(out, "isoYear", json_object_new_int64(iso_y));
    json_object_object_add(out, "isoMonth", json_object_new_int64(iso_m));
    json_object_object_add(out, "isoDay", json_object_new_int64(iso_d));
    json_object_object_add(out, "year", json_object_new_int(year));
    if (has_era) json_object_object_add(out, "eraYear", json_object_new_int(era_year));
    json_object_object_add(out, "month", json_object_new_int(ordm + 1));
    json_object_object_add(out, "monthCode", json_object_new_string(mc));
    json_object_object_add(out, "day", json_object_new_int(day));
    json_object_object_add(out, "monthsInYear", json_object_new_int(months_in_year));
    json_object_object_add(out, "daysInMonth", json_object_new_int(days_in_month));
    return out;
}

static json_object *cal_fields(json_object *o) {
    const char *cal_id = field(o, "calendar");
    int64_t iy = json_object_get_int64(json_object_object_get(o, "year"));
    int64_t im = json_object_get_int64(json_object_object_get(o, "month"));
    int64_t id = json_object_get_int64(json_object_object_get(o, "day"));
    char loc[128];
    g_snprintf(loc, sizeof loc, "en@calendar=%s", icu_calendar_id(cal_id));
    static const UChar utc[] = { 'U', 'T', 'C', 0 };
    UErrorCode st = U_ZERO_ERROR;
    UCalendar *cal = ucal_open(utc, 3, loc, UCAL_DEFAULT, &st);
    if (!cal) return NULL;
    date_calendar(cal, &st);
    int32_t eyr_off = cal_eyr_offset(cal, cal_id);
    ucal_setMillis(cal, days_from_civil(iy, im, id) * 86400000.0 + 43200000.0, &st);
    json_object *out = U_SUCCESS(st) ? cal_read_fields(cal, cal_id, eyr_off, iy, im, id) : NULL;
    ucal_close(cal);
    return out;
}

static json_object *cal_resolve(json_object *o) {
    const char *cal_id = field(o, "calendar");
    int32_t year = (int32_t)json_object_get_int64(json_object_object_get(o, "year"));
    json_object *mo = json_object_object_get(o, "month");
    const char *mc_want = field(o, "monthCode");
    int32_t day = (int32_t)json_object_get_int64(json_object_object_get(o, "day"));
    char loc[128];
    g_snprintf(loc, sizeof loc, "en@calendar=%s", icu_calendar_id(cal_id));
    static const UChar utc[] = { 'U', 'T', 'C', 0 };
    UErrorCode st = U_ZERO_ERROR;
    UCalendar *cal = ucal_open(utc, 3, loc, UCAL_DEFAULT, &st);
    if (!cal) return NULL;
    date_calendar(cal, &st);
    int32_t eyr_off = cal_eyr_offset(cal, cal_id);
    int32_t eyr = year;
    if (!strcmp(cal_id, "buddhist")) eyr = year - 543;
    else if (!strcmp(cal_id, "roc")) eyr = year + 1911;
    else if (!strcmp(cal_id, "chinese") || !strcmp(cal_id, "dangi")) eyr = year + eyr_off;
    ucal_clear(cal);
    ucal_set(cal, UCAL_EXTENDED_YEAR, eyr);
    ucal_set(cal, UCAL_ORDINAL_MONTH, 0);
    ucal_set(cal, UCAL_DATE, 1);
    ucal_set(cal, UCAL_HOUR_OF_DAY, 12);
    int32_t max_ordm = ucal_getLimit(cal, UCAL_ORDINAL_MONTH, UCAL_ACTUAL_MAXIMUM, &st);
    int32_t months_in_year = max_ordm + 1;
    int32_t ordm = 0;
    if (mc_want && *mc_want) {
        gboolean found = FALSE;
        for (int32_t i = 0; i <= max_ordm; i++) {
            ucal_set(cal, UCAL_ORDINAL_MONTH, i);
            ucal_set(cal, UCAL_DATE, 1);
            char mc[8];
            format_month_code(cal_id, ucal_get(cal, UCAL_MONTH, &st), i,
                              ucal_get(cal, UCAL_IS_LEAP_MONTH, &st), months_in_year, mc);
            if (!strcmp(mc, mc_want)) { ordm = i; found = TRUE; break; }
        }
        if (!found) {
            int32_t n = (int32_t)g_ascii_strtoll(mc_want + 1, NULL, 10);
            ordm = n - 1;
            if (ordm < 0) ordm = 0;
            if (ordm > max_ordm) ordm = max_ordm;
        }
    } else {
        ordm = (mo ? (int32_t)json_object_get_int64(mo) : 1) - 1;
        if (ordm < 0) ordm = 0;
        if (ordm > max_ordm) ordm = max_ordm;
    }
    ucal_set(cal, UCAL_ORDINAL_MONTH, ordm);
    ucal_set(cal, UCAL_DATE, 1);
    int32_t max_day = ucal_getLimit(cal, UCAL_DATE, UCAL_ACTUAL_MAXIMUM, &st);
    if (day < 1) day = 1;
    if (day > max_day) day = max_day;
    ucal_set(cal, UCAL_DATE, day);
    double ms = ucal_getMillis(cal, &st);
    json_object *out = NULL;
    if (U_SUCCESS(st)) {
        int64_t z = (int64_t)floor(ms / 86400000.0);
        int64_t iy, im, id;
        civil_from_days(z, &iy, &im, &id);
        out = cal_read_fields(cal, cal_id, eyr_off, iy, im, id);
    }
    ucal_close(cal);
    return out;
}

static json_object *operate(json_object *req) {
    const char *method = field(req, "method"), *tag = field(req, "locale");
    UErrorCode status = U_ZERO_ERROR;
    char loc[ULOC_FULLNAME_CAPACITY];
    int32_t used;
    uloc_forLanguageTag(tag, loc, sizeof loc, &used, &status);
    if (status != U_ZERO_ERROR || used == 0 || (size_t)used != strlen(tag)) return NULL;
    if (!strcmp(method, "supportedValues")) return available_values(field(req, "a"));
    if (!strcmp(method, "zoneNames")) {
        // Named-zone lookup also accepts IANA links. The public list of
        // supported values is intentionally limited to primary identifiers.
        UEnumeration *list = ucal_openTimeZones(&status);
        if (!list) return NULL;
        json_object *zones = json_object_new_array();
        const char *name;
        while ((name = uenum_next(list, NULL, &status))) {
            if (!g_str_has_prefix(name, "SystemV/") && strcmp(name, "Etc/Unknown") &&
                (strchr(name, '/') || strlen(name) > 3 || !strcmp(name, "GMT") ||
                 !strcmp(name, "UTC") || !strcmp(name, "CET") || !strcmp(name, "EET") ||
                 !strcmp(name, "MET") || !strcmp(name, "WET") || !strcmp(name, "EST") ||
                 !strcmp(name, "MST") || !strcmp(name, "HST") || !strcmp(name, "UCT") ||
                 !strcmp(name, "PRC") || !strcmp(name, "ROC") || !strcmp(name, "ROK") ||
                 !strcmp(name, "GB") || !strcmp(name, "NZ")))
                json_object_array_add(zones, json_object_new_string(name));
        }
        uenum_close(list);
        if (U_FAILURE(status)) { json_object_put(zones); return NULL; }
        return zones;
    }
    if (!strcmp(method, "calendar")) {
        UCalendar *cal = ucal_open(NULL, 0, loc, UCAL_DEFAULT, &status);
        if (!cal) return NULL;
        const char *value = ucal_getType(cal, &status);
        const char *type = value ? uloc_toUnicodeLocaleType("ca", value) : NULL;
        json_object *result = type ? json_object_new_string(type) : NULL;
        ucal_close(cal);
        return result;
    }
    if (!strcmp(method, "localeInfo") || g_str_has_prefix(method, "get")) return locale_data(loc, method);
    if (!strcmp(method, "numberLocale") || !strcmp(method, "pluralLocale"))
        return number_locale(loc, !strcmp(method, "pluralLocale"));
    if (!strcmp(method, "collatorLocale")) {
        char base[ULOC_FULLNAME_CAPACITY];
        gboolean supported = collator_locale(loc, base, &status);
        return U_SUCCESS(status) ? json_object_new_boolean(supported) : NULL;
    }
    if (!strcmp(method, "supportedLocale")) {
        char base[ULOC_FULLNAME_CAPACITY];
        uloc_getBaseName(loc, base, sizeof base, &status);
        if (U_FAILURE(status)) return NULL;
        while (*base) {
            for (int32_t i = 0; i < uloc_countAvailable(); ++i)
                if (!strcmp(base, uloc_getAvailable(i))) return json_object_new_boolean(TRUE);
            char *end = strrchr(base, '_');
            if (!end) break;
            *end = 0;
        }
        return json_object_new_boolean(FALSE);
    }
    if (!strcmp(method, "canonical")) {
#ifdef KS_ICU_ALIASES
        ks_locale_canonical(loc, sizeof loc, &status);
#endif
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
    if (!json_object_is_type(o, json_type_object)) return NULL;
    if (!strcmp(method, "collatorOptions") || !strcmp(method, "compare") || !strcmp(method, "order")) {
        Collation *c = get_collator(loc, o, &status);
        if (!c) return NULL;
        json_object *out = NULL;
        if (!strcmp(method, "collatorOptions")) out = collator_options(c, o);
        else if (!strcmp(method, "order")) out = collator_order(c, a);
        else {
            json_object *b = json_object_object_get(req, "b");
            if (json_object_is_type(a, json_type_string) && json_object_is_type(b, json_type_string)) {
                UCollationResult r = ucol_strcollUTF8(c->value, json_object_get_string(a), json_object_get_string_len(a),
                    json_object_get_string(b), json_object_get_string_len(b), &status);
                if (U_SUCCESS(status)) out = json_object_new_int(r);
            }
        }
        return out;
    }
    if (!strcmp(method, "numbers")) {
#if U_ICU_VERSION_MAJOR_NUM >= 71
        return number_batch(loc, o, a);
#else
        return json_object_new_boolean(FALSE);
#endif
    }
    if (!strcmp(method, "pluralCategories")) {
        UPluralType type = !strcmp(field(o, "type"), "ordinal") ? UPLURAL_TYPE_ORDINAL : UPLURAL_TYPE_CARDINAL;
        UPluralRules *rules = uplrules_openForType(loc, type, &status);
        if (!rules) return NULL;
        UEnumeration *keywords = uplrules_getKeywords(rules, &status);
        json_object *out = locale_list(keywords, NULL, status);
        uplrules_close(rules);
        return out;
    }
    if (!strcmp(method, "datePattern")) return date_pattern(loc, o);
    if (!strcmp(method, "calFields")) return cal_fields(o);
    if (!strcmp(method, "calResolve")) return cal_resolve(o);
    if (!strcmp(method, "list")) return list_format(loc, o, a);
    if (!json_object_is_type(a, json_type_string)) return NULL;
    const char *input = json_object_get_string(a);
    if (!strcmp(method, "displayName")) return display_name(loc, o, input);
#if U_ICU_VERSION_MAJOR_NUM >= 71
    const char *end = field(req, "b");
    if (!strcmp(method, "relative")) return relative_time(loc, o, g_ascii_strtod(input, NULL), end);
    if (!strcmp(method, "number") || !strcmp(method, "select"))
        return format_number(loc, o, input, !strcmp(method, "select"));
    if (!strcmp(method, "dateRange")) return date_range(loc, o, g_ascii_strtod(input, NULL), g_ascii_strtod(end, NULL));
    if (!strcmp(method, "numberRange") || !strcmp(method, "pluralRange"))
        return number_range(loc, o, input, end, !strcmp(method, "pluralRange"));
#endif
    if (!strcmp(method, "currencyDigits")) {
        g_autofree UChar *code = g_utf8_to_utf16(input, -1, NULL, NULL, NULL);
        int32_t digits = ucurr_getDefaultFractionDigits(code, &status);
        return U_SUCCESS(status) ? json_object_new_int(digits) : NULL;
    }
#if U_ICU_VERSION_MAJOR_NUM < 71
    if (!strcmp(method, "number")) return number(loc, o, input);
#endif
    if (!strcmp(method, "date")) return date(loc, o, g_ascii_strtod(input, NULL));
    if (!strcmp(method, "upper") || !strcmp(method, "lower")) return case_map(loc, a, !strcmp(method, "upper"));
    if (!strcmp(method, "segment")) return segments(loc, field(o, "granularity"), a, NULL);
    if (!strcmp(method, "segmentAt")) return segments(loc, "grapheme", a, json_object_object_get(req, "b"));
    if (!strcmp(method, "select")) {
        UPluralType type = !strcmp(field(o, "type"), "ordinal") ? UPLURAL_TYPE_ORDINAL : UPLURAL_TYPE_CARDINAL;
        UPluralRules *rules = uplrules_openForType(loc, type, &status);
        if (!rules) return NULL;
        UChar buf[32];
        int32_t n = uplrules_select(rules, g_ascii_strtod(input, NULL), buf, G_N_ELEMENTS(buf), &status);
        uplrules_close(rules);
        return formatted(buf, n, status);
    }
    return NULL;
}

// URL host parsing uses non-transitional UTS #46 without DNS length or
// hyphen checks. Keep context, bidi and invalid-label errors fatal.
GBytes *ks_domain(const char *data, gsize len, gboolean unicode) {
    if (len > INT32_MAX) return NULL;
    UErrorCode status = U_ZERO_ERROR;
    UIDNA *idna = uidna_openUTS46(UIDNA_CHECK_BIDI | UIDNA_CHECK_CONTEXTJ |
        UIDNA_NONTRANSITIONAL_TO_ASCII | UIDNA_NONTRANSITIONAL_TO_UNICODE, &status);
    if (U_FAILURE(status)) return NULL;
    const uint32_t ignored = UIDNA_ERROR_EMPTY_LABEL | UIDNA_ERROR_LABEL_TOO_LONG |
        UIDNA_ERROR_DOMAIN_NAME_TOO_LONG | UIDNA_ERROR_LEADING_HYPHEN |
        UIDNA_ERROR_TRAILING_HYPHEN | UIDNA_ERROR_HYPHEN_3_4;
    int32_t capacity = 256;
    for (;;) {
        UIDNAInfo info = UIDNA_INFO_INITIALIZER;
        g_autofree char *out = g_malloc(capacity);
        int32_t n = unicode
            ? uidna_nameToUnicodeUTF8(idna, data, len, out, capacity, &info, &status)
            : uidna_nameToASCII_UTF8(idna, data, len, out, capacity, &info, &status);
        if (status == U_BUFFER_OVERFLOW_ERROR && n > capacity) {
            capacity = n;
            status = U_ZERO_ERROR;
            continue;
        }
        uidna_close(idna);
        if (U_FAILURE(status) || (info.errors & ~ignored) || n <= 0) return NULL;
        return g_bytes_new_take(g_steal_pointer(&out), n);
    }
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
