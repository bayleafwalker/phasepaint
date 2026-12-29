# Exact masks and articulated poses

The v1 scene envelope keeps its existing `plate`, `ripple`, and rectangle
`pose` forms. Two additive layer forms are available:

- `mask` is a static exact binary layer.
- `articulated` is an animated layer made from exact masked parts attached to
  a parented joint tree. A `pose` may also add `coverage` to move an exact
  cropped mask instead of its full rectangle.

Every `coverage` value is canonical base64 for row-major bytes matching that
layer or part's `[width, height]`. Each byte must be `0` or `255`, and at least
one byte must be covered. A layer mask's `rect` is in canvas coordinates. An
articulated layer's `rect` is a local coordinate space anchored at its canvas
left/top; each part's rect and each joint pivot are in that local space.

An articulated layer has one root and up to fifteen descendants. Parent joints
must appear before their children. Joint pose keys are `[dx, dy, quarterTurn]`;
all joints have the same 1–4,096 pose count. A joint rotates its local geometry
around its pivot by 0, 90, 180, or 270 degrees, then applies its integer
offset. Child transforms compose with their parent's transform. Parts use
`{id, joint, rect, coverage}` and their masks are unioned in part order before
the layer's single color is composited. Poses are selected evenly over the
referenced clock period.

Validation rejects noncanonical or nonbinary data, malformed parent trees,
unequal joint paths, clipped covered pixels, more than 16 million cropped mask
bytes, or articulated validation work above 16 million masked-pixel samples.
The renderer and native compiler use the same integer transform rules. The
legacy QFP exporter retains the existing 384-tick contract and compiles overlaps
only when their spatially connected clock LCM stays within its 384-tick bound.

The current editor can save a coverage string and joint/part arrays through
the edit history API. It still needs controls for drawing mask pixels, choosing
part masks, editing parent links and pivots, and previewing joint pose turns.
