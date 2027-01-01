---
name: phasepaint-explain
description: Create interactive technical diagrams that explain a mechanism over time, illustrate moving data in an architecture or compare queue and state machine behaviour across presentation views.
---

# Explain the mechanism

Separate the domain facts, presentation cue and visual time. State what a moving mark means. Keep a legible paused view and a description that agrees with the visible state.

Use the Phasepaint checkout with Node 24 and npm dependencies or equivalent phasepaint_* MCP tools. Try the sorting office from the repository root with a fresh name.

```sh
node studio/agent/cli.mjs open '{"project":"mail","example":"mail"}'
node studio/agent/cli.mjs inspect '{"project":"mail","cue":"retry","snapshot":"missing","ms":0}'
node studio/agent/cli.mjs render '{"project":"mail","cue":"retry","snapshot":"retries","ms":620}' --binary > retry.png
```

A missing reading differs from zero. The queue snapshots are held observations. Advancing visual time moves the marks without simulating more letters. Review the recovery path, inactive cues and connector descriptions when renaming a component.

To reuse a working queue in a new drawing, find a group with typed counters.

```sh
node studio/agent/cli.mjs discover '{"query":"queue","compatibleWith":["drawing","queue-signal"]}'
```

Pass the card's `reference` as `material` in a `useMaterial` structure edit as shown in `studio/agent/drawing-material.md`. Assign every member ID, outside endpoint and signal. Test the label against the expected count under retries, valid and missing. An arrival total and a waiting count have identical units and different meanings.

Use studio/agent/README.md for the proposal protocol. For new topology open the blank example and use structure mode as shown in studio/agent/diagram-structure.md. Check every connector endpoint, accessible label and inactive overlay. Preserve the editable drawing alongside the standalone HTML reader.

For timing feedback, use the illustrative `timing` example. Inspect a frozen monitor with an actual late arrival. Check that the summary names both readings and recovery. Vary `state` to change simulated inputs, `cue` for the explanation and `ms` only for animation.

```sh
node studio/agent/cli.mjs open '{"project":"cpu","example":"timing"}'
node studio/agent/cli.mjs inspect '{"project":"cpu","cue":"recover","ms":620,"state":{"freeze":true,"heldMargin":1,"delay":3}}'
node studio/agent/cli.mjs export '{"project":"cpu","format":"player"}' --binary > cpu.html
```

Read `studio/agent/timing.md` for the five component roles and their editable defaults. These illustrative ticks and control levels have no hardware calibration.
