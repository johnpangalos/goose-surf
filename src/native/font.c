/* Resolve the fallback font and face index for a code point. */
#include <fontconfig/fontconfig.h>
#include <glib.h>
#include <stdint.h>
#include <string.h>

// A page asks for a code point and style, never a path. Keep the same
// system font roots and face index convention as the Node adapter.
GBytes *ks_font(int64_t cp, gboolean bold, gboolean emoji, gboolean mono) {
    if (cp < 0 || cp > 0x10ffff) return NULL;
    FcPattern *p = FcPatternCreate();
    FcCharSet *chars = FcCharSetCreate();
    FcCharSetAddChar(chars, cp);
    FcPatternAddCharSet(p, FC_CHARSET, chars);
    FcCharSetDestroy(chars);
    if (mono) FcPatternAddString(p, FC_FAMILY, (const FcChar8 *)"monospace");
    else if (emoji) FcPatternAddString(p, FC_FAMILY, (const FcChar8 *)"emoji");
    else FcPatternAddBool(p, FC_SCALABLE, FcTrue);
    if (bold) FcPatternAddInteger(p, FC_WEIGHT, FC_WEIGHT_BOLD);
    FcConfigSubstitute(NULL, p, FcMatchPattern);
    FcDefaultSubstitute(p);
    FcResult result;
    FcFontSet *fonts = FcFontSort(NULL, p, FcFalse, NULL, &result);
    FcPatternDestroy(p);
    if (!fonts) return NULL;
    GBytes *found = NULL;
    for (int i = 0; i < fonts->nfont; i++) {
        FcPattern *f = fonts->fonts[i];
        FcChar8 *file;
        FcCharSet *coverage;
        int index = 0, weight = 0;
        if (FcPatternGetCharSet(f, FC_CHARSET, 0, &coverage) != FcResultMatch ||
            !FcCharSetHasChar(coverage, cp) ||
            FcPatternGetString(f, FC_FILE, 0, &file) != FcResultMatch) continue;
        const char *path = (const char *)file;
        if (!g_str_has_prefix(path, "/usr/share/fonts/") &&
            !g_str_has_prefix(path, "/usr/local/share/fonts/")) continue;
        FcPatternGetInteger(f, FC_INDEX, 0, &index);
        FcPatternGetInteger(f, FC_WEIGHT, 0, &weight);
        char *answer = g_strdup_printf("%d|%d|%s", weight >= 180, index & 0xffff, path);
        found = g_bytes_new_take(answer, strlen(answer));
        break;
    }
    FcFontSetDestroy(fonts);
    return found;
}
