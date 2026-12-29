# Inspect the layers at a crossing

Build a standalone HTML file in a new location. Set PLAYER to the native
Phasepaint binary built from this checkout.

```sh
node studio/reveal/build.mjs /tmp/glasswater.html
CHROME="$(command -v chromium)" node studio/reveal/check.mjs
PP_REVEAL_HTML=/tmp/glasswater.html node studio/serve.mjs 8766
```

Open the file offline or visit /reveal/ on the local server. Pause Glasswater,
pick a pixel and choose a possible pairing to place every slider at a
witness. At (80,43), 74 Blood probes cover ten pairs in 5,184 independent
phase cells. Try (80,71) for the corresponding reflection. Save the view to
return to a particular crossing. Open another compiled painting to inspect
its layer numbers. Its original artwork and named authoring layers stay in
the source project. The tool can inspect hidden ink even where the displayed
colour stays constant.

The [coverage calculation](../../experiments/living/lifeblood/#inspect-a-crossing)
describes which pairs can appear. A driver can skip some of them. Review motion
at the intended sampling rate as well. The offline check compares 18 witnesses
with the native CLI, tests invalid input recovery and checks narrow screens.

## Which crossings actually play?

Select **Use exported timing** to switch from independently adjustable turns
to the exact sample schedule in the pack. At (80,43), the default 144 Hz
export visits eight of the ten possible pairs. It shows the egret over the
lamp for 96 of 5,184 samples. Choose the row to inspect sample 324. The
witness is one occurrence and need not be the earliest. Play then resumes
the free preview. A sampled count describes this schedule only.

The [solver](../../experiments/living/lifeblood/reveal.mjs) combines clocks
one at a time. Suppose the prefix repeats every P samples and the remaining
clocks every S. Two prefix times with the same two owners can be merged if
they agree modulo gcd(P,S). Their possible continuations are then identical
up to a permutation. Extend each retained time by multiples of P through
the next joint period and sum multiplicities. Use integer arithmetic for
periods, witnesses and weights. The 5,184-sample case needs 3,168 joins
and 1,921 probes. Tests cover synchronized, offset and stopped clocks,
32 comparisons against enumeration and a period beyond safe JS integers.

Interactive inspection stops before exceeding 100,000 samples for any
clock, 150,000 probes, 400,000 joins or 50,000 retained classes at one
stage. Switch back to independent turns for an exact unscheduled view.
