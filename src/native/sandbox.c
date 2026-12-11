/* Runs before the engine, which executes whatever script a page brings: from
   then on the process may read its assets, the system's fonts and its standard streams, use
   memory, the clock and random numbers, and nothing else. Linux only; elsewhere
   it does nothing. */
#ifdef __linux__
#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <poll.h>
#include <signal.h>
#include <stddef.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/prctl.h>
#include <sys/socket.h>
#include <sys/syscall.h>
#include <sys/un.h>
#include <unistd.h>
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

static void only_files_under(const char *dir) {
#ifdef __NR_landlock_create_ruleset
  struct landlock_fs all = { LL_ALL };
  int set = (int)syscall(__NR_landlock_create_ruleset, &all, sizeof all, 0);
  if (set < 0) return; /* a kernel without it: the system call filter stands */
  /* the Goose runtime looks up its own stack in maps as it starts, and takes
     the random numbers of crypto.getRandomValues from the kernel; the
     system's fonts are for the characters that those of the assets lack */
  const char *paths[] = { dir, "/proc/self/maps", "/dev/urandom", "/usr/share/fonts", "/usr/local/share/fonts" };
  for (int i = 0; i < 5; i++) {
    int at = open(paths[i], O_PATH | O_CLOEXEC);
    if (at < 0) continue;
    struct landlock_path rule = { i ? LL_READ_FILE : LL_READ_FILE | LL_READ_DIR, at };
    syscall(__NR_landlock_add_rule, set, 1, &rule, 0);
    close(at);
  }
  syscall(__NR_landlock_restrict_self, set, 0);
  close(set);
#else
  (void)dir;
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
  only_files_under(assets);
  if (only_these_calls()) { perror("ks-engine: seccomp"); _exit(70); }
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

static void serve(void) {
  pid_t self = getpid();
  signal(SIGCHLD, SIG_IGN);
  for (;;) {
    struct pollfd ends[2] = { { 0, POLLIN, 0 }, { listener, POLLIN, 0 } };
    if (poll(ends, 2, -1) < 0) continue;
    if (ends[0].revents) { /* and the directory made for it */
      unlink(socket_path);
      char *name = strrchr(socket_path, '/');
      if (name) { *name = 0; rmdir(socket_path); }
      _exit(0);
    }
    int to = accept(listener, 0, 0);
    if (to < 0) continue;
    pid_t child = fork();
    if (!child) {
      prctl(PR_SET_PDEATHSIG, SIGKILL);
      if (getppid() != self) _exit(0);
      signal(SIGCHLD, SIG_DFL);
      if (dup2(to, 0) < 0 || dup2(to, 1) < 0) _exit(70);
      close(to);
      close(listener);
      dprintf(1, "{\"pid\":%d}\n", getpid());
      confine(assets_dir);
      return;
    }
    if (child < 0) perror("ks-engine: fork");
    close(to);
  }
}
static ssize_t read_input(void *waiting, char *to, size_t n) {
  if (*(int *)waiting) { *(int *)waiting = 0; serve(); }
  return read(0, to, n);
}
static void listen_at(char *path) {
  static int waiting = 1;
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
