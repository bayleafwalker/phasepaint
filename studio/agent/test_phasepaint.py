import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from studio.agent.phasepaint import Studio, StudioError


CLOCK = [{"op": "set", "id": "lamp", "field": "clock", "value": "watch"}]
RENAME = [{"id": "worker", "set": {"text": "Sorter"}}]


class Client(unittest.TestCase):
    def setUp(self):
        home = tempfile.TemporaryDirectory(prefix="studio python ")
        self.addCleanup(home.cleanup)
        env = patch.dict(os.environ, PHASEPAINT_HOME=home.name)
        env.start()
        self.addCleanup(env.stop)
        self.studio = Studio()

    def test_import_reference_frames_replay_the_fit_and_reject_a_stale_request(self):
        backdrop = {"id": "lake", "kind": "plate", "color": "#2e597a", "rect": [0, 0, 12, 8]}
        light = {"id": "light", "kind": "pose", "clock": "signal", "color": "#ffc290",
                 "rect": [2, 1, 2, 2], "path": [[0, 0], [3, 0]]}
        source = {"version": 2, "id": "dock", "width": 12, "height": 8, "events": [],
                  "clocks": [{"id": "eddy"}, {"id": "signal"}], "layers": [backdrop]}
        plate = self.studio.open("still", kind="painting", source=source).render()
        source["layers"].append(light)
        reference = self.studio.open("moving", kind="painting", source=source)
        page = self.studio.home / "clean.png"
        page.write_bytes(plate)
        project, report = self.studio.import_plate("copy", page, "The empty dock",
                                                   scene_id="copy", clocks=["eddy", "signal"])
        self.assertEqual(report["image"], plate)
        self.assertFalse(report["processed"])
        self.assertNotIn(str(page), str(project.bundle()))
        obs = []
        for i in [0, 1]:
            phases = {"eddy": [i, 2], "signal": [i, 2]}
            obs.append((phases, reference.render(phases=phases)))
        options = dict(layer="lamp", slots=2, observations=obs, protect=[[0, 4, 12, 4]],
                       checks=[{"kind": "driver", "target": "lamp", "clock": "signal"}])
        first = project.fit_motion("Add a light", **options)
        self.assertEqual(first["status"], "ambiguous")
        self.assertNotIn("proposal", first)
        page.write_bytes(reference.render(phases=first["next"]))
        obs.append((first["next"], page))
        result = project.fit_motion("Add a light", **options)
        self.assertEqual(result["status"], "fit")
        proposal = result["proposal"]
        self.assertTrue(proposal.verify()["ok"])
        self.assertEqual(proposal.render(phases=first["next"]), page.read_bytes())
        accepted = proposal.accept()
        restored = self.studio.open("new", bundle=accepted.bundle())
        self.assertEqual(restored.digest, accepted.digest)
        with self.assertRaisesRegex(StudioError, "Stale"):
            project.fit_motion("Old request", **options)
        for invalid in [str(page), "https://example.invalid/a.png", bytes(4 * 1024 * 1024 + 1)]:
            with self.assertRaises(ValueError):
                self.studio.import_plate("invalid", invalid, "Old dock", scene_id="bad", clocks=["eddy"])

    def test_move_marked_ink_and_request_only_the_exposed_background(self):
        water = {"id": "water", "kind": "plate", "color": "#2e597a", "rect": [0, 0, 12, 8]}
        boat = {"id": "boat", "kind": "plate", "color": "#ffc290", "rect": [2, 1, 2, 2]}
        source = {"version": 2, "id": "dock", "width": 12, "height": 8, "events": [],
                  "clocks": [{"id": "tide"}], "layers": [water]}
        clean = self.studio.open("water", kind="painting", source=source).render()
        source["layers"].append(boat)
        original = self.studio.open("still", kind="painting", source=source)
        spec = dict(brief="Lift the boat", layer="skiff", clock="tide", path=[[0, 0], [1, 0]], rect=boat["rect"])
        req = original.lift(**spec)
        self.assertEqual(req["status"], "needs-backing")
        self.assertTrue(req["image"].startswith(b"\x89PNG"))
        self.assertEqual(req["report"]["writablePixels"], 2)
        with self.assertRaises(ValueError):
            original.lift(**spec, replacement=clean)
        with self.assertRaisesRegex(StudioError, "Stale lift"):
            original.lift(**spec, protect=["water"], replacement=clean, request_digest=req["requestDigest"])
        result = original.lift(**spec, replacement=clean, request_digest=req["requestDigest"])
        self.assertEqual(result["status"], "fit")
        p = result["proposal"]
        self.assertEqual(p.render(), original.render())
        self.assertNotEqual(p.render(phases={"tide": [1, 2]}), original.render())
        self.assertEqual(p.accept().revision, 2)

    def test_questions_about_a_hidden_lamp_and_an_unaccepted_alternative(self):
        dock = self.studio.open("quay", example="harbour")
        fix = dock.propose("Drive from watch", CLOCK)
        report = fix.occlusions("lamp", budget=2)
        self.assertTrue(report["image"].startswith(b"\x89PNG"))
        self.assertEqual(report["blockers"][0]["id"], "post")
        at = report["blockers"][0]["peak"]
        moment = at["phases"]
        pixel = fix.explain(at["pixel"], at=moment, target="lamp")
        self.assertEqual(pixel["visible"], "post")
        self.assertEqual(pixel["owners"][1]["id"], "lamp")
        self.assertEqual(fix.dependencies("lamp")["upstream"], [{"kind": "clock", "id": "watch"}])
        self.assertTrue(fix.dependencies(clock="watch")["downstream"])
        change = fix.next_change([0, 0, 16, 12], at=moment)["clocks"]
        self.assertIsNone(change["tide"]["change"])
        self.assertTrue(change["watch"]["change"]["wrapped"])
        result = dock.distinguish([fix, dock.export()], target="lamp", observation_budget=1,
                                  checks=[{"kind": "driver", "target": "lamp", "clock": "watch"}],
                                  verify_playback=True)
        self.assertEqual(result["review"]["matchingCandidates"], [1])
        self.assertEqual(len(result["review"]["observations"]), 1)
        self.assertTrue(result["alternatives"][0]["ok"])
        self.assertEqual(self.studio.open("quay").revision, 1)
        with self.assertRaises(ValueError):
            dock.distinguish([])
        with self.assertRaises(ValueError):
            dock.dependencies("lamp", clock="tide")
        controller = self.studio.open("controller", example="timing")
        self.assertTrue(controller.dependencies("monitor")["upstream"])
        with self.assertRaises(ValueError):
            controller.occlusions("monitor")

    def test_compare_local_views_in_one_request_and_keep_external_sources_portable(self):
        project = self.studio.open("lights", example="harbour")
        change = project.propose("Drive from watch", CLOCK)
        summary = project.history(detail="summary")
        view = summary["proposals"][0]["view"]
        self.assertEqual(view["proposal"], change.id)
        self.assertNotIn("operations", str(summary))
        accepted = change.accept()
        with patch.object(Studio, "_call", wraps=self.studio._call) as calls:
            result = project.distinguish([change, accepted, view], target="lamp", observation_budget=1)
            self.assertEqual([call.args[0] for call in calls.call_args_list], ["review"])
        self.assertEqual(result["review"]["groups"], [[0], [1, 2, 3]])
        self.assertEqual(result["candidateViews"][1], view)
        other = Studio(self.studio.home / "other").open("lights", example="harbour")
        mixed = project.distinguish([other, change], target="lamp")
        self.assertIsNone(mixed["candidateViews"][1])
        self.assertEqual(mixed["review"]["groups"], [[0, 1], [2]])
        with self.assertRaisesRegex(StudioError, "Stale candidate"):
            project.distinguish([dict(view, candidateDigest="0" * 64)])

    def test_authored_checks_block_a_bad_decision_and_replay_in_another_workspace(self):
        project = self.studio.open("check", example="harbour")
        with self.assertRaisesRegex(StudioError, "Supply checks"):
            project.verify()
        checks = [{"kind": "driver", "target": "lamp", "clock": "watch"}]
        self.assertFalse(project.verify(checks)["ok"])
        change = {"op": "set", "id": "lamp", "field": "color", "value": "#bbeeff"}
        wrong = project.propose("Change only the colour", [change], checks=checks)
        self.assertEqual(wrong.verify()["checks"][0]["actual"], {"clock": "tide"})
        with self.assertRaisesRegex(StudioError, "checks failed"):
            wrong.accept(actor="synthetic")
        wrong.reject(actor="synthetic")
        repair = project.propose("Follow watch", CLOCK, checks=checks)
        self.assertTrue(repair.verify()["ok"])
        kept = repair.accept(actor="synthetic")
        other = Studio(home=self.studio.home / "reopen")
        copied = other.open("restored", bundle=kept.bundle())
        self.assertTrue(copied.verify()["ok"])
        self.assertEqual(copied.digest, kept.digest)

    def test_repair_across_python_sessions(self):
        dock = self.studio.open("dock", example="harbour")
        phases = {"tide": [0, 8], "watch": [6, 8]}
        self.assertEqual(dock.inspect(phases=phases, pixel=[2, 4])["visible"], "lamp")
        fix = dock.propose("Drive by watch", CLOCK, protect=["post", "water", [8, 0, 1, 12]])
        self.assertEqual(fix.inspect(phases=phases, pixel=[2, 4])["visible"], "water")
        self.assertTrue(fix.render("diff").startswith(b"\x89PNG"))
        self.assertEqual(fix.review()["review"]["comparisons"][0]["changedFrames"], 48)
        self.assertEqual(Studio().open("dock").digest, dock.digest)
        subprocess.run([sys.executable, "-c", """
from studio.agent.phasepaint import Studio
import sys
Studio().open("dock").proposal(sys.argv[1]).accept(actor="synthetic", reason="checked phases")
""", fix.id], check=True, cwd=Path(__file__).resolve().parents[2])
        saved = self.studio.open("dock")
        self.assertEqual(saved.digest, fix.candidate_digest)
        self.assertEqual(saved.compare(1)["comparisons"][0]["changedFrames"], 48)
        self.assertEqual(saved.corpus()["proposals"][0]["decision"]["actor"], "synthetic")
        with self.assertRaisesRegex(StudioError, "Stale"):
            dock.propose("obsolete", CLOCK)
        self.assertEqual(saved.undo().digest, dock.digest)

    def test_recover_lighting_and_export_a_standalone_player(self):
        night = self.studio.generate("aava", "Waiting for the last train", recipe="night-train", flakes=0)
        at = dict(phases={"train": [5, 12], "weather": [0, 4]}, pixel=[36, 60])
        self.assertEqual(night.inspect(**at)["lightTest"]["source"], "headlamp")
        dim = night.propose("Extinguish the approaching light", [
            {"op": "set", "id": "headlamp", "field": "intensity", "value": 0}
        ], protect=["station", "waiting-room"])
        self.assertNotEqual(dim.inspect(**at)["visible"], "beam")
        self.assertEqual(dim.export("source")["format"], "phasepaint.composition/1")
        self.assertFalse(any(l["id"] == "beam" for l in dim.export("living")["layers"]))
        html = dim.export("player")
        self.assertIn(b"night-train", html)
        self.assertNotIn(b"phasepaint.composition/1", html)
        self.assertNotIn(night.digest.encode(), html)

    def test_reuse_material_after_the_source_library_goes_away(self):
        night = self.studio.open("station", example="platform")
        entry = night.remember("reflection-14", "glint", "Wet snow in lamplight")
        results = Studio().discover("wet snow", scope="saved", compatible_with=["indexed"])
        self.assertEqual(results["materials"], [entry])
        material = night.export("material", target="reflection-14")
        self.assertEqual(material["sourceDigest"], night.digest)
        current = night.propose("Keep the window dark", [
            {"op": "set", "id": "window-14", "field": "intensity", "value": 0}
        ]).accept(actor="synthetic")
        self.assertEqual(Studio().capture(entry), material)
        with self.assertRaisesRegex(StudioError, "digest"):
            self.studio.capture({**entry, "sourceDigest": current.digest})
        dock = self.studio.open("dock", example="harbour")
        proposal = dock.propose("Mirror on the canal", [
            {"op": "bindLight", "id": "lamp", "intensity": 1, "unlit": "#303749"},
            {"op": "useMaterial", "material": material, "clock": "tide", "id": "glint",
             "at": [1, 9], "source": "lamp", "receiver": "water", "occludedBy": ["post"], "before": "post"},
        ], mode="structure")
        self.assertEqual(current.forget("glint"), entry["key"])
        self.assertEqual(proposal.inspect(target="glint")["target"]["material"]["source"], "lamp")

    def test_transfer_separate_workspace_keeps_pending_work(self):
        desk = self.studio.open("board", example="blank")
        change = desk.propose("Title the first cue", [
            {"op": "retitleCue", "id": "start", "title": "Timing", "caption": "A late signal"}
        ], mode="structure")
        remote = Studio(home=self.studio.home / "other")
        copy = remote.open("talk", bundle=desk.bundle())
        self.assertEqual(copy.digest, desk.digest)
        self.assertEqual(copy.proposal(change.id).candidate_digest, change.candidate_digest)
        saved = copy.proposal(change.id).accept(actor="synthetic")
        self.assertEqual(saved.inspect()["cues"][0]["title"], "Timing")
        self.assertEqual(desk.inspect()["cues"][0]["title"], "Start")

    def test_place_a_catalogue_item_without_opening_a_donor(self):
        project = self.studio.open("room", example="harbour")
        entry, = self.studio.discover("harbour/lamp")["materials"]
        operation = {"op": "useMaterial", "material": entry["reference"],
                     "at": [2, 3], "clock": "watch", "id": "second"}
        proposal = project.propose("Insert another light", [operation], mode="structure")
        self.assertEqual(proposal.inspect(target="second")["target"]["clock"], "watch")
        with self.assertRaisesRegex(StudioError, "Unknown project"):
            self.studio.open(entry["open"]["project"])

    def test_reuse_queue_and_routes_without_the_donor(self):
        source = self.studio.open("routing", example="mail")
        entry = source.remember("inbox", "intake", "Inbox and directed pickup",
                                include=["worker", "take"])
        hit, = self.studio.discover("directed", compatible_with=["queue-signal"], scope="saved")["materials"]
        self.assertEqual(hit, entry)
        material = self.studio.capture(hit)
        self.assertEqual(material, source.export("material", target="inbox", include=["worker", "take"]))
        recipient = Studio(self.studio.home / "other")
        drawing = recipient.open("intake", example="blank")
        copy = drawing.propose("Show the retry count", [
            {"op": "useMaterial", "material": material, "at": [90, 150],
             "ids": {"inbox": "delayed", "worker": "staff", "take": "route"},
             "signals": {"waiting": "delayed"}}
        ], mode="structure", checks=[
            {"kind": "object", "target": "delayed", "field": "value", "value": 8, "snapshot": "retries"}
        ])
        self.assertTrue(copy.verify()["ok"])
        self.assertEqual(copy.dependencies("route")["target"]["description"], "Inbox → Worker")
        source.forget("intake")
        saved = copy.accept(actor="synthetic", reason="Observed the delayed count")
        self.assertTrue(recipient.open("restored", bundle=saved.bundle()).verify()["ok"])

    def test_diagram_protection_and_decisions(self):
        mail = self.studio.open("letters", example="mail")
        with self.assertRaisesRegex(StudioError, "protected"):
            mail.propose("rename", RENAME, protect=["take"])
        change = mail.propose("rename", RENAME, protect=["inbox"])
        self.assertEqual(change.review()["review"]["cues"], ["normal", "retry", "drain"])
        change.reject(reason="review terminology")
        with self.assertRaisesRegex(StudioError, "decided"):
            change.accept()
        saved = mail.propose("rename", RENAME).accept()
        self.assertIn(b"Sorter", saved.export("portable"))
        self.assertEqual(saved.branch("copy").export(), saved.export())
        self.assertEqual(saved.restore(1).revision, 3)

    def test_inputs_stay_data_and_handles_cannot_retarget(self):
        marker = self.studio.home / "unexpected"
        brief = f"Snow · $({sys.executable} -c 'open(\"{marker}\", \"w\")')\n" + "A" * 140000
        night = self.studio.generate("night", brief, flakes=3)
        self.assertEqual(night.history()["versions"][0]["note"]["generator"]["brief"], brief)
        self.assertFalse(marker.exists())
        self.assertIn("materials", self.studio.discover("snow", compatible_with=["independent-clock"]))
        with self.assertRaisesRegex(ValueError, "selected"):
            night.inspect(project="other")
        with self.assertRaisesRegex(StudioError, "Invalid"):
            self.studio.open("../outside")
        with self.assertRaisesRegex(StudioError, "Cannot launch"):
            Studio(node=marker).open("night")


if __name__ == "__main__":
    unittest.main()
