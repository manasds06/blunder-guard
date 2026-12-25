"""The blunder model's data handling, features, trees and scores."""

import chess
import numpy as np
import pytest

from bgml.blunder import BOARD, auroc, board_features, board_from, calibration, game_bootstrap, split_games
from bgml.boost import Boost, sigmoid
from bgml.encoding import encode_board


def feats(fen: str) -> dict:
    return dict(zip(BOARD, board_features(board_from(encode_board(chess.Board(fen))))))


def test_board_round_trip_from_both_sides():
    for fen in (chess.STARTING_FEN, "r3k2r/pp3ppp/2n5/3q4/3P4/2N5/PP3PPP/R2QK2R b KQk - 0 12"):
        b = chess.Board(fen)
        want = b if b.turn else b.mirror()
        got = board_from(encode_board(b))
        assert got.piece_map() == want.piece_map() and got.castling_rights == want.castling_rights


def test_features_see_a_hanging_queen_for_either_colour():
    # White queen on d4 attacked by the c5 pawn and undefended
    white = feats("4k3/8/8/2p5/3Q4/8/8/4K3 w - - 0 1")
    black = feats("4k3/8/8/3q4/2P5/8/8/4K3 b - - 0 1")
    assert white == black
    assert white["own_hanging_max"] == white["own_by_lesser"] == 9
    assert white["opp_hanging_max"] == 1 and white["captures"] == 1


def test_features_in_check_and_start():
    assert feats("4k3/8/8/8/8/8/4r3/4K3 w - - 0 1")["in_check"] == 1
    s = feats(chess.STARTING_FEN)
    assert s["legal"] == 20 and s["own_attacked"] == s["checks"] == 0 and s["own_home"] == 4


def test_split_keeps_games_whole():
    game = np.repeat(np.arange(100), 7)
    parts = [set(game[i]) for i in split_games(game)]
    assert [len(p) for p in parts] == [80, 10, 10]
    assert not (parts[0] & parts[1] or parts[0] & parts[2] or parts[1] & parts[2])


def test_boost_learns_an_interaction_and_ignores_noise():
    rng = np.random.default_rng(0)
    x = rng.normal(size=(12_000, 4))
    y = (rng.random(12_000) < sigmoid(np.where((x[:, 0] > 0) == (x[:, 1] > 0), 1.5, -1.5))).astype(float)
    m = Boost(depth=3).fit(x[:8000], y[:8000], x[8000:10_000], y[8000:10_000], rounds=60)
    z = m.logit(x[10_000:])
    assert auroc(y[10_000:], z) > 0.78  # the best possible is about 0.82
    assert sigmoid(z).mean() == pytest.approx(y[10_000:].mean(), abs=0.03)


def test_scores():
    y, p = np.array([0, 0, 1, 1.0]), np.array([0.1, 0.4, 0.35, 0.8])
    assert auroc(y, p) == pytest.approx(0.75)
    assert auroc(y, np.zeros(4)) == pytest.approx(0.5)
    assert [n for *_, n in calibration(np.tile(y, 10), np.tile(p, 10), 4)] == [10] * 4
    lo, hi = game_bootstrap(np.arange(200), lambda i: float((i < 100).mean()))
    assert lo < 0.5 < hi and hi - lo < 0.2
