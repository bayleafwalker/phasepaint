# Paintings on paper

A Phasepaint painting can drive an e-paper panel that sleeps between changes.
Any pose follows from UTC, so the device works out what to show, which
rectangles changed and when to wake. There is a planner in JavaScript, a
C99 device core and a simulated panel. **Nothing here has run on a real panel.**

![Last Ferry on the simulated mono panel (top) and Spectra 6 panel (bottom)](preview.png)

## Run it

Use Node 24 from this directory. `build.sh` takes `cc`, or gcc from nixpkgs.

```sh
node run.mjs ../living/ferry/last-ferry.qfp.gz mono 2027-01-02T12:00:00Z 1   # schedule
node --test --test-isolation=none eink.test.mjs                              # 15 tests, about 4 s
node measure.mjs && node energy.mjs && node preview.mjs                      # figures below
```

Profiles are in [panels.mjs](panels.mjs): `mono`, `gray4`, `spectra6` and `acep7`,
all 800 × 480 with a three-minute minimum interval.

## How a wake works

Time is cut into grid points one interval apart. At grid time `g` each clock
reads one sample number, and that is the whole slow-panel policy:

- **stretch**: `g × authored turn ÷ chosen seconds`, a slower clock;
- **hold**: a fixed sample;
- **live**: `g × hz`, as authored.

The next wake is the first grid point where the panel image differs, or the
first of the next UTC day. A refresh is full on the first change in each block
of six grid points (so at most five partials run together), once a day, and
whenever the device cannot vouch for the panel. The device keeps two numbers
across sleep: the grid time on the panel and the planned wake. Lose them, wake
late or have the clock corrected and it refreshes in full. The old image for a
partial refresh is rendered again from the first number, so no framebuffer
survives sleep. Dithering depends only on ink and panel position, so an
unchanged painting pixel never changes on the panel.

## Fast clocks on a slow panel

Last Ferry was authored at about 14 pose changes a second, on three clocks: the
crossing (8 s), water (1⅔ s) and wind (3 s). One day on the mono profile:

| Policy | Refreshes | Pixels changed per refresh | Crossing step, of 32 poses |
| --- | ---: | ---: | ---: |
| Sampled as authored | 480 | 1.04% | 16.0 |
| Every clock one pose per wake | 480 | 2.29% | 1.0 |
| Crossing stretched, water and wind held (default) | 450 | 1.77% | 1.1 |
| All held | 1 | 0% | 0 |

Sampling as authored aliases: 180 s is a whole number of water and wind turns,
so both freeze by accident, and half a turn past whole for the crossing, so the
ferry jumps between two poses. Moving everything keeps redrawing water that
reads as noise at this pace. The default stretches the clock with the longest
turn to one pose per interval and holds the rest. That guess suits this
painting; an author should be able to say which clock tells the story. Pass
other clocks to `open()` in [plan.mjs](plan.mjs).

## What is checked

The C core, with its own renderer, agrees with the planner, which draws through
the checked-in Lifeblood Wasm reader, on wake times, rectangles and full or
partial flags for four paintings. Each simulated wake is a new process. Only its
rectangles are applied and the panel is compared with a full render, through
late and missed wakes, clock jumps both ways and power loss. A dropped
rectangle, short rectangles and a false record of what is on the panel are each
caught.

## Device size

Core code with `-Os` is 4,268 bytes on Cortex-M0+, 3,816 on M4 and 4,792 on
x86-64, or 5,836 and 4,820 linked with the 64-bit division helpers (all
measured). The context struct is 8.8 KB and the x86-64 stack peaks at 3.8 KB
(measured). On ARM the stack should be about 0.6 KB and total RAM about 11 KB
with an 800-byte row buffer (estimated from `-fstack-usage`). The painting is
read in place from flash: 69 KB uncompressed for Last Ferry, 100 KB for
Glasswater. No malloc, OS calls or framebuffer. ESP32 toolchains were not tried.

## Energy for Last Ferry

| Panel and interval | Refreshes a day | J a day | Days on 2000 mAh |
| --- | ---: | ---: | ---: |
| Waveshare 7.5" V2 mono, 180 s | 450 (80 full) | 55 | 481 |
| Same, 900 s | 90 (16 full) | 12 | 2,182 |
| Waveshare 7.3" Spectra 6, 180 s | 450 | 830 | 32 |
| Same, 900 s | 90 | 167 | 159 |

All of this is **estimated** from datasheet inputs. Days assume an ideal
3.7 V cell and ignore self-discharge, regulators and board leakage, so long
figures will not be reached. At 180 s the mono total is mostly the processor.

Datasheet inputs: the [7.5" mono panel](https://www.waveshare.com/wiki/7.5inch_e-Paper_HAT_Manual)
refreshes at 26.4 mW in 4 s full or 0.4 s partial;
[Spectra 6](https://www.waveshare.com/wiki/7.3inch_e-Paper_HAT_(E)_Manual) under
70 mW in 25 s (another listing says 12 s); the ESP32-C3 (datasheet v2.5, tables
5-8, 5-9) takes 28 mA running and 5 µA in deep sleep at 3.3 V. One second awake
per wake is estimated. The mono manual asks for 180 s between refreshes, one at
least daily, a full one after several partials and panel sleep in between.

## Mains-powered signs

A 43-inch Samsung QM43C draws 74 W on and 0.5 W in standby
([EU product sheet](https://images.samsung.com/is/content/samsung/p6/common/energylabel/common-energylabel-lh43qmcepgcxen-productfiche.pdf),
datasheet), so 1.78 kWh a day or 648 kWh a year if left on (estimated).
Changed-region updates do nothing for an LCD backlight. LED walls were not
modelled.

The engine gives such a sign: the same pose on every screen from UTC alone, with
no sync channel; paintings of tens of kilobytes that play offline; and the
changed regions, which can spare the player some upload work (saving not
measured). It does not give frame-locked output across screens (each needs good
NTP, and vsync still differs), content distribution, scheduling, remote
monitoring, signing or video. The test only shows that two readers agree at the
same second, on one machine.

## Limits

- LFB1/LFB2 only. No palette packs, SPT1, events, drivers or lighting.
- The core checks offsets and stays in bounds but does not reject malformed runs
  as the full validator does. Give it trusted, checked files.
- Integer upscaling with a border. Rectangles are merged boxes, not a proven
  minimum, capped at eight.
- Colour uses nominal RGB, not measured pigments, and looks harsh: Last Ferry's
  dim sky turns green on Spectra 6. Ghosting, temperature and waveforms are not
  simulated.
- Painted rectangles need controller-specific SPI code, including sending the
  old pixels (`pp_row` at the shown time) after the panel was powered down.

## Next hardware step

Put a 7.5" V2 mono panel on an ESP32-C3 board behind a current meter. Replace
[host.c](host.c) with SPI writes, keep the two numbers in RTC memory, then
measure energy per wake and in sleep, and photograph ghosting after five
partials.
