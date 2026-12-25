"""Train and compare blunder-risk models. September games only; October and later stay out of it.

    .venv/bin/python train_blunder.py trees        (about 7 minutes)
    .venv/bin/python train_blunder.py net --seed 0 (a few minutes each)
    .venv/bin/python train_blunder.py compare

Three models, from simple to complex:
    facts    boosted trees on ratings, move number, evaluation, material
    trees    boosted trees on the facts + hand-made chess features (hanging pieces, checks...)
    net      the human-move network's body, fine-tuned to CORRECT the trees' answer

The network trains on tree predictions made out-of-fold (by trees that never saw
that game); otherwise it would learn to trust the trees more than they deserve.
Rule fixed in advance (docs/ML_NEXT_STEPS.md): the network must beat the best
simple model by 0.01 AUROC, or the simple model ships.
"""

from __future__ import annotations

import argparse
import json
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

from bgml.blunder import FACTS, FEATURES, ML, auroc, calibration, game_bootstrap, load, split_games, top_decile
from bgml.boost import Boost, logloss, sigmoid
from bgml.encoding import unpack

OUT = ML / "data/blunder"
RUNS = ML / "checkpoints/blunder"


def _fit(job: tuple[int, np.ndarray, int]) -> Boost:
    seed, rows, n_features = job
    d = load("2026-09-train")
    _, stop, _ = split_games(d["game"])
    f = d["feats"][:, :n_features]
    return Boost().fit(f[rows], d["label"][rows], f[stop], d["label"][stop])


def trees() -> None:
    d = load("2026-09-train")
    fit, stop, comp = split_games(d["game"])
    fold = np.unique(d["game"][fit], return_inverse=True)[1]
    fold = np.random.default_rng(2).integers(0, 3, fold.max() + 1)[fold]
    jobs = [(0, fit, len(FACTS)), (0, fit, len(FEATURES))] + [(0, fit[fold != k], len(FEATURES)) for k in range(3)]
    t0 = time.time()
    with ProcessPoolExecutor(5) as pool:
        facts, full, *folds = pool.map(_fit, jobs)
    z_facts = facts.logit(d["feats"][:, : len(FACTS)])
    z_full = full.logit(d["feats"])
    z_train = z_full.copy()
    for k, m in enumerate(folds):
        rows = fit[fold == k]
        z_train[rows] = m.logit(d["feats"][rows])
    np.savez(OUT / "trees.npz", facts=z_facts, full=z_full, train=z_train)
    save_trees(full, "trees.json", FEATURES)
    save_trees(facts, "facts.json", FACTS)
    y = d["label"][comp]
    print(f"{len(facts.trees)} / {len(full.trees)} trees, {time.time() - t0:.0f} s")
    print(f"compare set AUROC: facts {auroc(y, z_facts[comp]):.4f}, trees {auroc(y, z_full[comp]):.4f}")
    gain = np.zeros(len(FEATURES))
    base = logloss(y, z_full[comp])
    rng = np.random.default_rng(0)
    for j in range(len(FEATURES)):
        x = d["feats"][comp].copy()
        x[:, j] = rng.permutation(x[:, j])
        gain[j] = logloss(y, full.logit(x)) - base
    print("most useful:", ", ".join(f"{FEATURES[j]} {gain[j]:.4f}" for j in np.argsort(-gain)[:12]))


def save_trees(m: Boost, name: str, features: list[str]) -> None:
    RUNS.mkdir(parents=True, exist_ok=True)
    (RUNS / name).write_text(json.dumps({
        "features": features, "depth": m.depth, "base": m.base, "edges": [e.tolist() for e in m.edges],
        "trees": [[f.tolist(), c.tolist(), v.tolist()] for f, c, v in m.trees],
    }))


def load_trees(path: Path) -> Boost:
    j = json.loads(path.read_text())
    m = Boost(depth=j["depth"])
    m.base, m.edges = j["base"], [np.array(e) for e in j["edges"]]
    m.trees = [(np.array(f), np.array(c), np.array(v)) for f, c, v in j["trees"]]
    return m


def build_net():
    import torch
    from torch import nn

    from eval_model import load_model

    class RiskNet(nn.Module):
        """Board + ratings -> a correction to the trees' logit. Starts at exactly zero."""

        def __init__(self) -> None:
            super().__init__()
            old = load_model(ML / "checkpoints/sep26-6x64/epoch6.pt", torch.device("cpu"))
            self.stem, self.body = old.stem, old.body
            self.out = nn.Sequential(nn.Linear(64 * 2 + len(FACTS) + 1, 64), nn.ReLU(), nn.Dropout(0.2), nn.Linear(64, 1))
            nn.init.zeros_(self.out[-1].weight)
            nn.init.zeros_(self.out[-1].bias)

        def forward(self, x, facts, logit):
            ratings = facts[:, :2, None, None].expand(-1, 2, 8, 8)
            h = self.body(self.stem(torch.cat([x, ratings], 1)))
            return logit + self.out(torch.cat([h.mean((2, 3)), h.amax((2, 3)), facts, logit[:, None]], 1))[:, 0]

    return RiskNet()


def scaled_facts(feats: np.ndarray) -> np.ndarray:
    f = feats[:, : len(FACTS)].copy()
    f[:, :2] = (f[:, :2] - 1300) / 700
    f[:, 2] /= 60
    f[:, 3] = f[:, 3] * 2 - 1
    f[:, 4] *= 2
    f[:, 5:] /= 4
    return f


def predict(model, x, facts, logit) -> np.ndarray:
    import torch

    dev = next(model.parameters()).device
    model.eval()
    out = []
    with torch.no_grad():
        for i in range(0, len(x), 4096):
            s = slice(i, i + 4096)
            out.append(model(torch.from_numpy(unpack(x[s]).astype(np.float32)).to(dev),
                             torch.from_numpy(facts[s]).to(dev),
                             torch.from_numpy(logit[s].astype(np.float32)).to(dev)).cpu().numpy())
    return np.concatenate(out)


def net(seed: int, epochs: int) -> None:
    import torch

    torch.manual_seed(seed)
    dev = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    d = load("2026-09-train")
    fit, stop, comp = split_games(d["game"])
    z = np.load(OUT / "trees.npz")
    facts, y = scaled_facts(d["feats"]), d["label"]
    model = build_net().to(dev)
    opt = torch.optim.AdamW(model.parameters(), lr=2e-4, weight_decay=1e-2)
    steps = epochs * (len(fit) // 1024)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, steps)
    rng = np.random.default_rng(seed)
    best, t0 = logloss(y[stop], z["full"][stop]), time.time()
    print(f"seed {seed}: trees alone, stop-set log loss {best:.5f}", flush=True)
    torch.save(model.state_dict(), RUNS / f"net{seed}.pt")
    for epoch in range(1, epochs + 1):
        model.train()
        order = rng.permutation(fit)
        for i in range(0, len(order) - 1023, 1024):
            b = np.sort(order[i : i + 1024])
            pred = model(torch.from_numpy(unpack(d["x"][b]).astype(np.float32)).to(dev), torch.from_numpy(facts[b]).to(dev),
                         torch.from_numpy(z["train"][b].astype(np.float32)).to(dev))
            loss = torch.nn.functional.binary_cross_entropy_with_logits(pred, torch.from_numpy(y[b]).to(dev))
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
        zs = predict(model, d["x"][stop], facts[stop], z["full"][stop])
        now = logloss(y[stop], zs)
        print(f"  epoch {epoch}: log loss {now:.5f}, AUROC {auroc(y[stop], zs):.4f} ({time.time() - t0:.0f} s)", flush=True)
        if now < best:
            best = now
            torch.save(model.state_dict(), RUNS / f"net{seed}.pt")
    model.load_state_dict(torch.load(RUNS / f"net{seed}.pt"))
    np.save(OUT / f"net{seed}-compare.npy", predict(model, d["x"][comp], facts[comp], z["full"][comp]))


def table(y, game, models: dict[str, np.ndarray], baseline: str) -> dict:
    out = {}
    print("| model | AUROC | 95% interval | gain over " + baseline + " | blunders in riskiest 10% | log loss |\n|---|---|---|---|---|---|")
    for k, z in models.items():
        lo, hi = game_bootstrap(game, lambda i: auroc(y[i], z[i]))
        glo, ghi = game_bootstrap(game, lambda i: auroc(y[i], z[i]) - auroc(y[i], models[baseline][i]))
        g = auroc(y, z) - auroc(y, models[baseline])
        out[k] = {"auroc": auroc(y, z), "lo": lo, "hi": hi, "gain": g, "gain_lo": glo, "gain_hi": ghi,
                  "top_decile": top_decile(y, z), "logloss": logloss(y, z), "calibration": calibration(y, sigmoid(z))}
        gain = "-" if k == baseline else f"{g:+.3f} ({glo:+.3f} to {ghi:+.3f})"
        print(f"| {k} | {auroc(y, z):.3f} | {lo:.3f} to {hi:.3f} | {gain} | {top_decile(y, z):.1%} | {logloss(y, z):.4f} |")
    return out


def compare() -> None:
    d = load("2026-09-train")
    comp = split_games(d["game"])[2]
    z = np.load(OUT / "trees.npz")
    nets = {f.stem[3]: np.load(f) for f in sorted(OUT.glob("net?-compare.npy"))}
    y, game = d["label"][comp], d["game"][comp]
    print(f"{len(comp):,} September positions from {len(np.unique(game))} games no model trained on; {y.mean():.1%} blunders\n")
    models = {"facts": z["facts"][comp], "trees": z["full"][comp], **{f"net seed {s}": v for s, v in nets.items()}}
    if len(nets) > 1:
        models["net average"] = np.mean(list(nets.values()), 0)
    out = table(y, game, models, "trees")
    for k in ("trees", list(models)[-1]):
        print(f"\ncalibration, {k}: " + ", ".join(f"{p:.1%}→{o:.1%}" for p, o, _ in out[k]["calibration"]))
    (ML / "results/blunder-compare-20261224.json").write_text(json.dumps(
        {"positions": len(comp), "games": len(np.unique(game)), "blunder_rate": float(y.mean()), "models": out}, indent=1) + "\n")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("stage", choices=["trees", "net", "compare"])
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--epochs", type=int, default=4)
    a = ap.parse_args()
    {"trees": trees, "compare": compare}.get(a.stage, lambda: net(a.seed, a.epochs))()
