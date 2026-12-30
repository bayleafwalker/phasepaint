# What keeps moving when the slide changes?

An experiment in sharing one drawing between a figure, a talk and a room.
[Research note and interactive queue](https://kotona.app/notes/what-keeps-moving-when-the-slide-changes/).

This directory is an isolated development track. It builds on the checked-in
Phasepaint tree at d22d7e7. Existing painting programs and decoders stay intact.
The companion formats are provisional. A simulated queue does not measure a
deployed broker.

## Reproduce the first experiment

From this directory, with Node 24 and a C99 compiler, run

```sh
node --test queue/model.test.mjs recording/parity.test.mjs
node recording/bench.mjs
```

[The model](queue/model.mjs) makes decisions in logical time. It can replay
an outage, classify permanent failures and give another FIFO access to the
same five workers. [The recording](recording/FORMAT.md) stores point samples.
A reader can answer a timing question with no queue code or connection.
The C implementation takes an immutable byte buffer and caller-supplied output
space. It has no graphics, JS, Wasm, heap or system clock dependency.

See [the research log](PROGRESS.md) for what has been tested and what remains.
