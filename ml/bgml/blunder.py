"""Data, features and scores for the blunder-risk model.

QUESTION: a player rated R is to move here. How likely is the move they play to
cost 20+ points of win probability? Everything used as input is known BEFORE
the move, and available in the app (so no clock: the app has none).
"""

from __future__ import annotations

from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import chess
import numpy as np

from bgml.encoding import PIECE_ORDER, unpack

ML = Path(__file__).resolve().parent.parent
THRESHOLD = 0.20
VALUE = {chess.PAWN: 1, chess.KNIGHT: 3, chess.BISHOP: 3, chess.ROOK: 5, chess.QUEEN: 9, chess.KING: 0}

FACTS = ["elo", "opp_elo", "ply", "win", "abs_win",
         "P", "N", "B", "R", "Q", "p", "n", "b", "r", "q"]
BOARD = ["legal", "captures", "checks", "in_check",
         "own_hanging_max", "own_hanging_sum", "own_by_lesser", "own_attacked",
         "opp_hanging_max", "opp_hanging_sum", "opp_by_lesser", "opp_attacked",
         "king_ring_attacked", "opp_king_ring_attacked", "own_pinned", "opp_checks", "own_home", "opp_home"]
FEATURES = FACTS + BOARD


def win_prob(cp):
    return 1 / (1 + np.exp(-0.00368208 * np.clip(cp, -10_000, 10_000)))


def board_from(planes: np.ndarray) -> chess.Board:
    """The mover's view as a board with White to move (en passant is not stored)."""
    b = chess.Board(None)
    for i, piece in enumerate(PIECE_ORDER):
        for color, offset in ((chess.WHITE, 0), (chess.BLACK, 6)):
            for r, f in zip(*np.nonzero(planes[offset + i])):
                b.set_piece_at(chess.square(int(f), int(r)), chess.Piece(piece, color))
    corners = (chess.H1, chess.A1, chess.H8, chess.A8)
    b.castling_rights = sum(chess.BB_SQUARES[s] for s, p in zip(corners, planes[13:17]) if p[0, 0])
    return b


def _danger(b: chess.Board, side: bool) -> tuple[int, int, int, int]:
    """Value of `side`'s pieces: hanging (max, sum), attacked by something cheaper (max), attacked (count)."""
    hang_max = hang_sum = lesser = attacked = 0
    for sq, pc in b.piece_map().items():
        if pc.color != side or pc.piece_type == chess.KING:
            continue
        hitters = b.attackers(not side, sq)
        if not hitters:
            continue
        v = VALUE[pc.piece_type]
        attacked += 1
        if not b.is_attacked_by(side, sq):
            hang_max, hang_sum = max(hang_max, v), hang_sum + v
        if min(VALUE[b.piece_type_at(h)] or 99 for h in hitters) < v:
            lesser = max(lesser, v)
    return hang_max, hang_sum, lesser, attacked


def _ring(b: chess.Board, side: bool) -> int:
    k = b.king(side)
    return sum(b.is_attacked_by(not side, s) for s in chess.SquareSet(chess.BB_KING_ATTACKS[k])) if k is not None else 0


def board_features(b: chess.Board) -> list[float]:
    moves = list(b.legal_moves)
    checks = sum(b.gives_check(m) for m in moves)
    in_check = b.is_check()
    opp_checks = 0
    if not in_check:
        b.push(chess.Move.null())
        opp_checks = sum(b.gives_check(m) for m in b.legal_moves)
        b.pop()
    own = b.occupied_co[chess.WHITE] & ~b.kings
    minors = b.knights | b.bishops
    return [
        len(moves), sum(b.is_capture(m) for m in moves), checks, in_check,
        *_danger(b, chess.WHITE), *_danger(b, chess.BLACK),
        _ring(b, chess.WHITE), _ring(b, chess.BLACK),
        sum(b.is_pinned(chess.WHITE, s) for s in chess.SquareSet(own)), opp_checks,
        chess.popcount(minors & b.occupied_co[chess.WHITE] & chess.BB_RANK_1),
        chess.popcount(minors & b.occupied_co[chess.BLACK] & chess.BB_RANK_8),
    ]


def _chunk(packed: np.ndarray) -> np.ndarray:
    return np.array([board_features(board_from(p)) for p in unpack(packed)], dtype=np.float32)


def load(folder: str, workers: int = 6) -> dict[str, np.ndarray]:
    """Analysed positions of one month: x (packed board), feats, label, game. Cached."""
    cache = ML / "data/blunder" / f"{folder}.npz"
    if cache.exists():
        z = np.load(cache)
        if list(z["features"]) == FEATURES:
            return {k: z[k] for k in ("x", "feats", "label", "game", "elo")}
    keys = ("x", "elo", "opp_elo", "game", "ply", "eval_before", "eval_after")
    parts: dict[str, list] = {k: [] for k in keys}
    for f in sorted((ML / "data" / folder).glob("shard_*.npz")):
        z = np.load(f)
        ok = ~np.isnan(z["eval_before"]) & ~np.isnan(z["eval_after"])
        for k in keys:
            parts[k].append(z[k][ok])
    d = {k: np.concatenate(v) for k, v in parts.items()}
    side = np.where(d["ply"] % 2 == 0, 1, -1)  # evals are White's view
    before = win_prob(d["eval_before"] * side)
    n = len(before)
    counts = np.concatenate([unpack(d["x"][i : i + 50_000]).reshape(-1, 17, 64)[:, [0, 1, 2, 3, 4, 6, 7, 8, 9, 10]].sum(2)
                             for i in range(0, n, 50_000)])
    facts = np.column_stack([d["elo"], d["opp_elo"], d["ply"], before, np.abs(before - 0.5), counts]).astype(np.float32)
    with ProcessPoolExecutor(workers) as pool:
        board = np.concatenate(list(pool.map(_chunk, [d["x"][i : i + 4000] for i in range(0, n, 4000)])))
    out = {
        "x": d["x"], "feats": np.concatenate([facts, board], 1), "game": d["game"], "elo": d["elo"],
        "label": (before - win_prob(d["eval_after"] * side) >= THRESHOLD).astype(np.float32),
    }
    cache.parent.mkdir(exist_ok=True)
    np.savez_compressed(cache, features=np.array(FEATURES), **out)
    return out


def split_games(game: np.ndarray, seed: int = 1) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Row indices for fit (80%), stop (10%, when to stop training), compare (10%, which model)."""
    games = np.random.default_rng(seed).permutation(np.unique(game))
    a, b = int(0.8 * len(games)), int(0.9 * len(games))
    return tuple(np.flatnonzero(np.isin(game, g)) for g in (games[:a], games[a:b], games[b:]))


def auroc(y: np.ndarray, p: np.ndarray) -> float:
    """Chance that a random blunder scores above a random non-blunder."""
    _, inv, n = np.unique(p, return_inverse=True, return_counts=True)
    rank = (np.cumsum(n) - (n - 1) / 2)[inv]
    pos = y.sum()
    return float((rank[y == 1].sum() - pos * (pos + 1) / 2) / (pos * (len(y) - pos)))


def top_decile(y, p) -> float:
    return float(y[np.argsort(-p, kind="stable")[: len(y) // 10]].mean())


def calibration(y, p, bins: int = 10) -> list[tuple[float, float, int]]:
    """(mean predicted, observed rate, n) in equal-sized groups from safest to riskiest."""
    return [(float(p[i].mean()), float(y[i].mean()), len(i)) for i in np.array_split(np.argsort(p, kind="stable"), bins)]


def game_bootstrap(game: np.ndarray, stat, n: int = 300, seed: int = 0) -> tuple[float, float]:
    """95% interval for stat(rows), resampling whole games."""
    order = np.argsort(game, kind="stable")
    rows = np.split(order, np.flatnonzero(np.diff(game[order])) + 1)
    rng = np.random.default_rng(seed)
    vals = [stat(np.concatenate([rows[i] for i in rng.integers(0, len(rows), len(rows))])) for _ in range(n)]
    lo, hi = np.percentile(vals, [2.5, 97.5])
    return float(lo), float(hi)
