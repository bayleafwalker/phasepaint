# Reviewing a build

Run from the root of the checkout. The default destination is a fresh temporary directory. An explicit output path must be new.

```sh
nix run .#review -- --out /tmp/first
nix run .#review -- --crop 1441 80 60 31 --baseline /tmp/first --out /tmp/lantern
nix run .#review -- --inject-fault
```

The last command must fail. It injects a stripe into the scanner alone. The real seek images and comparison stream stay clean. These review files are local and disposable. Save selected reports and contact sheets with a revision when retaining results.

Nix builds the Blood renderer, a C pixel scanner, the reference executable and the Python standard-library reporting script. The default runtime package stays unchanged. The review runs headless. Playback consumes a packed scene. The reference evaluates the authoring score using QuickJS, C and Rust palette scatter. Regenerate a changed score with `node blood-native/pack.cjs` before reviewing it and include new files in the Nix source. A stale pack that changes output fails comparison.

## Read the evidence

1. Inspect `painting.png` and `movement.png`. The latter stores the largest mean absolute RGB change at each pixel between adjacent ticks, rounded up. Dark can mean intentional stillness or missing motion.
2. Read `report.json`. Check the 384 transition totals, longest edge endpoint, isolated returns and scene events. The lighthouse checks the sweep order and a dim interval at selected ticks and keeps sampled mullions fixed. A frozen lantern can pass whole-frame motion and wrap checks.
3. Inspect `wrap.png`, `edge.png` and `peak.png`. Each shows six consecutive poses in reading order. The report lists their ticks. The default crop centres on the end of the longest abrupt edge and stays fixed across all three strips. Repeat with `--crop X Y WIDTH HEIGHT` to test other regions. Look at the full composition whenever a crop misses the cause.
4. Use a passing prior directory for baseline comparison. Frame CRCs flag changed ticks over the whole scene and check selected fresh seeks against the streamed poses. They can collide. The comparison against the reference checks every byte independently. A change relative to a baseline prompts inspection. It does not itself fail a review.

The review fails on a bad stream, renderer mismatch, failed seek or scene check, entirely still loop, a high-contrast edge at least 96 pixels long or a wrap change greater than four times the mean. The last two thresholds are heuristics. Inspect a failure before changing the art. No metric judges the final aesthetic or verifies scanout. Check the actual window for pacing and keep the WebGL panorama on its separate hardware tests.

Review a custom gzip with `nix run .#review -- --pack painting.qfp.gz`. The native player checks incremental replay and movement. Custom packs skip lighthouse events and independent reference checks, so parity is null.
