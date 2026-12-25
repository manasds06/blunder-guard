"""Tune the app's Stockfish-style bots to err as much as real players do.

    .venv/bin/python calibrate_bots.py --collect     (a few minutes: engine work)
    .venv/bin/python calibrate_bots.py               (seconds: fit and report)

Why not aim at an Elo from match.py? Its scale is Stockfish's own: random moves
already score ~670 on it, so "400" has no meaning there. Instead the yardstick
is human: how much win probability a Lichess player of rating R gives away per
move. A bot labelled R should give away the same, on the same kind of position.

The bot (lib/engine/botLevels.ts): score EVERY legal move with a small search,
then play move m with probability proportional to exp(-loss(m) / T), where loss
is how far behind the best move it looks (win probability, plus a little for
material and quick mates so that won games get finished). One knob, T, is fitted per level.
Because the choice is a formula, the bot's expected loss is computed exactly.
"""

from __future__ import annotations

import argparse
import json
import random
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import chess
import chess.engine
import numpy as np

from bgml.bots import STYLES as APP_STYLES, TEMPERATURES, get_bot_level, move_value, pick_weights
from bgml.players import APP_ENGINE, NATIVE, ReferenceStockfish

HERE = Path(__file__).resolve().parent
CACHE = HERE / "data/calibration/positions.jsonl"
JUDGE_NODES = 400_000
BOT_NODES = 20_000
LEVELS = list(range(400, 2001, 200))


def win(cp):
    return 1 / (1 + np.exp(-0.00368208 * np.clip(cp, -10_000, 10_000)))


def sample(per_band: int) -> list[dict]:
    """Test-month positions from analysed games, where Lichess's evals of the human move exist."""
    rows = [json.loads(x) for x in open(HERE / "data/2026-10-test/positions.jsonl")]
    bands = defaultdict(list)
    for a, b in zip(rows, rows[1:]):
        if a["game"] == b["game"] and b["ply"] == a["ply"] + 1 and None not in (a["eval_before"], b["eval_before"]):
            side = 1 if a["ply"] % 2 == 0 else -1
            a["lichess_loss"] = float(max(0, win(a["eval_before"] * side) - win(b["eval_before"] * side)))
            bands[a["elo"] // 100 * 100].append(a)
    rng = random.Random(0)
    out = [r for b in sorted(bands) for r in rng.sample(bands[b], min(per_band, len(bands[b])))]
    rng.shuffle(out)
    return out


def scores(engine, board, nodes: int) -> dict[str, int]:
    infos = engine.analyse(board, chess.engine.Limit(nodes=nodes), multipv=board.legal_moves.count(), game=object())
    return {i["pv"][0].uci(): i["score"].pov(board.turn).score(mate_score=10_000) for i in infos if i.get("pv")}


def collect_chunk(rows: list[dict]) -> list[dict]:
    judge = chess.engine.SimpleEngine.popen_uci(str(NATIVE))
    judge.configure({"Threads": 1, "Hash": 32})
    app = chess.engine.SimpleEngine.popen_uci(["node", str(APP_ENGINE)])
    refs = {e: ReferenceStockfish(e) for e in (1400, 1600, 1800, 2000)}
    out = []
    try:
        for r in rows:
            board = chess.Board(r["fen"])
            low = get_bot_level(min((400, 600, 800, 1000, 1200), key=lambda e: abs(e - r["elo"])))
            app.configure({"Skill Level": low.skill_level})
            old = app.analyse(board, chess.engine.Limit(time=low.movetime_ms / 1000), multipv=low.pick_from_top, game=object())
            app.configure({"Skill Level": 20})
            out.append({
                **{k: r[k] for k in ("fen", "uci", "elo", "game", "lichess_loss")},
                "judge": scores(judge, board, JUDGE_NODES),
                "bot": scores(app, board, BOT_NODES),
                "old": {"level": low.elo, "moves": [i["pv"][0].uci() for i in old if i.get("pv")]},
                "sf": {str(e): p.move(board).uci() for e, p in refs.items()},
            })
    finally:
        for e in (judge, app, *refs.values()):
            (e.quit if hasattr(e, "quit") else e.close)()
    return out


def collect(per_band: int, workers: int) -> None:
    rows = sample(per_band)
    chunks = [rows[i : i + 25] for i in range(0, len(rows), 25)]
    CACHE.parent.mkdir(exist_ok=True)
    with ProcessPoolExecutor(workers) as pool, open(CACHE, "w") as fh:
        for n, chunk in enumerate(pool.map(collect_chunk, chunks), 1):
            fh.writelines(json.dumps(r) + "\n" for r in chunk)
            fh.flush()
            print(f"{n}/{len(chunks)}", flush=True)


# ---------- fit ----------

STYLES = ("balanced", "aggressive", "solid", "speedy")


def human_curve() -> np.ndarray:
    """log(mean loss) as a straight line in rating, from ~375k September moves."""
    elo, loss = [], []
    for f in sorted((HERE / "data/2026-09-train").glob("shard_*.npz")):
        z = np.load(f)
        ok = ~np.isnan(z["eval_before"]) & ~np.isnan(z["eval_after"])
        side = np.where(z["ply"][ok] % 2 == 0, 1, -1)
        elo.append(z["elo"][ok])
        loss.append(np.maximum(0, win(z["eval_before"][ok] * side) - win(z["eval_after"][ok] * side)))
    elo, loss = np.concatenate(elo), np.concatenate(loss)
    bands = np.arange(600, 2000, 100)
    means = [loss[(elo >= b) & (elo < b + 100)].mean() for b in bands]
    return np.polyfit(bands + 50, np.log(means), 1)


def prepare(rows: list[dict]) -> list[dict]:
    out = []
    for r in rows:
        if r["uci"] not in r["judge"] or len(r["judge"]) < 2:
            continue
        judge = {m: float(win(v)) for m, v in r["judge"].items()}
        best = max(judge.values())
        moves = [m for m in r["bot"] if m in judge]
        # stored as one number: mate in n is 10000 - n
        raw = [r["bot"][m] for m in moves]
        seen = np.array([move_value(v, None if abs(v) < 9_000 else (10_000 - abs(v)) * (1 if v > 0 else -1)) for v in raw])
        board = chess.Board(r["fen"])
        mv = [chess.Move.from_uci(m) for m in moves]
        out.append({
            "elo": r["elo"], "game": r["game"], "human": best - judge[r["uci"]], "lichess": r["lichess_loss"],
            "true": np.array([best - judge[m] for m in moves]), "seen": seen.max() - seen,
            "tactical": np.array([board.is_capture(m) or board.gives_check(m) for m in mv]),
            "old": sum(w * (best - judge[m]) for w, m in zip(pick_weights(len(r["old"]["moves"])), r["old"]["moves"])),
            "old_level": r["old"]["level"], "sf": {int(e): best - judge[m] for e, m in r["sf"].items()},
        })
    return out


def weights(r: dict, t: float, style: str) -> np.ndarray:
    """The same formula as moveWeights() in botLevels.ts."""
    w = np.exp(-r["seen"] / t)
    if style == "aggressive":
        w = w * np.where(r["tactical"], 3, 1)
    if style == "solid":
        w = w * np.where(r["tactical"], 1 / 3, 1)
    return w / w.sum()


def bot_loss(rows, t, style="balanced") -> float:
    return float(np.mean([weights(r, t, style) @ r["true"] for r in rows]))


def bot_blunders(rows, t, style="balanced") -> float:
    return float(np.mean([weights(r, t, style) @ (r["true"] >= 0.2) for r in rows]))


def solve(rows, target: float, style="balanced") -> float:
    lo, hi = 1e-3, 1.0
    for _ in range(30):
        mid = (lo * hi) ** 0.5
        lo, hi = (mid, hi) if bot_loss(rows, mid, style) < target else (lo, mid)
    return (lo * hi) ** 0.5


def near(rows, level: int, width: int = 200) -> list[dict]:
    """Positions from players around this rating (the closest there are, for 400)."""
    c = min(max(level, 700), 1900)
    return [r for r in rows if abs(r["elo"] - c) <= width]


def report() -> None:
    rows = prepare([json.loads(x) for x in open(CACHE)])
    line = human_curve()
    # Lichess's evals and this judge differ slightly; put the human curve on the judge's scale
    def scale_of(rs):
        return sum(r["human"] for r in rs) / sum(np.exp(np.polyval(line, r["elo"])) for r in rs)

    scale = scale_of(rows)
    print(f"{len(rows)} positions, {len({r['game'] for r in rows})} games; human curve x{scale:.2f}\n")

    def target(elo, sc=None):
        return float(np.exp(np.polyval(line, elo)) * (sc or scale))

    def equivalent(loss):
        return (np.log(loss / scale) - line[1]) / line[0]

    games = defaultdict(list)
    for r in rows:
        games[r["game"]].append(r)
    keys, rng = sorted(games), np.random.default_rng(0)
    # Tune on half of the games, check on the other half
    half = set(rng.permutation(keys)[: len(keys) // 2].tolist())
    a, b = [r for r in rows if r["game"] in half], [r for r in rows if r["game"] not in half]

    out = {"positions": len(rows), "games": len(keys), "bot_nodes": BOT_NODES, "levels": {}}
    print("| label | human loss | old bot loss | old plays like | T | new loss, unseen games | new plays like | blunders human/new |")
    print("|---|---|---|---|---|---|---|---|")
    for e in LEVELS:
        rs = near(rows, e)
        old = [r["old"] for r in rs if r["old_level"] == e] if e <= 1200 else [r["sf"][e] for r in rs]
        if e == 400:  # nobody that weak in the data: the 400 bot on 600-900 positions is not stored
            old = []
        t_half = solve(near(a, e), target(e))
        check = bot_loss(near(b, e), t_half)
        t = solve(rs, target(e))
        boot = []
        for _ in range(40):
            pick = [r for i in rng.integers(0, len(keys), len(keys)) for r in games[keys[i]]]
            boot.append(solve(near(pick, e), target(e, scale_of(pick))))
        lo, hi = np.percentile(boot, [2.5, 97.5])
        blunders = np.mean([r["human"] >= 0.2 for r in rs])
        out["levels"][e] = {"t": t, "t_lo": lo, "t_hi": hi, "human_loss": target(e),
                            "old_loss": float(np.mean(old)) if old else None,
                            "old_equivalent": float(equivalent(np.mean(old))) if old else None,
                            "unseen_loss": check, "unseen_equivalent": float(equivalent(check)),
                            "human_blunders": float(blunders), "new_blunders": bot_blunders(rs, t),
                            "styles": {s: solve(rs, target(e), s) for s in STYLES[1:3]}}
        o = f"{np.mean(old):.2%} | {equivalent(np.mean(old)):.0f}" if old else "- | -"
        print(f"| {e} | {target(e):.2%} | {o} | {t:.4f} ({lo:.4f} to {hi:.4f}) | {check:.2%} | {equivalent(check):.0f} "
              f"| {blunders:.1%} / {bot_blunders(rs, t):.1%} |")
    print("\nstyle temperatures:", {e: {s: round(v, 4) for s, v in d["styles"].items()} for e, d in out["levels"].items()})

    print("\nshipped settings (rounded and smoothed), on every position:")
    out["shipped"] = {}
    for e, t in TEMPERATURES.items():
        for style in STYLES[:3]:
            loss = bot_loss(near(rows, e), t * APP_STYLES[style][1], style)
            out["shipped"][f"{e} {style}"] = {"loss": loss, "equivalent": float(equivalent(loss))}
            print(f"  {e} {style}: {loss:.2%}, like {equivalent(loss):.0f}")
    (HERE / "results/bot-calibration-20261224.json").write_text(json.dumps(out, indent=2, default=float) + "\n")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--collect", action="store_true")
    ap.add_argument("--per-band", type=int, default=100)
    ap.add_argument("--workers", type=int, default=4)
    a = ap.parse_args()
    if a.collect:
        collect(a.per_band, a.workers)
    else:
        report()
