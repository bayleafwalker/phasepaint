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

Use studio/agent/README.md for the proposal protocol. For new topology export editable source and create a fresh diagram from a validated Drawing desk document. Check every connector endpoint, accessible label and inactive overlay. Preserve the editable drawing alongside the standalone HTML reader.
