# Cross-browser rehearsal

Run from the repository root with Node 24, Firefox and WebKitGTK's
`WebKitWebDriver` on PATH. The optional last argument is `firefox`, `webkit`
or `both` (default). Set `FIREFOX` or `WEBKIT_DRIVER` for alternative binaries.

```sh
out=$(mktemp -d)
node present/stage/build.mjs "$out/site"
GDK_BACKEND=x11 LIBGL_ALWAYS_SOFTWARE=1 WEBKIT_DISABLE_COMPOSITING_MODE=1 \
  xvfb-run -a -s '-screen 0 1700x1200x24' \
  node present/stage/cross/check.mjs "$out/site"
```

The build needs the repository's dev dependencies. The check can also take
any existing build of this talk. It serves the folder on loopback with a
restrictive content policy, launches fresh profiles and captures the link
and offline HTML at the clipboard and download boundaries. It opens the
exported files via `file:`. No package or driver goes into the presentation.

- Check one cold engine request, independent ferry motion, the held 57-letter
  queue with its moving lamp, both sorting outcomes and standalone replay.
  Compare fixed frames to the authoring renderer pixel for pixel.
- Edit the caption with mixed scripts, preserve individual clock holds and
  reopen the saved file. Check all seven handout pictures.
- Save the complete editor and load it directly from disk. Bind the
  one-attempt recording, fill the heading and caption with 80 and 420
  Japanese characters and save an editable project. Restart the editor,
  pass that file back through its file input and compare the empty rack
  with the editable drawing. A sidecar request fails this check.
- Measure all slides at six window sizes. The JSON reports actual CSS viewport
  sizes, body font size, line counts and maximum vertical scroll. GTK may set a
  minimum width. Narrow screens can scroll vertically. Hidden text, horizontal
  overflow, overlapping controls and a scrolled next slide fail the check.

For Firefox print checks, install Poppler's `pdfimages` and `pdftotext`, then
set `export PP_STAGE_PROOFS=$(mktemp -d)` before running the check. It saves
A4 with backgrounds and US Letter without, checks page count, titles and
mixed-script text, and compares each embedded RGB image with the handout
canvas. Repeat with the reloaded project and check that all 500
characters and the artwork credit fit on the fourth page. Use a fresh
directory on each run.

These trials exercise desktop browser engines and the host's available fonts.
Mobile hardware, Safari and other operating systems need separate trials.
