"""The harness must recover known answers before it is trusted with unknown ones."""

import math
import random

import chess
import pytest

from bgml.elo import bootstrap, elo_diff, expected, fit
from bgml.players import NATIVE, Player, RandomPlayer, make_player, uci_elo_level
from match import OPENINGS, play_game


def simulate(ratings, pairs, games, seed=0):
    rng = random.Random(seed)
    out = []
    for a, b in pairs:
        for i in range(games):
            w, k = (a, b) if i % 2 == 0 else (b, a)
            out.append((w, k, float(rng.random() < expected(ratings[w] - ratings[k])), i // 2))
    return out


def test_elo_formula():
    assert elo_diff(0.5) == 0
    assert elo_diff(0.75) == pytest.approx(190.8, abs=0.1)
    assert expected(elo_diff(0.31)) == pytest.approx(0.31)
    assert elo_diff(1) == math.inf and elo_diff(0) == -math.inf


def test_fit_recovers_ratings_through_a_chain():
    # c never meets the anchor; it is rated through b
    true = {"anchor": 1320, "b": 1100, "c": 850}
    res = simulate(true, [("anchor", "b"), ("b", "c")], 4000)
    got = fit(res, "anchor", 1320)
    assert got["anchor"] == pytest.approx(1320)
    assert got["b"] == pytest.approx(1100, abs=25) and got["c"] == pytest.approx(850, abs=40)


def test_clean_sweep_is_large_but_finite():
    got = fit([("a", "b", 1.0, 0), ("b", "a", 0.0, 0)] * 10, "a", 1000)
    assert 200 < got["a"] - got["b"] < 2000


def test_interval_covers_the_truth_about_95_percent_of_the_time():
    true = {"anchor": 1320, "x": 1200}
    hits = 0
    for seed in range(60):
        lo, hi = bootstrap(simulate(true, [("anchor", "x")], 100, seed), "anchor", 1320, rounds=100)["x"]
        hits += lo <= 1200 <= hi
    assert hits >= 51  # 85%+; 95% expected, with room for 60 trials


class Scripted(Player):
    def __init__(self, *moves):
        self.moves = list(moves)

    def move(self, board):
        return board.parse_san(self.moves.pop(0))


def test_play_game_scores_white_and_ends_repetitions():
    start = chess.Board().epd()
    assert play_game(Scripted("f3", "g4"), Scripted("e5", "Qh4"), start)[:2] == (0.0, "checkmate")
    shuffle = play_game(Scripted("Nf3", "Ng1", "Nf3", "Ng1"), Scripted("Nf6", "Ng8", "Nf6", "Ng8"), start)
    assert shuffle[:2] == (0.5, "threefold_repetition")


def test_openings_are_distinct_and_playable():
    lines = OPENINGS.read_text().splitlines()
    assert len(set(lines)) == len(lines) >= 200
    assert all(chess.Board.from_epd(x)[0].is_valid() for x in lines)


def test_uci_elo_curve_matches_the_shipped_source():
    src = NATIVE.parent / "src/search.h"
    if not src.exists():
        pytest.skip("Stockfish source not downloaded")
    assert "(((37.2473 * e - 40.8525) * e + 22.2943) * e - 0.311438)" in src.read_text()
    assert uci_elo_level(1320) == 0 and 4 < uci_elo_level(2000) < 5


def test_human_model_plays_legal_moves_and_queens():
    p = make_player("human@1000", 1)
    board, rng = chess.Board(), RandomPlayer(random.Random(0))
    for _ in range(40):
        if board.is_game_over():
            break
        m = p.move(board)
        assert m in board.legal_moves and m.promotion in (None, chess.QUEEN)
        board.push(m)
        if not board.is_game_over():
            board.push(rng.move(board))
