// Linked only to the generated one-page "fixture.log_i64" test library.
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>

typedef int32_t (*host_fn)(void *, void *, uint32_t, uint64_t, uint64_t, uint64_t *);
extern uint32_t wtime_aot_abi_version(void);
extern uint32_t wtime_aot_import_count(void);
extern int32_t wtime_aot_import_name(uint32_t, const char **, size_t *, const char **, size_t *);
extern void *wtime_aot_new(void *, host_fn, uint64_t, uint8_t *);
extern int32_t wtime_aot_call_export(void *, const char *, size_t, uint64_t, uint64_t *, uint8_t *);
extern void wtime_aot_mem_data(void *, uint8_t **, size_t *);
extern void wtime_aot_drop(void *);

static const uint64_t input = UINT64_C(4294967338);
static int32_t observe(void *user, void *active, uint32_t index, uint64_t token,
                       uint64_t argument, uint64_t *out) {
    if (!user || !active || !out || index != 0 || token != 0 || argument != input) return 1;
    ++*(unsigned *)user;
    *out = argument + 9;
    printf("CALLBACK index=%u token=%" PRIu64 " argument=%" PRIu64 " return=%" PRIu64 "\n",
           index, token, argument, *out);
    return 0;
}

int main(void) {
    const char *module = NULL, *name = NULL;
    size_t m = 0, n = 0;
    if (wtime_aot_abi_version() != 1 || wtime_aot_import_count() != 1 ||
        wtime_aot_import_name(0, &module, &m, &name, &n) != 0 ||
        m != 7 || n != 7 || !module || !name ||
        memcmp(module, "fixture", 7) || memcmp(name, "log_i64", 7)) return 1;
    puts("PROTOCOL v1 import[0]=fixture.log_i64");
    unsigned calls = 0;
    uint8_t trap = 0, *mem = NULL;
    uint64_t result = 0, recorded = 0;
    size_t len = 0;
    void *handle = wtime_aot_new(&calls, observe, 2, &trap);
    if (!handle) { fprintf(stderr, "fixture constructor trap=%u\n", trap); return 2; }
    int status = wtime_aot_call_export(handle, "observe", 7, input, &result, &trap);
    wtime_aot_mem_data(handle, &mem, &len);
    if (mem && len == 65536) memcpy(&recorded, mem, sizeof recorded);
    printf("OBSERVED calls=%u status=%d trap=%u bytes=%zu stored=%" PRIu64 " result=%" PRIu64 "\n",
           calls, status, trap, len, recorded, result);
    wtime_aot_drop(handle);
    return !(calls == 1 && !status && !trap && len == 65536 &&
             recorded == input && result == input + 9);
}
