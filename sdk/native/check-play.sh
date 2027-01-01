#!/usr/bin/env bash
# Called in the extracted-client directory with a reader command.
set -euo pipefail
python3 -B "$(dirname "$0")/check-grid-stream.py" "$@"
# Consecutive PR01 records can move backwards and revisit a previous view.
python3 - "$@" <<'PYTHON'
from pathlib import Path
import subprocess, sys
for media in map(Path, ['lfb.pp', 'lfd.pp', 'qfp1.pp', 'qfp2.pp', 'pn.pp']):
    records = sorted(Path('.').glob(media.stem + '-*.pr'))
    if len(records) != 2:
        raise SystemExit(f"missing stream fixtures for {media}")
    payload = bytearray()
    expected = bytearray()
    for path in records + records[:1]:
        request = path.read_bytes()
        payload.extend(len(request).to_bytes(4, 'little') + request)
        events = path.with_suffix('.events').read_bytes().splitlines()
        expected.extend(b' '.join([b'137', b'55', *events]) + b'\n')
        expected.extend(path.with_suffix('.rgba').read_bytes())
    command = [*sys.argv[1:], media, '--stream', str(137 * 55)]
    for trailer, status in [(b'', 0), (b'\x30', 2)]:
        result = subprocess.run(command, input=payload + trailer, capture_output=True, timeout=30)
        if result.returncode != status or result.stdout != expected:
            raise SystemExit(f"resident stream mismatch for {media}, expected exit {status}")
PYTHON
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

"$@" escaped-title.bin --inspect > snapshot
python3 -c 'import json
if json.load(open("snapshot"))["title"] != "Lamp \"A\" \\ 波": raise SystemExit("title mismatch")'
# Edit in the relocated CLI without needing the original JS application.
for record in *.pr; do
    base=${record%.pr}
    id=${base%-*}
    "$@" "$id.pp" --inspect --from "$record" > snapshot
    python3 -c 'import json,sys
if json.load(open("snapshot")) != json.load(open(sys.argv[1])):
    raise SystemExit("inspection mismatch: "+sys.argv[1])' "$base.json"
    "$@" "$id.pp" --inspect-playback --from "$record" > snapshot
    python3 -c 'import json,sys
if json.load(open("snapshot"))["work"] != json.load(open(sys.argv[1])):
    raise SystemExit("playback estimate mismatch: "+sys.argv[1])' "$base.bound"
    "$@" "$id.pp" --save --from "$record" > restored
    cmp "$record" restored
    for bytes in 30140 30139 8000 4; do
        "$@" "$id.pp" --fit --from "$record" --output-bytes "$bytes" > fitted
        cmp "$base.fit-$bytes" fitted
    done
    if [[ $id == qfp* ]]; then
        "$@" "$id.pp" --fit --from "$record" --grid-pixels 7534 --grid-strips 2 > fitted
        cmp "$record" fitted
        "$@" "$id.pp" --request fitted --grid-pixels 7534 --grid-strips 2 > pixels
        cmp "$base.rgba" pixels
        for cells in 7534 1; do
            "$@" "$id.pp" --fit --from "$record" --output-bytes 30140 --grid-pixels "$cells" > fitted
            cmp "$base.grid-$cells" fitted
            "$@" "$id.pp" --request fitted > pixels
            cmp "$base.pixels-$cells" pixels
        done
    fi
    if [[ $id == pn ]]; then
        for key in writes edges; do
            "$@" pn.pp --fit --from "$record" "--$key" "$(<"$base.$key")" > fitted
            cmp "$base.fit-$key" fitted
        done
    else
        mapfile -t caps < <(python3 -c 'import json,sys
w=json.load(open(sys.argv[1]))
for k in ("maxSpans","maxSourceWrites","maxWakeEdges","maxWakeSpans"): print(w[k])' "$base.bound")
        keys=(spans source-writes wake-edges wake-spans)
        limits=()
        for i in "${!keys[@]}"; do
            limits+=("--${keys[i]}" "${caps[i]}")
            if (( caps[i] > 0 )); then
                reject "$@" "$id.pp" --fit --from "$record" "--${keys[i]}" "$((caps[i]-1))" --output-bytes 4
            fi
        done
        "$@" "$id.pp" --fit --from "$record" "${limits[@]}" > fitted
        cmp "$record" fitted
    fi
    args=(--sample "${base##*-}")
    case "$id" in
      pn) args+=(--view 23920 18360 10240 5600 137 55 --hold gloaming 1 2 --hold tide 2 5);;
      lfb|lfd) args+=(--view 0 0 96 48 137 55 --hold swell 1 2 --hold turn 2 5);;
      *) args+=(--view 0 0 1720 720 137 55);;
    esac
    "$@" "$id.pp" --save "${args[@]}" > rebuilt
    cmp "$record" rebuilt
done
"$@" lfb.pp --save --from lfb-288.pr --sample 287 --release turn > released
cmp lfb-97.resume released
"$@" lfb.pp --inspect --from released > snapshot
python3 -c 'import json
s=json.load(open("snapshot"))
if s["nextChange"]!="288" or s["events"] or s["request"]["phases"]!={"swell":[1,2]}:
    raise SystemExit("release failed")'
reject "$@" lfb.pp --save --hold turn 1 1
reject "$@" lfb.pp --save --hold turn 0 0
reject "$@" lfb.pp --save --hold turn 0 4294967296
reject "$@" lfb.pp --save --release unknown
reject "$@" qfp1.pp --save --hold turn 1 3
reject "$@" pn.pp --inspect --from lfb-288.pr
reject "$@" pn.pp --save --view 0 0 1 1 3441 1
reject "$@" pn.pp --save --view 0 0 1 1 1
reject "$@" pn.pp --inspect --sample 18446744073709551616
echo "Native inspection and editing matched ten SDK snapshots and records across five formats"

python3 -c 'import json
print("PN01"+json.dumps(["Crossing",128,128,24,[["move",17]],[[1,1,0,0,255,-1,0]],
    [[0,0,[64,0,0,0],[[0,0,0,0,64,64]]*65]],None,[]]))' > crossing.bin
camera=(--view 0 0 64 64 3440 1440)
"$@" crossing.bin --inspect "${camera[@]}" > snapshot
reject "$@" crossing.bin --inspect --sample 8 "${camera[@]}"
reject "$@" crossing.bin --inspect-playback "${camera[@]}"
"$@" crossing.bin --inspect-playback --hold move 0 1 "${camera[@]}" > snapshot
python3 -c 'import json
if json.load(open("snapshot"))["work"]["writes"] != 3440*1440: raise SystemExit("held work")'
echo "Playback bounds matched SDK estimates and caught an offscreen crossing"

reject "$@" qfp2.pp --fit --grid-strips 2
reject "$@" qfp1.pp --fit --grid-pixels 32 --grid-strips 65
reject "$@" qfp1.pp --fit --grid-pixels 32 --grid-strips 0
for cells in 0 131073 -1; do reject "$@" qfp2.pp --fit --grid-pixels "$cells"; done
reject "$@" qfp1.pp --fit --grid-pixels 1 --output-bytes 3
reject "$@" qfp1.pp --fit --grid-pixels 1 --edges 1
reject "$@" pn.pp --inspect --grid-pixels 1
reject "$@" lfb.pp --inspect-playback --grid-pixels 1
reject "$@" qfp2.pp --inspect-playback --grid-strips 2
reject "$@" qfp2.pp --inspect --view 0 0 97 48 3440 1440 --grid-pixels 4608
"$@" qfp2.pp --inspect-playback --view 0 0 97 48 3440 1440 --grid-pixels 4608 --grid-strips 3 > snapshot
python3 -c 'import json
w=json.load(open("snapshot"))["work"]
if w["gridStrips"] != 2 or w["outputBytes"] != 19814400: raise SystemExit("compact estimate mismatch")'
reject "$@" pn.pp --fit --grid-pixels 1
reject "$@" lfb.pp --fit --grid-pixels 1
reject "$@" pn.pp --fit --spans 100
reject "$@" lfb.pp --fit --source-writes -1
reject "$@" lfb.pp --fit --wake-spans 18446744073709551616
reject "$@" lfb.pp --fit --from-base lfd.pp lfb-288.pr
reject "$@" qfp1.pp --fit --from-base qfp2.pp qfp2-288.pr
"$@" lfb.pp --fit --from-base lfd.pp lfd-288.pr > fitted
cmp lfb-288.pr fitted
reject "$@" pn.pp --fit --output-bytes 3
reject "$@" pn.pp --fit --writes 0
reject "$@" lfb.pp --fit --edges 1
reject "$@" pn.pp --fit --view 0 0 64 64 3441 1440
reject "$@" pn.pp --fit --from lfb-288.pr
reject "$@" lfb.pp --save --output-bytes 4
"$@" crossing.bin --fit "${camera[@]}" > fitted
"$@" crossing.bin --save --view 0 0 64 64 3225 1350 > expected
cmp expected fitted
"$@" crossing.bin --fit "${camera[@]}" --hold move 0 1 > fitted
"$@" crossing.bin --save "${camera[@]}" --hold move 0 1 > expected
cmp expected fitted
"$@" crossing.bin --fit "${camera[@]}" --output-bytes 4 > fitted
"$@" crossing.bin --save --view 0 0 64 64 1 1 > expected
cmp expected fitted
echo "Native playback fitting matched 56 SDK records, future crossings and the minimum grid"
