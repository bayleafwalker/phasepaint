# Revising a recorded drawing offline

From `experiments/materials`, with Node 24, the repository Playwright
dependency and Chromium installed, run

```sh
CHROME="$(command -v chromium)" node acceptance/revision-check.mjs
```

The check builds a standalone drawing desk directly from the source. It
opens three isolated offline editor sessions and a narrow reader from disk.
It uses only the editor controls and exported files to change the artwork.
No prior publication or Harbour packs are required.

1. Duplicate the retry cue in the sorting office. Change the local label and
   binding, move a shared worker, undo and redo its move, then underline
   the local wait area using the pen. Deleting a connected worker must fail.
   The original cue keeps its local objects and the copied links point
   to the new shelf.
2. Reopen the saved drawing with the simulated two-lane outage recording.
   At 5.6 s, 252 messages wait. At 10.1 s, 402 wait. All six readings
   must survive an invalid replacement recording and remain visible on
   both sides of the edit review. Accept two Finnish labels and a new
   mark period together. A repeated proposal must be stale. Compare every
   field of the resulting drawing with the expected revision.
3. Reopen the accepted source, scrub forward and backward, then export
   the reader. Remove the recording. The new reader opens at 375 px with
   unavailable readings. Selecting the built-in retry sample yields 57
   waiting. The shared label and route persist across cues while the
   underline and the new shelf label stay on the duplicate.

The run rejects unexpected requests, page errors and leaked recording
names or payloads. Its temporary files are removed even on failure.

## Human follow-up

This is an automated editing and recovery check. It cannot establish
whether artists can discover the controls or understand the two clocks.
Give a participant the unmodified sorting office, both kit recordings
and a brief to explain delayed delivery in a new cue while keeping the
original usable. Ask a second participant to reopen the revision, change
a route and present it offline. Record which actions needed help, which
changes crossed cue boundaries unexpectedly, whether both participants
could distinguish a missing signal from zero, and whether the recipient
could identify the last approved edit. Keep participant work private
unless the participant agrees to share it.
