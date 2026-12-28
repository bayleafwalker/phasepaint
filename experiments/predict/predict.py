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
    def __init__(self, linked):
        super().__init__()
        self.linked = linked
        self.net = nn.Sequential(nn.Linear(9, 24), nn.SiLU(), nn.Linear(24, 2))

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


def train(frames, linked):
    torch.manual_seed(42)
    model = Predictor(linked)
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


if __name__ == "__main__":
    training = simulate(512, seed=1)
    test = simulate(128, seed=2)[:, 8:]
    print("method         step   mean_px    image_mae")
    for name, step in [
        ("hold", lambda a, b: b),
        ("velocity", lambda a, b: 2 * b - a),
        ("independent", train(training, False)),
        ("linear graph", fit_linear(training)),
        ("graph", train(training, True)),
    ]:
        for t, (distance, mae) in zip(HORIZONS, evaluate(step, test)):
            print(f"{name:14} {t:4d}   {distance:.4f}     {mae:.6f}")
