# Review an agent project in a browser

Run the [Studio setup](README.md) first. Use an interactive terminal in the checkout and the same `PHASEPAINT_HOME` as the author. Open an existing project by name. To try the lamp repair on a fresh project, run both commands.

```sh
node studio/agent/cli.mjs open '{"project":"lamp-study","example":"harbour"}'
node studio/agent/http.mjs lamp-study edit
```

Open the private review link printed in the terminal. The local process listens on IPv4 loopback. Keep the link private. Its fragment carries a bearer token. Studio removes the fragment from the address bar and keeps it in the tab's session storage for reloads. Close the tab and stop the process with Ctrl+C to end the session. A supplied `PHASEPAINT_SESSION_TOKEN` suppresses printing the link.

| Access argument | Capabilities in the desk |
| --- | --- |
| `read` (default) | Inspect the current work, review versions and proposals, compare and share selections locally |
| `propose` | Also stage changes against the current revision |
| `edit` | Also accept, reject or undo with a recorded reason |

## Repair the lamp

When two or more proposals share the current painting revision, expand **Compare proposals**. Select up to 15. Choose **Find differences** to see a common set of clock settings. Each row uses the same phases across the proposals. Click a panel or use the selectors, then choose **Inspect this view** to open that version at the selected moment. Check any group the tool could not separate before deciding. The [sixteen-lamp study](candidates.md) includes all the proposals.

1. Choose **Current** in the version menu. Click the yellow lamp and use **Share selection**. The local desk shows the pixel and phases and selects the frontmost owner in the proposal form. This action stays in the browser. Use the object menu to reach a covered layer.
2. Select **lamp**, set **clock** to **watch** and protect **water, post**. Enter the intent and choose **Stage proposal**.
3. Review the highlighted changes in the comparison sheet. The preview opens at a distinguishing phase combination. Use **View base** and **Return** to compare at the same moment. Hold one clock and scrub the other. The starter and repair differ at 48 of 64 combinations.
4. Record what you verified and accept or reject. Acceptance saves another revision. **Undo last revision** saves the preceding source as a new revision. History retains the reasons. Reloading the tab reopens the project.

If an agent has staged a proposal with [behaviour checks](checks.md), the desk lists each expectation alongside what Studio observed. Choose **Show moment** to revisit the checked pixel, light, event or diagram state. Select **Share selection** to inspect the result beside the proposal. A failure disables acceptance. Keep the failed proposal for inspection or reject it with a reason, then stage the correction with the same checks from the agent client. The desk retains check results after a decision.

## Trace a reflection

For any painted pixel, choose a layer from the stack and press **Find occlusions**. The [visibility sheet](visibility.md) shows selected covered and visible moments. Open a row to revisit its phases. **Share selection** preserves the traced material even when it is hidden behind another layer.

```sh
node studio/agent/cli.mjs open '{"project":"winter","example":"platform"}'
node studio/agent/http.mjs winter edit
```

Select the strip beneath the leftmost window at pixel (14, 34). Arrow keys move the selection by one source pixel. Select **Clear** or press Escape to remove it. Enter an exact turn such as `5/13` beside a clock and press Enter. **Hold** keeps that fraction fixed while other clocks advance.

### Watch the timing

Use **Play** to watch the authored performance. The browser requests one lowered scene per viewed revision or proposal on the first play. The preview checks its project, revision and digests before drawing. Pausing, resuming and holding clocks need no server frames. A hidden tab pauses. Click the painting to stop at the current sample. **Share selection** now refers to the displayed pixels and their exact phases. The server still supplies the owners and light tests.

At Aava, start both clocks at zero. The first light arrives after five seconds, just before the train enters. Hold the train at `5/12` to watch only the snow. The browser may skip frames when busy. For individual poses use **Step**, which advances every free clock by one authored boundary. For example, stepping the train once from zero reaches `1/12` even though the directed performance jumps from zero to `5/12`.

The frame response sets `timedPreview` for interactive Living paintings up to 512 KiB of lowered JSON, 262,144 pixels and 4,194,304 pixels across the layers. Larger works keep the step and scrub controls. Use the [standalone player](player.md) or a WebP loop for timed review within their respective limits.

**Test light** shows the result of switching a light fully off and on with every phase fixed. The leftmost reflection on the ground responds to `window-14`. Try `window-22` at that same pixel and check the unchanged colour. An opaque foreground layer can also hide a response. These tests leave the project untouched.

Use **Share selection** on the current revision. The proposal form selects the visible owner. Set **attenuation** to change the reflected light, or choose **Edit source window-14** and set **intensity** to dim the window and its reflection together. Both controls take values from 0 to 1. The source's **unlit** colour uses `#RRGGBB`. The comparison sheet shows the actual affected pixels. The object menu still lists a disabled reflection when its source is dark.

## Check a diagram

The local desk opens the selected source and draws the diagram in the browser. Diagram screenshots requested through `render` still use Chromium on the server.

Create a project with the `mail` example and run the same server command with its project name. Change cue, snapshot or time in the preview. Click **Worker** and share the selection. Change **text** to **Sorter** and stage the proposal. Review the affected objects and views and switch between the base and candidate. When a cue exists on only one side, Studio identifies the missing cue and displays the first available view at the same time and snapshot. Switching back restores the original cue. The desk offers bounded object properties. The SDK handles structural authoring.

The version menu retains accepted, rejected and stale proposals. Use **Refresh** after an external edit or decision. Refresh and changing versions discard unsent form values. A stale revision or mismatched digest cannot apply a decision to a different source. Read the updated work and stage any further change from **Current**.

The desk loads the same sandboxed preview as the MCP App from the project's local server. Its iframe can relay render and inspection requests for that project and fetch the displayed painting or comparison source. Only the surrounding desk sends editing or history operations. Database storage is host-persistent. See the [SDK guide](README.md) for portable exports and recovery.

## Use a second MCP client

The public [material catalogue](library.md) works within one project. Use `phasepaint_discover`, take an entry's `reference` as `material` and supply the listed inputs in a `useMaterial` structure edit. Play or preview the donor with another discovery request using the card key as `query` and `preview:"frame"` or, for paintings, `preview:"loop"`. Only local CLI, SDK and trusted stdio clients have access to saved entries.

The same process handles a stateless, JSON-response subset of [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) at `/mcp`. Each connection is limited to one project and access level. Run separate processes against the same directory to give different rights to an author and a reviewer. Set `PHASEPAINT_SESSION_TOKEN` to an independently generated private base64url value (32–128 characters) for a non-interactive launch. Pass the value as a bearer token in the client's Authorization header. An optional final argument sets a fixed port.

The process accepts only 127.0.0.1 with the matching Host and, when supplied, Origin. It expects a single JSON-RPC message per POST with JSON and event-stream Accept types and up to 8 MiB of UTF-8 JSON. Notifications return 202. GET on the MCP endpoint returns 405. There is no SSE listener or OAuth discovery. This local session is unsuitable for direct internet exposure.

A reader can access the project's source, rendered work and history, including rejected proposals. Propose access adds staged edits. Edit access adds creation within the assigned name, decisions, restore, undo and full corpus and bundle export. Branching to other names requires local SDK or stdio access. Any holder of a link gets its access level. Actor labels are declared by the client. A hosted deployment needs its own identity, resource authorisation and isolated storage.
