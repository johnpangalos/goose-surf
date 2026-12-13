/* One private stream between a page and its optional software renderer.
   Only scalars and copied data cross it. There are no shared pointers. */
#pragma once
#include <errno.h>
#include <stdint.h>
#include <unistd.h>

#define GL_DATA_LIMIT (64u << 20)
#define GL_ARGUMENTS 16
struct graphics_message {
    char op[40];
    double args[GL_ARGUMENTS];
    uint32_t context, size, capacity, sync;
};
struct graphics_reply { int64_t value; uint64_t size; };

static int transfer(int fd, void *memory, size_t count, int writing) {
    unsigned char *p = memory;
    while (count) {
        ssize_t n = writing ? write(fd, p, count) : read(fd, p, count);
        if (n < 0 && errno == EINTR) continue;
        if (n <= 0) return 0;
        p += n;
        count -= (size_t)n;
    }
    return 1;
}
