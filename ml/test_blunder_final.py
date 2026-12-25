"""The one final test of the frozen blunder-risk model, on a month nothing has seen.

    .venv/bin/python test_blunder_final.py --month 2026-11-test

Run ONCE, after the choice in results/blunder-compare-*.json is committed.
"""

from __future__ import annotations

import argparse
import json

import numpy as np

from bgml.blunder import FACTS, ML, auroc, calibration, load
from bgml.boost import sigmoid
from train_blunder import RUNS, build_net, load_trees, predict, scaled_facts, table


def score(d: dict, seeds: list[int]) -> dict[str, np.ndarray]:
    import torch

    dev = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
    out = {"facts": load_trees(RUNS / "facts.json").logit(d["feats"][:, : len(FACTS)]), "trees": load_trees(ML.parent / "public/models/blunder-trees.json").logit(d["feats"])}
    nets = []
    for s in seeds:
        m = build_net().to(dev)
        m.load_state_dict(torch.load(RUNS / f"net{s}.pt", map_location=dev))
        nets.append(predict(m, d["x"], scaled_facts(d["feats"]), out["trees"]))
    if nets:
        out["net average"] = np.mean(nets, 0)
    return out


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--month", required=True, help="folder under data/")
    ap.add_argument("--seeds", type=int, nargs="*", default=[0, 1, 2])
    a = ap.parse_args()
    d = load(a.month)
    seen = {int(g) for m in ("2026-09-train", "2026-10-test") if m != a.month for g in np.unique(load(m)["game"])}
    assert not seen & set(d["game"].tolist()), "this month shares games with earlier data"
    y = d["label"]
    print(f"{len(y):,} positions from {len(np.unique(d['game']))} games in {a.month}; {y.mean():.1%} blunders\n")
    models = score(d, a.seeds)
    out = table(y, d["game"], models, "trees")
    for k, z in models.items():
        print(f"\ncalibration, {k}: " + ", ".join(f"{p:.1%}→{o:.1%}" for p, o, _ in calibration(y, sigmoid(z))))
    print("\nby rating, trees: | rating | predicted | happened | AUROC |")
    p = sigmoid(models["trees"])
    out["trees"]["by_rating"] = {}
    for lo in range(600, 2000, 200):
        i = (d["elo"] >= lo) & (d["elo"] < lo + 200)
        out["trees"]["by_rating"][lo] = [float(p[i].mean()), float(y[i].mean()), auroc(y[i], p[i]), int(i.sum())]
        print(f"| {lo} | {p[i].mean():.1%} | {y[i].mean():.1%} | {auroc(y[i], p[i]):.3f} |")
    (ML / f"results/blunder-final-{a.month}.json").write_text(json.dumps(
        {"positions": len(y), "games": len(np.unique(d["game"])), "blunder_rate": float(y.mean()), "models": out}, indent=1) + "\n")
