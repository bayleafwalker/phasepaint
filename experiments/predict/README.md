# Predicting linked motion

Can a few known connections improve short forecasts of a mostly static portrait?
Here a moving head drives two three-link pendants. The simulator uses damped
springs and an unobserved sinusoidal drive. A simple renderer draws a soft
head, two eyes and six beads on a 64 × 64 grayscale canvas.

Run from this directory with Python and CPU PyTorch (tested with 2.8.0).
Everything runs in memory. There are no downloads or saved weights.

```sh
export OMP_NUM_THREADS=1 MKL_NUM_THREADS=1
python -B -m unittest -v
python -B predict.py
```

The predictor receives two exact sets of landmark offsets from rest.
A shared 290-parameter network estimates the correction to constant velocity
at each node. It sees position, velocity, a head flag, relative displacement
of the parent and the summed relative displacements of the children.
The independent control trains with both neighbor inputs zeroed, using the
same initialization and minibatches. A 20-parameter linear control fits
the same graph features by least squares.

Training uses all adjacent triples from 512 trajectories (seed 1).
Testing starts at frames 8 and 9 of 128 fresh trajectories (seed 2).
After that, each method feeds back its own predictions without correction.

## One CPU run

Each cell gives mean Euclidean landmark error in pixels / mean absolute
image error over all pixels on a 0–1 scale. Lower is better.

| Method | 1 step | 4 steps | 12 steps |
| --- | --- | --- | --- |
| Hold last frame | 0.8534 / 0.010682 | 3.0840 / 0.029563 | 3.6410 / 0.047379 |
| Constant velocity | 0.5243 / 0.005987 | 3.9782 / 0.029828 | 10.3966 / 0.063011 |
| Independent network | 0.3987 / 0.004732 | 2.3265 / 0.024204 | 4.0194 / 0.045206 |
| Linear graph | 0.0407 / 0.001214 | 0.2631 / 0.008626 | 2.5175 / 0.039670 |
| Graph network | 0.0299 / 0.000759 | 0.1906 / 0.005856 | 1.9881 / 0.034228 |

Most of the short-range gain is already available from the linear graph.
By step 12 even the graph network misses by about two pixels, more than
the 1.6-pixel standard deviation of each bead. Background pixels dilute
image error. The independent network falls behind holding still on landmark
error at that horizon.

This is a favorable synthetic test. The supplied connections match the
simulator and all trajectories share the same rig and dynamics. Only the
motion update is learned. Tracking, grouping, appearance, occlusion,
generalization to other rigs and runtime savings remain untested.
