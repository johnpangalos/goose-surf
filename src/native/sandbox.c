/* Runs before the engine, which executes whatever script a page brings: from
   then on the process may read its assets, the system's fonts and its standard streams, use
   memory, the clock and random numbers, and nothing else. Linux only; elsewhere
   it does nothing. */
#ifdef __linux__
#define _GNU_SOURCE
#endif
#include <stdint.h>
#include <time.h>
#include <unistd.h>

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

/* Engine children reserve large sparse arenas. Monitor resident pages
   from the factory, which runs independently of the page's event loop.
   Do not reap a PID until it has been removed from the watch list. */
struct page_usage { pid_t pid; unsigned long resident; };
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

static void serve(void) {
  pid_t self = getpid();
  signal(SIGCHLD, SIG_DFL);
  struct page_usage *children = NULL;
  size_t used = 0, capacity = 0;
  int64_t next_check = 0;
  for (;;) {
    struct pollfd ends[2] = { { 0, POLLIN, 0 }, { listener, POLLIN, 0 } };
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
    if (poll(ends, 2, (used || browser_pages) ? (int)(next_check - now) : -1) <= 0) continue;
    if (ends[0].revents) stop_factory(0);
    int to = accept(listener, 0, 0);
    if (to < 0) continue;
    if (used == capacity) {
      size_t count = capacity ? capacity * 2 : 16;
      struct page_usage *more = reallocarray(children, count, sizeof *children);
      if (!more) { close(to); continue; }
      children = more;
      capacity = count;
    }
    pid_t child = fork();
    if (!child) {
      prctl(PR_SET_PDEATHSIG, SIGKILL);
      if (getppid() != self) _exit(0);
      page_limits();
      if (dup2(to, 0) < 0 || dup2(to, 1) < 0) _exit(70);
      close(to);
      close(listener);
      dprintf(1, "{\"pid\":%d}\n", getpid());
      confine(assets_dir);
      return;
    }
    if (child < 0) perror("ks-engine: fork");
    else children[used++] = (struct page_usage){ .pid = child };
    close(to);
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

__attribute__((constructor)) static void begin(int argc, char **argv) {
  assets_dir = argc > 1 ? argv[argc - 1] : ".";
  if (argc == 4 && !strcmp(argv[1], "--from")) listen_at(argv[2]);
  else confine(assets_dir);
}
#endif
