# Blunder-risk model

Question: a player rated R is about to move. How likely is their move to cost 20 or more points of win probability?

**Status, 2026-12-24:** model chosen and frozen in [`blunder-trees.json`](../ml/models/blunder-trees.json). It has **not** had its final test on a new month and is not in the app yet.

## Result so far

37,843 September positions from 773 games that no model trained on. 7.1% are blunders. Intervals resample whole games.

| Model | AUROC (0.5 = guessing) | Gain over trees | Blunders in the riskiest 10% |
|---|---|---|---|
| Facts: ratings, move number, evaluation, material | 0.802 | -0.019 | 24.6% |
| **Trees: facts + chess features** | **0.821** (0.813 to 0.830) | - | **26.6%** |
| Network correcting the trees, average of 3 seeds | 0.830 (0.821 to 0.839) | +0.009 (+0.007 to +0.011) | 26.9% |

**The trees were chosen.** The rule set beforehand was that a network must win by 0.01. It won by 0.009: a real gain, the same for every seed, but too small to justify a second model in the browser. Most of what the pilot network had learned from the board, 18 hand-made features capture too.

What the trees use most: the current evaluation, by far. Then rating, move number, whether queens are on, and the opponent's available checks.

## Are the percentages right?

On the September games, yes: in the group it called 15.2% risky, 15.2% blundered; at 5.2%, 4.9% did.

On October it ran low: 6.9% predicted, 8.0% happened. October was already used in the pilot, so it is a rehearsal and not a test, but the gap needs watching. If the new month shows it too, the app should show levels such as "tricky position", not percentages.

## How it was made

- 374,843 analysed September positions from 7,727 games, split by game: 80% to train, 10% to decide when to stop, 10% to compare models.
- 33 inputs, all known before the move is played. Clock time is left out because the app has no clock.
- Boosted trees written in NumPy ([`boost.py`](../ml/bgml/boost.py)), so nothing had to be installed and the browser can run them from a 249 KB file.
- The network starts from the human-move model and learns only a correction, using tree predictions on games those trees had not seen.

## Next: the final test

One run of `test_blunder_final.py` on November 2026 games. The model must not change after that. It ships if:

1. its AUROC is at least 0.80, and
2. it beats the facts-only model, with the interval above zero.

The network is scored too, for information only. If the trees pass, the next step is running them in the app and checking that evaluations from the app's smaller search give similar risks to Lichess's deeper ones.
