// ICU's C locale canonicalizer normalizes syntax but leaves CLDR alias
// replacements to Locale::canonicalize. Keep the C++ ABI inside ICU.
#include <unicode/locid.h>
#include <unicode/plurrule.h>
#include <cstring>

extern "C" void ks_locale_canonical(char *id, size_t capacity, UErrorCode *error) {
    icu::Locale locale(id);
    locale.canonicalize(*error);
    if (U_FAILURE(*error)) return;
    const char *name = locale.getName();
    size_t n = std::strlen(name);
    if (n >= capacity) { *error = U_BUFFER_OVERFLOW_ERROR; return; }
    std::memcpy(id, name, n + 1);
}

// Plural rules have a smaller locale set than ordinary number formats.
extern "C" bool ks_plural_locale(const char *name, UErrorCode *error) {
    icu::StringEnumeration *locales = icu::PluralRules::getAvailableLocales(*error);
    if (!locales) return false;
    bool found = false;
    while (const char *entry = locales->next(nullptr, *error)) {
        if (!std::strcmp(entry, name)) { found = true; break; }
    }
    delete locales;
    return found;
}
