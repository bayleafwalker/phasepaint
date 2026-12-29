# Gate Watch

A visitor can light two lamps on the stone piers of [Glasswater](../../../living/crossing/).
Start `node studio/serve.mjs` from the repository root. Choose **Gate Watch**
in the editor footer or open
[Gate Watch on loopback](http://127.0.0.1:8765/experiments/applications/game/gate/).
The browser needs WebAssembly, gzip decompression and a secure context
such as loopback or HTTPS. The page uses local assets and has no account.

## Trying a choice

1. Click either sconce, or tab to **West lamp** or **East lamp** and
   press Space. Reload. The pier you lit still shows its flame.
2. Open the same address in a second tab. Changing the other light there
   changes the first tab too. Both tabs share **Undo** and **Redo**.
3. Enter **Preview**. Change the lamps, undo and scrub the ferry past
   the pier. Exit preview to see the latest saved choices. The painting's
   timeline and preview controls never deliver events or write progress.
4. **Save lights** exports the current two positions as checksummed JSON.
   **Open lights** applies them as one undoable edit. A backup contains
   no timestamps or undo history. Use the same edition on another device.
5. **Forget** asks before clearing both choices and their history. With
   a damaged record, preview still works. Clear explicitly before reopening
   your backup. A storage failure leaves an unsaved change unapplied.
   If storage cannot open, the page labels the session tab-only. Use
   **Save lights** before closing it.

## What persists

The IndexedDB record is local to the browser profile, origin and exact
program revision. Each committed choice has a timestamp for display.
Time never orders competing edits. A read/write transaction applies an
explicit switch position to the current record, so concurrent presses on
different lamps merge and matching presses are idempotent. Shared undo,
redo, import and reset check the revision observed by the user. A reset
generation prevents earlier switch actions from resurrecting history.
An empty generation marker remains after Forget. History holds the
current choice and up to 32 others. New choices after undo drop redo.

BroadcastChannel tells sibling tabs to reread the committed record.
Foregrounding or reopening also refreshes. Without that API, switch
writes still use transactions, but a second tab may need to regain focus
before showing the change. Browser storage can be evicted. No cloud
replica, cross-edition migration or remote tracking is provided.

## Native Blood and validation

The [scene generator](scene.mjs) adds two named phase inputs to the
original three clocks. Each flame, its illuminated glass and warm spill
are painted on the pier. The dark position tucks the lit masks behind a
stone stencil. Only the stored switch positions go to the renderer.
Native Blood can reproduce the cross-over at 2,250 ms with the west
lamp lit and east lamp dark. Run from this directory.

```sh
export PLAYER="$(nix build ../../../..#blood --no-link --print-out-paths)/bin/phasepaint"
out="$(mktemp -d)"
node build.mjs "$out/build"
cmp demo.qfp.gz "$out/build/demo.qfp.gz"
PP_PACK_DIR="$PWD" "$PLAYER" --draw-phases demo 1 4 1 4 11 16 1 2 0 2 > "$out/crossing.rgba"
node --test --test-isolation=none state.test.mjs
node check.mjs
```

The phase pairs are ordered boat, flight, glint, west and east. A lamp
uses 0/2 or 1/2. When editing the art, rebuild the program and update the
digest in [state.mjs](state.mjs) together. The native CLI renders supplied
phases. Storage and interaction belong to the browser host.

The 37,676-byte program matched native Blood and Wasm on 1,732 frames
and event sets, covering all four choices at 432 samples per 36-second
turn plus the wrap at 12 Hz. Each lamp changed 162 pixels confined to its
pier throughout this schedule. These checks cover the sampled schedule.
The browser check uses Playwright, Chromium in CHROME and a temporary
offline profile to test concurrent choices, a simulated next-day return,
aborted writes, damaged saves, program mismatch and tab-only fallback.
