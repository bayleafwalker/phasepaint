# Which edit does the brief call for?

Two identical playbacks can hide different dependencies. In this harbour the light should follow the watch. When the tide and watch run together a light tied to the tide looks right. Hold the tide and move the watch to see which copy follows it.

![A comparison of sixteen lights, with two sets of clock readings](examples/lamps.png)

## Review the saved trial

![Studio comparing pending proposals at two clock settings with the passing lamp selected](examples/desk-lamps.png)

Build the [offline examples](README.md#generate-an-offline-demonstration). The [trial](examples/lamps.mjs) keeps the current painting and **15 pending proposals**. Each variant chooses one of two clocks and one of eight starting poses.

```sh
export PHASEPAINT_HOME="$PWD/studio-examples/projects"
node studio/agent/cli.mjs open - < ./studio-examples/lamps.bundle.json
node studio/agent/http.mjs lamps edit
```

Open the private link and expand **Compare proposals**. Choose **Find differences**. Two rows separate all sixteen alternatives. Select the second row in column **#8**, then **Inspect this view**. In the interactive painting, compare it with **View base**. The preview keeps the exact clock settings. You can play, hold a clock and share a pixel as in any other [desk review](desk.md).

Each proposal also carries two expectations about visible paint. The lamp must cover (2, 4) at zero, and (7, 4) at tide 1/8 and watch 5/8. Only #8 passes both. The views that separate alternatives can differ from the views that verify the brief. If you accept #8, you can undo it. Changes stay in your local project. The downloaded bundle retains the original choices.

## Compare from another session

From the repository root with the [SDK prerequisites](README.md), try this smaller repair. It uses a temporary workspace. The same calls work from independent processes that share the project.

```sh
python - <<'PY'
from tempfile import TemporaryDirectory
from studio.agent.phasepaint import Studio

with TemporaryDirectory() as folder:
    studio = Studio(folder)
    dock = studio.open("quay", example="harbour")
    expected = [{"kind": "driver", "target": "lamp", "clock": "watch"}]
    for field, value in [("color", "#fff8d5"), ("clock", "watch")]:
        dock.propose("Change the lamp " + field,
                     [{"op": "set", "id": "lamp", "field": field, "value": value}],
                     protect=["post", "water"], checks=expected)

    other = Studio(folder).open("quay")
    log = other.history(detail="summary")
    choices = [p["view"] for p in log["proposals"]]
    result = other.distinguish(choices, target="lamp", observation_budget=2, checks=expected)
    assert result["review"]["matchingCandidates"] == [2]
    selected = result["candidateViews"][2]
    change = other.proposal(selected["proposal"])
    phases = result["review"]["observations"][0]["phases"]
    print(phases, change.dependencies("lamp")["upstream"])
    assert change.verify()["ok"]
    assert other.history()["revision"] == 1
PY
```

## CLI, JS and MCP

Use `history` with `detail:"summary"` to read the intent, decision, check outcome and `view` of each proposal. Send a list of the relevant views as `candidates` to `review`. That comparison resolves the sources in one read transaction. No exports, copies of mask data or additional edit permissions are needed.

- The baseline is the requested project revision, numbered **0**. Supply 1–15 candidates in the order you want them numbered. Do not combine a candidate set with a request-level `proposal` or `before` comparison.
- A selector can be `{"revision":2}` or `{"proposal":"…"}`. The full `view` also pins the base revision, source digest and proposal digest where applicable. A mismatch fails the request. The project is always the one under review. Older, accepted and rejected proposals remain available for study.
- A candidate can also be inline Living v2 or composition source. Python accepts project and proposal handles directly. It exports a source when the handle is from another workspace or project.
- A result using saved selections includes `candidateViews` in column order. Inline alternatives have a null entry. Use `review.observations[i].phases` with the chosen revision or proposal for `inspect` or `render`. Even if a group stays visually tied, its bindings, events and [check outcomes](checks.md) can differ.
- Supply common `checks` to test every candidate against the same expectations. Stored checks on the baseline revision also apply. `matchingCandidates` lists all passing columns. Each proposal's own acceptance checks are still enforced separately. A comparison never decides on a proposal.

Use `estimate:true` first for an expensive comparison. The observation budget limits how many examples are returned. The search still measures the independent phase grid within [the review limits](TRACK.md).
