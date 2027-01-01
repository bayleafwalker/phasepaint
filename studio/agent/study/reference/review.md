---
name: phasepaint-review
description: Inspect a living painting or moving diagram, diagnose a wrong clock or occlusion, compare candidate edits and verify that protected pixels and unrelated behaviours survive a repair.
---

# Review a change

Use the Phasepaint checkout with Node 24 and npm dependencies, or the corresponding phasepaint_* MCP tools. Read studio/agent/README.md for arguments. To reproduce a fault in an isolated example, run from the root with a fresh project name.

```sh
node studio/agent/cli.mjs open '{"project":"dock","example":"harbour"}'
node studio/agent/cli.mjs inspect '{"project":"dock","phases":{"tide":[0,8],"watch":[6,8]},"pixel":[2,4]}'
```

The brief says the lamp follows watch. At this moment the visible lamp should have left (2,4). Inspect its driver. Synchronized playback alone cannot distinguish the two drivers. Use review with a proposal or alternative sources and a small observation budget. Inspect the returned phase vector in both versions, then render the diff and a native crop around its bounds.

For a bounded repair use edit with the opened revision and digest. Protect layer IDs for source invariants and rectangles for visible invariants. A solo render can reveal hidden changes. Check the composite too. If the phase product exceeds the review limit, report the missing coverage. Only accept a verified change within the requested scope. Reopen and check the same witness. The executable example in studio/agent/workflows.test.mjs also checks stale proposals and an independent scoring oracle.
