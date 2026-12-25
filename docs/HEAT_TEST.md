# "Turn up the heat": tested, not built

**The idea.** When several moves are about equally good, play the one that leaves your opponent in the riskiest position, according to the [blunder-risk model](./BLUNDER_RISK.md). If that makes opponents go wrong more often, the app could teach it.

**The result: it failed.** Riskier positions do go with more blunders, but choosing them was not better than playing the engine's best move. The app does not include it.

The rules were written down before the run (`ml/heat_test.py`), rehearsed on October, then run once on November games that no model had trained on. All three had to pass.

| Rule | Needed | November | |
|---|---|---|---|
| A. In real games, a riskier choice is followed by more blunders | slope above 0, whole interval | 0.71 (0.50 to 0.96) | Pass |
| B. The effect is big enough to matter | 20% more blunders than the average safe move | 26% more (18% to 37%) | Pass |
| C. Against a simulated opponent, it beats the engine's best move | net win chance above 0, whole interval | -0.2 points (-0.5 to +0.1) | **Fail** |

"Safe" means within 3 points of win probability of the best move. Intervals are 95% and resample whole games.

## What happened

- **Real games** (18,301 positions, 1,729 games): opponents blundered after an estimated 4.2% of average safe moves and 5.3% of the riskiest ones. That is about one extra blunder in 90 moves. It hardly changed when captures and checks were held fixed.
- **Simulated opponent** (1,649 positions): the riskiest safe move raised the blunder chance from 9.7% to 11.3% compared with the engine's best move. But the small cost of leaving the best move cancelled the gain.
- Against an average safe move, the riskiest one was better by 1.2 points of win chance (0.9 to 1.6). This was not one of the pass marks, so it is a lead and not a finding.

## Limits

- The real-game part shows a link, not a cause: strong choices and tricky positions may go together for other reasons, although ratings, evaluation and the cost of the move were held fixed.
- The simulated opponent is a neural network that imitates human moves. It blunders more often than the real players did here, so its percentages should only be compared with each other.
- Results: `ml/results/heat-test-2026-11-test.json`, and the October rehearsal next to it.
