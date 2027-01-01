"""Python client for Studio's local CLI. Each call uses a fresh Node process."""

import base64
from dataclasses import dataclass
import json
import os
from pathlib import Path
import subprocess

_CLI = Path(__file__).with_name("cli.mjs").resolve()


class StudioError(RuntimeError):
    """Studio rejected a request or the local CLI could not run."""


class Studio:
    def __init__(self, home=None, *, node="node"):
        self.home = Path(home or os.environ.get("PHASEPAINT_HOME") or Path.home() / ".phasepaint").resolve()
        self.node = node

    def _call(self, tool, **args):
        payload = json.dumps(args, allow_nan=False)
        try:
            result = subprocess.run(
                [self.node, _CLI, tool, "-"], input=payload, capture_output=True,
                encoding="utf-8", env={**os.environ, "PHASEPAINT_HOME": str(self.home)},
            )
        except OSError as error:
            raise StudioError(f"Cannot launch Node for {tool}: {error}") from error
        if result.returncode:
            raise StudioError(f"{tool}: {result.stderr.strip()}")
        return json.loads(result.stdout)

    def discover(self, query="", *, compatible_with=(), editable=True, preview=None, scope="examples"):
        options = {} if preview is None else {"preview": preview}
        return self._call("discover", query=query, compatibleWith=compatible_with,
                          editable=editable, scope=scope, **options)

    def capture(self, entry):
        """Read a saved material or opened example at its advertised revision."""
        if entry.get("kind") not in ("painting", "diagram") or "capture" not in entry:
            raise StudioError("Expected a reusable material from discover")
        request = entry["capture"]
        options = {"include": request["include"]} if "include" in request else {}
        result = self._call("export", project=request["project"], revision=request["revision"],
                            target=entry["id"], format="material", **options)
        if result["digest"] != entry["sourceDigest"]:
            raise StudioError("Material source digest changed")
        return result["material"]

    def open(self, project, **options):
        """Resume by name or create from example, kind and source, or bundle."""
        return Project(self, **self._call("open", project=project, **options))

    def generate(self, project, brief, *, recipe="station", **options):
        return Project(self, **self._call("generate", project=project, brief=brief,
                                         recipe=recipe, **options))


class _View:
    def _read(self, tool, **options):
        if {"project", "revision", "proposal"} & options.keys():
            raise ValueError("Use the selected project or proposal handle")
        result = self.base.studio._call(tool, project=self.base.project,
                                        revision=self.base.revision, **self._selection, **options)
        if result["digest"] != self.base.digest:
            raise StudioError("Source digest changed")
        return result

    def inspect(self, **options):
        return self._read("inspect", **options)["inspection"]

    def explain(self, pixel, *, at=None, target=None):
        """Return the visible owner, hidden sources, connections and any light test."""
        self._painting()
        options = {} if target is None else {"target": target}
        if at is not None:
            options["phases"] = at
        return self.inspect(pixel=pixel, detail="focus", **options)

    def dependencies(self, target=None, *, clock=None):
        """Follow inputs and effects separately, including diagram feedback loops."""
        if (target is None) == (clock is None):
            raise ValueError("Choose one target or clock")
        if clock is not None:
            self._painting()
            return self.inspect(clock=clock, detail="focus")
        return self.inspect(target=target, detail="focus")

    def next_change(self, region=None, *, at=None, clock=None):
        """Find the next visible change on each requested axis with other clocks fixed."""
        self._painting()
        options = {"region": region, "phases": at, "clock": clock}
        return self.inspect(nextChange=True, **{k: v for k, v in options.items() if v is not None})["nextChange"]

    def occlusions(self, target, *, over="full-cycle", budget=3):
        """Count independent phase cells and return the selected contact sheet as PNG bytes."""
        self._painting()
        result = self._read("inspect", target=target, over=over, budget=budget, detail="focus")
        sheet = base64.b64decode(result["image"]["data"], validate=True) if "image" in result else None
        return {**result["inspection"]["coverage"], "image": sheet}

    def _painting(self):
        if self.base.kind != "painting":
            raise ValueError("This observation requires a painting")

    def render(self, mode="frame", **options):
        image = self._read("render", mode=mode, **options)["image"]
        return base64.b64decode(image["data"], validate=True)

    def review(self, **options):
        """Return the report plus any distinguishing frame and phases."""
        return self._read("review", **options)

    def verify(self, checks=None):
        """Repeat stored expectations, optionally supplementing them for this review."""
        report = self.review(**({} if checks is None else {"checks": checks}))["review"]
        if "verification" not in report:
            raise StudioError("Supply checks or select a proposal or revision carrying them")
        return report["verification"]

    def compare(self, before, **options):
        """Compare this selection with a numbered revision in the same project."""
        return self.review(before=before, **options)["review"]

    def export(self, format="source", **options):
        """Return editable JSON data or portable bytes for this selection."""
        if format not in ("source", "portable", "living", "player", "material"):
            raise ValueError("Use Project.corpus() or Project.bundle() for whole projects")
        result = self._read("export", format=format, **options)
        if format in ("portable", "player"):
            return base64.b64decode(result["data"], validate=True)
        if format == "material":
            return result["material"]
        return result["source"]


@dataclass(frozen=True)
class Project(_View):
    studio: Studio
    project: str
    kind: str
    revision: int
    digest: str
    _selection = {}

    @property
    def base(self):
        return self

    def _write(self, tool, **options):
        return self.studio._call(tool, project=self.project, revision=self.revision,
                                 digest=self.digest, **options)

    def propose(self, intent, operations, *, protect=(), cue=None, mode="restricted", checks=None):
        options = {} if cue is None else {"cue": cue}
        if checks is not None:
            options["checks"] = checks
        result = self._write("edit", intent=intent, operations=operations, protect=protect, mode=mode, **options)
        return Proposal(self, result["proposal"], result["candidateDigest"], result["evidence"])

    def distinguish(self, candidates, *, target=None, observation_budget=4, checks=None, verify_playback=False):
        """Compare this revision (0) with projects, proposals or editable sources (1–15)."""
        self._painting()
        alternatives = list(candidates)
        if not 1 <= len(alternatives) <= 15:
            raise ValueError("Supply 1–15 alternatives to this revision")
        def candidate(item):
            if not isinstance(item, _View):
                return item
            base = item.base
            if self.studio.home != base.studio.home or self.project != base.project:
                return item.export()
            ref = {"revision": base.revision, "digest": base.digest}
            if isinstance(item, Proposal):
                ref.update(proposal=item.id, candidateDigest=item.candidate_digest)
            return ref

        options = {"target": target, "checks": checks}
        return self.review(candidates=[candidate(item) for item in alternatives],
                           budget=observation_budget, verifyPlayback=verify_playback,
                           **{k: v for k, v in options.items() if v is not None})

    def queue_mask(self, brief, **mask):
        """Queue a bounded mask job against this revision. A worker must pull it."""
        return self._write("generate", recipe="mask", action="queue", brief=brief, mask=mask)

    def remember(self, target, name, description, *, include=None):
        """Save a material in the local library at this exact accepted revision."""
        options = {"include": include} if include is not None else {}
        return self._write("history", action="remember", target=target,
                           name=name, description=description, **options)["saved"]

    def forget(self, name):
        """Remove a library entry. Neither revision history nor copied materials change."""
        return self._write("history", action="forget", name=name)["forgotten"]

    def mask_job(self, job, action="status"):
        """Check, cancel or retry a mask job. Results still require review."""
        if action not in ("status", "cancel", "retry"):
            raise ValueError("Expected status, cancel or retry")
        return self.studio._call("generate", project=self.project, recipe="mask", action=action, job=job)

    def history(self, *, detail="full"):
        """Use detail='summary' for compact, pinned alternatives without operation payloads."""
        return self.studio._call("history", project=self.project, detail=detail)

    def proposal(self, proposal_id):
        """Recover a proposal from this revision, including its original evidence."""
        for row in self.history()["proposals"]:
            if row["proposal"] == proposal_id:
                if row["revision"] != self.revision or row["digest"] != self.digest:
                    raise StudioError("Stale proposal base")
                details = row["details"]
                return Proposal(self, proposal_id, details["candidateDigest"], details["evidence"])
        raise StudioError("Unknown proposal")

    def undo(self, *, actor="agent", reason=""):
        return Project(self.studio, **self._write("history", action="undo", actor=actor, reason=reason))

    def restore(self, revision, *, actor="agent", reason=""):
        return Project(self.studio, **self._write("history", action="restore", to=revision,
                                                  actor=actor, reason=reason))

    def branch(self, destination):
        return Project(self.studio, **self._write("history", action="branch", destination=destination))

    def corpus(self):
        return self.studio._call("export", project=self.project, format="corpus")

    def bundle(self):
        return self.studio._call("export", project=self.project, format="bundle")["bundle"]


@dataclass(frozen=True)
class Proposal(_View):
    base: Project
    id: str
    candidate_digest: str
    evidence: dict

    @property
    def _selection(self):
        return {"proposal": self.id}

    def accept(self, *, actor="agent", reason=""):
        row = self.base._write("history", action="accept", proposal=self.id, actor=actor, reason=reason)
        return Project(self.base.studio, **row)

    def reject(self, *, actor="agent", reason=""):
        return self.base._write("history", action="reject", proposal=self.id, actor=actor, reason=reason)
