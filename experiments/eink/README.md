# Paintings on paper

A Phasepaint painting can drive an e-paper panel that sleeps between changes. Any pose follows from UTC, so the device works out what to show, which rectangles changed and when to wake. The device core and the planner are [Blood](blood/). **Nothing here has run on a real panel or microcontroller.**

![Last Ferry on the simulated mono panel (top) and Spectra 6 panel (bottom)](preview.png)

## Run it

`build.sh` assembles a Blood package from [blood/](blood/) plus the player's own kernel, program validator and `edge_wait`. It takes Blood and clang from the flake. The tests need Node 24.

```sh
./build.sh /tmp/eink                          # the planner and device stand-in
F=../living/ferry/last-ferry.qfp.gz
/tmp/eink/eink schedule $F mono 2027-01-02T12:00:00Z 1
/tmp/eink/eink measure $F                     # the authoring table below
/tmp/eink/eink energy $F                      # the energy table below
/tmp/eink/eink preview $F preview.png
node --test --test-isolation=none eink.test.mjs   # 18 tests, about 7 s
node --test --test-isolation=none mcu.test.mjs    # Cortex-M under QEMU, about 15 s
./build.sh /tmp/eink lib                      # core as libeink.a and eink.h
./build.sh /tmp/eink mcu                      # ARM and RISC-V objects
```

Profiles are `mono`, `gray4`, `spectra6` and `acep7` ([panels](blood/cli/panels.blood)), all 800 × 480 with a three-minute minimum interval; `mono:900` overrides it.

## How a wake works

Time is cut into grid points one interval apart. At grid time `g` each clock reads one sample number, and that is the whole slow-panel policy:

- **stretch**: `g × authored turn ÷ chosen seconds`, a slower clock;
- **hold**: a fixed sample;
- **live**: `g × hz`, as authored.

The next wake is the first grid point where the panel image differs, or the first of the next UTC day. A refresh is full on the first change in each block of six grid points (so at most five partials run together), once a day, and whenever the device cannot vouch for the panel. The device keeps two numbers across sleep: the grid time on the panel and the planned wake. Lose them, wake late or have the clock corrected and it refreshes in full. The old image for a partial refresh is rendered again from the first number, so no framebuffer survives sleep. Dithering depends only on ink and panel position, so an unchanged painting pixel never changes on the panel.

## Fast clocks on a slow panel

Last Ferry was authored at about 14 pose changes a second, on three clocks: the crossing (8 s), water (1⅔ s) and wind (3 s). One day on the mono profile:

| Policy | Refreshes | Pixels changed per refresh | Crossing step, of 32 poses |
| --- | ---: | ---: | ---: |
| Sampled as authored | 480 | 1.04% | 16.0 |
| Every clock one pose per wake | 480 | 2.29% | 1.0 |
| Crossing stretched, water and wind held (default) | 450 | 1.77% | 1.1 |
| All held | 1 | 0% | 0 |

Sampling as authored aliases: 180 s is a whole number of water and wind turns, so both freeze, and half a turn past whole for the crossing, so the ferry jumps between two poses. Moving everything redraws water that reads as noise. The default guesses that the longest clock tells the story; an author should be able to say. `eink wake` takes other clocks, such as `s5760,h0,l`.

## What is checked

[oracle.mjs](oracle.mjs) checks the Blood core from outside: it draws through the Lifeblood Wasm reader, maps and boxes by itself and finds the next change by comparing every grid point. Wake times, rectangles, flags and pixels must agree through late and missed wakes, clock jumps and power loss. Dropped and short rectangles, a false record of the panel and a damaged painting are caught, and a Blood test shows a wake allocates nothing. Before the C core and JavaScript planner of `ddeb204` were removed, Blood matched them on 17 schedules (3,333 wakes, 11,800 rectangles, 698,295,568 pixels), energy and authoring figures and preview pixels.

## On a microcontroller

Blood has no Cortex-M or ESP32 target. [build.sh](build.sh) builds for wasm32, keeps the LLVM IR the compiler hands to clang, and [mcu.sh](mcu.sh) retargets it, turning the allocator's two wasm memory instructions and thread-local storage into plain ones. This is unsupported by Blood and may break with a new compiler. The M0+ and M4 builds give the native build's wakes, rectangles and pixels for 30 wakes of two paintings on an emulated core. ESP32-C3 only compiles: no RISC-V helper library was built, so it was neither linked nor run.

| Measured | Blood | Old C |
| --- | ---: | ---: |
| Cortex-M0+ object / linked, bytes | 17,671 / 18,072 | 4,268 / 5,836 |
| Cortex-M4 object / linked, bytes | 16,827 / 17,292 | 3,816 / 4,820 |
| ESP32-C3 object, bytes | 21,919 | not tried |
| Peak stack, M0+ / M4 under QEMU, bytes | 1,056 / 924 | about 600, estimated |

The Blood build does more: the player's full validator, and overflow and bounds checks. RAM for Last Ferry on M0+ is about 7.6 KB (estimated sum): 6.5 KB of caller buffers including an 800-byte row, 272 bytes static and the stack. The C core needed about 11 KB. The painting stays in flash, 69 KB uncompressed.

## Energy for Last Ferry

| Panel and interval | Refreshes a day | J a day | Days on 2000 mAh |
| --- | ---: | ---: | ---: |
| Waveshare 7.5" V2 mono, 180 s | 450 (80 full) | 55 | 481 |
| Same, 900 s | 90 (16 full) | 12 | 2,182 |
| Waveshare 7.3" Spectra 6, 180 s | 450 | 830 | 32 |
| Same, 900 s | 90 | 167 | 159 |

All of this is **estimated** from datasheet inputs. Days assume an ideal 3.7 V cell and ignore self-discharge, regulators and board leakage, so long figures will not be reached. At 180 s the mono total is mostly the processor.

Datasheet inputs: the [7.5" mono panel](https://www.waveshare.com/wiki/7.5inch_e-Paper_HAT_Manual) refreshes at 26.4 mW in 4 s full or 0.4 s partial; [Spectra 6](https://www.waveshare.com/wiki/7.3inch_e-Paper_HAT_(E)_Manual) under 70 mW in 25 s (another listing says 12 s); the ESP32-C3 (datasheet v2.5, tables 5-8, 5-9) takes 28 mA running and 5 µA in deep sleep at 3.3 V. One second awake per wake is estimated. The mono manual asks for 180 s between refreshes, one at least daily, a full one after several partials and panel sleep in between.

## Mains-powered signs

A 43-inch Samsung QM43C draws 74 W on and 0.5 W in standby ([EU product sheet](https://images.samsung.com/is/content/samsung/p6/common/energylabel/common-energylabel-lh43qmcepgcxen-productfiche.pdf), datasheet), 648 kWh a year if left on (estimated); changed regions do nothing for an LCD backlight. The engine gives a sign the same pose on every screen from UTC alone, small offline files and changed regions. It does not give frame-locked screens, distribution, scheduling, monitoring, signing or video.

## Limits

- LFB1/LFB2 only. No palette packs, SPT1, events, drivers or lighting.
- A trap in the microcontroller build returns zero, as for any Blood library call; no test provokes one there.
- Integer upscaling with a border. Rectangles are merged boxes, not a proven minimum, capped at eight.
- Colour uses nominal RGB, not measured pigments, and looks harsh: Last Ferry's dim sky turns green on Spectra 6. Ghosting, temperature and waveforms are not simulated.
- Painted rectangles need controller-specific SPI code, including sending the old pixels (`pp_row` at the shown time) after the panel was powered down.

## Outside Blood

`build.sh` and `mcu.sh` drive Blood, LLVM and nix. `oracle.mjs`, `eink.test.mjs` and `mcu.test.mjs` are JavaScript so the check is not the code under test. `mcu-check.c` is bare-metal startup and file access, which Blood lacks. Gzip and PNG are in [codec.blood](blood/cli/codec.blood) since Blood's std has neither.

## Next hardware step

Put a 7.5" V2 mono panel on a Cortex-M or ESP32-C3 board behind a current meter, call the library from SPI code, keep the two numbers in retained memory, then measure energy per wake and in sleep, and photograph ghosting after five partials.
