"""Feasibility pilot: can we predict that a player of a given rating is about to blunder?

    .venv/bin/python pilot_blunder.py          (about 2 minutes on an M5)

Label: the move played cost the mover 20+ points of win probability (Lichess's
curve, pgn_stream.win_prob). It uses only the ~10% of games Lichess had already
analysed, so no engine time is needed.

Honest comparison, everything scored on OCTOBER games (training is September):
    rating only     players at this rating blunder x% of the time
    simple facts    rating, material, move number, current evaluation
    network         human-move network's body, fine-tuned, + the same facts
Intervals resample whole GAMES, because positions in one game are related.
This is a pilot: one seed, two epochs. It answers "worth doing?", no more.
"""

from __future__ import annotations

import json
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn

from bgml.encoding import unpack
from eval_model import load_model

HERE = Path(__file__).resolve().parent
DEVICE = torch.device("mps" if torch.backends.mps.is_available() else "cpu")
THRESHOLD = 0.20


def win_prob(cp: np.ndarray) -> np.ndarray:
    return 1 / (1 + np.exp(-0.00368208 * np.clip(cp, -10_000, 10_000)))


def load(folder: str) -> dict[str, np.ndarray]:
    keys = ("x", "elo", "opp_elo", "game", "ply", "eval_before", "eval_after")
    parts: dict[str, list] = {k: [] for k in keys}
    for f in sorted((HERE / "data" / folder).glob("shard_*.npz")):
        z = np.load(f)
        ok = ~np.isnan(z["eval_before"]) & ~np.isnan(z["eval_after"])
        for k in keys:
            parts[k].append(z[k][ok])
    d = {k: np.concatenate(v) for k, v in parts.items()}
    side = np.where(d["ply"] % 2 == 0, 1, -1)  # evals are White's view
    before = win_prob(d["eval_before"] * side)
    d["label"] = (before - win_prob(d["eval_after"] * side) >= THRESHOLD).astype(np.float32)

    # material from the piece planes: P N B R Q for each side
    planes = np.concatenate([unpack(d["x"][i : i + 50_000]) for i in range(0, len(before), 50_000)])
    counts = planes.reshape(len(planes), -1, 64)[:, [0, 1, 2, 3, 4, 6, 7, 8, 9, 10]].sum(2)
    d["facts"] = np.column_stack([
        (d["elo"] - 1300) / 700, (d["opp_elo"] - 1300) / 700, d["ply"] / 60,
        before * 2 - 1, np.abs(before * 2 - 1), counts / 4,
    ]).astype(np.float32)
    return d


def auroc(y: np.ndarray, p: np.ndarray) -> float:
    """Chance that a random blunder scores above a random non-blunder."""
    _, inv, n = np.unique(p, return_inverse=True, return_counts=True)
    rank = (np.cumsum(n) - (n - 1) / 2)[inv]
    pos = y.sum()
    return float((rank[y == 1].sum() - pos * (pos + 1) / 2) / (pos * (len(y) - pos)))


def top_decile(y: np.ndarray, p: np.ndarray) -> float:
    """Blunder rate among the 10% of positions called riskiest."""
    return float(y[np.argsort(-p, kind="stable")[: len(y) // 10]].mean())


class BlunderNet(nn.Module):
    def __init__(self, body, n_facts: int) -> None:
        super().__init__()
        self.stem, self.body = body.stem, body.body
        self.out = nn.Sequential(nn.Linear(64 * 2 + n_facts, 64), nn.ReLU(), nn.Dropout(0.2), nn.Linear(64, 1))

    def forward(self, x, facts):
        ratings = facts[:, :2, None, None].expand(-1, 2, 8, 8)
        h = self.body(self.stem(torch.cat([x, ratings], 1)))
        return self.out(torch.cat([h.mean((2, 3)), h.amax((2, 3)), facts], 1))[:, 0]


class FactsNet(nn.Module):
    def __init__(self, columns: list[int]) -> None:
        super().__init__()
        self.columns = columns
        self.net = nn.Sequential(nn.Linear(len(columns), 64), nn.ReLU(), nn.Linear(64, 64), nn.ReLU(), nn.Linear(64, 1))

    def forward(self, x, facts):
        return self.net(facts[:, self.columns])[:, 0]


def batch(d, idx, board: bool):
    x = torch.from_numpy(unpack(d["x"][idx]).astype(np.float32)).to(DEVICE) if board else None
    return x, torch.from_numpy(d["facts"][idx]).to(DEVICE)


@torch.no_grad()
def predict(model, d, board: bool) -> np.ndarray:
    model.eval()
    n = len(d["label"])
    return np.concatenate([
        torch.sigmoid(model(*batch(d, np.arange(i, min(i + 4096, n)), board))).float().cpu().numpy()
        for i in range(0, n, 4096)
    ])


def train(model, d, idx, epochs: int, lr: float, board: bool) -> nn.Module:
    model.to(DEVICE)
    opt = torch.optim.AdamW(model.parameters(), lr=lr, weight_decay=1e-3)
    steps = epochs * (len(idx) // 1024)
    sched = torch.optim.lr_scheduler.OneCycleLR(opt, lr, total_steps=steps)
    rng = np.random.default_rng(0)
    for _ in range(epochs):
        model.train()
        order = rng.permutation(idx)
        for i in range(0, len(order) - 1023, 1024):
            b = np.sort(order[i : i + 1024])
            y = torch.from_numpy(d["label"][b]).to(DEVICE)
            loss = nn.functional.binary_cross_entropy_with_logits(model(*batch(d, b, board)), y)
            opt.zero_grad()
            loss.backward()
            opt.step()
            sched.step()
    return model


def main() -> None:
    torch.manual_seed(0)
    t0 = time.time()
    tr, te = load("2026-09-train"), load("2026-10-test")
    assert not set(tr["game"].tolist()) & set(te["game"].tolist())
    y = te["label"]
    everything = np.arange(len(tr["label"]))
    print(f"train {len(everything):,} positions; test {len(y):,} from {len(set(te['game'].tolist()))} games; "
          f"blunder rate {y.mean():.1%}")

    n_facts = tr["facts"].shape[1]
    body = load_model(HERE / "checkpoints/sep26-6x64/epoch6.pt", DEVICE)
    preds = {
        "rating only": predict(train(FactsNet([0]), tr, everything, 2, 3e-3, False), te, False),
        "simple facts": predict(train(FactsNet(list(range(n_facts))), tr, everything, 4, 3e-3, False), te, False),
        "network": predict(train(BlunderNet(body, n_facts), tr, everything, 2, 1e-3, True), te, True),
    }

    games = [np.flatnonzero(te["game"] == g) for g in np.unique(te["game"])]
    rng = np.random.default_rng(0)
    boot = {k: [] for k in preds}
    for _ in range(300):
        s = np.concatenate([games[i] for i in rng.integers(0, len(games), len(games))])
        for k, p in preds.items():
            boot[k].append(auroc(y[s], p[s]))
    out = {}
    print("\n| model | AUROC | 95% interval | blunder rate in riskiest 10% | mean predicted |\n|---|---|---|---|---|")
    for k, p in preds.items():
        lo, hi = np.percentile(boot[k], [2.5, 97.5])
        out[k] = {"auroc": auroc(y, p), "lo": lo, "hi": hi, "top_decile": top_decile(y, p), "mean": float(p.mean())}
        print(f"| {k} | {out[k]['auroc']:.3f} | {lo:.3f} to {hi:.3f} | {out[k]['top_decile']:.1%} | {p.mean():.1%} |")
    gain = np.array(boot["network"]) - np.array(boot["simple facts"])
    lo, hi = np.percentile(gain, [2.5, 97.5])
    out["network minus simple facts"] = {"auroc": float(gain.mean()), "lo": lo, "hi": hi}
    print(f"\nnetwork - simple facts: {gain.mean():+.3f} AUROC ({lo:+.3f} to {hi:+.3f}); {time.time() - t0:.0f} s")
    (HERE / "results/blunder-pilot-20261224.json").write_text(json.dumps(
        {"test_positions": len(y), "test_games": len(games), "blunder_rate": float(y.mean()), "models": out},
        indent=2, default=float) + "\n")


if __name__ == "__main__":
    main()
