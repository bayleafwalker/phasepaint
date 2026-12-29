# Independent reading and motion review

[Open the study](study.html) · [Practice with synthetic labels](study.html?practice) · [Teaching figures and briefs](./)

This is a facilitator-run study. The local browser keeps work in memory. It downloads JSON only when the reviewer chooses **Save response**. There is no submission endpoint. Participation, data retention and any sharing are decisions for the people running the study. Avoid names or identifying details in the notes. Raw response files contain free text. Keep them private.

## Run without a network

From this directory with Node 24, build a new single-file page.

```sh
node research.mjs standalone /tmp/independent-review.html
```

Open that file in Chromium. It includes the two figures, the original Last Ferry pack and Blood Wasm. Its content policy blocks network access. The hosted page uses the same scripts with assets fetched from the local origin. Use a fresh session per reviewer and activity. Practice runs carry the label `synthetic` and cannot be pooled with participant runs. No outside recruitment, reader results or artist preferences are included.

## Reader

Assign consecutive readers to slots 1, 2, 3, 4 and repeat. Randomly choose the first slot before starting. The four slots counterbalance which problem appears first and whether the interactive or still condition comes first. The session seed selects the order of waves and bells. Both figures start still. Interactive questions enable play, pause, step and scrub. Do not show the teaching page or answer checker until all responses are recorded.

Each reader answers both conditions of the crest and bell questions. The final two stills test a fresh reversed slope and a new pair of bell periods. These indicate transfer after exposure to both conditions. They cannot isolate which condition caused the transfer. Give no hints or correction between trials. Use the optional notes for ruler confusion or explanations. The intended five-reader run is descriptive and cannot establish general effectiveness.

## Artist

Three rounds isolate ferry crossing, water and wind. Three simultaneous Blood renders in each round use half, authored and double speed on the selected input. The others retain their original periods. All views use the same timeline, crop, zoom and 144 Hz sample profile. They repeat together after 240 seconds. The browser can skip samples between refreshes. The reviewer must advance the timeline before scoring. Ask reviewers to watch at least one full crossing and the corresponding reflection. Rate motion readability and visual appeal from 1 to 5 independently. Equal scores are allowed. A shared scene cannot establish a general preference across art styles.

## Harbour cohort

Prepare three directories of JSON submissions named by brief ID. Give all three routes the same brief set. Keep their mapping to directories private. Build a fresh kit from trusted local material.

```sh
PLAYER=/path/to/phasepaint node research.mjs prepare /tmp/harbour-review /path/to/A /path/to/B /path/to/C
```

Only `kit.json` goes to the review session. Keep `private-scores.json` with the facilitator. The latter records mechanical points, pass flags and render availability by brief in argument order, indexed 0, 1, 2. Compare those rows with the corresponding `brief-index` entries in the report. An unavailable item has no rating. Only briefs absent in all three directories are omitted. Do not count those as attempted. A compilation or reference mismatch stops preparation. The kit contains binary paintings, never the text of model replies.

The native compiler produces LFB1 for each validated, renderable harbour scene, including mechanical failures that fit the two-clock 16 × 12 stage. Wasm and the scene renderer compare all 64 pairs of eighth-turn inputs at preparation. The reviewer sees both clocks moving together at eight held steps per second. Timing, appearance and direction can be judged visually. Hidden geometry and clock identity remain separate mechanical checks. Trials and view order shuffle independently. Hiding labels supports ordinary blinded review. Someone inspecting the underlying files could infer identity.

On 29 December 2026 the separately retained ten-brief local cohort produced 27 renderable entries across 30 attempts. Nineteen passed the mechanical checks, eight were renderable failures and three could not be shown. All 1,728 tested pose pairs matched. No entry for the later eleventh brief was supplied by any route. These are preparation results, not human rankings.

## Analyse

Run one activity and asset revision per report. Keep synthetic exercises separate from participant files.

```sh
node research.mjs report /path/to/participant-reader-*.json
node research.mjs report /path/to/participant-artist-*.json
node research.mjs report --kit /tmp/harbour-review/kit.json /path/to/participant-harbour-*.json
```

Responses include a random session ID, assignment, presentation seed, exact item order, raw answer strings, notes, elapsed visible milliseconds, visibility interruptions and transport actions. Elapsed time includes deliberation and typing. Action counts include scrub input events. No identity, camera, media recording or absolute timestamp is requested. The reporter checks the complete expected order, answer shapes, ranges, duplicate session IDs, activity and revision. It cannot verify that one person supplied only one file.

Each measure has count, sum and mean. Reader correctness is recorded as 0 or 1. Motion ranks use 1 for best and average tied positions within each criterion, excluding missing entries. Fewer than two renderable entries yields no rank. Check the number of views available before comparing ranks across briefs. Aggregates omit notes and session IDs. There are no inferred preferences or automated publication.

## Recheck

```sh
PLAYER=/path/to/phasepaint node --test --test-isolation=none *.test.mjs
CHROME=/path/to/chromium node check.cjs
CHROME=/path/to/chromium node study-check.mjs /tmp/harbour-review/kit.json
```

Without a kit the browser check runs reader and artist sessions. Only synthetic sessions run in the test. The browser check exercises a 320-pixel layout, rejects broken kits and monitors for unexpected HTTP requests from the offline file. Test downloads are discarded.
