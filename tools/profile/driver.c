// Training executable only. The page engine enters its normal confinement
// before reading input. Direct compiler-rt's profile to an inherited stream,
// so the page process never needs permission to open a profile output file.
#include <stdio.h>

extern int ks_training_main(int argc, char **argv);
extern void __llvm_profile_set_filename(const char *);
extern int __llvm_profile_set_file_object(FILE *, int);
extern int __llvm_profile_write_file(void);

// Take responsibility for the runtime's write at exit.
int __llvm_profile_runtime;

int main(int argc, char **argv) {
    // The startup image recorders do not contribute to page profiles.
    if (argc != 2) return ks_training_main(argc, argv);
    __llvm_profile_set_filename("page.profraw");
    if (__llvm_profile_set_file_object(stderr, 0) != 0) return 1;
    int status = ks_training_main(argc, argv);
    if (status != 0) return status;
    return __llvm_profile_write_file();
}
