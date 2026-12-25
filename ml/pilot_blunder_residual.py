"""Follow-up to pilot_blunder.py: does the BOARD add anything beyond simple facts?

    .venv/bin/python pilot_blunder_residual.py

The first pilot's network had the same facts plus the board and still scored
worse, which points at training, not at the information. Here the facts model is
trained first and frozen, and the network only learns a correction to its logit
(starting at zero). When to stop is chosen on held-out SEPTEMBER games; October
is scored once, at the end.
"""

from __future__ import annotations

import json
import time

import numpy as np
import torch
from torch import nn

from eval_model import load_model
from pilot_blunder import DEVICE, HERE, BlunderNet, FactsNet, auroc, batch, load, predict, top_decile, train


class Residual(nn.Module):
    def __init__(self, facts: FactsNet, net: BlunderNet) -> None:
        super().__init__()
        self.facts, self.net = facts, net
        for p in facts.parameters():
            p.requires_grad = False
        nn.init.zeros_(net.out[-1].weight)
        nn.init.zeros_(net.out[-1].bias)

    def forward(self, x, facts):
        return self.facts(x, facts) + self.net(x, facts)


def main() -> None:
    torch.manual_seed(0)
    t0 = time.time()
    tr, te = load("2026-09-train"), load("2026-10-test")
    assert not set(tr["game"].tolist()) & set(te["game"].tolist())
    games = np.random.default_rng(1).permutation(np.unique(tr["game"]))
    held = np.isin(tr["game"], games[: len(games) // 10])
    fit, val = np.flatnonzero(~held), np.flatnonzero(held)
    dv = {k: tr[k][val] for k in ("x", "facts", "label")}

    facts = train(FactsNet(list(range(tr["facts"].shape[1]))), tr, fit, 4, 3e-3, False)
    model = Residual(facts, BlunderNet(load_model(HERE / "checkpoints/sep26-6x64/epoch6.pt", DEVICE), tr["facts"].shape[1])).to(DEVICE)
    best = auroc(dv["label"], predict(facts, dv, False))
    state, curve = {k: v.clone() for k, v in model.state_dict().items()}, [best]
    print(f"September held-out: facts {best:.4f}")
    opt = torch.optim.AdamW([p for p in model.parameters() if p.requires_grad], lr=2e-4, weight_decay=1e-2)
    rng = np.random.default_rng(0)
    for epoch in range(1, 4):
        model.train()
        order = rng.permutation(fit)
        for i in range(0, len(order) - 1023, 1024):
            b = np.sort(order[i : i + 1024])
            loss = nn.functional.binary_cross_entropy_with_logits(
                model(*batch(tr, b, True)), torch.from_numpy(tr["label"][b]).to(DEVICE))
            opt.zero_grad()
            loss.backward()
            opt.step()
        a = auroc(dv["label"], predict(model, dv, True))
        curve.append(a)
        print(f"  epoch {epoch}: facts + board {a:.4f}  ({time.time() - t0:.0f} s)", flush=True)
        if a > best:
            best, state = a, {k: v.clone() for k, v in model.state_dict().items()}
    model.load_state_dict(state)

    y = te["label"]
    p0, p1 = predict(facts, te, False), predict(model, te, True)
    idx = [np.flatnonzero(te["game"] == g) for g in np.unique(te["game"])]
    gain = []
    for _ in range(300):
        s = np.concatenate([idx[i] for i in rng.integers(0, len(idx), len(idx))])
        gain.append(auroc(y[s], p1[s]) - auroc(y[s], p0[s]))
    lo, hi = np.percentile(gain, [2.5, 97.5])
    out = {
        "september_curve": curve,
        "october": {"facts": auroc(y, p0), "facts_plus_board": auroc(y, p1),
                    "gain": auroc(y, p1) - auroc(y, p0), "lo": lo, "hi": hi,
                    "top_decile_facts": top_decile(y, p0), "top_decile_facts_plus_board": top_decile(y, p1)},
    }
    print(json.dumps(out["october"], indent=1, default=float), f"{time.time() - t0:.0f} s")
    (HERE / "results/blunder-pilot-residual-20261224.json").write_text(json.dumps(out, indent=2, default=float) + "\n")


if __name__ == "__main__":
    main()
