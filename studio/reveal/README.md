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
