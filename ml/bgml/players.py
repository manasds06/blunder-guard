"""Everything that can sit at the board in match.py.

    random          uniform random legal moves: the floor of the scale
    human@700       the shipped ONNX model asked to play like a 700
    app@800         the app's Stockfish-style bot at that setting
    rex vera bala   the app's personalities
    old@800 old-rex the same bots before they were re-tuned on 2026-12-24
    sf@1500         reference: Stockfish with UCI_Elo 1500

The app's bots run the app's OWN engine file (Stockfish.js under Node), with
the app's time limits. A native Stockfish searches several times faster and
would overstate them.
"""

from __future__ import annotations

import random
import re
from pathlib import Path

import chess
import chess.engine
import numpy as np

from bgml.bots import BOT_NODES, TEMPERATURES, get_bot_level, move_weights, pick_weights, move_value
from bgml.encoding import encode_board, encode_move, legal_mask

ML = Path(__file__).resolve().parent.parent
NATIVE = ML / "bin/stockfish/stockfish-macos-universal"
APP_ENGINE = ML.parent / "public/engine/stockfish.js"
MODEL = ML.parent / "public/models/human-bot.onnx"


class Player:
    def move(self, board: chess.Board) -> chess.Move:
        raise NotImplementedError

    def close(self) -> None:
        pass


class RandomPlayer(Player):
    def __init__(self, rng: random.Random) -> None:
        self.rng = rng

    def move(self, board: chess.Board) -> chess.Move:
        return self.rng.choice(list(board.legal_moves))


class HumanModel(Player):
    """Same as onnx-bot.ts: both rating inputs = the setting, sample at temperature 1."""

    def __init__(self, elo: int, rng: random.Random) -> None:
        import onnxruntime as ort

        opts = ort.SessionOptions()
        opts.intra_op_num_threads = opts.inter_op_num_threads = 1
        self.session = ort.InferenceSession(str(MODEL), opts, providers=["CPUExecutionProvider"])
        self.elo = np.array([elo], dtype=np.float32)
        self.rng = rng

    def move(self, board: chess.Board) -> chess.Move:
        planes = encode_board(board).astype(np.float32)[None]
        logits = self.session.run(None, {"planes": planes, "elo": self.elo, "opp_elo": self.elo})[0][0]
        logits = np.where(legal_mask(board), logits, -np.inf)
        p = np.exp(logits - logits.max())
        # Under-promotions share the queen's id; the app always plays the queen
        legal = [m for m in board.legal_moves if m.promotion in (None, chess.QUEEN)]
        weights = [float(p[encode_move(m, board.turn)]) for m in legal]
        return self.rng.choices(legal, weights)[0]


def uci_elo_level(elo: int) -> float:
    """Stockfish's own UCI_Elo -> skill level curve (src/search.h, struct Skill)."""
    e = (elo - 1320) / (3190 - 1320)
    return min(19.0, max(0.0, ((37.2473 * e - 40.8525) * e + 22.2943) * e - 0.311438))


class ReferenceStockfish(Player):
    """Stockfish limited by UCI_Elo.

    A limited Stockfish chooses its move when it finishes depth 1 + level and
    ignores anything deeper, so stopping one ply later gives the same player
    without waiting for a clock.
    """

    def __init__(self, elo: int) -> None:
        self.engine = chess.engine.SimpleEngine.popen_uci(str(NATIVE))
        self.engine.configure({"Threads": 1, "Hash": 16, "UCI_LimitStrength": True, "UCI_Elo": elo})
        self.limit = chess.engine.Limit(depth=2 + int(uci_elo_level(elo)))

    def move(self, board: chess.Board) -> chess.Move:
        return self.engine.play(board, self.limit).move

    def close(self) -> None:
        self.engine.quit()


class AppBot(Player):
    """sampleMove() in stockfish.ts: score every legal move, then pick by moveWeights()."""

    def __init__(self, elo: int, style: str, rng: random.Random) -> None:
        self.temperature, self.style, self.rng = TEMPERATURES[elo], style, rng
        self.engine = chess.engine.SimpleEngine.popen_uci(["node", str(APP_ENGINE)])

    def move(self, board: chess.Board) -> chess.Move:
        infos = self.engine.analyse(
            board, chess.engine.Limit(nodes=BOT_NODES), multipv=board.legal_moves.count(), game=object()
        )
        lines = [i for i in infos if i.get("pv")]
        moves = [i["pv"][0] for i in lines]
        povs = [i["score"].pov(board.turn) for i in lines]
        values = [move_value(p.score() or 0, p.mate()) for p in povs]
        tactical = [board.is_capture(m) or board.gives_check(m) for m in moves]
        return self.rng.choices(moves, move_weights(values, tactical, self.temperature, self.style))[0]

    def close(self) -> None:
        self.engine.quit()


class OldAppBot(Player):
    """Before re-tuning: MultiPV search, then a weighted pick from the top few lines."""

    def __init__(self, elo: int, rng: random.Random) -> None:
        self.level = get_bot_level(elo)
        assert not self.level.limit_strength, "app bots from 1400 up are sf@N"
        self.rng = rng
        self.engine = chess.engine.SimpleEngine.popen_uci(["node", str(APP_ENGINE)])
        self.engine.configure({"Skill Level": self.level.skill_level})

    def lines(self, board: chess.Board, movetime_ms: int, multipv: int) -> list[chess.engine.InfoDict]:
        # game=object(): the app sends ucinewgame before every search
        infos = self.engine.analyse(
            board, chess.engine.Limit(time=movetime_ms / 1000), multipv=multipv, game=object()
        )
        return [i for i in infos if i.get("pv")]

    def move(self, board: chess.Board) -> chess.Move:
        lines = self.lines(board, self.level.movetime_ms, self.level.pick_from_top)
        return self.rng.choices(lines, pick_weights(len(lines)))[0]["pv"][0]

    def close(self) -> None:
        self.engine.quit()


class OldPersonality(OldAppBot):
    """Before re-tuning: top 5 lines, re-weighted by style."""

    ELO = {"rex": 800, "vera": 1000, "bala": 600}
    WITHIN = {"rex": 50, "vera": 30, "bala": 80}

    def __init__(self, name: str, rng: random.Random) -> None:
        super().__init__(self.ELO[name], rng)
        self.name = name
        self.engine.configure({"Skill Level": 20})

    def move(self, board: chess.Board) -> chess.Move:
        time = min(self.level.movetime_ms, 60) if self.name == "bala" else self.level.movetime_ms
        lines = self.lines(board, time, 5)
        cps = [i["score"].pov(board.turn).score(mate_score=10_000) for i in lines]
        weights = []
        for k, (info, cp) in enumerate(zip(lines, cps)):
            if k and abs(cp - cps[0]) > self.WITHIN[self.name]:
                weights.append(0.05)
                continue
            m = info["pv"][0]
            tactical = board.is_capture(m) or board.gives_check(m)
            style = {
                "rex": 3 if tactical else 0.6,
                "vera": 0.4 if tactical else 2,
                "bala": 1 + self.rng.random(),
            }[self.name]
            weights.append(style / (k + 1))
        return self.rng.choices(lines, weights)[0]["pv"][0]


PERSONALITIES = {"rex": (800, "aggressive"), "vera": (1000, "solid"), "bala": (600, "speedy")}


def make_player(spec: str, seed: int) -> Player:
    rng = random.Random(f"{spec}-{seed}")
    if spec == "random":
        return RandomPlayer(rng)
    if spec in PERSONALITIES:
        return AppBot(*PERSONALITIES[spec], rng)
    if spec.startswith("old-"):
        return OldPersonality(spec[4:], rng)
    if m := re.fullmatch(r"(human|app|old|sf)@(\d+)", spec):
        elo = int(m.group(2))
        if m.group(1) == "human":
            return HumanModel(elo, rng)
        if m.group(1) == "app":
            return AppBot(elo, "balanced", rng)
        return OldAppBot(elo, rng) if m.group(1) == "old" else ReferenceStockfish(elo)
    raise ValueError(f"unknown player {spec!r}")
