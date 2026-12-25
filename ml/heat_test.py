"""Would "Turn up the heat" work? Among equally good moves, does the one that
leaves the opponent the riskiest position (by the frozen blunder-risk trees)
really make them go wrong more often?

    .venv/bin/python heat_test.py --month 2026-10-test     rehearsal
    .venv/bin/python heat_test.py --month 2026-11-test     the real test, once

FIXED BEFORE THE NOVEMBER RUN
  Safe move: within 3 points of win probability of the engine's best move.
  Heat: the trees' logit for the opponent, in the position after the move.

  Part 1, real games. The player had two or more safe moves and played one.
  Did the opponent blunder (lose 20+ points) on the very next move? Logistic
  regression on the played move's heat relative to the other safe moves, with
  the average heat of all of them, the evaluation, the cost of the move, and
  both ratings held fixed.
  Part 2, a stand-in opponent. The human-move network answers the engine's best
  move, the hottest safe move, the coolest one and the average one. Nobody
  chose these moves for a reason, so the comparison is clean, but the opponent
  is a simulation.

  PASS needs all three:
    A. Part 1: relative heat raises blunders, whole 95% interval above zero.
    B. Part 1: hottest instead of average safe move means at least 20% more
       blunders (point estimate).
    C. Part 2: hottest beats engine-best on net win probability (what the
       opponent gives up minus what the move cost), whole interval above zero.
  Intervals resample whole games.
"""

from __future__ import annotations

import argparse
import json
import time
from concurrent.futures import ProcessPoolExecutor

import chess
import chess.engine
import numpy as np

from bgml.blunder import ML, board_from, win_prob
from bgml.encoding import decode_move, encode_board, encode_move, legal_mask, unpack
from bgml.players import NATIVE, HumanModel
from check_blunder_app import TREES, features
from train_blunder import load_trees

MARGIN, THRESHOLD = 0.03, 0.20
SEARCH_NODES, JUDGE_NODES, LINES = 80_000, 200_000, 12


def pairs(month: str, n: int) -> list[dict]:
    """A move and the opponent's reply, both analysed by Lichess and neither side already winning by 10+ pawns."""
    keys = ("x", "y", "elo", "opp_elo", "game", "ply", "eval_before", "eval_after")
    parts = [np.load(f) for f in sorted((ML / "data" / month).glob("shard_*.npz"))]
    d = {k: np.concatenate([p[k] for p in parts]) for k in keys}
    nxt = (d["game"][:-1] == d["game"][1:]) & (d["ply"][1:] == d["ply"][:-1] + 1)
    ok = nxt & ~np.isnan(d["eval_before"][:-1]) & ~np.isnan(d["eval_before"][1:]) & ~np.isnan(d["eval_after"][1:])
    ok &= (np.abs(d["eval_before"][:-1]) <= 1000) & (np.abs(d["eval_before"][1:]) <= 1000)
    idx = np.random.default_rng(0).permutation(np.flatnonzero(ok))[:n]
    out = []
    for i in idx:
        side = -1 if d["ply"][i] % 2 == 0 else 1  # the opponent's view of White's evaluation
        loss = win_prob(d["eval_before"][i + 1] * side) - win_prob(d["eval_after"][i + 1] * side)
        out.append({"x": d["x"][i], "y": int(d["y"][i]), "elo": int(d["elo"][i]), "opp": int(d["opp_elo"][i]),
                    "game": int(d["game"][i]), "ply": int(d["ply"][i]), "loss": float(loss)})
    return out


def lines(engine, board: chess.Board, nodes: int, n: int) -> dict[chess.Move, int]:
    infos = engine.analyse(board, chess.engine.Limit(nodes=nodes), multipv=min(n, board.legal_moves.count()), game=object())
    return {i["pv"][0]: i["score"].pov(board.turn).score(mate_score=10_000) for i in infos if i.get("pv")}


def judge(engine, human: HumanModel, board: chess.Board, move: chess.Move, elo: int, opp: int) -> list[float]:
    """The stand-in opponent's expected loss and blunder chance after `move`, over every reply it might choose."""
    b = board.copy()
    b.push(move)
    if b.is_game_over():
        return [0.0, 0.0]
    cps = lines(engine, b, JUDGE_NODES, 256)
    z = human.session.run(None, {"planes": encode_board(b).astype(np.float32)[None],
                                 "elo": np.array([opp], np.float32), "opp_elo": np.array([elo], np.float32)})[0][0]
    z = np.where(legal_mask(b), z, -np.inf)
    p = np.exp(z - z.max())
    replies = [m for m in cps if m.promotion in (None, chess.QUEEN)]
    w = np.array([p[encode_move(m, b.turn)] for m in replies])
    loss = win_prob(max(cps.values())) - win_prob(np.array([cps[m] for m in replies], float))
    return [float((w * loss).sum() / w.sum()), float((w * (loss >= THRESHOLD)).sum() / w.sum())]


def work(job: tuple[list[dict], int]) -> list[dict]:
    rows, simulate = job
    trees = load_trees(TREES)
    out = []
    with chess.engine.SimpleEngine.popen_uci(str(NATIVE)) as e:
        e.configure({"Threads": 1, "Hash": 16})
        human = HumanModel(1000, None)
        for k, r in enumerate(rows):
            board = board_from(unpack(r["x"]))
            board.turn = chess.WHITE
            played = decode_move(r["y"], board)
            cps = lines(e, board, SEARCH_NODES, LINES)
            best = max(cps.values())
            safe = [m for m in cps if win_prob(best) - win_prob(cps[m]) <= MARGIN and abs(cps[m]) <= 1000]
            if len(safe) < 2:
                continue
            fs = []
            for m in safe:
                b = board.copy()
                b.push(m)
                fs.append(None if b.is_game_over() else features(b.fen(), r["opp"], r["elo"], r["ply"] + 1, -cps[m]))
            if any(f is None for f in fs):
                continue
            heat = trees.logit(np.array(fs, np.float32))
            rec = {k2: r[k2] for k2 in ("elo", "opp", "game", "ply", "loss")}
            rec |= {"heat": heat.tolist(), "cost": [float(win_prob(best) - win_prob(cps[m])) for m in safe],
                    "win": [float(win_prob(cps[m])) for m in safe], "played": safe.index(played) if played in safe else None,
                    "captures": [board.is_capture(m) for m in safe], "checks": [board.gives_check(m) for m in safe]}
            if k < simulate:
                top = max(safe, key=lambda m: cps[m])
                others = [m for m in safe]
                pick = {"best": top, "hot": safe[int(heat.argmax())], "cool": safe[int(heat.argmin())],
                        "random": others[r["game"] % len(others)]}
                seen: dict = {}
                rec["sim"] = {}
                for name, m in pick.items():
                    if m not in seen:
                        seen[m] = judge(e, human, board, m, r["elo"], r["opp"])
                    rec["sim"][name] = [*seen[m], float(win_prob(best) - win_prob(cps[m]))]
            out.append(rec)
    return out


def logistic(x: np.ndarray, y: np.ndarray, w: np.ndarray | None = None) -> np.ndarray:
    b = np.zeros(x.shape[1])
    w = np.ones(len(y)) if w is None else w
    for _ in range(12):
        p = 1 / (1 + np.exp(-x @ b))
        h = (x * (w * p * (1 - p))[:, None]).T @ x + 1e-6 * np.eye(x.shape[1])
        b += np.linalg.solve(h, x.T @ (w * (y - p)))
    return b


def ci(v: np.ndarray) -> list[float]:
    return [float(q) for q in np.nanpercentile(v, [2.5, 97.5])]


def weights(game: np.ndarray, n: int, seed: int = 0):
    """Whole-game bootstrap, as a weight per row."""
    _, inv = np.unique(game, return_inverse=True)
    rng, g = np.random.default_rng(seed), inv.max() + 1
    for _ in range(n):
        yield np.bincount(rng.integers(0, g, g), minlength=g)[inv].astype(float)


def part1(recs: list[dict], tactical: bool = False) -> dict:
    r = [q for q in recs if q["played"] is not None]
    y = np.array([q["loss"] >= THRESHOLD for q in r], float)
    at = lambda k: np.array([q[k][q["played"]] for q in r], float)
    mean = np.array([np.mean(q["heat"]) for q in r])
    up = np.array([np.max(q["heat"]) for q in r]) - mean
    down = np.array([np.min(q["heat"]) for q in r]) - mean
    rel = at("heat") - mean
    win = at("win")
    cols = [np.ones(len(r)), rel, mean, win, np.abs(win - 0.5), at("cost"),
            np.array([q["elo"] for q in r]) / 1000, np.array([q["opp"] for q in r]) / 1000]
    if tactical:  # is it only that captures and checks are hard to answer?
        cols += [at("captures"), at("checks")]
    x = np.column_stack(cols)

    def rates(w=None):
        b = logistic(x, y, w)
        out = []
        for d in (down, 0 * up, up):
            z = x.copy()
            z[:, 1] = d
            out.append(np.average(1 / (1 + np.exp(-z @ b)), weights=w))
        return [b[1], *out, out[2] / out[1] - 1]

    boot = np.array([rates(w) for w in weights(np.array([q["game"] for q in r]), 400)])
    names = ("slope", "coolest", "average", "hottest", "hot_vs_average")
    res = {n: [float(v), *ci(boot[:, i])] for i, (n, v) in enumerate(zip(names, rates()))}
    return {"positions": len(r), "games": len({q["game"] for q in r}), "blunders": int(y.sum()), **res}


def part2(recs: list[dict]) -> dict:
    r = [q for q in recs if "sim" in q]
    v = {k: np.array([q["sim"][k] for q in r]) for k in ("best", "hot", "cool", "random")}  # loss, blunder, cost
    game = np.array([q["game"] for q in r])
    ws = list(weights(game, 1000))
    est = lambda a: [float(a.mean()), *ci(np.array([np.average(a, weights=w) for w in ws]))]
    net = {k: a[:, 0] - a[:, 2] for k, a in v.items()}
    return {"positions": len(r), "games": len(set(game.tolist())),
            "blunder_chance": {k: est(a[:, 1]) for k, a in v.items()},
            "opponent_loss": {k: est(a[:, 0]) for k, a in v.items()},
            "net_hot_minus_best": est(net["hot"] - net["best"]),
            "net_hot_minus_random": est(net["hot"] - net["random"]),
            "blunder_hot_minus_best": est(v["hot"][:, 1] - v["best"][:, 1]),
            "differs_from_best": float(np.mean([q["heat"][int(np.argmax(q["heat"]))] != q["heat"][int(np.argmin(q["cost"]))] for q in r]))}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--month", required=True)
    ap.add_argument("--n", type=int, default=40_000)
    ap.add_argument("--simulate", type=int, default=6, help="per chunk of 100")
    ap.add_argument("--workers", type=int, default=7)
    a = ap.parse_args()
    t = time.time()
    rows = pairs(a.month, a.n)
    with ProcessPoolExecutor(a.workers) as pool:
        recs = [r for part in pool.map(work, [(rows[i : i + 100], a.simulate) for i in range(0, len(rows), 100)]) for r in part]
    one, two = part1(recs), part2(recs)
    passed = {"A": one["slope"][1] > 0, "B": one["hot_vs_average"][0] >= 0.20, "C": two["net_hot_minus_best"][1] > 0}
    out = {"month": a.month, "sampled": len(rows), "two_safe_moves": len(recs), "real_games": one,
           "real_games_holding_captures_and_checks_fixed": part1(recs, True), "simulated": two, "passed": passed}
    (ML / f"results/heat-test-{a.month}.json").write_text(json.dumps(out, indent=1) + "\n")
    print(json.dumps(out, indent=1), f"\n{time.time() - t:.0f}s")


if __name__ == "__main__":
    main()
