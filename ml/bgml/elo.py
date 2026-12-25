"""Turning match results into ratings, with honest error bars.

expected score = 1 / (1 + 10^((opponent - player) / 400)), so a measured
score s means an Elo difference of -400 * log10(1/s - 1).

A pool of players is fitted together (Bradley-Terry): find the ratings under
which all the observed results are most likely. That lets a weak bot get a
rating through intermediate opponents even if it never beats the anchor.
"""

from __future__ import annotations

import math
import random
from collections import defaultdict
from collections.abc import Sequence

# One result: (white, black, white's score 0 / 0.5 / 1, opening id)
Result = tuple[str, str, float, int]


def expected(diff: float) -> float:
    return 1 / (1 + 10 ** (-diff / 400))


def elo_diff(score: float) -> float:
    """Elo difference implied by an average score; +-inf at 100% / 0%."""
    if score <= 0:
        return -math.inf
    if score >= 1:
        return math.inf
    return -400 * math.log10(1 / score - 1)


def fit(results: Sequence[Result], anchor: str, anchor_elo: float, prior: float = 0.5) -> dict[str, float]:
    """Maximum-likelihood ratings with `anchor` fixed at `anchor_elo`.

    `prior` adds that many virtual draws to every pairing that was played.
    Without it a 20-0 pairing would have an infinite rating gap.
    """
    score: dict[str, float] = defaultdict(float)
    games: dict[tuple[str, str], float] = defaultdict(float)
    for w, b, s, _ in results:
        score[w] += s
        score[b] += 1 - s
        games[min(w, b), max(w, b)] += 1
    for a, b in list(games):
        games[a, b] += prior
        score[a] += prior / 2
        score[b] += prior / 2

    opponents: dict[str, list[tuple[str, float]]] = defaultdict(list)
    for (a, b), n in games.items():
        opponents[a].append((b, n))
        opponents[b].append((a, n))

    # Zermelo / MM iteration on strengths g = 10^(elo/400); always converges
    g = {p: 1.0 for p in opponents}
    for _ in range(5000):
        change = 0.0
        for p, opp in opponents.items():
            new = score[p] / sum(n / (g[p] + g[o]) for o, n in opp)
            change = max(change, abs(math.log(new / g[p])))
            g[p] = new
        if change < 1e-6:
            break
    base = 400 * math.log10(g[anchor])
    return {p: 400 * math.log10(v) - base + anchor_elo for p, v in g.items()}


def bootstrap(
    results: Sequence[Result], anchor: str, anchor_elo: float, rounds: int = 200, seed: int = 0
) -> dict[str, tuple[float, float]]:
    """95% interval per player.

    Resamples OPENING PAIRS, not games: the two games of a pair share an
    opening, so they are not independent evidence.
    """
    pairs: dict[tuple, list[Result]] = defaultdict(list)
    for r in results:
        pairs[min(r[0], r[1]), max(r[0], r[1]), r[3]].append(r)
    by_match: dict[tuple, list[list[Result]]] = defaultdict(list)
    for (a, b, _), games in pairs.items():
        by_match[a, b].append(games)

    rng = random.Random(seed)
    samples: dict[str, list[float]] = defaultdict(list)
    for _ in range(rounds):
        drawn = [r for m in by_match.values() for pair in rng.choices(m, k=len(m)) for r in pair]
        for p, elo in fit(drawn, anchor, anchor_elo).items():
            samples[p].append(elo)
    out = {}
    for p, values in samples.items():
        values.sort()
        out[p] = (values[int(0.025 * len(values))], values[min(len(values) - 1, int(0.975 * len(values)))])
    return out
