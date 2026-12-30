# Phasepaint show 1

A show is one JSON object. The stage is 1200 × 600 logical units with an origin at the top left. The host sets a title and caption over the upper left (reserve x 40–740, y 26–154 against a dark background). Keep important geometry inside x 20–1180 and y 12–580. Objects paint back to front.

- `format` is `phasepaint.show/1`. `title` (up to 80 characters), `duration` (positive integer milliseconds, up to 3,600,000), `palette`, `tracks`, `cues` and `art` are required.
- A palette maps names to opaque #rrggbb colours or to 2–8 evenly spaced top-to-bottom gradient colours in an array. A colour reference can also be a literal #rrggbb or `none`.
- A track is `{"keys":[0,0,2000,1],"curve":"smooth","period":2000}` with optional curve (linear default, smooth for cubic smoothstep or step for previous value) and optional integer period. Keys alternate strictly increasing integer milliseconds and finite values. Hold outer values. Without a period, use the presentation position in ms. With a period, use a second independent clock modulo period. The last sample of a loop can equal the period. Key times are at most duration or period as applicable. A number slot can be a literal, a track name, or `[name, factor, bias]` for track × factor + bias.
- Each cue `{id,at,title,body,notes?,label?}` starts at integer ms `at` in [0,duration), first 0, then strictly increasing. Up to 24 cues. Titles at most 60 characters, body at most 180 and optional speaker notes at most 2000. An optional short navigation label takes at most 24 characters. Aim for 25 title characters, 90 body. Names and IDs use lowercase letters, digits and hyphens, beginning with a letter, up to 48 characters.
- `art` is a list of objects. Each contains exactly one of `group` (list of children), `path` (SVG path data), `text` (plain single line). All can carry a unique `id`, a boolean `note` to hide when labels are off, a `clip` (local SVG path data), and number slots `x,y,turn,sx,sy,opacity`. A group with `crisp:true` asks the browser to align pixel art to hard edges. The transform order is translate, rotate in degrees about local origin, scale. Scales and opacity default to 1. Coordinates and angles default to 0.
- Paths accept `fill` (default none), `stroke` (default none), `width` (constant stroke width, default 1), `dash` (array of positive lengths), `offset` (number slot for dash offset, default 0). Rounded caps and joins. Text uses `fill` (default white), `size` (constant px, default 20), `weight` (400, 500, 600, 700, 800), `align` (start, middle, end) and optional `value` (number slot, replace the first literal {} with a rounded integer). Text baseline is alphabetic, uses the system sans-serif font.
- Work limits apply before mounting. Up to 256 tracks, 12,000 key pairs, 1600 objects, nesting to depth 12, 256 palette entries, 24,000 characters per path, 180,000 total path characters, 256 characters per text label, 512 KiB per UTF-8 file. No executable expressions, markup, external images, links, fonts or styles in the data.

Use numbers between −1,000,000 and 1,000,000 for coordinates, slot literals,
key values, factors and biases. Periods run from 1 to 3,600,000 ms. Stroke
widths run from 0.01 to 1000, dash lists contain 1–16 lengths between 0.01
and 10,000, and text sizes run from 1 to 400. Path data begins with M or m.
Separate arc flags with spaces. Use 0 and 1 for the flags. The colour name
`none` is reserved. Cue and object IDs share a namespace. A host should cap
the byte length before parsing a file and treat the validated data as immutable.

## Optional interaction

Up to 32 entries in `areas` make the diagram navigable. A rectangle has
`label` (1–100 characters), `rect` ([x,y,width,height] inside the stage)
and `at` (ms from 0 to duration). Pressing it jumps to that instant. Add
`axis` (x or y) and `end` (a different ms) to scrub across the area from
left to right or top to bottom. Set `smooth:true` for the inverse of a
smoothstep track. A positive integer `period` (up to 3,600,000 ms) targets
the ambient clock instead. In that case the endpoints lie in [0, period).
The talk holds that clock after a drag so the other clock can keep going.
The small article host holds both on any manual input. Later rectangles win pointer hits. A host may omit the
interaction layer entirely. The reader can still seek to any instant.
