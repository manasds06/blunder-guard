"""Get the blunder-risk trees ready for the app.

    .venv/bin/python check_blunder_app.py            (a few minutes: engine work)
    .venv/bin/python check_blunder_app.py --games    (how often would the app alert?)

1. Writes the fixture that makes the TypeScript features match these ones.
2. Picks the alert level: the riskiest 10% of SEPTEMBER positions no model trained on.
3. The model learned from Lichess's deep evaluations, but the app has a small
   Stockfish. Scores October positions with the app's own engine to see what that costs.
"""

from __future__ import annotations

import json
import random
import sys
from concurrent.futures import ProcessPoolExecutor

import chess
import chess.engine
import numpy as np

from bgml.blunder import FEATURES, ML, auroc, board_features, board_from, load, split_games, win_prob
from bgml.encoding import encode_board
from bgml.players import APP_ENGINE, make_player
from train_blunder import load_trees

TREES = ML.parent / "public/models/blunder-trees.json"
NODES = 100_000


def features(fen: str, elo: int, opp: int, ply: int, cp: float) -> list[float]:
    planes = encode_board(chess.Board(fen))
    win = float(win_prob(cp))
    counts = planes.reshape(17, 64)[[0, 1, 2, 3, 4, 6, 7, 8, 9, 10]].sum(1)
    return [elo, opp, ply, win, abs(win - 0.5), *counts.tolist(), *map(float, board_features(board_from(planes)))]


def positions() -> list[dict]:
    rows = [json.loads(x) for x in open(ML / "data/2026-10-test/positions.jsonl")]
    out = []
    for a, b in zip(rows, rows[1:]):
        if a["game"] == b["game"] and b["ply"] == a["ply"] + 1 and None not in (a["eval_before"], b["eval_before"]):
            side = 1 if a["ply"] % 2 == 0 else -1
            cp = a["eval_before"] * side
            out.append({"fen": a["fen"], "elo": a["elo"], "opp": b["elo"], "ply": a["ply"], "cp": cp, "game": a["game"],
                        "y": float(win_prob(cp) - win_prob(b["eval_before"] * side) >= 0.2)})
    return out


def app_eval(rows: list[dict]) -> list[float]:
    with chess.engine.SimpleEngine.popen_uci(["node", str(APP_ENGINE)]) as e:
        return [e.analyse(b, chess.engine.Limit(nodes=NODES), game=object())["score"].pov(b.turn).score(mate_score=10_000)
                for b in (chess.Board(r["fen"]) for r in rows)]


def app_game(job: tuple[int, int]) -> list[float]:
    """The human-like model (standing in for a user) plays the app's bot; risk logits on its turns."""
    seed, elo = job
    trees = load_trees(TREES)
    user, bot = make_player(f"human@{elo}", seed), make_player(f"app@{elo}", seed)
    b, z = chess.Board(), []
    user_white = seed % 2 == 0
    with chess.engine.SimpleEngine.popen_uci(["node", str(APP_ENGINE)]) as e:
        while not b.is_game_over(claim_draw=True) and b.ply() < 120:
            mine = b.turn == user_white
            if mine:
                cp = e.analyse(b, chess.engine.Limit(nodes=NODES), game=object())["score"].pov(b.turn).score(mate_score=10_000)
                quiet = b.ply() < 5 or abs(cp) > 1000
                z.append(-99.0 if quiet else float(trees.logit(np.array([features(b.fen(), elo, elo, b.ply(), cp)], dtype=np.float32))[0]))
            b.push((user if mine else bot).move(b))
    user.close()
    bot.close()
    return z


def spaced(z: list[float], cut: float, gap: int) -> int:
    """Alerts shown if, after one, the next `gap` turns stay quiet."""
    shown, wait = 0, 0
    for v in z:
        if wait:
            wait -= 1
        elif v > cut:
            shown, wait = shown + 1, gap
    return shown


def games() -> None:
    jobs = [(i, elo) for elo in (600, 800, 1000, 1200) for i in range(8)]
    with ProcessPoolExecutor(5) as pool:
        zs = list(pool.map(app_game, jobs))
    turns = sum(map(len, zs))
    d, n = load("2026-09-train"), load("2026-11-test")
    trees = load_trees(TREES)
    zn = trees.logit(n["feats"])
    comp = split_games(d["game"])[2]
    zc = trees.logit(d["feats"][comp])
    print(f"{len(zs)} app games, {turns} turns\n| riskiest share of Sept | logit | app turns above | alerts per game, no gap | gap 2 | gap 4 | Nov blunders above |")
    for share in (0.10, 0.07, 0.05, 0.03, 0.02):
        cut = float(np.quantile(zc, 1 - share))
        above = sum(v > cut for z in zs for v in z)
        per = [sum(spaced(z, cut, g) for z in zs) / len(zs) for g in (0, 2, 4)]
        print(f"| {share:.0%} | {cut:.3f} | {above / turns:.0%} | " + " | ".join(f"{v:.1f}" for v in per) + f" | {n['label'][zn > cut].mean():.1%} |")


def main() -> None:
    trees = load_trees(TREES)
    d = load("2026-09-train")
    comp = split_games(d["game"])[2]
    z = trees.logit(d["feats"][comp])
    cut = float(np.quantile(z, 0.9))
    print(f"alert level: logit {cut:.3f}; above it {d['label'][comp][z > cut].mean():.1%} blunder (September)")
    if (ML / "data/2026-11-test").exists():
        n = load("2026-11-test")
        hot = trees.logit(n["feats"]) > cut
        print(f"November: alert on {hot.mean():.1%} of positions; {n['label'][hot].mean():.1%} blunder there, "
              f"{n['label'][~hot].mean():.1%} elsewhere; catches {n['label'][hot].sum() / n['label'].sum():.0%} of blunders")

    rows = random.Random(0).sample(positions(), 4000)
    fix = [r for r in rows if chess.Board(r["fen"]).is_check()][:8] + rows[:72]
    f = [features(r["fen"], r["elo"], r["opp"], r["ply"], r["cp"]) for r in fix]
    zf = trees.logit(np.array(f, dtype=np.float32))
    path = ML.parent / "lib/coach/__fixtures__/blunder-risk.json"
    path.parent.mkdir(exist_ok=True)
    path.write_text(json.dumps({"features": FEATURES, "cases": [
        {**{k: r[k] for k in ("fen", "elo", "opp", "ply", "cp")}, "features": [round(v, 7) for v in x], "logit": round(float(l), 6)}
        for r, x, l in zip(fix, f, zf)]}) + "\n")

    chunks = [rows[i : i + 100] for i in range(0, len(rows), 100)]
    with ProcessPoolExecutor(5) as pool:
        cps = [c for part in pool.map(app_eval, chunks) for c in part]
    y = np.array([r["y"] for r in rows])
    deep = np.array([features(r["fen"], r["elo"], r["opp"], r["ply"], r["cp"]) for r in rows], dtype=np.float32)
    app = deep.copy()
    app[:, 3] = win_prob(np.array(cps, dtype=float))
    app[:, 4] = np.abs(app[:, 3] - 0.5)
    same = app.copy()
    # the app does not know the player's rating; it uses the bot's for both
    same[:, 0] = same[:, 1]
    out = {"alert_logit": cut, "positions": len(rows)}
    for name, x in (("Lichess evaluations", deep), ("app engine", app), ("app engine, opponent's rating for both", same)):
        l = trees.logit(x)
        hot = l > cut
        out[name] = {"auroc": auroc(y, l), "alerts": float(hot.mean()), "blunders_when_alert": float(y[hot].mean())}
        print(f"{name}: AUROC {auroc(y, l):.3f}, alerts on {hot.mean():.1%}, {y[hot].mean():.1%} blunder there")
    (ML / "results/blunder-app-check-20261224.json").write_text(json.dumps(out, indent=1) + "\n")


if __name__ == "__main__":
    games() if "--games" in sys.argv else main()
