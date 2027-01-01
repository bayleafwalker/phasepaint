# Backgrounds and persistent choices

[Play Gate Watch](gate/) to light two lamps, come back later or test a
choice without changing your save. This [browser scene](gate/README.md)
uses the Blood player and a local history. The Godot project below
remains independently runnable.

## A Godot background for long scenes

Open this directory as a Godot 4 project or run `godot --path .`.
North Mole fills the window. Its beam and signal share a clock, the water
has another, and a passing light activates a marker. The demo uses the
[144 Hz Blood program](../../living/lifeblood/programs/north-mole.qfp.gz)
copied into this project so it runs without reading outside its resource
directory. Its two clocks repeat together every 20 seconds. Longer clocks
use the same direct calculation.

## Add it to a game

1. Copy `addons/phasepaint` into your Godot project and attach
   `background.gd` to a TextureRect behind the scene. The script registers
   the `PhasepaintBackground` class. It ignores mouse input.
2. Copy a gzip-compressed LFB1 program into the project and set
   **Program Path** in the inspector. Include `*.qfp.gz` in the export
   preset’s non-resource file filters for packaged builds.
3. Leave **Autoplay** on for real-time playback, or disable it and supply
   absolute nonnegative samples from a game clock. Connect
   `markers_changed` for current scene state.

```gdscript
@onready var bay = $NorthMole

func _ready():
    bay.pause()
    bay.markers_changed.connect(func(active):
        $Lamp.visible = active.has("passing-light")
    )
    bay.seek_sample(288)
    bay.play()
```

The node uses elapsed monotonic microseconds and the pack’s integer rate.
It evaluates the current sample directly after a frame stall or visibility
change. Call `pause()` for a deliberate freeze and `play()` to resume.
A seek can skip a narrow marker interval. The signal reports changes in the
active set, including backward seeks. It has no persistent delivery log.
A failed `load_program(path)` leaves the previous scene intact.

This GDScript reader validates LFB1 spans and composites their original
authored area to one nearest-filtered ImageTexture. Held pose sets skip
texture updates. Changing a pose redraws the whole authored area. This
prototype targets small backgrounds. Other QFP formats and large-scene
damage tracking are outside its scope.

## Local verification

From this directory with Godot 4, Node 24 and the native Phasepaint Player available,
run the following commands.

```sh
godot --headless --path . --quit-after 10
GODOT=$(command -v godot) PLAYER="$(nix build ../../..#blood --no-link --print-out-paths)/bin/phasepaint" node check.mjs
```

The local Godot 4.7.2 headless check matched all 15 native frame hashes over
the 96 × 48 RGBA crop and all 15 marker sets. It includes a late seek to
9,007,199,254,740,991 and a return to zero. A full loop changed the held
pose set on 240 of 2,880 samples. The test checks the marker interval at
every sample, a held frame, malformed input, and unsigned clock arithmetic
near the signed integer limit. Headless checks do not measure display rate,
GPU upload cost or game integration in a shipped title.
