// Regenerate the VERTICAL_ORIENTATION table in src/ks_vertical.goose with
// cc tools/vertical-orientation.c -licuuc -o /tmp/vo && /tmp/vo
// ICU supplies the Unicode data at generation time only.
#include <stdio.h>
#include <unicode/uchar.h>

static int orientation(int cp) {
    if (cp > 0x10ffff) return 0;
    switch (u_getIntPropertyValue(cp, UCHAR_VERTICAL_ORIENTATION)) {
        case U_VO_ROTATED: return 0;
        case U_VO_TRANSFORMED_ROTATED: return 2;
        // U and Tu both stay upright if there is no vertical alternate.
        default: return 1;
    }
}

static int intervals(int emit) {
    int start = 0, prev = 0, count = 0;
    for (int cp = 0; cp <= 0x110000; ++cp) {
        int kind = orientation(cp);
        if (kind == prev) continue;
        if (prev) {
            if (emit) printf("%s0x%X, 0x%X, %d,", count % 3 ? " " : "\n    ",
                             start, cp - 1, prev);
            ++count;
        }
        start = cp;
        prev = kind;
    }
    return count;
}

int main(void) {
    puts("// Unicode " U_UNICODE_VERSION " Vertical_Orientation generated with tools/vertical-orientation.c.");
    printf("const VERTICAL_ORIENTATION: i64[%d] = [", 3 * intervals(0));
    intervals(1);
    puts("\n];");
    return 0;
}
