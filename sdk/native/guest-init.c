// PID 1 for the disposable test initramfs. Never installed in the SDK.
#include <stdio.h>
#include <string.h>
#include <sys/reboot.h>
#include <sys/utsname.h>
#include <sys/wait.h>
#include <unistd.h>

static int same(const char *actual, const char *base, const char *suffix) {
    char path[128];
    snprintf(path, sizeof path, "%s.%s", base, suffix);
    FILE *a = fopen(actual, "rb"), *b = fopen(path, "rb");
    if (!a || !b) return 0;
    int x, y;
    do {
        x = fgetc(a);
        y = fgetc(b);
    } while (x == y && x != EOF);
    int ok = x == y && !ferror(a) && !ferror(b);
    fclose(a);
    fclose(b);
    return ok;
}

static int replay(const char *id, const char *sample) {
    char base[64], record[80], edition[32];
    snprintf(edition, sizeof edition, "%s.pp", id);
    snprintf(base, sizeof base, "%s-%s", id, sample);
    snprintf(record, sizeof record, "%s.pr", base);
    pid_t pid = fork();
    if (pid == 0) {
        if (!freopen("pixels", "wb", stdout) || !freopen("events", "wb", stderr)) _exit(3);
        execl("/reader", "reader", edition, "--request", record, (char *)NULL);
        _exit(4);
    }
    int status;
    return pid > 0 && waitpid(pid, &status, 0) == pid && WIFEXITED(status) &&
           WEXITSTATUS(status) == 0 && same("pixels", base, "rgba") && same("events", base, "events");
}

int main(void) {
    if (getpid() != 1 || access("/phasepaint-test-guest", F_OK)) return 1;
    struct utsname kernel;
    if (uname(&kernel)) return 1;
    printf("Replay guest %s %s\n", kernel.machine, kernel.release);
    const char *formats[] = {"lfb", "lfd", "pn", "qfp1", "qfp2"};
    unsigned ok = 0;
    for (unsigned i = 0; i < 5; i++) {
        ok += replay(formats[i], "288");
        ok += replay(formats[i], "18446744073709551615");
    }
    printf("Phasepaint guest matched %u/10 requests\n", ok);
    fflush(stdout);
    reboot(RB_POWER_OFF);
    return 1;
}
