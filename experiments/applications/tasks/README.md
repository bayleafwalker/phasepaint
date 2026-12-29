# Wave & return

[Open the two figures](./) · [Download the briefs and starter](./#briefs) · [Scene format](../../living/)

[Run an offline reader or artist study](STUDY.md) · [Start review](study.html)

## One run with three authoring tools

Each model received the same starter and rules in a fresh context for each
brief. Each had one attempt and 150 seconds per brief. Tools were disabled
or explicitly excluded in the prompt. Scoring used all seven checks below.
[Per-brief results](pilot.json) include the additional 64-frame native Blood
replay on every passing entry. All 19 passing entries reproduced their
reference pixels. The run did not include a human ranking or reader study.

| Entry | Requested route | Passed | Total seconds across ten requests |
| --- | --- | ---: | ---: |
| A | Local worker-fast, Qwen4 35B A3B | 3/10 | 19.36 |
| B | Codex gpt-6-luna | 9/10 | 92.59 |
| C | Claude Haiku 5.5 | 7/10 | 129.41 |

These are observations of three specific routes on ten related tasks, with
different clients and default settings. Timing includes CLI startup or local
HTTP request time and any queueing. It does not isolate inference speed.
The local endpoint used temperature zero, a 1,200-token output cap and
thinking disabled. The two CLI routes used their defaults. The input
format note specified integer offsets, binary base64 coverage, cyclic
half-open events and the meaning of east and return motion. The prompt
required one JSON object with no prose. Two initial local answers failed
JSON parsing. Some submissions changed the fixed rectangle to place the
lamp. That is a contract failure even when motion looks plausible.

In a separate follow-up, the local route kept its three passing answers
and got one revision per failure. Each request included its previous
answer, the failed checks or error, the first mismatching phase if known,
and an explicit reminder to retain the lamp rectangle. It reached 6/10.
That run changed the prompt and the attempt budget. It is excluded from
the first-attempt table.

## Eleven harbour tasks

Use Node 24 from this directory. The scorer consumes data only. It never
executes a submitted program.

```sh
node score.mjs > /tmp/harbour-briefs.json
node score.mjs east /tmp/east.json
PLAYER=/path/to/phasepaint node replay.mjs east /tmp/east.json
node cohort.mjs /tmp/entry-a /tmp/entry-b /tmp/entry-c
node --test --test-isolation=none tasks.test.mjs
CHROME=$(command -v chromium) node check.cjs
```

Give each of three models the same starter, rules, one brief at a time
and the same v2 format notes. Withhold the scorer and tests. Use fresh
contexts with one attempt per brief. Record the model version, instructions,
tools, budget and elapsed time. Save each response as `<brief-id>.json` in
its assigned directory. The cohort script reports A, B and C in argument
order. A missing, invalid or oversized response scores zero. An unavailable
model is an unrun comparison. Do not supply an empty directory for it.

Each valid response gets one point per check. A pass requires seven.

1. The validated scene keeps the harbour, layer order, dimensions and 2,048-byte limit.
2. Lamp ink meets the given channel bounds.
3. Exactly eight poses use the requested clock.
4. Geometry and binary coverage match the brief, including occluded pixels.
5. The composite matches an independent pixel construction across all 64 pairs of clock poses.
6. Events have the exact requested phase boundaries and activation states.
7. The scene compiles to an exact 144 Hz LF01 pack with the JavaScript exporter.

The scorer also returns the first pixel mismatch in eighths of a turn, the
compressed pack size and a SHA-256 over 64 RGBA frames in tide-major order.
This is a digest for replay comparisons. The two clocks advance together
under default one-second drivers, so diagonal samples alone would miss
wrong-clock submissions. Run the optional native replay on a passing answer. It asks Blood to compile
the scene with exact 64-sample and 8-sample clocks and checks all 64 cropped
RGBA frames against that digest. The replay reports the compressed LFB1
size separately. These comparisons cover the tested player build only.

For the human check, anonymise entries before showing a reviewer the loops
at the same zoom and rate. Randomise the order separately for each brief.
Rank how readable and pleasing the motion is, allowing ties. Record failures
to render separately and report ranks alongside mechanical pass rates.
The narrow tasks measure adherence to a scene contract. They leave little
room to assess an artist's range.

The eleventh task combines a moving binary cutout, foreground occlusion, a
second clock and a wrapped event interval. It checks the source mask directly
as well as the composite, so hidden lamp pixels cannot satisfy the task by
accident. The tests also include static and wrong-clock watch answers, a wrong
mask, and an event boundary shifted between sampled phases. The valid watch
task deliberately includes repeated poses; repetition is accepted only at its
specified indices and clock phases.

Iteration 03 verification: the eleven reference scenes pass, while a static
watch path, a wrong watch clock, a wrong hidden mask and a shifted wrapped-event
boundary fail. The browser check reports no horizontal overflow at 320, 360 or
390 CSS pixels. Re-run the Node suite and browser check above after editing the
oracle or figures.

The recorded A/B/C cohort predates this task and remains a ten-task result.
When rescored with the current denominator, those saved directories are 3/11,
9/11 and 7/11; the eleventh response is missing in each. Treat this as a
missing attempt, not evidence about performance on the combined case.

## Five-reader teaching pilot

The wave plate stores 64 phase steps per turn. Its time term advances two
steps per eighth second. With slope measured in phase steps per pixel,
crest velocity is 16 divided by slope in pixels per second. Each strip has
one wave. The clock figure draws returns over 132 seconds, enough to include
every first common return for periods between 2 and 12 seconds.

Start with both figures paused. For each of five readers, compare a still
with an interactive view using different problems. Alternate which view
comes first. Keep the explanations, answer checker and jump control closed
until the reader records each answer. In the interactive condition allow
play, pause, stepping and scrubbing.

- Wave A uses six waves and wave B uses twelve reversed. Ask which strip
  travels farther in a second, in which direction the lower crest travels,
  and how far. Supply the same phase rule in both conditions.
- Clock A uses periods 6 and 9. Clock B uses 8 and 12. Ask for the first
  positive second when both bells ring.

Counterbalance A and B across conditions. Record correct answers, time and
any confusion about the ruler. Compare the number of readers answering
each question correctly in each condition. An improvement is a reason for
a larger trial. Five readers cannot establish general teaching efficacy.
No telemetry is collected by the page.
