#!/bin/sh
set -eu
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
export HOME=$tmp XDG_CACHE_HOME=$tmp/cache
mkdir -p out
blood build sparse --release --emit staticlib --emit-header out/abi.h -o out/libsparse.a
../native/build.sh
cc=${CC:-clang}
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -fPIC -Iout -I../native -c schedule.c -o out/schedule.o
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -fPIC -Iout -I../native -c clocked.c -o out/clocked.o
"$cc" -nostdlib -r -o out/combined.o out/schedule.o out/clocked.o out/libsparse.a
objcopy --wildcard --keep-global-symbol='spt_clocked_*' --keep-global-symbol=spt_defaults --keep-global-symbol=spt_open --keep-global-symbol=spt_describe \
    --keep-global-symbol=spt_seek --keep-global-symbol=spt_render --keep-global-symbol=spt_close \
    --keep-global-symbol=spt_group_open --keep-global-symbol=spt_set_ground --keep-global-symbol=spt_set_open --keep-global-symbol=spt_set_draw --keep-global-symbol=spt_set_draw_paged --keep-global-symbol=spt_set_close \
    out/combined.o out/spt.o
ar rcs out/libspt.a out/spt.o
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -I../native sample.c out/libspt.a -L../native/out -lphasepaint -Wl,-rpath,'$ORIGIN/../../native/out' -pthread -o out/sample
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -I../native check.c out/libspt.a -L../native/out -lphasepaint -Wl,-rpath,'$ORIGIN/../../native/out' -pthread -o out/check
out/check
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -I../native ensemble-check.c out/libspt.a -L../native/out -lphasepaint -Wl,-rpath,'$ORIGIN/../../native/out' -pthread -o out/ensemble-check
out/ensemble-check > /dev/null
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -I../native group-sample.c out/libspt.a -L../native/out -lphasepaint -Wl,-rpath,'$ORIGIN/../../native/out' -pthread -o out/group-sample
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -I../native clocked-check.c out/libspt.a -L../native/out -lphasepaint -Wl,-rpath,'$ORIGIN/../../native/out' -pthread -o out/clocked-check
out/clocked-check
"$cc" -std=c11 -O2 -Wall -Wextra -Werror -I../native uhd.c out/libspt.a -L../native/out -lphasepaint -Wl,-rpath,'$ORIGIN/../../native/out' -pthread -o out/uhd
