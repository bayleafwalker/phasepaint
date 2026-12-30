# A drawing from Studio to an offline talk

Use Node 24, the repository’s Playwright dependency and Chromium. Run
from `experiments/materials`.

```sh
CHROME="$(command -v chromium)" node acceptance/check.mjs
```

Omit `CHROME` to use Playwright’s installed browser. The test copies only
publication inputs into an isolated folder under `acceptance/`. Each run
uses an ephemeral loopback port and fresh browser profiles. Cleanup removes
that run’s copy. An existing `dist/`, standalone talk or editable source
in the main tree is outside this test.

## What the presenter does

1. Open a copy of the Studio example with Finnish labels and literal
   markup-like text. Rename the two linked endpoints to **Saapuneet** and
   **Käsittely**. Preview 57, 0 and Unavailable. Save while the preview
   is unavailable.
2. Feed that actual download to `node publish.mjs --drawing=PATH`, then
   run `node offline/bundle.mjs` in the copy. The two HTML exports must
   agree byte for byte. The edited JSON keeps the editor lock. Published
   data drops it. A second source with the wrong measurement unit must
   fail without overwriting the working publication.
3. Start the talk directly at **Retries** and **One attempt** in separate
   profiles. Repeat with a renamed single HTML file in a different folder,
   disconnected before the first navigation. Open **Drawn route**.
   The independently specified waiting counts are 57 and 0 at ten seconds.
4. Seek to 17 seconds with End. **Recorded run** must also be drained.
   Return to **Drawn route**, reset to the cue, navigate with the keyboard
   and buttons, prepare the remaining recordings and disconnect. All eight
   views must preserve labels, typed readings, connector geometry and
   cue-local overlays without fetching anything else.

## Controlled failures

- Hold the **Retries** response until the presenter goes back to **One
  attempt**. The late result must leave the current cue intact.
- Return a missing recording, a truncated nine-byte body or a structurally
  valid stream with an unbalanced first sample. The visible value and
  accessible name must say **Unavailable**. A valid zero must still read
  **0**. Restoring healthy responses and revisiting the cue must recover.
- The [fixture](fixture.mjs) contains accented text, a closing script tag
  and literal formatting tags. Labels must remain plain text in both
  editions. The browser check rejects unapproved requests and script errors.

The checks cover the default three-painting edition in Chromium. They do
not contact an external service or establish compatibility with every host.
