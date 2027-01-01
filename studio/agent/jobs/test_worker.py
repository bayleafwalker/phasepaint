"""Integration with real Node CLI sessions and CPU-only authoring proposals."""
import base64
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

from studio.agent.jobs.worker import action, compute, work
from studio.agent.phasepaint import Studio, StudioError


class Worker(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.studio = Studio(home=temp.name)

    def test_scoped_cli_job_and_recovery(self):
        project = self.studio.open("station", example="station")
        phases = dict(weather=[0, 1], train=[0, 1])
        request = project.queue_mask("Tint the upper pane", layer="pane", color="#ffd886",
                        provider="connected", points=[[15, 24]], box=[14, 23, 18, 29],
                        phases=phases, protect=[[14, 23, 1, 1]], maxPixels=7)
        job = request["job"]
        command = [sys.executable, "-m", "studio.agent.jobs.worker", "station", job]
        result = subprocess.run(command, cwd=Path(__file__).resolve().parents[3], check=True,
                                capture_output=True, text=True,
                                env={**os.environ, "PHASEPAINT_HOME": str(self.studio.home)})
        staged = json.loads(result.stdout)
        self.assertEqual(staged["state"], "staged")
        self.assertEqual(staged["provider"]["changedPixels"], 7)
        fresh = Studio(home=self.studio.home)
        current = fresh.open("station")
        self.assertEqual(current.digest, project.digest)
        self.assertEqual(current.mask_job(job), staged)
        edit = current.proposal(staged["proposal"])
        self.assertEqual(edit.inspect(pixel=[14, 23], phases=phases)["visible"], "window-14")
        self.assertEqual(edit.inspect(pixel=[15, 24], phases=phases)["visible"], "pane")
        saved = edit.accept(actor="synthetic", reason="Verified locks")
        copy = fresh.open("copy", bundle=saved.bundle())
        self.assertEqual(copy.digest, saved.digest)
        self.assertEqual(copy.history()["proposals"][0]["details"]["provider"], staged["provider"])
        self.assertEqual(saved.undo().digest, project.digest)

    def test_difference_and_locked_existing_mask(self):
        source = dict(version=2, id="ferry", width=4, height=2, clocks=[dict(id="wave")],
                      events=[], layers=[
                          dict(id="base", kind="plate", color="#334455", rect=[0, 0, 4, 2]),
                          dict(id="old", kind="mask", color="#11aa55", rect=[0, 0, 4, 2],
                               coverage=base64.b64encode(bytes([255] * 8)).decode()),
                          dict(id="dot", kind="pose", color="#ffee44", rect=[0, 0, 1, 1],
                               clock="wave", path=[[0, 0], [1, 0]])])
        project = self.studio.open("ferry", kind="painting", source=source)
        job = project.queue_mask("Select both positions", provider="difference", layer="old",
                    box=[0, 0, 4, 2], protect=[[3, 1, 1, 1]],
                    phases={"wave": [0, 1]}, alternate={"wave": [1, 2]})["job"]
        staged = work(self.studio, project.project, job)
        self.assertEqual(staged["provider"]["changedPixels"], 5)
        layer = project.proposal(staged["proposal"]).export()["layers"][1]
        self.assertEqual(base64.b64decode(layer["coverage"]), bytes([255, 255, 0, 0, 0, 0, 0, 255]))

    def test_no_model_or_external_path_by_default(self):
        project = self.studio.open("demo", example="harbour")
        job = project.queue_mask("Select moving lamp", provider="sam2", layer="mark", color="#000000",
                    box=[0, 0, 16, 12], phases={"tide": [0, 1], "watch": [0, 1]}, points=[[2, 4]])["job"]
        packet = action(self.studio, "demo", job, "pull")["packet"]
        with self.assertRaisesRegex(ValueError, "not enabled"):
            compute(packet)
        with self.assertRaisesRegex(ValueError, "Unexpected"):
            compute({**packet, "models": "/forbidden"})
        self.assertEqual(action(self.studio, "demo", job, "cancel")["state"], "cancelled")
        with self.assertRaisesRegex(StudioError, "queued"):
            action(self.studio, "demo", job, "pull")


if __name__ == "__main__":
    unittest.main()
