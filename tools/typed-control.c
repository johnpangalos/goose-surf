/* Fixed upstream trusted typed-callbacks.wat fixture only. No module argument. */
#include <assert.h>
#include <inttypes.h>
#include <stdio.h>
#include <string.h>
typedef uint64_t U;
typedef int (*callback)(void *, void *, uint32_t, const U *, size_t, U *);
extern size_t wtime_aot_import_manifest_v1(const uint8_t **);
extern void *wtime_aot_new_typed_v1(void *, callback, U, uint8_t *, const char *, size_t);
extern int wtime_aot_active_reserve_v1(void *, U, U, U *, uint8_t *);
extern void wtime_aot_active_mem_data(void *, uint8_t **, U *);
extern int wtime_aot_call_export(void *, const char *, size_t, U, U *, uint8_t *);
extern void wtime_aot_drop(void *);
static unsigned calls;
static const U answer = UINT64_C(0xfedcba9876543210);
static int observe(void *user, void *ctx, uint32_t i, const U *a, size_t n, U *r) {
    assert(user == &calls && ctx && i == calls);
    ++calls;
    if (i == 0) {
        U offset = 0, size = 0;
        uint8_t trap = 0, *mem = NULL;
        assert(n == 2 && a[0] == 42 && a[1] == 5);
        assert(!wtime_aot_active_reserve_v1(ctx, UINT64_C(1)<<33, 17, &offset, &trap));
        wtime_aot_active_mem_data(ctx, &mem, &size);
        assert(offset == 8589934609 && size == 131072 && mem && !memcmp(mem+42, "hello", 5));
        printf("control write(42,5) hello offset=%" PRIu64 " bytes=%" PRIu64 "\n", offset, size);
    } else if (i == 1) {
        const U expected[] = {UINT64_C(1)<<60,2,3,4,5,6,7,UINT64_MAX};
        assert(n == 8 && !memcmp(a, expected, sizeof expected));
        *r = answer;
        puts("control mix(2^60,2,3,4,5,6,7,2^64-1)");
    } else {
        const U expected[] = {0x80000000,0x3ff8000000000000,0xffffffff};
        assert(i == 2 && n == 3 && !memcmp(a, expected, sizeof expected));
        *r = answer;
        puts("control scale(0x80000000,0x3ff8000000000000,0xffffffff)");
    }
    return 0;
}
int main(void) {
    const uint8_t *data = NULL;
    const char expected[] = "5:goose5:writeIi>;3:env3:mixIIIIIIII>I;3:env5:scalefFi>F;";
    const size_t n = wtime_aot_import_manifest_v1(&data);
    assert(n == sizeof expected - 1 && data && !memcmp(data, expected, n));
    uint8_t trap = 0;
    assert(!wtime_aot_new_typed_v1(&calls, NULL, 2, &trap, expected, n) && trap == 19 && calls == 0);
    trap = 0;
    assert(!wtime_aot_new_typed_v1(&calls, observe, 2, &trap, expected, n-1) && trap == 19 && calls == 0);
    puts("control missing callback and manifest mismatch both rejected before start with trap 19");
    trap = 0;
    void *ctx = wtime_aot_new_typed_v1(&calls, observe, 2, &trap, expected, n);
    assert(ctx && calls == 1);
    U result = 0;
    assert(!wtime_aot_call_export(ctx, "mix", 3, UINT64_C(1)<<60, &result, &trap));
    assert(calls == 2 && result == answer);
    result = 0;
    assert(!wtime_aot_call_export(ctx, "scale", 5, 0, &result, &trap));
    assert(calls == 3 && result == answer);
    printf("control both returns=0x%" PRIx64 " PASS\n", result);
    wtime_aot_drop(ctx);
}
