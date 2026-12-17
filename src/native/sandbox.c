/* Runs before the engine, which executes whatever script a page brings: from
   then on a page may read its assets and system fonts, use its inherited streams,
   memory, the clock and random numbers. The optional graphics process has its
   own narrower I/O policy. Linux only. */
#ifdef __linux__
#define _GNU_SOURCE
#endif
#include <stdint.h>
#include <time.h>
typedef struct { uint8_t *data; int64_t len; } Bytes;
typedef struct { double *data; int64_t len; } Numbers;
#include <unistd.h>

/* Decode the table stream in the page process. Goose owns both buffers
   and bounds the output by the sum of the declared WOFF2 table lengths. */
#ifdef KS_BROTLI
#include <brotli/decode.h>
int64_t ks_has_brotli(void) { return 1; }
int64_t ks_brotli(Bytes input, Bytes output) {
    size_t written = (size_t)output.len;
    return BrotliDecoderDecompress((size_t)input.len, input.data, &written, output.data)
        == BROTLI_DECODER_RESULT_SUCCESS && written == (size_t)output.len;
}
#else
int64_t ks_has_brotli(void) { return 0; }
int64_t ks_brotli(Bytes input, Bytes output) { (void)input; (void)output; return 0; }
#endif

typedef struct { int64_t *data; int64_t len; } CodecArgs;
/* Each handle belongs to a page-engine codec slot, never a JS value.
   The caller drains one output buffer at a time and owns all byte spans. */
#ifdef KS_BROTLI_STREAM
#include <brotli/encode.h>
int64_t ks_has_br_stream(void) { return 1; }
void ks_br_close(int64_t handle, int64_t decode) {
    if (!handle) return;
    if (decode) BrotliDecoderDestroyInstance((BrotliDecoderState *)(intptr_t)handle);
    else BrotliEncoderDestroyInstance((BrotliEncoderState *)(intptr_t)handle);
}
int64_t ks_br_step(CodecArgs state, Bytes input, Bytes output) {
    int64_t *a = state.data;
    const uint8_t *src = input.data;
    uint8_t *dst = output.data;
    size_t left = (size_t)input.len, room = (size_t)output.len;
    if (state.len != 5 || !room) return -1;
    int status;
    if (a[1]) {
        BrotliDecoderState *d = (BrotliDecoderState *)(intptr_t)a[0];
        if (!d) {
            d = BrotliDecoderCreateInstance(NULL, NULL, NULL);
            if (!d) return -1;
            a[0] = (intptr_t)d;
        }
        BrotliDecoderResult rc = BrotliDecoderDecompressStream(d, &left, &src, &room, &dst, NULL);
        if (rc == BROTLI_DECODER_RESULT_ERROR) return -1;
        status = rc == BROTLI_DECODER_RESULT_SUCCESS ? 1 :
                 rc == BROTLI_DECODER_RESULT_NEEDS_MORE_OUTPUT ? 2 : 0;
    } else {
        BrotliEncoderState *e = (BrotliEncoderState *)(intptr_t)a[0];
        if (!e) {
            e = BrotliEncoderCreateInstance(NULL, NULL, NULL);
            if (!e) return -1;
            a[0] = (intptr_t)e;
            if (!BrotliEncoderSetParameter(e, BROTLI_PARAM_QUALITY, 4)) return -1;
        }
        BrotliEncoderOperation op = a[2] ? BROTLI_OPERATION_FINISH : BROTLI_OPERATION_PROCESS;
        if (!BrotliEncoderCompressStream(e, op, &left, &src, &room, &dst, NULL)) return -1;
        status = BrotliEncoderIsFinished(e) ? 1 :
                 left || BrotliEncoderHasMoreOutput(e) || a[2] ? 2 : 0;
    }
    a[3] = input.len - (int64_t)left;
    a[4] = output.len - (int64_t)room;
    return status;
}
#else
int64_t ks_has_br_stream(void) { return 0; }
void ks_br_close(int64_t handle, int64_t decode) { (void)handle; (void)decode; }
int64_t ks_br_step(CodecArgs state, Bytes input, Bytes output) {
    (void)state; (void)input; (void)output;
    return -1;
}
#endif

static int64_t (*audio_codec)(CodecArgs, Bytes, Bytes, Bytes);
int64_t ks_audio(CodecArgs args, Bytes input, Bytes desc, Bytes output) {
  return audio_codec ? audio_codec(args, input, desc, output) : (args.len ? -1 : 0);
}

static int64_t (*video_codec)(CodecArgs, Bytes, Bytes);
int64_t ks_codec(CodecArgs args, Bytes input, Bytes output) {
  return video_codec ? video_codec(args, input, output) : 0;
}

static int64_t (*decode_avc)(int64_t, Bytes, Bytes, int64_t, int64_t);
int64_t ks_video(int64_t id, Bytes input, Bytes output, int64_t w, int64_t h) {
  if (id < 0) return decode_avc != NULL;
  return decode_avc ? decode_avc(id, input, output, w, h) : 0;
}

/* Elapsed time in 100 microsecond ticks. Keep this independent of the
   wall clock used for Date, even across a system time adjustment. */
int64_t ks_clock_ticks(void) {
  struct timespec t;
  if (clock_gettime(CLOCK_MONOTONIC, &t)) _exit(70);
  return t.tv_sec * 10000 + t.tv_nsec / 100000;
}

#ifdef __linux__
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/resource.h>
#include <sys/wait.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <sys/un.h>
#include <linux/audit.h>
#include <linux/filter.h>
#include <linux/seccomp.h>
#include <dlfcn.h>
#include <limits.h>
#include "graphics.h"

#if defined(__x86_64__)
#define ARCH AUDIT_ARCH_X86_64
#elif defined(__aarch64__)
#define ARCH AUDIT_ARCH_AARCH64
#endif

/* Landlock, spelled out so that old headers do. */
struct landlock_fs { uint64_t handled; };
struct __attribute__((packed)) landlock_path { uint64_t allowed; int32_t parent; };
#define LL_EXECUTE 1ull
#define LL_READ_FILE (1ull << 2)
#define LL_READ_DIR (1ull << 3)
#define LL_ALL ((1ull << 13) - 1)

static int only_files_under(const char *dir) {
#ifdef __NR_landlock_create_ruleset
  struct landlock_fs all = { LL_ALL };
  int set = (int)syscall(__NR_landlock_create_ruleset, &all, sizeof all, 0);
  if (set < 0) return -1;
  /* the Goose runtime looks up its own stack in maps as it starts, and takes
     the random numbers of crypto.getRandomValues from the kernel; the
     system's fonts are for the characters that those of the assets lack */
  const char *paths[] = { dir, "/proc/self/maps", "/dev/urandom", "/usr/share/fonts", "/usr/local/share/fonts" };
  for (int i = 0; i < 5; i++) {
    int at = open(paths[i], O_PATH | O_CLOEXEC);
    if (at < 0 && i >= 3 && errno == ENOENT) continue;
    if (at < 0) return -1;
    struct landlock_path rule = { i ? LL_READ_FILE : LL_READ_FILE | LL_READ_DIR, at };
    if (syscall(__NR_landlock_add_rule, set, 1, &rule, 0)) return -1;
    close(at);
  }
  if (syscall(__NR_landlock_restrict_self, set, 0)) return -1;
  close(set);
  return 0;
#else
  (void)dir;
  errno = ENOSYS;
  return -1;
#endif
}

#ifdef ARCH
#define LOAD(field) BPF_STMT(BPF_LD | BPF_W | BPF_ABS, offsetof(struct seccomp_data, field))
#define ALLOW(name) BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_##name, 0, 1), BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW)
#define REFUSE BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ERRNO | EPERM)
static int only_these_calls(void) {
  struct sock_filter rules[] = {
    LOAD(arch),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, ARCH, 1, 0),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
    LOAD(nr),
    ALLOW(read), ALLOW(write), ALLOW(writev), ALLOW(readv), ALLOW(close), ALLOW(lseek), ALLOW(fstat), ALLOW(newfstatat),
    ALLOW(munmap), ALLOW(mremap), ALLOW(madvise), ALLOW(brk), ALLOW(futex),
    ALLOW(clock_gettime), ALLOW(gettimeofday), ALLOW(getrandom), ALLOW(getpid), ALLOW(gettid), ALLOW(prlimit64), ALLOW(sched_getaffinity),
    ALLOW(rt_sigaction), ALLOW(rt_sigprocmask), ALLOW(rt_sigreturn), ALLOW(sigaltstack), ALLOW(tgkill),
    ALLOW(exit), ALLOW(exit_group),
    /* files are opened for reading only */
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_openat, 0, 4),
    LOAD(args[2]),
    BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, O_WRONLY | O_RDWR | O_CREAT | O_TRUNC, 1, 0),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
    REFUSE,
    /* and no memory becomes code */
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_mmap, 1, 0),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_mprotect, 0, 3),
    LOAD(args[2]),
    BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, PROT_EXEC, 1, 0),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
    REFUSE,
  };
  struct sock_fprog program = { sizeof rules / sizeof *rules, rules };
  return prctl(PR_SET_SECCOMP, SECCOMP_MODE_FILTER, &program);
}
#endif

static void confine(const char *assets) {
#ifdef ARCH
  if (prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0)) { perror("ks-engine: no_new_privs"); _exit(70); }
  if (only_files_under(assets)) { perror("ks-engine: Landlock required"); _exit(70); }
  if (only_these_calls()) { perror("ks-engine: seccomp"); _exit(70); }
#else
  fprintf(stderr, "ks-engine: unsupported Linux sandbox architecture\n");
  _exit(70);
#endif
}

/* `ks-engine --from <socket> <assets>` is the process that engines come of. It
   gets as far as an engine does before its first line, which takes a while,
   and from there on every connection to the socket is an engine: a copy of it,
   confined, with the connection for its standard streams. It has read nothing
   but the assets by then. It ends with its standard input, and they with it. */
static char *socket_path;
static const char *assets_dir;
static int listener = -1;
static int graphics = -1;
static char renderer[PATH_MAX];

/* Coalesce consecutive state changes. A query or a displayed frame always
   flushes the queue. Client reads are bounded by the supplied destination. */
int64_t ks_graphics(int64_t id, Bytes op, Numbers args, Bytes input, Bytes out, int64_t sync) {
  static uint8_t pending[16384];
  static size_t used;
  if (graphics < 0 || op.len <= 0 || op.len >= 40 || args.len < 0 || args.len > GL_ARGUMENTS ||
    (uint64_t)input.len > GL_DATA_LIMIT || (uint64_t)out.len > GL_DATA_LIMIT) return -1;
  struct graphics_message msg = { .context = id, .size = input.len, .capacity = out.len, .sync = !!sync };
  memcpy(msg.op, op.data, op.len);
  if (args.len) memcpy(msg.args, args.data, args.len * sizeof(double));
  if (used + sizeof msg + input.len > sizeof pending) {
    if (!transfer(graphics, pending, used, 1)) goto lost;
    used = 0;
  }
  memcpy(pending + used, &msg, sizeof msg);
  used += sizeof msg;
  if (input.len && used + input.len <= sizeof pending) {
    memcpy(pending + used, input.data, input.len);
    used += input.len;
    input.len = 0;
  }
  if (sync || input.len) {
    if (!transfer(graphics, pending, used, 1) || !transfer(graphics, input.data, input.len, 1)) goto lost;
    used = 0;
  }
  if (!sync) return 0;
  struct graphics_reply r;
  if (transfer(graphics, &r, sizeof r, 0) && r.size <= (uint64_t)out.len &&
    transfer(graphics, out.data, r.size, 0)) return r.value;
lost:
  close(graphics);
  graphics = -1;
  return -1;
}

/* Engine children reserve large sparse arenas. Monitor resident pages
   from the factory, which runs independently of the page's event loop.
   Do not reap a PID until it has been removed from the watch list. */
struct page_usage { pid_t pid; unsigned long resident; int graphics; };
static unsigned long ram_pages, group_pages, browser_pages, cpu_seconds, wall_seconds;
static unsigned long limit_value(const char *key, unsigned long fallback) {
  const char *s = getenv(key);
  if (!s) return fallback;
  char *end;
  unsigned long n = strtoul(s, &end, 10);
  if (*s < '0' || *s > '9' || *end || !n || n > INT32_MAX) {
    fprintf(stderr, "ks-engine: invalid %s\n", key);
    _exit(70);
  }
  return n;
}
static void page_limits(void) {
  struct rlimit cpu;
  if (getrlimit(RLIMIT_CPU, &cpu)) { perror("ks-engine: CPU limit"); _exit(70); }
  if (cpu.rlim_max > cpu_seconds) cpu.rlim_max = cpu_seconds;
  if (cpu.rlim_cur > cpu.rlim_max) cpu.rlim_cur = cpu.rlim_max;
  if (setrlimit(RLIMIT_CPU, &cpu)) { perror("ks-engine: CPU limit"); _exit(70); }
  signal(SIGALRM, SIG_DFL);
  alarm((unsigned)wall_seconds);
}
static int sample_rss(pid_t pid, unsigned long *resident) {
  char name[64];
  snprintf(name, sizeof name, "/proc/%d/statm", pid);
  FILE *in = fopen(name, "r");
  if (!in) return 0;
  unsigned long total;
  int ok = fscanf(in, "%lu %lu", &total, resident) == 2;
  fclose(in);
  return ok;
}
static int largest_first(const void *a, const void *b) {
  const struct page_usage *x = a, *y = b;
  return (x->resident < y->resident) - (x->resident > y->resident);
}
static size_t check_pages(struct page_usage *children, size_t used, unsigned long budget) {
  uint64_t total = 0;
  for (size_t i = 0; i < used; ) {
    struct page_usage *page = &children[i];
    pid_t done;
    do { done = waitpid(page->pid, NULL, WNOHANG); } while (done < 0 && errno == EINTR);
    if (done == page->pid || (done < 0 && errno == ECHILD)) {
      if (page->graphics >= 0) close(page->graphics);
      children[i] = children[--used];
      continue;
    }
    if (!sample_rss(page->pid, &page->resident) || page->resident > ram_pages) {
      kill(page->pid, SIGKILL);
      page->resident = 0;
    }
    total += page->resident;
    i++;
  }
  /* Use the same sample for both budgets. Count shared pages once per
     child. Stop the fewest children needed to shed the sampled excess. */
  if (total > budget) {
    qsort(children, used, sizeof *children, largest_first);
    for (size_t i = 0; i < used && total > budget; i++) {
      if (!kill(children[i].pid, SIGKILL) || errno == ESRCH) total -= children[i].resident;
    }
  }
  return used;
}
static int64_t monotonic_ms(void) { return ks_clock_ticks() / 10; }

static _Noreturn void stop_factory(int status) {
  unlink(socket_path);
  char *name = strrchr(socket_path, '/');
  if (name) { *name = 0; rmdir(socket_path); }
  _exit(status);
}

/* A renderer has no file or network access after driver startup. LLVM
   publishes compiled shader pages with mprotect. Never allow a mapping
   to be writable and executable at the same time. This policy applies
   only to this helper. Page engines still cannot map executable memory. */
static void confine_graphics(void) {
#ifdef ARCH
  struct sock_filter rules[] = {
    LOAD(arch),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, ARCH, 1, 0),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_KILL_PROCESS),
    LOAD(nr),
    ALLOW(read), ALLOW(write), ALLOW(writev), ALLOW(readv), ALLOW(close),
    ALLOW(munmap), ALLOW(madvise), ALLOW(brk), ALLOW(futex),
    ALLOW(clock_gettime), ALLOW(gettimeofday), ALLOW(getrandom), ALLOW(getpid), ALLOW(gettid), ALLOW(sched_getaffinity),
    ALLOW(rt_sigaction), ALLOW(rt_sigprocmask), ALLOW(rt_sigreturn), ALLOW(sigaltstack),
    ALLOW(exit), ALLOW(exit_group),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_mmap, 1, 0),
    BPF_JUMP(BPF_JMP | BPF_JEQ | BPF_K, __NR_mprotect, 0, 4),
    LOAD(args[2]),
    BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, PROT_EXEC, 0, 1),
    BPF_JUMP(BPF_JMP | BPF_JSET | BPF_K, PROT_WRITE, 1, 0),
    BPF_STMT(BPF_RET | BPF_K, SECCOMP_RET_ALLOW),
    REFUSE,
  };
  struct sock_fprog program = { sizeof rules / sizeof *rules, rules };
  if (prctl(PR_SET_NO_NEW_PRIVS,1,0,0,0) || only_files_under(assets_dir) ||
      syscall(__NR_seccomp,SECCOMP_SET_MODE_FILTER,SECCOMP_FILTER_FLAG_TSYNC,&program)) _exit(70);
#else
  _exit(70);
#endif
}

/* Initialize only after a page first writes to its stream. No page bytes
   are read until after confinement. Give the driver no inherited streams. */
static _Noreturn void serve_graphics(int fd) {
  int nullfd = open("/dev/null", O_RDWR | O_CLOEXEC);
  if (nullfd < 0 || dup2(nullfd, 0) < 0 || dup2(nullfd, 1) < 0 ||
      dup2(nullfd, 2) < 0) _exit(70);
  if (nullfd > 2) close(nullfd);
  void *lib = dlopen(renderer, RTLD_NOW | RTLD_LOCAL);
  if (!lib) _exit(70);
  int (*prepare)(void) = dlsym(lib, "ks_graphics_prepare");
  void (*run)(int) = dlsym(lib, "ks_graphics_run");
  if (!prepare || !run || !prepare()) _exit(70);
  if (dup2(fd, 0) < 0 || close_range(1, UINT_MAX, 0) < 0) _exit(70);
  confine_graphics();
  run(0);
  _exit(0);
}

static void serve(void) {
  pid_t self = getpid();
  signal(SIGCHLD, SIG_DFL);
  ssize_t n = readlink("/proc/self/exe", renderer, sizeof renderer - 1);
  if (n > 0 && n < (ssize_t)sizeof renderer - 1) {
    renderer[n] = 0;
    char *end = strrchr(renderer, '/');
    if (end && (size_t)(end - renderer) + sizeof "/ks-modules/graphics.so" <= sizeof renderer) {
      strcpy(end, "/ks-modules/graphics.so");
      if (access(renderer, R_OK)) renderer[0] = 0;
    } else renderer[0] = 0;
  } else renderer[0] = 0;
  struct page_usage *children = NULL;
  size_t used = 0, capacity = 0;
  struct pollfd *ends = NULL;
  size_t poll_count = 0;
  int64_t next_check = 0;
  for (;;) {
    int64_t now = monotonic_ms();
    if (now >= next_check) {
      unsigned long budget = group_pages;
      if (browser_pages) {
        // The native host launches one factory and watches for its exit.
        // Never send signals to the parent or to a client process.
        unsigned long host, factory;
        if (!sample_rss(getppid(), &host) || !sample_rss(self, &factory)) {
          fprintf(stderr, "ks-engine: cannot sample browser RSS\n");
          stop_factory(70);
        }
        if (factory >= browser_pages || host >= browser_pages - factory) {
          fprintf(stderr, "ks-engine: KS_BROWSER_RSS_MIB exceeded by host and factory\n");
          stop_factory(70);
        }
        unsigned long remaining = browser_pages - factory - host;
        if (remaining < budget) budget = remaining;
      }
      used = check_pages(children, used, budget);
      next_check = now + 100;
    }
    if (used + 2 > poll_count) {
      poll_count = used + 18;
      struct pollfd *more = reallocarray(ends, poll_count, sizeof *ends);
      if (!more) stop_factory(70);
      ends = more;
    }
    ends[0] = (struct pollfd){ 0, POLLIN, 0 };
    ends[1] = (struct pollfd){ listener, POLLIN, 0 };
    for (size_t i = 0; i < used; i++)
      ends[i+2] = (struct pollfd){ children[i].graphics, POLLIN, 0 };
    if (poll(ends, used + 2, (used || browser_pages) ? (int)(next_check - now) : -1) <= 0) continue;
    if (ends[0].revents) stop_factory(0);
    int draw = -1, to = -1;
    for (size_t i = 0; i < used; i++) {
      if (!ends[i+2].revents) continue;
      int fd = children[i].graphics;
      children[i].graphics = -1;
      if (ends[i+2].revents & (POLLERR | POLLHUP | POLLNVAL)) { close(fd); continue; }
      draw = fd;
      break;
    }
    if (draw < 0) {
      if (!(ends[1].revents & POLLIN)) continue;
      to = accept(listener, 0, 0);
      if (to < 0) continue;
    }
    if (used == capacity) {
      size_t count = capacity ? capacity * 2 : 16;
      struct page_usage *more = reallocarray(children, count, sizeof *children);
      if (!more) { close(draw >= 0 ? draw : to); continue; }
      children = more;
      capacity = count;
    }
    int pair[2] = {-1,-1};
    if (to >= 0 && renderer[0] && socketpair(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0, pair) < 0)
      pair[0] = pair[1] = -1;
    pid_t child = fork();
    if (!child) {
      prctl(PR_SET_PDEATHSIG, SIGKILL);
      if (getppid() != self) _exit(0);
      page_limits();
      for (size_t i = 0; i < used; i++)
        if (children[i].graphics >= 0) close(children[i].graphics);
      close(listener);
      if (draw >= 0) serve_graphics(draw);
      if (pair[0] >= 0) {
        close(pair[0]);
        graphics = pair[1];
        signal(SIGPIPE, SIG_IGN);
      }
      if (dup2(to, 0) < 0 || dup2(to, 1) < 0) _exit(70);
      close(to);
      dprintf(1, "{\"pid\":%d}\n", getpid());
      confine(assets_dir);
      return;
    }
    if (child < 0) {
      if (pair[0] >= 0) close(pair[0]);
      perror("ks-engine: fork");
    } else children[used++] = (struct page_usage){ .pid = child, .graphics = pair[0] };
    if (pair[1] >= 0) close(pair[1]);
    close(draw >= 0 ? draw : to);
  }
}
static ssize_t read_input(void *waiting, char *to, size_t n) {
  if (*(int *)waiting) { *(int *)waiting = 0; serve(); }
  return read(0, to, n);
}
static void listen_at(char *path) {
  static int waiting = 1;
  long pagesize = sysconf(_SC_PAGESIZE);
  if (pagesize <= 0) _exit(70);
  ram_pages = limit_value("KS_PAGE_RSS_MIB", 1024) * 1048576 / (unsigned long)pagesize;
  browser_pages = limit_value("KS_BROWSER_RSS_MIB", 0) * 1048576 / (unsigned long)pagesize;
  group_pages = limit_value("KS_FACTORY_RSS_MIB", 4096) * 1048576 / (unsigned long)pagesize;
  cpu_seconds = limit_value("KS_PAGE_CPU_SECONDS", 600);
  wall_seconds = limit_value("KS_PAGE_WALL_SECONDS", 3600);
  struct sockaddr_un at = { .sun_family = AF_UNIX };
  if (strlen(path) >= sizeof at.sun_path) { fprintf(stderr, "ks-engine: %s is too long\n", path); _exit(70); }
  strcpy(at.sun_path, path);
  listener = socket(AF_UNIX, SOCK_STREAM | SOCK_CLOEXEC, 0);
  if (listener < 0 || bind(listener, (struct sockaddr *)&at, sizeof at) || listen(listener, 128)) { perror("ks-engine: socket"); _exit(70); }
  socket_path = path;
  stdin = fopencookie(&waiting, "r", (cookie_io_functions_t){ .read = read_input });
  if (write(1, "\n", 1) != 1) _exit(70);
}

/* Resolve only the installed sibling module, before file access is
   restricted. No page data or decoding state exists at this point. */
static void codec_modules(void) {
  char path[PATH_MAX];
  ssize_t n = readlink("/proc/self/exe", path, sizeof path - 1);
  if (n <= 0 || n >= (ssize_t)sizeof path - 1) return;
  path[n] = 0;
  char *end = strrchr(path, '/');
  if (!end || (size_t)(end - path) + sizeof "/ks-modules/video.so" > sizeof path) return;
  strcpy(end, "/ks-modules/audio.so");
  void *audio = dlopen(path, RTLD_NOW | RTLD_LOCAL);
  if (audio) audio_codec = dlsym(audio, "ks_audio_codec");
  strcpy(end, "/ks-modules/video.so");
  void *lib = dlopen(path, RTLD_NOW | RTLD_LOCAL);
  if (lib) {
    decode_avc = dlsym(lib, "ks_decode_avc");
    video_codec = dlsym(lib, "ks_video_codec");
  }
}

__attribute__((constructor)) static void begin(int argc, char **argv) {
  codec_modules();
  assets_dir = argc > 1 ? argv[argc - 1] : ".";
  if (argc == 4 && !strcmp(argv[1], "--from")) listen_at(argv[2]);
  else confine(assets_dir);
}
#else
int64_t ks_graphics(int64_t id, Bytes op, Numbers args, Bytes input, Bytes out, int64_t sync) {
  return -1;
}
#endif
