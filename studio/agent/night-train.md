# Last train at Aava

Aava is a fictional Finnish station. At the end of a blue winter evening, a passenger stands under a lantern while the light of a railcar reaches the platform. Move the train through the station with the snow held still. Then stop it in front of the windows and turn out the waiting-room light.

The [recipe](night-train.mjs) draws the scene from integer marks and crops each ink to a binary mask. It binds the lights using the same structural edit operations available to a Studio project. The resulting editable composition contains all its paint and needs no generator at playback. Set `light` to a six-digit hex colour. `flakes` controls density from 0 to 20, with zero clearing the weather for pixel inspection.

## Inspect one crossing

Supply `train: [i,12]` and `weather: [j,4]` as named phases. Coordinates below are native 160 × 90 pixels with the origin at top left. Use `flakes: 0` for repeatable ownership at these points.

| Train pose | Pixel | Observation |
| --- | --- | --- |
| 0–4 | 74,55 | The waiting-room light reflects off snow. The door and platform lantern use separate paint. |
| 5 | 36,60 | The approach event begins. Turning off the headlamp removes every visible difference from the quiet scene. |
| 6–10 | 74,55 | The passing event is active. At pose 8 the railcar hides the window reflection. Inspect with target `window-reflection` to test the hidden light. |
| 10 | 122,55 | The foreground signal stands between the viewer and the train. Its silhouette shares the `spruce` undercoat. |
| 11 | 138,60 | The train and beam have passed behind the trees. The whole visible scene matches pose 0 at the same weather phase. |

The five-second wait in a performance belongs to the host. A Living source specifies held poses and event membership, so a host can leave the station quiet for as long as it likes without resetting the weather. The four snow poses form a short repeating flurry. The snow on the roof is painted in place.

## Render a timed preview

Run from the repository root with Node 24 and the project dependencies installed. Studio samples weather every quarter second, holds the platform for five seconds and then advances through the approach, passing and departure. This is the [same performance](performance.mjs) the browser plays.

```sh
export PHASEPAINT_HOME=$(mktemp -d)
node studio/agent/cli.mjs generate '{"project":"aava","recipe":"night-train","brief":"One last train at a quiet Finnish station"}'
node studio/agent/cli.mjs render '{"project":"aava","mode":"loop","scale":4}' --binary > "$PHASEPAINT_HOME/aava.webp"
node studio/agent/cli.mjs inspect '{"project":"aava","pixels":[[36,60],[74,55]],"phases":{"train":[5,12],"weather":[0,4]}}'
node studio/agent/cli.mjs export '{"project":"aava","format":"player"}' --binary > "$PHASEPAINT_HOME/aava.html"
```

![The quiet platform and the crossing](examples/aava.webp)

[Tests](night-train.test.mjs) compare real rendered pixels, inspect foreground coverage and light interventions, review 48 independent combinations across revisions, and export a native diagnostic pack. The preview is one timing choice. It covers only a subset of those combinations.
