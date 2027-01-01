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

1. Choose **Current** in the version menu. Click the yellow lamp and use **Share selection**. The local desk shows the pixel and phases and selects the frontmost owner in the proposal form. This action stays in the browser. Use the object menu to reach a covered layer.
2. Select **lamp**, set **clock** to **watch** and protect **water, post**. Enter the intent and choose **Stage proposal**.
3. Review the highlighted changes in the comparison sheet. The preview opens at a distinguishing phase combination. Use **View base** and **Return** to compare at the same moment. Hold one clock and scrub the other. The starter and repair differ at 48 of 64 combinations.
4. Record what you verified and accept or reject. Acceptance saves another revision. **Undo last revision** saves the preceding source as a new revision. History retains the reasons. Reloading the tab reopens the project.

## Check a diagram

Create a project with the `mail` example and run the same server command with its project name. Change cue, snapshot or time in the preview. Click **Worker** and share the selection. Change **text** to **Sorter** and stage the proposal. Review the affected objects and views and switch between the base and candidate. The desk offers bounded object properties. The SDK handles structural authoring.

The version menu retains accepted, rejected and stale proposals. Use **Refresh** after an external edit or decision. Refresh and changing versions discard unsent form values. A stale revision or mismatched digest cannot apply a decision to a different source. Read the updated work and stage any further change from **Current**.

The desk loads the same sandboxed preview as the MCP App from the project's local server. Its iframe can relay render and inspection requests for that project. Only the surrounding desk sends editing or history operations. Database storage is host-persistent. See the [SDK guide](README.md) for portable exports and recovery.

## Use a second MCP client

The same process handles a stateless, JSON-response subset of [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) at `/mcp`. Each connection is limited to one project and access level. Run separate processes against the same directory to give different rights to an author and a reviewer. Set `PHASEPAINT_SESSION_TOKEN` to an independently generated private base64url value (32–128 characters) for a non-interactive launch. Pass the value as a bearer token in the client's Authorization header. An optional final argument sets a fixed port.

The process accepts only 127.0.0.1 with the matching Host and, when supplied, Origin. It expects a single JSON-RPC message per POST with JSON and event-stream Accept types and up to 8 MiB of UTF-8 JSON. Notifications return 202. GET on the MCP endpoint returns 405. There is no SSE listener or OAuth discovery. This local session is unsuitable for direct internet exposure.

A reader can access the project's source, rendered work and history, including rejected proposals. Propose access adds staged edits. Edit access adds creation within the assigned name, decisions, restore, undo and full corpus and bundle export. Branching to other names requires local SDK or stdio access. Any holder of a link gets its access level. Actor labels are declared by the client. A hosted deployment needs its own identity, resource authorisation and isolated storage.
