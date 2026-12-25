"""Mine the app's built-in puzzles from real Lichess games already on disk.

    .venv/bin/python mine_puzzles.py --positions data/2026-10-test/positions.jsonl \
        --checkpoint checkpoints/sep26-6x64/epoch6.pt

Why: the hand-written bank had wrong answers in it. Here Stockfish proves each
solution: at every solver move the best move must win AND the second-best must
not, so there is exactly one right answer (any mate is accepted in the app).

Ratings are ESTIMATES. Real puzzle ratings need thousands of solvers. Instead
the human-move model says how likely players rated 600-2000 are to find each
solver move; puzzles are ranked by that and spread evenly over 500-1700. The
order is meaningful, the exact number is not.
"""

from __future__ import annotations

import argparse
import json
import math
import random
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import chess
import chess.engine

HERE = Path(__file__).resolve().parent
STOCKFISH = HERE / "bin/stockfish/stockfish-macos-universal"
VALUE = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 100}
SCAN = chess.engine.Limit(depth=8)
VERIFY = chess.engine.Limit(depth=16)
MAX_SOLVER_MOVES = 3


def win_chance(score: chess.engine.Score) -> float:
    """-1..1 from the solver's side; same curve as pgn_stream.win_prob."""
    if score.is_mate():
        return 1.0 if score.mate() > 0 else -1.0
    return 2 / (1 + math.exp(-0.00368208 * score.score())) - 1


def only_move(engine, board: chess.Board, limit) -> tuple[chess.Move, chess.engine.Score] | None:
    """The single winning move here, or None if there are several (or none)."""
    infos = engine.analyse(board, limit, multipv=2)
    best = infos[0]["score"].pov(board.turn)
    move = infos[0]["pv"][0]
    if best.is_mate() and best.mate() == 1:
        return move, best
    if len(infos) < 2:
        return None  # forced move: nothing to find
    second = infos[1]["score"].pov(board.turn)
    if best.is_mate() and 0 < best.mate() <= MAX_SOLVER_MOVES:
        return None if second.is_mate() and second.mate() > 0 else (move, best)
    if best.is_mate():
        return None  # long mates are not puzzles for club players
    if best.score() >= 200 and win_chance(best) - win_chance(second) >= 0.6:
        return move, best
    return None


def solve(engine, fen: str) -> dict | None:
    board = chess.Board(fen)
    first = only_move(engine, board, VERIFY)
    if first is None:
        return None
    mate_in = first[1].mate() if first[1].is_mate() else None
    line: list[chess.Move] = []
    found = first
    for n in range(MAX_SOLVER_MOVES):
        line.append(found[0])
        board.push(found[0])
        if board.is_game_over() or n == MAX_SOLVER_MOVES - 1:
            break
        reply = engine.play(board, VERIFY).move
        board.push(reply)
        found = only_move(engine, board, VERIFY)
        if found is None:
            board.pop()
            break
        line.append(reply)
    if mate_in and not board.is_checkmate():
        return None
    return {"fen": fen, "moves": [m.uci() for m in line], "mate_in": mate_in}


def themes(p: dict) -> list[str]:
    """Only labels that can be checked on the board; everything else is 'advantage'."""
    board = chess.Board(p["fen"])
    me, line = board.turn, [chess.Move.from_uci(u) for u in p["moves"]]
    first, out = line[0], []
    victim = board.piece_at(first.to_square)
    if victim and not p["mate_in"] and not board.attackers(not me, first.to_square):
        out.append("hangingPiece")
    if len(board.piece_map()) <= 10:
        out.append("endgame")
    if first.promotion:
        out.append("promotion")

    after = board.copy()
    after.push(first)
    if any(sq != first.to_square for sq in after.checkers()):
        out.append("discoveredAttack")
    mover = after.piece_at(first.to_square)
    targets = {
        sq
        for sq in after.attacks(first.to_square)
        if (q := after.piece_at(sq)) and q.color != me
        and (VALUE[q.piece_type] > VALUE[mover.piece_type]
             or (q.piece_type != chess.PAWN and not after.attackers(not me, sq)))
    }
    # a fork only counts if the forking piece then cashes in on a target
    if len(targets) >= 2 and len(line) >= 3 and line[2].from_square == first.to_square and line[2].to_square in targets:
        out.append("fork")

    end = board.copy()
    for m in line:
        end.push(m)
    if p["mate_in"]:
        if p["mate_in"] <= 3:
            out.append(f"mateIn{p['mate_in']}")
        king, last = end.king(not me), line[-1]
        home = 7 if me == chess.WHITE else 0
        if (end.piece_type_at(last.to_square) in (chess.ROOK, chess.QUEEN)
                and chess.square_rank(king) == home == chess.square_rank(last.to_square)):
            out.append("backRankMate")
    return out or ["advantage"]


def work(rows: list[dict]) -> list[dict]:
    """Scan quickly, verify deeply; at most one puzzle per game."""
    found = []
    with chess.engine.SimpleEngine.popen_uci(str(STOCKFISH)) as engine:
        engine.configure({"Threads": 1, "Hash": 32})
        done: set[int] = set()
        for r in rows:
            if r["game"] in done:
                continue
            board = chess.Board(r["fen"])
            hit = only_move(engine, board, SCAN)
            if hit is None or (r["prev_to"] == hit[0].to_square and board.is_capture(hit[0])):
                continue  # plain recaptures are not worth asking
            p = solve(engine, r["fen"])
            if p:
                done.add(r["game"])
                found.append({**p, "game": r["game"], "ply": r["ply"]})
    return found


def load_rows(path: Path, per_game: int, rng: random.Random) -> list[dict]:
    games: dict[int, list[dict]] = defaultdict(list)
    prev = None
    with open(path) as fh:
        for text in fh:
            r = json.loads(text)
            same = prev is not None and prev["game"] == r["game"] and prev["ply"] == r["ply"] - 1
            r["prev_to"] = chess.Move.from_uci(prev["uci"]).to_square if same else None
            games[r["game"]].append(r)
            prev = r
    return [r for rows in games.values() for r in rng.sample(rows, min(per_game, len(rows)))]


def rate(puzzles: list[dict], checkpoint: Path) -> None:
    """Rank by how rarely the human model finds the solver's moves."""
    import numpy as np
    import torch

    from bgml.encoding import encode_board, encode_move, legal_mask
    from eval_model import load_model

    model = load_model(checkpoint, torch.device("cpu"))
    elos = list(range(600, 2001, 200))
    for p in puzzles:
        board, logp = chess.Board(p["fen"]), 0.0
        for i, uci in enumerate(p["moves"]):
            move = chess.Move.from_uci(uci)
            if i % 2 == 0:
                x = torch.from_numpy(encode_board(board).astype(np.float32))[None].expand(len(elos), -1, -1, -1)
                e = torch.tensor(elos)
                with torch.no_grad():
                    logits = model(x, e, e)
                logits[:, ~torch.from_numpy(legal_mask(board))] = -torch.inf
                probs = torch.softmax(logits, 1)[:, encode_move(move, board.turn)]
                logp += float(torch.log(probs.clamp_min(1e-6)).mean())
            board.push(move)
        p["logp"] = logp
    puzzles.sort(key=lambda p: -p["logp"])
    for i, p in enumerate(puzzles):
        p["rating"] = round(500 + 1200 * i / max(1, len(puzzles) - 1))


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--positions", type=Path, required=True)
    ap.add_argument("--checkpoint", type=Path, required=True)
    ap.add_argument("--count", type=int, default=300)
    ap.add_argument("--per-game", type=int, default=8)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--out", type=Path, default=HERE.parent / "lib/puzzles/mined.json")
    args = ap.parse_args()

    rng = random.Random(args.seed)
    rows = load_rows(args.positions, args.per_game, rng)
    # keep each game's rows in one chunk so "one per game" holds
    n = args.workers * 4
    chunks: list[list[dict]] = [[] for _ in range(n)]
    for r in rows:
        chunks[r["game"] % n].append(r)
    with ProcessPoolExecutor(args.workers) as pool:
        found = [p for part in pool.map(work, chunks) for p in part]
    print(f"scanned {len(rows)} positions, {len(found)} verified puzzles")

    for p in found:
        p["themes"] = themes(p)
    # mates in one are the most common find; cap them at a quarter
    rng.shuffle(found)
    ones = [p for p in found if "mateIn1" in p["themes"]][: args.count // 4]
    rest = [p for p in found if "mateIn1" not in p["themes"]]
    # labelled tactics first, so the theme filter has something to show
    rest.sort(key=lambda p: p["themes"] == ["advantage"])
    chosen = ones + rest[: args.count - len(ones)]
    rate(chosen, args.checkpoint)
    out = [
        {"id": f"g{p['game'] % 36**8:x}-{p['ply']}", "fen": p["fen"], "moves": " ".join(p["moves"]),
         "rating": p["rating"], "themes": p["themes"], "popularity": 0}
        for p in chosen
    ]
    args.out.write_text("[\n" + ",\n".join("  " + json.dumps(o) for o in out) + "\n]\n")
    counts: dict[str, int] = defaultdict(int)
    for p in chosen:
        for t in p["themes"]:
            counts[t] += 1
    print(f"wrote {len(out)} to {args.out}", dict(counts))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
