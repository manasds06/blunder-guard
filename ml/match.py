"""Elo harness: play bots against each other and rate them, with error bars.

    .venv/bin/python match.py --pairs human@1000:sf@1320 app@400:sf@1320 --games 40

Every opening is played twice with colours swapped, from positions Stockfish
calls level, so no game repeats and nobody profits from the opening. Results
are appended to --out as they finish; running again with the same file ADDS
games, so precision can be bought in instalments.

THE SCALE: ratings are anchored to Stockfish's UCI_Elo 1320 (its weakest).
Stockfish calibrated that against computer-engine lists, not people. Read the
numbers as "strength relative to sf@1320", NOT as Lichess or Chess.com ratings.
"""

from __future__ import annotations

import argparse
import json
import os
import time
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import chess
import chess.engine
import chess.pgn

from bgml.elo import Result, bootstrap, elo_diff, fit
from bgml.players import NATIVE, Player, make_player

HERE = Path(__file__).resolve().parent
OPENINGS = HERE / "openings.epd"
ANCHOR, ANCHOR_ELO = "sf@1320", 1320.0
MAX_PLIES = 300


def make_openings(positions: Path, count: int = 400, ply: int = 8, max_cp: int = 40) -> None:
    """Distinct level positions four moves into real games."""
    seen: list[str] = []
    with chess.engine.SimpleEngine.popen_uci(str(NATIVE)) as engine, open(positions) as fh:
        for text in fh:
            r = json.loads(text)
            if r["ply"] != ply:
                continue
            board = chess.Board(r["fen"])
            if board.epd() in seen:
                continue
            cp = engine.analyse(board, chess.engine.Limit(depth=12))["score"].white().score(mate_score=10_000)
            if abs(cp) <= max_cp:
                seen.append(board.epd())
                if len(seen) == count:
                    break
    OPENINGS.write_text("\n".join(seen) + "\n")
    print(f"wrote {len(seen)} openings to {OPENINGS}")


def play_game(white: Player, black: Player, epd: str) -> tuple[float, str, chess.Board]:
    board, _ = chess.Board.from_epd(epd)
    while True:
        # same draw rules as the app: threefold and fifty moves end the game
        outcome = board.outcome(claim_draw=True)
        if outcome:
            score = 0.5 if outcome.winner is None else float(outcome.winner)
            return score, outcome.termination.name.lower(), board
        if board.ply() >= MAX_PLIES:
            return 0.5, "max_plies", board
        board.push((white if board.turn == chess.WHITE else black).move(board))


def play_pair(job: tuple[str, str, int, str]) -> list[dict]:
    """Both games of one opening, colours swapped."""
    a, b, opening, epd = job
    pa, pb = make_player(a, opening), make_player(b, opening)
    rows = []
    try:
        for white, black, pw, pbk in ((a, b, pa, pb), (b, a, pb, pa)):
            t0 = time.time()
            score, why, board = play_game(pw, pbk, epd)
            game = chess.pgn.Game.from_board(board)
            game.headers.update({"White": white, "Black": black, "Round": str(opening)})
            rows.append({
                "white": white, "black": black, "score": score, "opening": opening,
                "why": why, "plies": board.ply(), "seconds": round(time.time() - t0, 2),
                "pgn": str(game),
            })
    finally:
        pa.close()
        pb.close()
    return rows


def report(rows: list[dict]) -> dict:
    results: list[Result] = [(r["white"], r["black"], r["score"], r["opening"]) for r in rows]
    table: dict[tuple[str, str], list[float]] = defaultdict(list)
    for w, b, s, _ in results:
        table[min(w, b), max(w, b)].append(s if w < b else 1 - s)

    print("\n| match | games | W-D-L | score | Elo diff |\n|---|---|---|---|---|")
    for (a, b), s in sorted(table.items()):
        mean = sum(s) / len(s)
        print(f"| {a} vs {b} | {len(s)} | {s.count(1.0)}-{s.count(0.5)}-{s.count(0.0)} "
              f"| {mean:.0%} | {elo_diff(mean):+.0f} |")

    # Only players linked to the anchor through games can be rated
    linked, grew = {ANCHOR}, True
    while grew:
        more = {p for m in table if linked & set(m) for p in m} - linked
        linked |= more
        grew = bool(more)
    rated = [r for r in results if r[0] in linked]
    if not rated:
        print(f"\nno games against {ANCHOR}, directly or indirectly: no ratings")
        return {}
    elo, ci = fit(rated, ANCHOR, ANCHOR_ELO), bootstrap(rated, ANCHOR, ANCHOR_ELO)
    played = defaultdict(int)
    for w, b, *_ in rated:
        played[w] += 1
        played[b] += 1
    print(f"\n| player | rating (sf@1320 = 1320) | 95% interval | games |\n|---|---|---|---|")
    for p in sorted(elo, key=elo.get, reverse=True):
        lo, hi = ci[p]
        print(f"| {p} | {elo[p]:.0f} | {'fixed' if p == ANCHOR else f'{lo:.0f} to {hi:.0f}'} | {played[p]} |")
    return {p: {"elo": round(elo[p], 1), "lo": round(ci[p][0], 1), "hi": round(ci[p][1], 1),
                "games": played[p]} for p in elo}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--pairs", nargs="*", default=[], help="matches, e.g. human@1000:sf@1320")
    ap.add_argument("--games", type=int, default=20, help="games to add per match (even)")
    ap.add_argument("--workers", type=int, default=4)
    ap.add_argument("--out", type=Path, default=HERE / "data/matches/default.jsonl")
    ap.add_argument("--summary", type=Path, help="also write the ratings as JSON here")
    ap.add_argument("--make-openings", type=Path, metavar="POSITIONS_JSONL")
    args = ap.parse_args(argv)
    if args.make_openings:
        make_openings(args.make_openings)
        return 0

    openings = OPENINGS.read_text().splitlines()
    args.out.parent.mkdir(parents=True, exist_ok=True)
    rows = [json.loads(x) for x in args.out.read_text().splitlines()] if args.out.exists() else []

    jobs = []
    for pair in args.pairs:
        a, b = pair.split(":")
        used = {r["opening"] for r in rows if {r["white"], r["black"]} == {a, b}}
        fresh = [i for i in range(len(openings)) if i not in used][: args.games // 2]
        if len(fresh) < args.games // 2:
            print(f"warning: {pair} has only {len(fresh)} unused openings left")
        jobs += [(a, b, i, openings[i]) for i in fresh]
    jobs.sort(key=lambda j: j[2])  # spread matches out, so stopping early stays balanced

    t0, load = time.time(), os.getloadavg()[0]
    with ProcessPoolExecutor(args.workers) as pool, open(args.out, "a") as fh:
        for pair_rows in pool.map(play_pair, jobs):
            rows += pair_rows
            fh.writelines(json.dumps(r) + "\n" for r in pair_rows)
            fh.flush()
    if jobs:
        capped = sum(r["why"] == "max_plies" for r in rows)
        print(f"{2 * len(jobs)} games in {time.time() - t0:.0f} s, load average {load:.1f} -> "
              f"{os.getloadavg()[0]:.1f}; {capped} of {len(rows)} games hit the {MAX_PLIES}-ply cap")
    if not rows:
        ap.error("nothing to play and no saved results")
    ratings = report(rows)
    if args.summary:
        args.summary.write_text(json.dumps(
            {"anchor": f"{ANCHOR} = {ANCHOR_ELO:.0f} (Stockfish UCI_Elo scale, not Lichess)",
             "games": len(rows), "ratings": ratings}, indent=2) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
