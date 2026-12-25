"""Baseline maths, and the guarantee that the Python bot mirror matches the app."""

from __future__ import annotations

import json
import math
import re
from fractions import Fraction
from pathlib import Path

import pytest

from bgml.bots import (
    BOT_ELOS,
    BOT_NODES,
    HIGH_ELOS,
    STYLES,
    TEMPERATURES,
    expected_match,
    move_value,
    move_weights,
    nearest_bot,
    pick_weights,
)

BOT_LEVELS_TS = Path(__file__).resolve().parents[2] / "lib" / "engine" / "botLevels.ts"


def test_python_mirror_matches_botLevels_ts():
    ts = BOT_LEVELS_TS.read_text()
    rows = re.findall(r"\{ elo: (\d+), temperature: ([\d.]+), nodes: BOT_NODES,", ts)
    assert {int(e): float(t) for e, t in rows} == TEMPERATURES, "update botLevels.ts and bgml/bots.py together"
    assert f"BOT_NODES = {BOT_NODES:_}" in ts
    styles = re.findall(r"(\w+): \{ tactical: ([\d. /]+), heat: ([\d.]+) \}", ts)
    assert len(styles) == len(STYLES)
    for name, taste, heat in styles:
        assert (float(Fraction(taste.replace(" ", ""))), float(heat)) == pytest.approx(STYLES[name])
    high = re.search(r"HIGH_ELOS = \[([\d,\s]+)\]", ts)
    assert high and tuple(int(x) for x in high.group(1).split(",")) == HIGH_ELOS
    assert "0.00005 * cp" in ts and "3000 + 4000 /" in ts and "0.00368208" in ts and "movetime: 800" in ts and "Math.max(1320, Math.min(2000, elo))" in ts


def test_move_value_prefers_quick_mates_and_material():
    order = [move_value(0, -1), move_value(0, -5), move_value(-200), move_value(0), move_value(1500), move_value(0, 5), move_value(0, 1)]
    assert order == sorted(order)
    assert move_value(0) == 0.5


def test_move_weights():
    w = move_weights([0.5, 0.4], [False, False], 0.1)
    assert w == pytest.approx([1, math.exp(-1)])
    assert move_weights([0.5, 0.5], [True, False], 0.1, "aggressive") == pytest.approx([3, 1])


def test_pick_weights_are_geometric_and_normalised():
    w = pick_weights(3)
    assert sum(w) == pytest.approx(1.0)
    assert w[1] / w[0] == pytest.approx(0.55) and w[2] / w[1] == pytest.approx(0.55)
    assert pick_weights(1) == [1.0]


def test_expected_match():
    w = pick_weights(3)
    assert expected_match(["e2e4", "d2d4", "g1f3"], "d2d4", 3) == pytest.approx(w[1])
    assert expected_match(["e2e4", "d2d4", "g1f3"], "c2c4", 3) == 0.0
    # engine returned fewer lines than requested: renormalise over what exists
    assert expected_match(["e2e4"], "e2e4", 3) == pytest.approx(1.0)
    # lines beyond pick_from_top are never played
    assert expected_match(["e2e4", "d2d4", "g1f3"], "g1f3", 2) == 0.0


@pytest.mark.parametrize(
    "player,bot",
    [(550, 600), (700, 600), (749, 800), (1300, 1200), (1301, 1400), (1990, 2000), (2400, 2000)],
)
def test_nearest_bot(player, bot):
    assert nearest_bot(player).elo == bot
    assert nearest_bot(player).elo in BOT_ELOS


def test_summarize_and_sampling(tmp_path):
    import eval_baseline as eb

    p = tmp_path / "positions.jsonl"
    p.write_text(
        "\n".join(json.dumps({"fen": "x", "uci": "e2e4", "elo": e}) for e in [650, 690, 720, 1510] * 5)
    )
    rows = eb.sample_positions(p, per_band=3, seed=1)
    assert sorted({eb.band_of(r["elo"]) for r in rows}) == [600, 700, 1500]
    assert sum(eb.band_of(r["elo"]) == 600 for r in rows) == 3

    s = eb.summarize(
        [
            {"band": 600, "random": 0.05, "stockfish": 1.0, "bots": 0.5},
            {"band": 600, "random": 0.05, "stockfish": 0.0, "bots": 0.1},
            {"band": 700, "random": 0.1, "stockfish": 1.0, "bots": 1.0},
        ]
    )
    assert s["by_band"][600]["stockfish"] == pytest.approx(0.5)
    assert s["by_band"][600]["bots"] == pytest.approx(0.3)
    assert s["overall"]["n"] == 3
