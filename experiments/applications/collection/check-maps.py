"""Use the authoring readers to validate a private backup's isolated source."""
from pathlib import Path
import sys

repo = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(repo / 'studio/maps'), str(repo)]
import editor
import paint

stage = Path(sys.argv[1])
if (stage / 'editor.json').exists():
    editor.read_project(stage)
else:
    paint.load(stage)
if (stage / 'spatial.json').exists():
    from studio.spatial.scene import Stage
    Stage(stage)
