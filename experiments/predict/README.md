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

Training uses all adjacent triples from 512 trajectories (seed 1). Each method
feeds back its own predictions without correction during evaluation.

## Held-out generated evaluation

Training uses 512 trajectories from seed 1. Evaluation uses four disjoint
cohorts of 128 trajectories each, from seeds 2–5, and begins at frames 8 and 9.
Each cell gives cohort-mean Euclidean landmark error in pixels and mean absolute
image error over all pixels on a 0–1 scale, each as mean (population SD). Lower
is better. These are repeated held-out samples from the simulator's same rig
and dynamics distribution, not evidence of cross-rig generalization.

| Method | 1 step | 4 steps | 12 steps |
| --- | --- | --- | --- |
| Hold last frame | 0.8490 (0.0123) / 0.010667 (0.000101) | 3.0387 (0.0390) / 0.029550 (0.000116) | 3.6882 (0.0993) / 0.048273 (0.001232) |
| Constant velocity | 0.5114 (0.0084) / 0.005893 (0.000091) | 3.9699 (0.0163) / 0.030173 (0.000438) | 10.5332 (0.1190) / 0.063858 (0.001106) |
| Independent network | 0.3897 (0.0085) / 0.004659 (0.000099) | 2.3189 (0.0105) / 0.024411 (0.000201) | 4.0097 (0.0362) / 0.045245 (0.000715) |
| Linear graph | 0.0407 (0.0003) / 0.001205 (0.000015) | 0.2609 (0.0054) / 0.008515 (0.000155) | 2.4763 (0.0579) / 0.039122 (0.000804) |
| Graph network | 0.0299 (0.0004) / 0.000768 (0.000027) | 0.1947 (0.0078) / 0.005891 (0.000239) | 1.9442 (0.0575) / 0.033591 (0.000633) |

Across all four held-out cohorts, the graph network improves on the linear
graph at every measured horizon. Most of the short-range gain is already
available from the linear graph. By step 12 even the graph network misses by
about two pixels, more than the 1.6-pixel standard deviation of each bead.
Background pixels dilute image error. The independent network falls behind
holding still on landmark error at that horizon, and constant velocity is much
worse than holding still there. These are useful negative controls against
assuming either learned motion or extrapolation always helps.

This is a favorable synthetic test. The supplied connections match the
simulator and all trajectories share the same rig and dynamics. Only the
motion update is learned. Tracking, grouping, appearance, occlusion,
generalization to other rigs and runtime savings remain untested.
