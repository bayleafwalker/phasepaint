"""Predict a short open-loop sequence from two observed landmark frames."""

import torch
from torch import nn

# One head and two three-link pendants. All coordinates are in pixels.
REST = torch.tensor([[32, 24], [17, 31], [17, 37], [17, 43],
                     [47, 31], [47, 37], [47, 43]], dtype=torch.float32)
PARENT = [0, 0, 1, 2, 0, 4, 5]
ROOT = torch.tensor([1., 0., 0., 0., 0., 0., 0.]).view(1, -1, 1)
HORIZONS = (1, 4, 12)


def simulate(count, seed, steps=32):
    """Independent damped spring trajectories with a hidden head drive."""
    rng = torch.Generator().manual_seed(seed)
    x = torch.randn(count, 7, 2, generator=rng) * 1.2
    v = torch.randn(count, 7, 2, generator=rng) * 0.25
    phase = torch.rand(count, 1, 2, generator=rng) * (2 * torch.pi)
    frequency = 0.08 + torch.rand(count, 1, 2, generator=rng) * 0.15
    frames = [x - v, x]
    for t in range(steps):
        drive = 0.12 * torch.sin(phase + frequency * t)
        stretch = x[:, PARENT] - x
        spring = 0.18 * stretch + 0.08 * stretch * torch.tanh(stretch).square()
        reaction = torch.zeros_like(x)
        reaction.index_add_(1, torch.tensor(PARENT), -spring)
        v = 0.91 * v - 0.035 * x + spring + 0.18 * reaction + ROOT * drive
        x = x + v
        frames.append(x)
    result = torch.stack(frames, dim=1)
    if not result.isfinite().all():
        raise ValueError("nonfinite trajectory")
    return result


class Predictor(nn.Module):
    def __init__(self, linked, width=24):
        super().__init__()
        self.linked = linked
        self.net = nn.Sequential(nn.Linear(9, width), nn.SiLU(), nn.Linear(width, 2))

    def features(self, previous, current):
        velocity = current - previous
        delta = current[:, PARENT] - current
        children = torch.zeros_like(current)
        children.index_add_(1, torch.tensor(PARENT), -delta)
        neighbors = torch.cat([delta, children], dim=-1)
        if not self.linked:
            neighbors = torch.zeros_like(neighbors)
        return torch.cat([current, velocity, ROOT.expand(len(current), -1, -1),
                          neighbors], dim=-1)

    def forward(self, previous, current):
        return 2 * current - previous + self.net(self.features(previous, current))


def fit_linear(frames):
    model = Predictor(True)
    model.net = nn.Linear(9, 2)
    a, b, c = frames.unfold(1, 3, 1).reshape(-1, 7, 2, 3).unbind(-1)
    features = model.features(a, b).reshape(-1, 9)
    design = torch.cat([features, torch.ones(len(features), 1)], dim=1)
    target = (c - 2 * b + a).reshape(-1, 2)
    weights = torch.linalg.lstsq(design.double(), target.double()).solution
    with torch.no_grad():
        model.net.weight.copy_(weights[:-1].T)
        model.net.bias.copy_(weights[-1])
    return model.eval()


def train(frames, linked, width=24):
    torch.manual_seed(42)
    model = Predictor(linked, width)
    optimizer = torch.optim.Adam(model.parameters(), lr=0.01)
    samples = frames.unfold(1, 3, 1).reshape(-1, 7, 2, 3)
    for _ in range(800):
        batch = samples[torch.randint(len(samples), (256,))]
        previous, current, target = batch.unbind(-1)
        loss = (model(previous, current) - target).square().mean()
        optimizer.zero_grad()
        loss.backward()
        optimizer.step()
    return model.eval()


def render(offsets):
    """A fixed 64x64 grayscale landmark renderer, intensities in [0, 1]."""
    centers = REST + offsets
    eyes = centers[:, :1] + torch.tensor([[-6, -2], [6, -2]])
    centers = torch.cat([centers, eyes], dim=1)
    sigma = torch.tensor([10.] + [1.6] * 6 + [1.4] * 2)
    grid = torch.arange(64)
    x, y = centers.unbind(-1)
    dx = (grid - x[..., None]) / sigma[..., None]
    dy = (grid - y[..., None]) / sigma[..., None]
    dots = torch.exp(-0.5 * (dx[:, :, None, :].square() + dy[..., None].square()))
    head = 0.65 * dots[:, 0] * (1 - dots[:, 7:].amax(1))
    return torch.maximum(head, dots[:, 1:7].amax(1))


@torch.no_grad()
def evaluate(step, frames):
    previous, current = frames[:, :2].unbind(1)
    rows = []
    for t in range(1, max(HORIZONS) + 1):
        previous, current = current, step(previous, current)
        if not current.isfinite().all():
            raise ValueError(f"nonfinite prediction at step {t}")
        if t in HORIZONS:
            truth = frames[:, t + 1]
            distance = (current - truth).norm(dim=-1).mean()
            image_mae = (render(current) - render(truth)).abs().mean()
            rows.append((distance.item(), image_mae.item()))
    return rows


def require_better(candidate, baseline, message):
    if not torch.all(candidate < baseline):
        raise AssertionError(message)


if __name__ == "__main__":
    training = simulate(512, seed=1)
    compact_model = train(training, True, width=6)
    compact_independent_model = train(training, False, width=6)
    graph_model = train(training, True)
    methods = [
        ("hold", lambda a, b: b),
        ("velocity", lambda a, b: 2 * b - a),
        ("independent", train(training, False)),
        ("linear graph", fit_linear(training)),
        ("compact independent", compact_independent_model),
        ("compact graph", compact_model),
        ("graph", graph_model),
    ]
    # Keep training and evaluation trajectories disjoint. Repeating the test on
    # fresh seeds makes the reported graph gain less sensitive to one cohort.
    held_out = [simulate(128, seed=seed)[:, 8:] for seed in (2, 3, 4, 5)]
    results = {name: [evaluate(step, test) for test in held_out]
               for name, step in methods}
    graph_errors = torch.tensor([[rows[i][0] for rows in results["graph"]]
                                 for i in range(len(HORIZONS))]).mean(dim=1)
    compact_errors = torch.tensor([[rows[i][0] for rows in results["compact graph"]]
                                   for i in range(len(HORIZONS))]).mean(dim=1)
    linear = torch.tensor([[rows[i][0] for rows in results["linear graph"]]
                           for i in range(len(HORIZONS))]).mean(dim=1)
    hold_last_12 = torch.tensor([rows[-1][0] for rows in results["hold"]]).mean()
    velocity_12 = torch.tensor([rows[-1][0] for rows in results["velocity"]]).mean()
    independent_12 = torch.tensor([rows[-1][0] for rows in results["independent"]]).mean()
    compact_independent_12 = torch.tensor(
        [rows[-1][0] for rows in results["compact independent"]]).mean()
    require_better(graph_errors, linear,
                   "graph model must beat the linear graph on held-out cohorts")
    require_better(compact_errors, linear,
                   "compact graph must beat the linear graph on held-out cohorts")
    if not (velocity_12 > hold_last_12 and independent_12 > hold_last_12):
        raise AssertionError("12-step negative controls unexpectedly beat hold-last")
    if not (compact_independent_12 > hold_last_12):
        raise AssertionError("compact graphless control unexpectedly beat hold-last")
    print("method         step   mean_px (sd)       image_mae (sd)")
    for name, step in methods:
        cohorts = results[name]
        for index, horizon in enumerate(HORIZONS):
            distances = torch.tensor([rows[index][0] for rows in cohorts])
            image_maes = torch.tensor([rows[index][1] for rows in cohorts])
            print(f"{name:14} {horizon:4d}   "
                  f"{distances.mean():.4f} ({distances.std(unbiased=False):.4f})   "
                  f"{image_maes.mean():.6f} ({image_maes.std(unbiased=False):.6f})")
    for name, model in (("compact graph", compact_model), ("graph", graph_model)):
        parameters = sum(parameter.numel() for parameter in model.parameters())
        print(f"{name}: {parameters} float32 parameters, {parameters * 4} parameter bytes")
