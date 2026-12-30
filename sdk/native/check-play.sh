#!/usr/bin/env bash
# Called in the extracted-client directory with a reader command.
set -euo pipefail
for record in *.resume; do
    base=${record%.resume}
    "$@" "${base%-*}.pp" --play "$record" 12 "${base##*-}" > actual 2> events
    cmp "$base.frames" actual
    cmp "$base.active" events
done
reject() {
    local status=0
    "$@" > bad 2> error || status=$?
    [[ $status == 2 && ! -s bad ]]
}
reject "$@" pn.pp --play lfb-1.resume 12 1
reject "$@" lfb.pp --play lfb-18446744073709551615.pr 2 1
reject "$@" lfb.pp --play lfb-1.resume 2 18446744073709551615
reject "$@" lfb.pp --play lfb-1.resume 0 1
reject "$@" lfb.pp --play lfb-1.resume 2 0
reject "$@" lfb.pp --play lfb-1.resume -1 1
reject "$@" lfb.pp --play lfb-1.resume 1 18446744073709551616
echo "Playback matched 120 frames and event sets, rejected seven invalid ranges or inputs"
