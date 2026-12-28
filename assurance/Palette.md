# Palette kernel proof

Run `dafny verify assurance/Palette.dfy` from the project root using Dafny
4.11.0 with its bundled solver. On this workstation the Linux binary required
`DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1` and the GCC runtime and OpenSSL
libraries on `LD_LIBRARY_PATH`. The checked file produced 23 verified
obligations and zero errors. The count includes assertion batches.

## Scope

The model covers one invocation on a single rectangular patch. A word holds
the four bytes of one pixel. Every key names a bank of sixteen words and a
starting phase. A step advances the phase. The proofs quantify over inputs,
including starting pixel contents, without relying on the two artworks.

- `Rotation` uses 32-bit bitvectors for the Blood addition and Rust bitwise OR.
  They agree. A zero step preserves the key, sixteen steps repeat it, and
  the resulting phase is the low four bits of the phase sum. The bank stays
  fixed. A widened sum checks that the original addition fits under the
  input limits.
- `CompleteBank` shows why a ramp length divisible by sixteen and at most
  4096 words plus a key below that length suffice to select any word in
  the bank. `Increasing` lifts an adjacent strict ordering check to all
  pairs of offsets. These lemmas justify the corresponding host checks.
- `Cycle` terminates. Each selected pixel receives its specified ramp word
  regardless of the initial picture. The invariant retains every earlier
  write, and all unselected pixels keep their initial values. Immutable
  input sequences model read-only buffers separate from the output.

## Boundary

The proof applies to the Dafny transcription. Its bridge to the live code is
manual inspection plus differential tests. A caller must supply equal counts,
in-range unique offsets, complete banks and steps in 0 through 15. The host
must preserve the unsigned values and supply aligned, disjoint slices within
live memory. Dafny does not check the JavaScript allocator, Rust's unsafe
slice construction, Blood's ABI, either compiler, the browser, the choice of
painted regions, spark rendering, or timing.

## Negative controls

In separate temporary copies of the final file, each of these changes made
verification fail with two errors. The original verified again afterward.

1. In the body of `Index` alone, change the low mask from 15 to 7. The
   zero-step identity and equality to the Rust expression both failed.
2. In the loop assignment, replace `pixels[offsets[n]]` with `pixels[0]`.
   Both the completed-write and untouched-pixel invariants failed.
