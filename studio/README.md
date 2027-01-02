# Phasepaint Studio

[Direct a scene](../experiments/living/) · [Remix a painting](remix/) · [Leave one on the wall](ambient/) · [Build the workshop](WORKSHOP.md) · [Edit maps](maps/) · [Adjust lighting](light/) · [Direct the camera](spatial/)

Studio is the set of authoring tools in this repository. Use the scene editor to change a clock, [Rillpaint](https://github.com/bayleafwalker/rillpaint) to correct individual pixels in a map, and [Phasepaint Player](../blood-native/) to check the compiled result. Keep the editable scene and maps alongside your export.

## The Passing Light · offline study

Extract editable masks and inspect **compiled Blood frames** alongside the [full native review](../assurance/Review.md). This is a demo-specific experiment. Nothing here is loaded by the player. Run from the repository root with Python 3.12. The commands leave outputs under the ignored `studio/out/` directory.

[Compile editable weather, depth and motion maps](maps/)

## Start with the painting

```sh
uv venv --python 3.12 studio/.venv
. studio/.venv/bin/activate
uv pip install -r studio/requirements.txt
python studio/review.py --mask-only --out studio/out/glass
python studio/review.py --mask-only --point 1460 93 --box 1441 80 1501 111 --out studio/out/pane
```

Open `mask.png` in a pixel editor. The original 1720 × 720 grid is preserved. White selects a pixel, black leaves it alone. Paint without antialiasing and save a separate 8-bit grayscale PNG. Reuse it with `--edit corrected.png`. A full review checks the complete lantern, so use all four panes for that comparison.

`region_labels.png` assigns each four-connected region in the final mask a stable ID for that review. `review.json` lists each ID, pixel area and bounds. A full playback review also reports how many changed pixels each region covers and its per-region mask coverage, so a missing pane stays visible in the diagnostics instead of disappearing into one union score. IDs are local to the exported mask; rerun after editing to get a fresh labeling.

Repeat `--point X Y` to replace the four default seeds. The box excludes the right and bottom edges. Each fill follows four-connected pixels within `--tolerance` of the seed in every RGB channel (default 60). With SAM 2 enabled, the same prompts also yield a raw proposal. Snapping adds disconnected matching colour components when a majority lies in the proposal, capped at the larger of 2,048 pixels or four times the largest explicitly seeded component. This keeps small disconnected material while preventing a broad proposal from pulling in an entire large background region. Compare `connected.png`, `sam2.png` and `snapped.png` before using the final `mask.png`. The latter includes any explicit edit.

## Check the animation

```sh
player="$(nix build --no-link --print-out-paths .#blood)/bin/phasepaint"
python studio/review.py --player "$player" --out studio/out/exact
python studio/test_review.py --player "$player"
python studio/review.py --player "$player" --inject-fault --out studio/out/fault
```

The last command must exit 1. It changes a central divider pixel and freezes the surf in the sampled frames, and shifts the lighthouse one pixel at tick 200 in the full-cycle stream. The tests also roll the mask sideways and reverse the lantern clock. Exact findings retain readable `action` text and add `kind`, `target`, and a typed `repair` object under `diagnostic_schema: studio-diagnostics/v1`. For example, an unmasked pixel reports `kind: motion_outside_mask` with repair kind `compare_mask_with_animation`, target `lighthouse`, and the first affected coordinate and tick. This repair deliberately asks the reviewer to compare both mask and playback: the same coverage mismatch can come from an incomplete mask or a player change. `injected: true` marks deliberate fault runs so agents do not mistake the control for a spontaneous regression. The repair kinds are suggestions, never automatic edits. Every full review streams all 384 ticks through the native player, checking changed lantern coverage, a fixed mullion, four known red-channel schedules, 96-tick repeats and a living surf crop. It retains only the changed-pixel union and ten frames for contact sheets and model review. `observed.png` is the full-cycle union of changed pixels in the lighthouse region. `review.json` keeps sampled-frame and full-cycle IoU scores. Their overlap with the proposal tests playback coverage, not semantic segmentation accuracy.

`review.json` includes the input hash, sampled RGB hash, tick list and crop origins. Use `contact.png` to check findings at the corresponding column. This samples ten ticks including 383. The gap between ticks 96 and 383 is deliberate. Keep the 384-frame native parity and loop checks.

## Optional model review

Review upstream permissions before downloading. [Meta CoTracker3](https://github.com/facebookresearch/co-tracker/blob/82e02e8029753ad4ef13cf06be7f4fc5facdda4d/LICENSE.md) is **CC BY-NC 4.0**. This optional comparison is for noncommercial research. [SAM 2.1 tiny](https://huggingface.co/facebook/sam2.1-hiera-tiny), [torchvision RAFT Small](https://docs.pytorch.org/vision/stable/models/generated/torchvision.models.optical_flow.raft_small.html), [SqueezeNet](https://docs.pytorch.org/vision/stable/models/generated/torchvision.models.squeezenet1_1.html) and [LPIPS](https://github.com/richzhang/PerceptualSimilarity) retain their upstream terms. No weights or third-party source archives are included.

```sh
uv pip install --torch-backend cpu -r studio/requirements-models.txt
sh studio/fetch.sh studio/models
python studio/review.py --player "$player" --out studio/out/learned --models studio/models
python studio/test_review.py --player "$player" --report studio/out/learned/review.json
```

Only setup needs a network. Downloads are public HTTPS GETs. Inference checks the local SHA-256 manifest, imports the pinned official CoTracker predictor and model modules from a temporary extraction, uses weights-only PyTorch loads and loads the SAM image model from local safetensors. No hub entrypoint or remote model script runs. If an upstream file changes, inspect its provenance before accepting another digest. Use a fresh cache directory. `--mask-only --models studio/models` needs only the four files under `sam/`. The Transformers checkpoint also contains video components, so the image-only loader warns about model type. Missing or mismatched image-model parameters fail the run.

## Measured on the bundled demo

The CPU run used the released 1720 × 720 demo plate and matching pack. Timings depend on contention. Two full CPU runs took about 31 and 92 seconds. Three 192 × 192 crops cover lantern, foam and arch. Coordinates inside model diagnostics are relative to the named crop. Only the exact checks fail the review. The learned scores direct visual inspection.

| Observation | Practical reading |
| --- | --- |
| SAM 2 selected 1,713 pixels. All 1,217 animated glass pixels were included, plus 496 extras. IoU was 0.71045. Four connected fills and the snapped result each reached 1.0. | Keep the cheap fill here. Inspect the dividers before accepting a raw proposal. |
| CoTracker3 reported 0.2925 px peak drift on four fixed landmarks. It recovered a known four-pixel horizontal translation as 4.0163 px. | Keep the mullions pinned. Review visibility alongside offsets before trusting a track. |
| RAFT Small estimated 4.1677 px median horizontal displacement on the translation control. The 95th percentile magnitude was 0.237 px on identical input, 0.305 on the changing lantern and 1.091 on foam. A synthetic counter-flow control also scores the left and right halves separately after shifting the same foam texture four pixels in opposite directions. | Check `*-flow-error.png` at the reported forward/backward disagreement. White means roughly two pixels or more. Against authored integer offsets on interior foam, median endpoint error was 0.924 px and p95 was 2.036 px. Keep the authored paths. The counter-flow result only checks whether RAFT preserves two opposite directions in one crop; it does not validate Blood lane ownership or material boundaries. |
| LPIPS v0.1 with SqueezeNet ranked foam tick 48 highest against tick 0 (0.05846). The identical pairs scored zero. | Inspect that tile first. An intended change can rank highly. |

The translation controls roll a copy of the native crop horizontally. The CoTracker control uses five steps from zero to four. No held-out paintings, occlusion annotations, artist correction timings or perceptual judgements were collected. These measurements do not establish that the models improve authoring speed.
