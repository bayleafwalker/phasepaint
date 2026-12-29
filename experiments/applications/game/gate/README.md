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
   **Open lights** restores a matching file as one undoable edit or
   opens a review for another known edition. A backup contains no
   timestamps or undo history.
5. **Forget** asks before clearing both choices and their history. With
   a damaged record, preview still works. Clear explicitly before reopening
   your backup. A storage failure leaves an unsaved change unapplied.
   If storage cannot open, the page labels the session tab-only. Use
   **Save lights** before closing it.

## Carry a light into another edition

Light the lamps in **At dusk**, then choose [Moonrise](./?edition=moon).
Under **Carry lights from**, choose **At dusk** and press **Review choices**.
The dialog compares the two records. Tick only the switches to change
and press **Copy selected**. The source keeps its own history. Undo in
Moonrise reverses the whole copy in one step. Scrub before the transfer
to see the bird keep its own position. No clock or playhead is imported.

[Closed waters](./?edition=warning) changes the east lamp from a channel
marker to a red warning that closes the channel. The review explains the
disagreement and disables this switch in both directions. The west lamp
can still transfer. Close the dialog and use the east switch directly to
make a new decision in the destination edition.

A same-browser transfer rereads the source and destination inside one
write transaction. If either changes while the review is open, reopen the
review. A file is a snapshot, so only the destination is checked again.
Use **Save lights** and **Open lights** across devices. The original v1
receipt still works. Unknown revisions cannot supply a mapping through
an imported file. A checksum catches damage but does not authenticate
the visitor. **Forget** clears the selected edition only.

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
replica or remote tracking is provided.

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
for id in moon warning; do
  node build.mjs "$out/$id" "$id"
  cmp "$id.qfp.gz" "$out/$id/demo.qfp.gz"
done
node --test --test-isolation=none *.test.mjs
node check.mjs
node check-author.mjs
```

The dusk phase pairs are ordered boat, flight, glint, west and east. A
lamp uses 0/2 or 1/2. Moonrise and Closed waters reverse the clock order
and give the bird a different starting phase. The [edition list](editions.mjs)
binds the exact compressed programs to reviewed meanings. Keep the event
ID stable only while the meaning is unchanged. Check new art, clock
bindings and event semantics before adding a digest. Retain the old
mapping for visitors moving from an earlier edition. The native CLI renders supplied
phases. Storage and interaction belong to the browser host.

The 37,676-byte dusk program matched native Blood and Wasm on 1,732 frames
and event sets, covering all four choices at 432 samples per 36-second
turn plus the wrap at 12 Hz. Each lamp changed 162 pixels confined to its
pier throughout this schedule. The moonlit and warning editions matched
the same number of frames and events each, for 5,196 comparisons in total.
These checks cover the sampled schedule.
The browser check uses Playwright, Chromium in CHROME and a temporary
offline profile to test concurrent choices, a simulated next-day return,
aborted writes, damaged saves, program mismatch, tab-only fallback,
stale reviews, cancellations, selective copy and a changed meaning.

## Rehearse an edition change

Open **Rehearse edition changes** from Gate Watch or visit
[the author page](http://127.0.0.1:8765/experiments/applications/game/gate/author.html).
Start with the two lit lamps or open a JSON copy exported with **Save lights**.
This reads only the copy you choose. It never opens the visitor database.
All adjustments disappear on reload.

1. Choose the old and new paintings. Toggle switches under the first two
   pictures to set up a disagreement. Scrub the crossing to compare all
   three Blood frames and their active events at the same instant.
2. Enter a new display name. Lamp identity and event stay fixed, so the
   result should stay identical. Clear **Carry over** to retain the new
   visit's own position, including an explicit off.
3. **Try a change of meaning** sets the old east lamp to on at dusk and
   the new warning to off in Closed waters. The warning remains off.
   Turn it on in the middle picture to check the reverse case.
4. **Retire** holds that input dark in both new pictures. The original
   position comes back when you restore the switch.

Retirement simulates a removed choice on an existing pier. The art still
contains its unlit sconce. A name edit here changes the label only.
A new event contract requires a reviewed program and registry entry.
There is no way to approve a mapping or write a visit from this page.

The rehearsal test covers 2,304 combinations of editions, old and new
positions, selection and retirement. The offline browser check denies
storage access, checks damaged copies and packs, and compares all three
dusk canvases at 35.999 s with native Blood.
